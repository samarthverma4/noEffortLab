import { transcribe as scribe, type VoiceOption } from "./eleven.js";
import { env } from "./env.js";

// Sarvam APIs over plain HTTPS: Bulbul (text to speech), Saaras (speech to text) and the 105B chat model.
// Live calls still run on ElevenLabs.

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
  return SARVAM_VOICES.filter((v) => fits(v.language) && (!q.gender || v.gender === q.gender));
}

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

// Speaks text with Bulbul; the response body is an MP3 stream.
export function bulbul(speaker: string, text: string, language: string, pace = 1) {
  const code = TTS_LANGUAGES[language];
  if (!code) throw new Error("Bulbul does not speak this language.");
  return call("/text-to-speech/stream", { text, language_code: code, speaker, model: "bulbul:v4-flash", pace, output_audio_codec: "mp3" });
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
