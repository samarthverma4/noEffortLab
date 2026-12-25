import { Router } from "express";
import multer from "multer";
import { nanoid } from "nanoid";
import { adoptVoice, eleven, searchVoices, ttsPreview } from "../lib/eleven.js";
import { bulbul, isSarvamVoice, sarvamVoices, transcribe } from "../lib/sarvam.js";
import { list, put, type ConsentRecord } from "../lib/store.js";
import { bad, h, workspace } from "../lib/server.js";

export const voices = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 6 } });

// Browse voices: ?source=sarvam for Bulbul, ?library=1 for the public voice library, plus gender / useCase / language / accent filters.
voices.get("/", h(async (req, res) => {
  const q = (k: string) => (typeof req.query[k] === "string" && req.query[k] ? (req.query[k] as string) : undefined);
  if (q("source") === "sarvam") return res.json(sarvamVoices({ languages: (q("language") ?? "en").split(","), gender: q("gender") }));
  res.json(await searchVoices({ library: q("library") === "1", search: q("search"), gender: q("gender"), useCase: q("useCase"), language: q("language"), accent: q("accent"), age: q("age") }));
}));

// Streams a spoken preview of the agent's own welcome line in a candidate voice.
voices.post("/preview", h(async (req, res) => {
  const { voiceId, text, model, language, speed } = req.body ?? {};
  if (!voiceId || !text) throw bad("voiceId and text are required");
  const line = String(text).slice(0, 300);
  const stream = isSarvamVoice(voiceId) ? (await bulbul(voiceId, line, String(language), Number(speed) || 1)).body! : await ttsPreview(voiceId, line, model);
  res.setHeader("content-type", "audio/mpeg");
  res.setHeader("cache-control", "no-store");
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  res.end();
}));

// Library voices must be added to the account before an agent can use them.
voices.post("/adopt", h(async (req, res) => {
  if (!req.body?.id || !req.body?.name) throw bad("id and name are required");
  res.json({ voiceId: await adoptVoice(req.body) });
}));

// ---------- Voice cloning with consent ----------

// Voices this workspace cloned; the consent record is the proof of permission, so it is the list.
voices.get("/cloned", h(async (_req, res) => {
  const all = await list<ConsentRecord>("consents", workspace(res));
  res.json(all.sort((x, y) => y.at.localeCompare(x.at)).map(({ voiceId, voiceName, speaker, at }) => ({ voiceId, voiceName, speaker, at })));
}));

const WORDS = ["mango", "river", "lantern", "monsoon", "peacock", "saffron", "harbour", "jasmine", "kite", "tabla", "banyan", "chai"];
function twoWords() {
  const a = Math.floor(Math.random() * WORDS.length);
  const b = (a + 1 + Math.floor(Math.random() * (WORDS.length - 1))) % WORDS.length;
  return [WORDS[a], WORDS[b]];
}

// The client shows the sentence before the speaker's name is typed and re-asks as it changes;
// passing back the same code words keeps them stable while the name updates.
voices.get("/consent-sentence", (req, res) => {
  const speaker = String(req.query.speaker ?? "").trim().slice(0, 60) || "the speaker";
  const given = String(req.query.words ?? "").split(",");
  const [a, b] = given.length === 2 && given.every((w) => WORDS.includes(w)) && given[0] !== given[1] ? given : twoWords();
  res.json({ sentence: `I, ${speaker}, agree that my voice can be used to create an AI voice for this business. My code words are ${a} and ${b}.`, words: [a, b] });
});

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
export function similarity(expected: string, heard: string) {
  const e = norm(expected);
  const got = new Set(norm(heard));
  return e.length ? e.filter((w) => got.has(w)).length / e.length : 0;
}

voices.post(
  "/clone",
  upload.fields([{ name: "samples", maxCount: 5 }, { name: "consent", maxCount: 1 }]),
  h(async (req, res) => {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const { name, speaker, sentence, owns } = req.body ?? {};
    if (owns !== "true") throw bad("Confirm that this is your voice or that the speaker gave permission.");
    if (!name || !speaker || !sentence) throw bad("Voice name, speaker name and the consent sentence are required.");
    const consent = files?.consent?.[0];
    const samples = files?.samples ?? [];
    if (!consent) throw bad("Record the consent sentence first.");
    if (!samples.length) throw bad("Add at least one voice sample (30 seconds or more works best).");

    // The speaker must read the randomised sentence: proves a live, consenting person, not a scraped clip.
    const heard = await transcribe(new File([new Uint8Array(consent.buffer)], "consent.webm", { type: consent.mimetype }), "en");
    const score = similarity(sentence, heard.text);
    if (score < 0.7) throw bad(`The consent recording did not match the sentence (heard: "${heard.text.slice(0, 160)}"). Please read it again clearly.`);

    const r = await eleven().voices.ivc.create({
      name: String(name).slice(0, 60),
      description: `Cloned with recorded consent of ${speaker} via noEffortLabs`,
      removeBackgroundNoise: true,
      files: [...samples, consent].map((f) => new File([new Uint8Array(f.buffer)], f.originalname || "sample.webm", { type: f.mimetype })),
    });
    const rec: ConsentRecord = {
      id: `cs_${nanoid(8)}`,
      workspace: workspace(res),
      voiceId: r.voiceId,
      voiceName: String(name),
      speaker: String(speaker),
      sentence: String(sentence),
      transcript: heard.text,
      similarity: Math.round(score * 100) / 100,
      at: new Date().toISOString(),
    };
    await put("consents", rec);
    res.json({ voiceId: r.voiceId, name: String(name), consent: rec });
  }),
);
