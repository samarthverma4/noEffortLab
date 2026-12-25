import { nanoid } from "nanoid";
import { runTool } from "./calltools.js";
import { systemPrompt, webhookTools, welcome } from "./compile.js";
import { saveCall } from "./ingest.js";
import { sessionVars } from "./memory.js";
import { bulbul, canSpeak, pickBulbul, saaras, SARVAM_VOICES, sarvamTalk, type TalkMessage, type TalkTool } from "./sarvam.js";
import type { AgentConfig } from "./schema.js";
import { get, list, put, remove, type AgentRecord, type CallRecord, type TranscriptTurn } from "./store.js";

// A browser call on Sarvam, one turn at a time: Saaras hears the caller, 105B decides what to say
// or do, Bulbul speaks. State lives in the store, not in memory, because on Vercel two turns of
// one call can land on different server instances.

export type LiveCall = {
  id: string; // unguessable: it is what lets a public visitor continue this call and no other
  workspace: string;
  agentId: string;
  visitor: string | null;
  channel: "web" | "widget" | "test" | "phone";
  vars: Record<string, string>;
  messages: TalkMessage[];
  transcript: TranscriptTurn[];
  language: string;
  startedAt: string;
  updatedAt: string;
};

export type LiveEvent =
  | { type: "heard"; text: string }
  | { type: "tool"; id: string; name: string; status: "running" | "done" | "error" }
  | { type: "reply"; text: string }
  | { type: "audio"; data: string } // base64, 16-bit mono PCM at PCM_RATE
  | { type: "done"; ended: boolean }
  | { type: "error"; message: string };

export const PCM_RATE = 24_000;
const MAX_MINUTES = 15; // public links spend the owner's credits
const IDLE_MS = 2 * 60_000;

export async function startCall(rec: AgentRecord, visitor: string | null, channel: LiveCall["channel"]) {
  const now = new Date().toISOString();
  const call: LiveCall = {
    id: `sv_${nanoid(24)}`,
    workspace: rec.workspace,
    agentId: rec.id,
    visitor,
    channel,
    vars: await sessionVars(rec, visitor, channel),
    messages: [],
    transcript: [],
    language: rec.config.languages.find(canSpeak) ?? "en",
    startedAt: now,
    updatedAt: now,
  };
  await put("livecalls", call);
  return { callId: call.id };
}

// The shared agent instructions, minus what a Sarvam browser call cannot do: move the call to a
// phone, look inside documents (they are stored with ElevenLabs) or meet a voicemail.
export function callPrompt(c: AgentConfig, vars: Record<string, string>) {
  const prompt = systemPrompt({ ...c, languages: c.languages.filter(canSpeak), handOff: { ...c.handOff, phone: "" }, knowledge: [], callScreening: false }, { languageTool: false });
  const filled: Record<string, string> = {
    ...vars,
    system__time: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full", timeStyle: "short" }),
    system__timezone: "Asia/Kolkata",
  };
  return (
    prompt.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => filled[k] || "(empty)") +
    `\n\n# Speaking\nYour reply is read aloud exactly as you write it. Write only the words to say: no lists, symbols, emoji or stage directions. Write each Indian language in its own script. ` +
    `Your voice is ${voiceGender(c)}: in languages where verbs show it, speak of yourself in the ${voiceGender(c) === "male" ? "masculine (कर सकता हूँ)" : "feminine (कर सकती हूँ)"}.\n` +
    `You have no way to look things up during the call except your tools. Unless you are using one, never say you are checking or will check something now: say you do not have that detail and the team will confirm on a call back. ` +
    `Do not ask which language the caller prefers; answer in the one they use. ` +
    `You do not know the caller's gender: in Hindi use neutral requests such as "बता दीजिए", not "बताएँगी" or "बताएँगे".\n\n` +
    // Last, because the owner's own goals and steps often say "transfer the call".
    `# When the caller asks for the owner or another person\nThis call cannot be passed to anyone, whatever the goals and steps above say. Say at once that you cannot connect them on this call, then ask for their name and number so the team can call back. ` +
    `If they insist, say the same again kindly. Never say you will try, arrange it now, or let them talk to that person during this call.`
  );
}

const speakerFor = (c: AgentConfig) => c.voice.sarvam ?? pickBulbul("", c.languages).sarvam;
const voiceGender = (c: AgentConfig) => SARVAM_VOICES.find((v) => v.id === speakerFor(c))?.gender;

// The agent's "I" in Hindi, in the gender of its voice. Designs tend to come with a masculine welcome
// line, and the model then copies its own first words for the whole call, whatever it is told.
// Only first-person forms change: "-ता हूँ", "-ऊँगा", and "मैं ... नहीं कर सकता".
export function asVoice(text: string, gender = "female") {
  const [from, to] = gender === "male" ? ["ी", "ा"] : ["ा", "ी"];
  const [a, b] = gender === "male" ? ["i", "a"] : ["a", "i"];
  return text
    .replace(new RegExp(`(त|रह)${from}(?=\\s+(हूँ|हूं))`, "g"), `$1${to}`)
    .replace(new RegExp(`([ूऊ][ँं]ग)${from}(?![\\u0900-\\u0963])`, "g"), `$1${to}`)
    .replace(new RegExp(`(मैं[^।?!.]*नहीं[^।?!.]*(?:सकत|पात))${from}(?=\\s*(?:[।?!.,]|$))`, "g"), `$1${to}`)
    .replace(new RegExp(`\\b(\\w+t|rah)${a}(?= (hoon|hun|hu)\\b)`, "gi"), `$1${b}`)
    .replace(new RegExp(`\\b(\\w*(?:u|oo)ng)${a}\\b`, "gi"), `$1${b}`);
}

const END_CALL: TalkTool = { type: "function", function: { name: "end_call", description: "Hang up, once the caller's need is met and they say goodbye.", parameters: { type: "object", properties: {} } } };

// The same tools ElevenLabs gets, in the shape the chat model takes.
function talkTools(rec: AgentRecord): TalkTool[] {
  const tools = webhookTools(rec.config, { appUrl: "", agentKey: rec.id, toolSecret: "" }) as unknown as {
    name: string;
    description: string;
    apiSchema: { requestBodySchema: { required: string[]; properties: Record<string, unknown> } };
  }[];
  return [
    ...tools.map(({ name, description, apiSchema: { requestBodySchema: s } }) => {
      const { ne_conversation: _filledByElevenLabs, ...properties } = s.properties;
      return { type: "function" as const, function: { name, description, parameters: { type: "object", required: s.required, properties } } };
    }),
    END_CALL,
  ];
}

const SCRIPTS: [RegExp, string[]][] = [
  [/[\u0900-\u097F]/g, ["hi", "mr"]],
  [/[\u0980-\u09FF]/g, ["bn"]],
  [/[\u0A00-\u0A7F]/g, ["pa"]],
  [/[\u0A80-\u0AFF]/g, ["gu"]],
  [/[\u0B80-\u0BFF]/g, ["ta"]],
  [/[\u0C00-\u0C7F]/g, ["te"]],
  [/[\u0C80-\u0CFF]/g, ["kn"]],
  [/[\u0D00-\u0D7F]/g, ["ml"]],
];

// Any Indian script wins over Latin letters: Hindi replies are full of English words.
export function spokenLanguage(text: string, languages: string[]): string {
  const [n, codes] = SCRIPTS.map(([re, c]) => [text.match(re)?.length ?? 0, c] as const).reduce((a, b) => (b[0] > a[0] ? b : a));
  if (n) return languages.find((l) => codes.includes(l)) ?? codes[0];
  return languages.includes("en") ? "en" : languages.find(canSpeak) ?? "en";
}

export const sayable = (text: string) =>
  text
    .replace(/\[[a-z][a-z \-]{1,30}\]/gi, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/[*_#`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

async function* speak(text: string, c: AgentConfig): AsyncGenerator<LiveEvent> {
  const res = await bulbul(speakerFor(c), text.slice(0, 2000), spokenLanguage(text, c.languages), c.voice.speed, PCM_RATE);
  let odd = Buffer.alloc(0);
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    const all = Buffer.concat([odd, chunk]);
    const whole = all.length - (all.length % 2);
    odd = all.subarray(whole);
    if (whole) yield { type: "audio", data: all.subarray(0, whole).toString("base64") };
  }
}

// No audio on a new call means the agent speaks first.
export async function* takeTurn(callId: string, audio?: Blob): AsyncGenerator<LiveEvent> {
  const call = await get<LiveCall>("livecalls", callId);
  const rec = call && (await get<AgentRecord>("agents", call.agentId));
  if (!call || !rec) return yield { type: "error", message: "This call has ended. Start a new one." };
  const elapsed = () => Math.round((Date.now() - Date.parse(call.startedAt)) / 1000);
  const save = () => put("livecalls", { ...call, updatedAt: new Date().toISOString() });
  const say = async (text: string) => {
    call.transcript.push({ role: "agent", message: text, t: elapsed() });
    await save(); // before speaking, so cutting in never loses the turn
  };

  if (!audio) {
    if (call.transcript.length) return yield { type: "done", ended: false };
    const text = asVoice(sayable(welcome(rec.config)), voiceGender(rec.config));
    call.messages.push({ role: "assistant", content: text });
    await say(text);
    yield { type: "reply", text };
    yield* speak(text, rec.config);
    return yield { type: "done", ended: false };
  }

  if (elapsed() > MAX_MINUTES * 60) {
    yield { type: "error", message: `Calls end after ${MAX_MINUTES} minutes. Start a new call to carry on.` };
    return yield { type: "done", ended: true };
  }

  const { languages, hinglish } = rec.config;
  const heard = await saaras(audio, languages.length === 1 && !hinglish ? languages[0] : undefined);
  const said = heard.text.trim();
  yield { type: "heard", text: said };
  if (!said) return yield { type: "done", ended: false };
  if (heard.language) call.language = heard.language;
  call.messages.push({ role: "user", content: said });
  call.transcript.push({ role: "user", message: said, t: elapsed() });
  await save();

  const system: TalkMessage = { role: "system", content: callPrompt(rec.config, call.vars) };
  const tools = talkTools(rec);
  let ended = false;
  let text = "";
  for (let round = 0; round < 4 && !text; round++) {
    // After hanging up, or too many actions in a row, the only thing left to do is talk.
    const m = await sarvamTalk([system, ...call.messages], ended || round === 3 ? undefined : tools);
    const uses = m.tool_calls ?? [];
    if (!uses.length) {
      text = asVoice(sayable(m.content ?? ""), voiceGender(rec.config));
      call.messages.push({ role: "assistant", content: text });
      break;
    }
    ended ||= uses.some((u) => u.function.name === "end_call");
    // Words sent along with an action are a guess at its result, so they are dropped, except a goodbye.
    if (ended) text = asVoice(sayable(m.content ?? ""), voiceGender(rec.config));
    call.messages.push({ role: "assistant", content: text || null, tool_calls: uses });
    for (const u of uses) {
      const { name } = u.function;
      yield { type: "tool", id: u.id, name, status: "running" };
      let result: Record<string, unknown>;
      try {
        result = name === "end_call" ? { ok: true } : await runTool(rec, name, JSON.parse(u.function.arguments || "{}"));
      } catch (e) {
        console.warn(`Call action ${name} failed:`, e instanceof Error ? e.message : e);
        result = { error: "That did not work. Offer a callback." };
      }
      call.messages.push({ role: "tool", tool_call_id: u.id, content: JSON.stringify(result) });
      if (name !== "end_call") call.transcript.push({ role: "agent", message: "", t: elapsed(), tool: name });
      yield { type: "tool", id: u.id, name, status: result.error ? "error" : "done" };
    }
  }
  if (!text && !ended) throw new Error("The assistant had no answer. Say that again.");
  if (text) {
    await say(text);
    yield { type: "reply", text };
    yield* speak(text, rec.config);
  }
  yield { type: "done", ended };
}

// Moves a call to the Calls page. Returns null when there is nothing to keep.
export async function finishCall(callId: string): Promise<CallRecord | null> {
  const call = await get<LiveCall>("livecalls", callId);
  const rec = call && (await get<AgentRecord>("agents", call.agentId));
  if (!call) return null;
  let saved: CallRecord | null = null;
  if (rec && call.transcript.some((t) => t.role === "user"))
    saved = await saveCall(
      {
        id: call.id,
        workspace: call.workspace,
        agentId: call.agentId,
        channel: call.channel,
        callerKey: call.visitor ?? undefined,
        startedAt: call.startedAt,
        durationSecs: Math.round((Date.parse(call.updatedAt) - Date.parse(call.startedAt)) / 1000),
        status: "done",
        transcript: call.transcript,
        outcome: "unresolved",
        evaluation: [],
        data: {},
        language: call.language,
        nativeSummary: "",
      },
      rec,
    );
  await remove("livecalls", callId);
  return saved;
}

// Calls whose browser vanished without hanging up.
export async function finishIdleCalls(rec: AgentRecord): Promise<number> {
  const idle = await list<LiveCall>("livecalls", rec.workspace, (c) => c.agentId === rec.id && Date.now() - Date.parse(c.updatedAt) > IDLE_MS);
  return (await Promise.all(idle.map((c) => finishCall(c.id)))).filter(Boolean).length;
}
