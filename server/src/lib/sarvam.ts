import { recommendVoice, transcribe as scribe, type VoiceOption } from "./eleven.js";
import { env, usesSarvam } from "./env.js";

// Sarvam APIs over plain HTTPS: Bulbul (text to speech), Saaras (speech to text), the 105B chat model and translation.

const API = "https://api.sarvam.ai";

// Our language codes that Bulbul speaks, as Sarvam codes. Saaras also understands Urdu.
const TTS_LANGUAGES: Record<string, string> = { en: "en-IN", hi: "hi-IN", ta: "ta-IN", te: "te-IN", bn: "bn-IN", mr: "mr-IN", gu: "gu-IN", kn: "kn-IN", ml: "ml-IN", pa: "pa-IN" };
const STT_LANGUAGES: Record<string, string> = { ...TTS_LANGUAGES, ur: "ur-IN" };

// Sarvam has no endpoint that lists voices, so this is a picked set of bulbul:v4-flash speakers
// that suit phone calls. The middle part of an id is its language; "enhi" is mixed Hindi and English.
const SPEAKERS = {
  female: [
    "aparna_hi_customer", "aarti_hi_customer", "ritu_hi_customer_warm", "ritu_hi_medical", "shreya_hi_conversational", "simran_hi_recovery",
    "simran_enhi_customer", "ishita_enhi_customer", "shalini_enhi_customer",
    "simran_en_customer", "ishita_en_customer", "simran_en_sales", "aparna_en_companion", "sanchita_en_insurance",
    "roopa_bn_conversational", "ishita_mr_conversational", "pooja_gu_customer", "chaitra_kn_conversation", "kavitha_te_conversation", "pooja_te_conversation",
  ],
  male: [
    "shubh_hi_customer", "ratan_hi_customer_expressive", "rahul_hi_conversational", "kabir_hi_conversational",
    "sunny_enhi_customer", "shubh_enhi_companion",
    "dev_en_conversational", "rohan_en_recovery", "shubh_en_recovery",
    "arnab_bn_conversation", "nilesh_mr_conversation", "bhavik_gu_conversation", "chetan_kn_conversation", "anand_pa_customer", "vijay_ta_narration", "gokul_ta_narration",
  ],
};

export const SARVAM_VOICES: VoiceOption[] = Object.entries(SPEAKERS).flatMap(([gender, ids]) =>
  ids.map((id) => {
    const [name, language, ...style] = id.split("_");
    return {
      id,
      name: name[0].toUpperCase() + name.slice(1),
      gender,
      age: "",
      accent: "",
      useCase: "",
      description: style.join(" ").replace("recovery", "reminders").replace("conversational", "conversation"),
      language,
      previewUrl: "",
      source: "sarvam" as const,
    };
  }),
);

export const isSarvamVoice = (id: string) => SARVAM_VOICES.some((v) => v.id === id);

export function sarvamVoices(q: { languages: string[]; gender?: string }) {
  const fits = (l: string) => (l === "enhi" ? q.languages.includes("en") || q.languages.includes("hi") : q.languages.includes(l));
  const own = SARVAM_VOICES.filter((v) => fits(v.language));
  // Malayalam has no voice made for it, but the others can read it.
  return (own.length || !q.languages.some(canSpeak) ? own : SARVAM_VOICES).filter((v) => !q.gender || v.gender === q.gender);
}

export const canSpeak = (language: string) => language in TTS_LANGUAGES;

// Every speaker can read every language Bulbul knows, so an agent keeps one voice when the caller
// switches. One made for the agent's main language sounds most natural.
export function pickBulbul(gender: string, languages: string[]) {
  const main = languages.find(canSpeak) ?? "en";
  const pool = SARVAM_VOICES.filter((v) => v.gender === gender);
  const from = pool.length ? pool : SARVAM_VOICES;
  const v = from.find((v) => v.language === main) ?? from[0];
  return { id: "", name: v.name, sarvam: v.id };
}

export const pickVoice = async (style: Parameters<typeof recommendVoice>[0], languages: string[]): Promise<{ id: string; name: string; sarvam?: string }> =>
  usesSarvam() ? pickBulbul(style.gender, languages) : recommendVoice(style, languages[0] ?? "en");

async function call(path: string, body: FormData | object, timeout = 20_000): Promise<Response> {
  if (!env.sarvamKey) throw new Error("SARVAM_API_KEY is not set on the server.");
  const form = body instanceof FormData;
  const r = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "api-subscription-key": env.sarvamKey, ...(form ? {} : { "content-type": "application/json" }) },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (r.ok) return r;
  const j = (await r.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new Error(`Sarvam: ${j?.error?.message || `request failed (${r.status})`}`);
}

export const SARVAM_CHAT = "sarvam-105b";
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

// One reply from Sarvam 105B, as JSON matching `schema` when one is given. Thinking is off: its
// tokens count towards max_tokens, and the starter plan allows 4,096 per reply.
export async function sarvamChat(messages: ChatMessage[], schema?: object): Promise<string> {
  const r = await call(
    "/v2/chat/completions",
    {
      model: SARVAM_CHAT,
      messages,
      reasoning_effort: null,
      max_tokens: 4096,
      ...(schema && { response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema } } }),
    },
    120_000,
  );
  const { choices } = (await r.json()) as { choices?: { message?: { content?: string | null }; finish_reason?: string }[] };
  const text = choices?.[0]?.message?.content?.trim();
  if (choices?.[0]?.finish_reason === "length") throw new Error("Sarvam ran out of room for this answer. Try a shorter description.");
  if (!text) throw new Error("Sarvam returned an empty answer. Try again.");
  return text;
}

export type TalkMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolUse[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ToolUse = { id: string; type: "function"; function: { name: string; arguments: string } };
export type TalkTool = { type: "function"; function: { name: string; description: string; parameters: object } };

// The agent's next move in a live call. This variant is tuned for talking and never stops to think.
export async function sarvamTalk(messages: TalkMessage[], tools?: TalkTool[]): Promise<{ content: string | null; tool_calls?: ToolUse[] | null }> {
  const r = await call("/v2/chat/completions", { model: "sarvam-105b-conversations", messages, max_tokens: 400, temperature: 0.4, ...(tools && { tools }) });
  const { choices } = (await r.json()) as { choices?: { message?: { content: string | null; tool_calls?: ToolUse[] | null } }[] };
  return choices?.[0]?.message ?? { content: null };
}

// Speaks text with Bulbul; the response body is an MP3 stream, or raw 16-bit audio at pcmRate.
export function bulbul(speaker: string, text: string, language: string, pace = 1, pcmRate?: number) {
  const code = TTS_LANGUAGES[language];
  if (!code) throw new Error("Bulbul does not speak this language.");
  return call("/text-to-speech/stream", { text, language_code: code, speaker, model: "bulbul:v4-flash", pace, ...(pcmRate ? { output_audio_codec: "linear16", speech_sample_rate: pcmRate } : { output_audio_codec: "mp3" }) });
}

export async function saaras(file: Blob, language?: string) {
  // Browsers send "audio/webm;codecs=opus"; the API wants the bare type and a matching name.
  const type = file.type.split(";")[0] || "audio/webm";
  const form = new FormData();
  form.append("file", new File([file], `audio.${type.split("/")[1]}`, { type }));
  form.append("model", "saaras:v4");
  form.append("mode", "transcribe");
  form.append("language_code", (language && STT_LANGUAGES[language]) || "unknown");
  const r = (await (await call("/speech-to-text", form)).json()) as { transcript?: string; language_code?: string | null };
  return { text: r.transcript ?? "", language: r.language_code?.split("-")[0] ?? "" };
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

// Whether text is written the way its language is; Latin letters count as English.
export const inScript = (text: string, language: string) => {
  const own = SCRIPTS.find(([, codes]) => codes.includes(language));
  return own ? (text.match(own[0])?.length ?? 0) > 0 : !SCRIPTS.some(([re]) => text.match(re));
};

// 105B often writes Hindi in Latin letters, which would otherwise pass for English.
export const isEnglish = (text: string) => inScript(text, "en") && !/\b(hoon|hun|hain?|mein|aap(ki|ka|ko|ke)?)\b/i.test(text);

// Sarvam Translate and not Mayura, although Mayura sounds more casual: on real welcome lines it
// turned "AI assistant" into "ChatGPT-powered" and dropped part of the business name.
export async function translate(text: string, from: string, to: string, gender: string): Promise<string> {
  // It reads Hindi in Latin letters correctly from either side, but refuses a language into itself.
  const source = inScript(text, "en") ? (to === "en" ? "hi" : "en") : from;
  const r = await call("/translate", {
    input: text,
    source_language_code: TTS_LANGUAGES[source],
    target_language_code: TTS_LANGUAGES[to],
    speaker_gender: gender === "male" ? "Male" : "Female",
    model: "sarvam-translate:v1",
  });
  const { translated_text } = (await r.json()) as { translated_text?: string };
  if (!translated_text?.trim()) throw new Error("Sarvam returned no translation.");
  return translated_text.trim();
}

// Saaras when a Sarvam key is set. This endpoint takes up to 30 seconds of audio, so longer
// recordings go to ElevenLabs while that key is still configured.
export async function transcribe(file: Blob, language?: string) {
  if (!env.sarvamKey) return scribe(file, language);
  try {
    return await saaras(file, language);
  } catch (e) {
    if (!env.hasEleven) throw e;
    console.warn("Saaras transcription failed, using ElevenLabs:", e instanceof Error ? e.message : e);
    return scribe(file, language);
  }
}
