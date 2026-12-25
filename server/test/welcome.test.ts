import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { draftToConfig, type LlmDraft } from "../src/lib/builder.js";
import { env } from "../src/lib/env.js";
import { draftWelcomes, savedWelcomes } from "../src/lib/welcome.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  env.sarvamKey = "";
});

// Stands in for Sarvam's translation: answers "<target>:<input>", or fails.
function translator(fail = false) {
  env.sarvamKey = "test";
  const asked: { input: string; model: string; source_language_code: string; target_language_code: string; speaker_gender: string }[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    asked.push(b);
    return fail ? Response.json({ error: { message: "no" } }, { status: 500 }) : Response.json({ translated_text: `${b.target_language_code}:${b.input}` });
  }) as typeof fetch;
  return asked;
}

const draft = {
  name: "Store", businessName: "Chacha", useCase: "support", pack: "general", tone: "friendly", persona: "You help.", goals: ["Help"],
  welcomeMessage: "Hello, I am the AI assistant.", welcomeTranslations: [{ language: "bn", message: "junk" }, { language: "en", message: "Hi from 105B" }],
  flow: [{ id: "a", title: "A", instruction: "Help", next: [] }], guardrails: [], handOffConditions: [], languages: ["hi", "ta", "fr"], hinglish: false,
  voiceStyle: { gender: "male", age: "young", accent: "indian", description: "warm" }, expressive: false, tools: [], successCriteria: [], dataFields: [], unspecified: [],
} as LlmDraft;
const config = (over: Partial<LlmDraft> = {}) => draftToConfig({ ...draft, ...over }, { id: "", name: "Shubh", sarvam: "shubh_hi_customer" });

test("a Hindi agent greets in Hindi script, with a line for each language it can speak", async () => {
  const asked = translator();
  const d = await draftWelcomes(draft);
  assert.equal(d.welcomeMessage, "hi-IN:Hello, I am the AI assistant.");
  assert.deepEqual(d.welcomeTranslations, [{ language: "ta", message: "ta-IN:Hello, I am the AI assistant." }]);
  assert.deepEqual([asked[0].model, asked[0].source_language_code, asked[0].speaker_gender], ["sarvam-translate:v1", "en-IN", "Male"]);
});

test("a welcome line already in its language is kept", async () => {
  const asked = translator();
  const d = await draftWelcomes({ ...draft, welcomeMessage: "नमस्ते", languages: ["hi", "ta"] });
  assert.equal(d.welcomeMessage, "नमस्ते");
  assert.deepEqual(asked.map((a) => [a.model, a.source_language_code, a.target_language_code]), [["sarvam-translate:v1", "hi-IN", "ta-IN"]]);
});

test("if translation fails the design still arrives, with the lines it came with", async () => {
  translator(true);
  const d = await draftWelcomes({ ...draft, languages: ["hi", "en"] });
  assert.equal(d.welcomeMessage, draft.welcomeMessage);
  assert.deepEqual(d.welcomeTranslations, [{ language: "en", message: draft.welcomeMessage }]);
});

test("the English line is the original, unless that was Hindi in Latin letters", async () => {
  const asked = translator();
  const english = await draftWelcomes({ ...draft, languages: ["hi", "en"] });
  assert.deepEqual(english.welcomeTranslations, [{ language: "en", message: draft.welcomeMessage }]);
  assert.equal(asked.length, 1);
  const romanised = await draftWelcomes({ ...draft, languages: ["hi", "en"], welcomeMessage: "Main aapki madad kar sakta hoon." });
  assert.equal(romanised.welcomeTranslations[0].message, "en-IN:Main aapki madad kar sakta hoon.");
  assert.equal(asked.at(-1)!.source_language_code, "hi-IN");
});

test("a language added in Settings gets its welcome line on save", async () => {
  translator();
  const before = { ...config({ languages: ["hi"], welcomeMessage: "नमस्ते" }), welcomeTranslations: {} };
  const after = await savedWelcomes({ ...before, languages: ["hi", "ta"] }, before);
  assert.deepEqual(after.welcomeTranslations, { ta: "ta-IN:नमस्ते" });
});

test("changing the welcome line updates the others, except one the owner just wrote or left blank", async () => {
  const asked = translator();
  const before = { ...config({ languages: ["hi", "ta", "en", "mr"], welcomeMessage: "नमस्ते" }), welcomeTranslations: { ta: "old", en: "old" } };
  const after = await savedWelcomes({ ...before, welcomeMessage: "नमस्कार जी", welcomeTranslations: { ta: "old", en: "My own words" } }, before);
  assert.deepEqual(after.welcomeTranslations, { ta: "ta-IN:नमस्कार जी", en: "My own words" });
  assert.equal(asked.length, 1);
});

test("starting calls in another language swaps the welcome lines", async () => {
  const asked = translator();
  const before = { ...config({ languages: ["hi", "en"], welcomeMessage: "नमस्ते" }), welcomeTranslations: { en: "Hello" } };
  const after = await savedWelcomes({ ...before, languages: ["en", "hi"] }, before);
  assert.deepEqual([after.welcomeMessage, after.welcomeTranslations, asked.length], ["Hello", { hi: "नमस्ते" }, 0]);
});

test("saving anything else does not translate", async () => {
  const asked = translator();
  const before = config({ languages: ["hi", "ta"] });
  await savedWelcomes({ ...before, name: "New name" }, before);
  assert.equal(asked.length, 0);
});
