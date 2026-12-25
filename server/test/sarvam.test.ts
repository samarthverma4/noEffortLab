import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { draftFromBrief } from "../src/lib/builder.js";
import { env } from "../src/lib/env.js";
import { bulbul, isSarvamVoice, saaras, sarvamVoices } from "../src/lib/sarvam.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  env.sarvamKey = "";
  delete process.env.BUILDER_LLM;
});

function stub(reply: Response) {
  env.sarvamKey = "test";
  const seen: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => (seen.push({ url, init }), reply)) as typeof fetch;
  return seen;
}

test("Bulbul voices match the agent's languages and gender", () => {
  const vs = sarvamVoices({ languages: ["mr"], gender: "male" });
  assert.deepEqual(vs.map((v) => v.id), ["nilesh_mr_conversation"]);
  assert.ok(sarvamVoices({ languages: ["en"] }).some((v) => v.language === "enhi"));
  assert.equal(sarvamVoices({ languages: ["ur"] }).length, 0);
  assert.ok(isSarvamVoice("aparna_hi_customer") && !isSarvamVoice("21m00Tcm4TlvDq8ikWAM"));
});

test("Bulbul gets the speaker, language and pace", async () => {
  const seen = stub(new Response("mp3"));
  await bulbul("aparna_hi_customer", "नमस्ते", "hi", 0.9);
  assert.equal(seen[0].url, "https://api.sarvam.ai/text-to-speech/stream");
  const b = JSON.parse(String(seen[0].init.body));
  assert.deepEqual([b.speaker, b.language_code, b.pace, b.model], ["aparna_hi_customer", "hi-IN", 0.9, "bulbul:v4-flash"]);
});

test("Saaras gets a bare audio type and returns our language code", async () => {
  const seen = stub(Response.json({ transcript: "नमस्ते", language_code: "hi-IN" }));
  const r = await saaras(new Blob(["x"], { type: "audio/webm;codecs=opus" }));
  const f = seen[0].init.body as FormData;
  assert.equal((f.get("file") as File).type, "audio/webm");
  assert.equal(f.get("language_code"), "unknown");
  assert.deepEqual(r, { text: "नमस्ते", language: "hi" });
});

test("Sarvam errors are readable", async () => {
  stub(Response.json({ error: { message: "Invalid API key" } }, { status: 403 }));
  await assert.rejects(bulbul("aparna_hi_customer", "hi", "hi"), /Sarvam: Invalid API key/);
});

const draft = {
  name: "Asha", businessName: "", useCase: "appointments", pack: "healthcare", tone: "friendly", persona: "You are Asha.", goals: ["Book visits"], welcomeMessage: "Namaste",
  welcomeTranslations: [], flow: [], guardrails: [], handOffConditions: [], languages: ["hi"], hinglish: true, voiceStyle: { gender: "female", age: "young", accent: "indian", description: "warm" },
  expressive: false, tools: [], successCriteria: [], dataFields: [], unspecified: [],
};
const answer = (content: string, finish_reason = "stop") => Response.json({ choices: [{ message: { content }, finish_reason }] });

test("Sarvam 105B designs an agent from a brief", async () => {
  process.env.BUILDER_LLM = "sarvam";
  const seen = stub(answer(JSON.stringify(draft)));
  assert.deepEqual(await draftFromBrief("A clinic in Pune"), draft);
  assert.equal(seen[0].url, "https://api.sarvam.ai/v2/chat/completions");
  const b = JSON.parse(String(seen[0].init.body));
  assert.equal(b.model, "sarvam-105b");
  assert.equal(b.reasoning_effort, null);
  assert.equal(b.response_format.json_schema.schema.additionalProperties, false);
});

test("A cut-off or off-schema answer from Sarvam is an error", async () => {
  process.env.BUILDER_LLM = "sarvam";
  stub(answer('{"name":', "length"));
  await assert.rejects(draftFromBrief("A clinic in Pune"), /ran out of room/);
  stub(answer('{"name":"Asha"}'));
  await assert.rejects(draftFromBrief("A clinic in Pune"));
});
