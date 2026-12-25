import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { draftToConfig, type LlmDraft } from "../src/lib/builder.js";
import { env } from "../src/lib/env.js";
import { asVoice, callPrompt, finishCall, sayable, spokenLanguage, startCall, takeTurn, type LiveEvent } from "../src/lib/livecall.js";
import { pickVoice } from "../src/lib/sarvam.js";
import { newAgentRecord, pushToEleven } from "../src/lib/server.js";
import { get, list, put, type BookingRecord, type CallRecord } from "../src/lib/store.js";

// Calls keep their state in the store, so the tests run in an empty folder of their own.
const home = process.cwd();
const realFetch = globalThis.fetch;
let dir = "";
before(async () => {
  delete process.env.MONGODB_URI;
  dir = await mkdtemp(path.join(tmpdir(), "nel-"));
  process.chdir(dir);
});
after(async () => {
  process.chdir(home);
  await rm(dir, { recursive: true });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  env.sarvamKey = "";
});

const draft: LlmDraft = {
  name: "Clinic", businessName: "Meera Dental", useCase: "appointments", pack: "general", tone: "friendly", persona: "You are Asha.", goals: ["Book visits"],
  welcomeMessage: "Namaste, I am the AI assistant.", welcomeTranslations: [], flow: [{ id: "a", title: "A", instruction: "Help", next: [] }], guardrails: [], handOffConditions: ["Pain"],
  languages: ["hi", "en"], hinglish: true, voiceStyle: { gender: "male", age: "young", accent: "indian", description: "warm" }, expressive: false,
  tools: ["calcom_booking"], successCriteria: [], dataFields: [], unspecified: [],
};

type Reply = { content?: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] };
const tool = (name: string, args: object = {}): Reply => ({ content: null, tool_calls: [{ id: `c_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });

// Stands in for Sarvam: fixed speech, audio with an odd chunk size, and scripted chat replies.
function sarvam(heard: string, ...replies: Reply[]) {
  env.sarvamKey = "test";
  const chats: { messages: { role: string; content: string | null }[]; tools?: { function: { name: string } }[]; model: string }[] = [];
  const spoken: { text: string; language_code: string; speaker: string }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/speech-to-text")) return Response.json({ transcript: heard, language_code: "hi-IN" });
    if (url.endsWith("/text-to-speech/stream")) {
      spoken.push(JSON.parse(String(init.body)));
      return new Response(new ReadableStream({ start: (c) => (c.enqueue(new Uint8Array([1, 2, 3])), c.enqueue(new Uint8Array([4, 5, 6])), c.close()) }));
    }
    chats.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies.shift() ?? { content: "ठीक है।" }, finish_reason: "stop" }] });
  }) as typeof fetch;
  return { chats, spoken };
}

async function agent(over: Partial<LlmDraft> = {}) {
  env.sarvamKey = "test";
  const d = { ...draft, ...over };
  const rec = newAgentRecord("ws_test", "brief", draftToConfig(d, await pickVoice(d.voiceStyle, d.languages)));
  await pushToEleven(rec);
  return put("agents", rec);
}
const drain = async (it: AsyncIterable<LiveEvent>) => {
  const out: LiveEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
};
const clip = () => new Blob([new Uint8Array(2000)], { type: "audio/wav" });
const texts = (ev: LiveEvent[], type: "heard" | "reply") => ev.flatMap((e) => (e.type === type ? [e.text] : []));

test("an agent is live on Sarvam with a Bulbul voice of its language and gender", async () => {
  const rec = await agent();
  assert.equal(rec.syncError, null);
  assert.equal(rec.config.voice.sarvam, "shubh_hi_customer");
  assert.equal(rec.config.voice.name, "Shubh");
  assert.ok((await agent({ languages: ["ml"] })).config.voice.sarvam, "Malayalam has no voice of its own but still gets one");
});

test("an agent whose languages Bulbul cannot speak is not live, and says why", async () => {
  assert.match((await agent({ languages: ["fr"] })).syncError!, /French/);
});

test("the caller hears the welcome line first, as whole audio samples", async () => {
  const { spoken, chats } = sarvam("");
  const rec = await agent();
  const { callId } = await startCall(rec, "web_1", "test");
  const ev = await drain(takeTurn(callId));
  assert.deepEqual(texts(ev, "reply"), ["Namaste, I am the AI assistant."]);
  assert.equal(spoken[0].speaker, "shubh_hi_customer");
  assert.equal(chats.length, 0);
  const audio = ev.flatMap((e) => (e.type === "audio" ? [Buffer.from(e.data, "base64")] : []));
  assert.ok(audio.every((b) => b.length % 2 === 0), "a sample split across chunks would be noise");
  assert.deepEqual([...Buffer.concat(audio)], [1, 2, 3, 4, 5, 6]);
});

test("a turn is heard, answered with the call so far, and spoken in the language of the reply", async () => {
  const { chats, spoken } = sarvam("कल आ सकते हैं?", { content: "जी, कितने बजे?" });
  const { callId } = await startCall(await agent(), null, "test");
  await drain(takeTurn(callId));
  const ev = await drain(takeTurn(callId, clip()));
  assert.deepEqual([texts(ev, "heard"), texts(ev, "reply")], [["कल आ सकते हैं?"], ["जी, कितने बजे?"]]);
  assert.deepEqual(chats[0].messages.map((m) => m.role), ["system", "assistant", "user"]);
  assert.equal(chats[0].model, "sarvam-105b-conversations");
  assert.equal(spoken[1].language_code, "hi-IN");
});

test("silence is not answered", async () => {
  const { chats } = sarvam("  ");
  const { callId } = await startCall(await agent(), null, "test");
  await drain(takeTurn(callId));
  assert.deepEqual(texts(await drain(takeTurn(callId, clip())), "reply"), []);
  assert.equal(chats.length, 0);
});

test("a booking made during the call is stored, and the agent sees the result", async () => {
  const { chats } = sarvam("Book eleven", tool("book_appointment", { start: "2026-12-26T11:00:00+05:30", name: "Ravi", phone: "98765" }), { content: "Booked for eleven." });
  const rec = await agent();
  const { callId } = await startCall(rec, null, "test");
  await drain(takeTurn(callId));
  const ev = await drain(takeTurn(callId, clip()));
  assert.deepEqual(texts(ev, "reply"), ["Booked for eleven."]);
  assert.ok(chats[0].tools!.some((t) => t.function.name === "book_appointment"));
  assert.match(chats[1].messages.at(-1)!.content!, /"booked":true/);
  assert.equal((await list<BookingRecord>("bookings", "ws_test", (b) => b.agentId === rec.id))[0].name, "Ravi");
});

test("a wordless hang-up still gets a goodbye", async () => {
  sarvam("bye", tool("end_call"), { content: "धन्यवाद, नमस्ते।" });
  const { callId } = await startCall(await agent(), null, "test");
  await drain(takeTurn(callId));
  const ev = await drain(takeTurn(callId, clip()));
  assert.deepEqual(texts(ev, "reply"), ["धन्यवाद, नमस्ते।"]);
  assert.deepEqual(ev.at(-1), { type: "done", ended: true });
});

test("a finished call is saved once with its transcript; a call nobody spoke on is not", async () => {
  sarvam("नमस्ते", { content: "जी बताइए" });
  const rec = await agent();
  const { callId } = await startCall(rec, "web_1", "widget");
  await drain(takeTurn(callId));
  await drain(takeTurn(callId, clip()));
  await finishCall(callId);
  assert.equal(await finishCall(callId), null);
  const saved = (await get<CallRecord>("calls", callId))!;
  assert.equal(saved.channel, "widget");
  assert.deepEqual(saved.transcript.map((t) => t.role), ["agent", "user", "agent"]);
  const quiet = await startCall(rec, null, "test");
  await drain(takeTurn(quiet.callId));
  assert.equal(await finishCall(quiet.callId), null);
});

test("the instructions on a Sarvam call promise nothing the call cannot do", async () => {
  const c = (await agent()).config;
  const p = callPrompt({ ...c, handOff: { enabled: true, phone: "+919876543210", conditions: [] }, knowledge: [{ id: "k", name: "Prices", type: "text" }] }, { caller_name: "Ravi", last_call_summary: "" });
  assert.ok(!p.includes("{{"), "every placeholder is filled in");
  assert.match(p, /Ravi/);
  assert.match(p, /You cannot transfer calls/);
  assert.ok(!/knowledge base|language detection tool/.test(p));
});

test("replies are spoken in the language they are written in", () => {
  assert.equal(spokenLanguage("जी हाँ, appointment है", ["en", "hi"]), "hi");
  assert.equal(spokenLanguage("नमस्कार", ["mr", "en"]), "mr");
  assert.equal(spokenLanguage("வணக்கம்", ["hi", "ta"]), "ta");
  assert.equal(spokenLanguage("Hello there", ["hi", "en"]), "en");
  assert.equal(spokenLanguage("Namaste", ["hi"]), "hi");
});

test("marks that are not words are not read aloud", () => {
  assert.equal(sayable("**Cleaning** is [warmly] ₹800\n- ok"), "Cleaning is ₹800 ok");
});

test("the agent speaks of itself in the gender of its voice, and never pretends to check", async () => {
  const male = (await agent()).config;
  const vars = { caller_name: "", last_call_summary: "" };
  assert.match(callPrompt(male, vars), /masculine/);
  assert.match(callPrompt({ ...male, voice: { ...male.voice, sarvam: "aparna_hi_customer" } }, vars), /feminine/);
  assert.match(callPrompt(male, vars), /never say you are checking/);
});

test("Hindi 'I' forms follow the voice, and nobody else's do", () => {
  const f = (t: string) => asVoice(t, "female");
  assert.equal(f("मैं मदद कर सकता हूँ।"), "मैं मदद कर सकती हूँ।");
  assert.equal(f("मैं लिख लेता हूं, फिर बताऊँगा।"), "मैं लिख लेती हूं, फिर बताऊँगी।");
  assert.equal(f("मैं देख रहा हूँ"), "मैं देख रही हूँ");
  assert.equal(f("मैं owner से connect नहीं कर सकता।"), "मैं owner से connect नहीं कर सकती।");
  assert.equal(f("Main madad kar sakta hoon, main bataunga."), "Main madad kar sakti hoon, main bataungi.");
  assert.equal(asVoice("मैं मदद कर सकती हूँ, बताऊँगी।", "male"), "मैं मदद कर सकता हूँ, बताऊँगा।");
  for (const t of ["दुकानदार आपको बता सकता है।", "पैकेट कितने का आता है?", "क्या वह नहीं आ सकता?", "The data hoop is fine."]) assert.equal(f(t), t);
});

test("a masculine welcome line is spoken and remembered in the voice's gender", async () => {
  const { spoken, chats } = sarvam("नमस्ते", { content: "मैं बता सकता हूँ।" });
  const rec = await agent({ welcomeMessage: "नमस्ते, मैं AI assistant हूँ। मैं मदद कर सकता हूँ।", voiceStyle: { ...draft.voiceStyle, gender: "female" } });
  const { callId } = await startCall(rec, null, "test");
  await drain(takeTurn(callId));
  const ev = await drain(takeTurn(callId, clip()));
  assert.match(spoken[0].text, /कर सकती हूँ/);
  assert.match(chats[0].messages[1].content!, /कर सकती हूँ/);
  assert.deepEqual(texts(ev, "reply"), ["मैं बता सकती हूँ।"]);
});

test("the last word on asking for a person is that this call cannot be passed on", async () => {
  const p = callPrompt((await agent()).config, { caller_name: "", last_call_summary: "" });
  const last = p.slice(p.lastIndexOf("# "));
  assert.match(last, /Never say you will try/);
  assert.match(p, /do not know the caller's gender/);
});
