import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, systemPrompt, ttsModel, welcome } from "../src/lib/compile.js";
import { draftToConfig, type LlmDraft } from "../src/lib/builder.js";
import { nextAllowedTime } from "../src/routes/agents.js";
import { phoneConnectError } from "../src/routes/misc.js";
import { errText } from "../src/lib/eleven.js";
import { similarity } from "../src/routes/voices.js";

const ctx = { appUrl: "https://vf.example", agentKey: "ag_test", toolSecret: "s3cret" };

const draft: LlmDraft = {
  name: "Clinic Receptionist",
  businessName: "Meera Dental Clinic",
  useCase: "appointments",
  pack: "healthcare",
  tone: "friendly",
  persona: "You are Asha.",
  goals: ["Book appointments"],
  welcomeMessage: "Namaste, Meera Dental Clinic. How can I help?",
  welcomeTranslations: [{ language: "hi", message: "नमस्ते" }],
  flow: [
    { id: "greet", title: "Greet", instruction: "Say hello", next: [] },
    { id: "book", title: "Book", instruction: "Book it", next: [] },
  ],
  guardrails: ["Never promise a specific dentist"],
  handOffConditions: ["Patient is in pain"],
  languages: ["en", "hi"],
  hinglish: true,
  voiceStyle: { gender: "female", age: "young", accent: "indian", description: "warm" },
  expressive: true,
  tools: ["calcom_booking", "transfer_to_human"],
  successCriteria: [{ id: "booked", name: "Booked", goal: "Appointment booked" }],
  dataFields: [{ id: "preferred_date", description: "Date wanted", type: "string" }],
  unspecified: [],
};
const voice = { id: "v1", name: "Asha" };

test("draft becomes a valid config with pack rules and linear flow", () => {
  const c = draftToConfig(draft, voice);
  assert.equal(c.pack, "healthcare");
  assert.ok(c.guardrails.some((g) => g.source === "pack"), "industry rules are added");
  assert.ok(c.guardrails.some((g) => g.rule === "Never promise a specific dentist"));
  assert.deepEqual(c.flow[0].next, ["book"], "missing next links are filled in order");
  assert.equal(c.voice.model, "eleven_v4_turbo", "expressive drafts get a v4 model");
  assert.equal(c.welcomeTranslations.hi, "नमस्ते");
});

test("compiled agent always discloses it is an AI", () => {
  const c = draftToConfig(draft, voice);
  const p = compile(c, ctx);
  assert.match(p.conversationConfig.agent!.firstMessage!, /AI assistant/);
  c.welcomeMessage = "Hi, I'm the clinic's AI assistant.";
  assert.equal(compile(c, ctx).conversationConfig.agent!.firstMessage, c.welcomeMessage, "no duplicate disclosure");
});

const toolNames = (p: ReturnType<typeof compile>) => (p.conversationConfig.agent!.prompt!.tools as unknown as { name: string }[]).map((t) => t.name);

test("an AI welcome in an Indian script is not given a second, English disclosure", () => {
  for (const line of ["मैं एक एआई सहायक हूँ।", "मी एक एआय सहाय्यक आहे.", "আমি একজন এআই সহকারী।", "ਮੈਂ ਇੱਕ ਏ.ਆਈ. ਸਹਾਇਕ ਹਾਂ।", "நான் ஒரு AI உதவியாளர்."])
    assert.equal(welcome({ ...draftToConfig(draft, voice), welcomeMessage: line }), line);
});

test("multilingual agents get language detection and presets", () => {
  const p = compile(draftToConfig(draft, voice), ctx);
  assert.ok(toolNames(p).includes("language_detection"));
  assert.ok(toolNames(p).includes("end_call"));
  assert.equal(p.conversationConfig.languagePresets!.hi.overrides.agent!.firstMessage, "नमस्ते");
  assert.equal(p.conversationConfig.agent!.hinglishMode, true);
});

test("transfer tool needs a phone number", () => {
  const c = draftToConfig(draft, voice);
  assert.ok(!toolNames(compile(c, ctx)).includes("transfer_to_number"));
  c.handOff.phone = "+919876543210";
  assert.ok(toolNames(compile(c, ctx)).includes("transfer_to_number"));
});

test("webhook tools carry the shared secret and agent key", () => {
  const p = compile(draftToConfig(draft, voice), ctx);
  const tools = p.conversationConfig.agent!.prompt!.tools as unknown as { name: string; apiSchema: { url: string; requestHeaders: Record<string, string> } }[];
  const book = tools.find((t) => t.name === "book_appointment")!;
  assert.equal(book.apiSchema.url, "https://vf.example/api/tools/calcom/book?agent=ag_test");
  assert.equal(book.apiSchema.requestHeaders["x-noeffort-secret"], "s3cret");
});

test("pack checks and success criteria become evaluation criteria", () => {
  const p = compile(draftToConfig(draft, voice), ctx);
  const ids = p.platformSettings.evaluation!.criteria!.map((c) => c.id);
  assert.ok(ids.includes("ai_disclosed"));
  assert.ok(ids.includes("no_medical_advice"));
  assert.ok(ids.includes("booked"));
  assert.ok(p.platformSettings.dataCollection!.preferred_date);
});

test("system prompt includes guardrails and disabled rules are dropped", () => {
  const c = draftToConfig(draft, voice);
  c.guardrails[0].enabled = false;
  const prompt = systemPrompt(c);
  assert.ok(!prompt.includes(c.guardrails[0].rule));
  assert.ok(prompt.includes("Never promise a specific dentist"));
  assert.match(prompt, /# Guardrails/);
});

test("an agent without documents is told never to state facts it was not given", () => {
  const prompt = systemPrompt({ ...draftToConfig({ ...draft, pack: "general" }, voice), knowledge: [] });
  assert.match(prompt, /Never state a price, stock level, brand/);
  assert.match(prompt, /the team will confirm/);
  assert.ok(!prompt.includes("knowledge base"), "does not point at documents it does not have");
});

test("an agent with documents answers from them, whatever the business", () => {
  const c = { ...draftToConfig({ ...draft, pack: "general" }, voice), knowledge: [{ id: "k1", name: "Prices", type: "text" as const }] };
  const prompt = systemPrompt(c);
  assert.match(prompt, /knowledge base/);
  assert.match(prompt, /Never state a price, stock level, brand/);
  assert.ok(!prompt.includes("the clinic will confirm"));
});

test("an agent that cannot transfer is told so, with hand-off on or off", () => {
  const c = draftToConfig(draft, voice);
  for (const handOff of [
    { enabled: false, phone: "", conditions: [] },
    { enabled: false, phone: "+919876543210", conditions: [] },
    { enabled: true, phone: "", conditions: ["Patient is in pain"] },
  ]) {
    const prompt = systemPrompt({ ...c, tools: [], handOff });
    assert.match(prompt, /You cannot transfer calls/);
    assert.match(prompt, /name and number/);
  }
  const live = systemPrompt({ ...c, handOff: { enabled: true, phone: "+919876543210", conditions: ["Patient is in pain"] } });
  assert.ok(!live.includes("You cannot transfer calls"));
});

test("outbound calls respect the pack's IST calling window", () => {
  // 03:00 IST = 21:30 UTC previous day
  const night = new Date("2026-10-30T21:30:00Z");
  const r = nextAllowedTime("finance", night);
  assert.equal(r.deferred, true);
  assert.equal(r.at.toISOString(), "2026-10-31T03:30:00.000Z", "deferred to 09:00 IST");
  const noon = new Date("2026-10-31T06:30:00Z"); // 12:00 IST
  assert.equal(nextAllowedTime("finance", noon).deferred, false);
  const late = new Date("2026-10-31T14:00:00Z"); // 19:30 IST, after finance's 19:00 end
  assert.equal(nextAllowedTime("finance", late).at.toISOString(), "2026-11-01T03:30:00.000Z");
});

test("consent check matches the spoken sentence, not a different one", () => {
  const s = "I, Meera Rao, agree that my voice can be used to create an AI voice for this business. My code words are mango and river.";
  assert.ok(similarity(s, "I Meera Rao agree that my voice can be used to create an AI voice for this business my code words are mango and river") > 0.9);
  assert.ok(similarity(s, "Hello, this is a sample of my voice reading a story about the sea.") < 0.5);
});

test("payload has no null or undefined fields", () => {
  const json = JSON.stringify(compile(draftToConfig(draft, voice), ctx), (_k, v) => (v === undefined ? "__UNDEF__" : v));
  assert.ok(!json.includes("__UNDEF__") && !json.includes(":null"));
});

test("English-first agents get a model ElevenLabs accepts", () => {
  const c = draftToConfig({ ...draft, expressive: false }, voice);
  assert.equal(c.voice.model, "eleven_flash_v2_5");
  assert.equal(ttsModel(c), "eleven_v4_turbo", "multilingual English-first agent");
  c.languages = ["en"];
  assert.equal(ttsModel(c), "eleven_flash_v2", "English-only agent");
  c.languages = ["hi", "en"];
  assert.equal(ttsModel(c), "eleven_flash_v2_5", "Hindi-first agent keeps Flash v2.5");
});

test("upstream errors reach the owner as a sentence, never raw JSON", () => {
  // The shape ElevenLabs returns when a Twilio number is not on the account.
  const flat = { body: { type: "not_found", code: "phone_number_not_found", message: "Phone number +918273285234 not found in your Twilio account as either an incoming number or verified caller ID", status: "phone_not_found", request_id: "5ff270b6" } };
  assert.match(errText(flat), /^Phone number \+918273285234 not found/);
  assert.ok(!errText(flat).includes("request_id"), "no request id in the owner's face");
  assert.ok(!errText(flat).includes("{"), "no JSON in the owner's face");
  // The other shapes the API uses.
  assert.equal(errText({ body: { detail: "plain string detail" } }), "plain string detail");
  assert.equal(errText({ body: { detail: { status: "invalid", message: "Agent name is too long" } } }), "Agent name is too long");
  assert.equal(errText({ body: { detail: [{ loc: ["body", "name"], msg: "field required" }] } }), "field required");
  assert.equal(errText(new Error("socket hang up")), "socket hang up");
});

test("connecting a phone number explains what to do next", () => {
  const notFound = "Phone number +918273285234 not found in your Twilio account as either an incoming number or verified caller ID";
  // +91 on Twilio is the common mistake: Exotel is the Indian path, and the app has a tab for it.
  const indian = phoneConnectError("twilio", "+918273285234", notFound);
  assert.match(indian, /Exotel/);
  assert.ok(!indian.includes("verified caller ID"), "replaced, not appended to, the raw message");
  // A US number on Twilio is a genuine typo/credentials problem, so no Exotel advice.
  const us = phoneConnectError("twilio", "+14155550123", notFound);
  assert.ok(!us.includes("Exotel"));
  assert.match(us, /country code/);
  assert.match(phoneConnectError("twilio", "+14155550123", "Unauthorized: invalid token"), /credentials/i);
  assert.match(phoneConnectError("exotel", "+918047000000", "phone number already in use"), /already connected/);
  // Anything unrecognised still reaches the owner rather than being swallowed.
  assert.equal(phoneConnectError("twilio", "+14155550123", "Service temporarily unavailable"), "Service temporarily unavailable");
});
