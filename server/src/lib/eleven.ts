import { ElevenLabsClient, type ElevenLabs } from "@elevenlabs/elevenlabs-js";
import { compile } from "./compile.js";
import { env } from "./env.js";
import { getSetting, setSetting, type AgentRecord, type CallRecord, type TranscriptTurn } from "./store.js";

let client: ElevenLabsClient | null = null;
export const eleven = () => (client ??= new ElevenLabsClient({ apiKey: process.env.ELEVENLABS_API_KEY }));

// Upstream errors arrive in several shapes: {detail: "text"}, {detail: {message, status}},
// {detail: [{msg}]} from validation, or a flat {message, code, request_id}. Owners read this
// text in the UI, so dig out the sentence instead of showing them the raw JSON.
function humanBody(body: unknown): string | null {
  if (!body) return null;
  if (typeof body === "string") return body.trim() || null;
  if (typeof body !== "object") return null;
  const d = (body as { detail?: unknown }).detail ?? body;
  if (typeof d === "string") return d.trim() || null;
  if (Array.isArray(d)) {
    const msgs = d.map((x) => (typeof x === "string" ? x : ((x as { msg?: unknown })?.msg as string))).filter((m): m is string => typeof m === "string" && Boolean(m.trim()));
    return msgs.length ? msgs.join("; ") : null;
  }
  const m = (d as { message?: unknown }).message;
  return typeof m === "string" && m.trim() ? m.trim() : null;
}

export function errText(e: unknown): string {
  const err = e as { body?: unknown; message?: string; statusCode?: number };
  const human = humanBody(err?.body);
  if (human) return human;
  if (err?.message) return err.message;
  // Nothing readable anywhere: the JSON is better than nothing, but keep it short.
  return err?.body ? JSON.stringify(err.body).slice(0, 300) : String(e);
}

// ---------- Agents ----------

export async function syncAgent(rec: AgentRecord): Promise<string> {
  const payload = compile(rec.config, {
    appUrl: env.appUrl,
    agentKey: rec.id,
    toolSecret: env.toolSecret,
    postCallWebhookId: (await getSetting<string>("postCallWebhookId")) ?? undefined,
  });
  const tags = ["noeffortlabs", rec.config.pack];
  if (rec.elevenAgentId) {
    await eleven().conversationalAi.agents.update(rec.elevenAgentId, { ...payload, tags });
    return rec.elevenAgentId;
  }
  const created = await eleven().conversationalAi.agents.create({ ...payload, tags });
  return created.agentId;
}

export async function signedUrl(agentId: string) {
  const r = await eleven().conversationalAi.conversations.getSignedUrl({ agentId });
  return r.signedUrl;
}

// Browser session credentials. WebRTC is preferred (echo cancellation, noise suppression,
// jitter buffer); the signed WebSocket URL is the fallback if WebRTC can't connect.
export async function sessionCredentials(agentId: string) {
  const [rtc, url] = await Promise.allSettled([eleven().conversationalAi.conversations.getWebrtcToken({ agentId }), signedUrl(agentId)]);
  if (rtc.status === "rejected" && url.status === "rejected") throw url.reason;
  return {
    conversationToken: rtc.status === "fulfilled" ? rtc.value.token : undefined,
    signedUrl: url.status === "fulfilled" ? url.value : undefined,
  };
}

// Post-call webhook: one workspace webhook pointing at our ingest route, attached per agent.
// Webhook URLs can't be edited, so when the public address changes (a new tunnel) the old
// webhook is replaced. Returns whether it changed, so callers can re-push agents.
export async function ensurePostCallWebhook(): Promise<{ id: string | null; changed: boolean }> {
  const url = `${env.appUrl}/api/webhooks/elevenlabs`;
  const existing = await getSetting<string>("postCallWebhookId");
  const existingUrl = await getSetting<string>("postCallWebhookUrl");
  if (existing && existingUrl === url) return { id: existing, changed: false };
  if (!/^https:/.test(env.appUrl)) return { id: existing, changed: false };
  const r = await eleven().webhooks.create({
    settings: { authType: "hmac", name: "noEffortLabs post-call", webhookUrl: url },
  } as ElevenLabs.BodyCreateWorkspaceWebhookV1WorkspaceWebhooksPost);
  const id = (r as { webhookId?: string }).webhookId ?? null;
  const secret = (r as { webhookSecret?: string }).webhookSecret;
  if (id) {
    await setSetting("postCallWebhookId", id);
    await setSetting("postCallWebhookUrl", url);
  }
  if (secret) await setSetting("postCallWebhookSecret", secret);
  if (existing && existing !== id) await eleven().webhooks.delete(existing).catch(() => {});
  return { id, changed: true };
}

// ---------- Voices ----------

export type VoiceOption = {
  id: string;
  name: string;
  gender: string;
  age: string;
  accent: string;
  useCase: string;
  description: string;
  language: string;
  previewUrl: string;
  source: "mine" | "library" | "sarvam";
  publicOwnerId?: string;
};

function fromVoice(v: ElevenLabs.Voice): VoiceOption {
  const l = v.labels ?? {};
  return {
    id: v.voiceId,
    name: v.name ?? "Voice",
    gender: l.gender ?? "",
    age: l.age ?? "",
    accent: l.accent ?? "",
    useCase: l.use_case ?? l.useCase ?? "",
    description: l.description ?? v.description ?? "",
    language: l.language ?? v.verifiedLanguages?.[0]?.language ?? "en",
    previewUrl: v.previewUrl ?? "",
    source: "mine",
  };
}
function fromLibrary(v: ElevenLabs.LibraryVoiceResponse): VoiceOption {
  return {
    id: v.voiceId,
    name: v.name,
    gender: v.gender,
    age: v.age,
    accent: v.accent,
    useCase: v.useCase,
    description: v.descriptive || v.description || "",
    language: v.language ?? "en",
    previewUrl: v.previewUrl ?? "",
    source: "library",
    publicOwnerId: v.publicOwnerId,
  };
}

export async function searchVoices(q: { search?: string; gender?: string; useCase?: string; language?: string; accent?: string; age?: string; library?: boolean }) {
  if (q.library) {
    const r = await eleven().voices.getShared({
      pageSize: 30,
      search: q.search || undefined,
      gender: q.gender || undefined,
      age: q.age || undefined,
      accent: q.accent || undefined,
      language: q.language || undefined,
      useCases: q.useCase || undefined,
      sort: "trending",
    });
    return r.voices.map(fromLibrary);
  }
  const r = await eleven().voices.search({ pageSize: 60, search: q.search || undefined, includeTotalCount: false });
  return r.voices
    .map(fromVoice)
    .filter((v) => (!q.gender || v.gender === q.gender) && (!q.useCase || v.useCase.includes(q.useCase)) && (!q.accent || v.accent.includes(q.accent)));
}

// Library voices must be added to the account before an agent can use them.
export async function adoptVoice(v: { id: string; publicOwnerId?: string; name: string }) {
  if (!v.publicOwnerId) return v.id;
  const r = await eleven().voices.share(v.publicOwnerId, v.id, { newName: `${v.name} (noEffortLabs)` });
  return r.voiceId;
}

// Pick a voice for a new agent from the owner's style hints: library first (Indian accents), then account voices.
export async function recommendVoice(style: { gender: string; age: string; accent: string; description: string }, language: string): Promise<{ id: string; name: string }> {
  const tries: Parameters<typeof searchVoices>[0][] = [
    { library: true, gender: style.gender === "neutral" ? undefined : style.gender, accent: style.accent || undefined, language, useCase: "conversational" },
    { library: true, gender: style.gender === "neutral" ? undefined : style.gender, language, useCase: "conversational" },
    { library: true, gender: style.gender === "neutral" ? undefined : style.gender, language },
  ];
  for (const t of tries) {
    try {
      const vs = await searchVoices(t);
      if (vs[0]) return { id: await adoptVoice(vs[0]), name: vs[0].name };
    } catch {
      // library may be unavailable on some plans: fall through
    }
  }
  const mine = await searchVoices({ gender: style.gender === "neutral" ? undefined : style.gender });
  const any = mine[0] ?? (await searchVoices({}))[0];
  if (!any) throw new Error("No voices available on this ElevenLabs account.");
  return { id: any.id, name: any.name };
}

export async function ttsPreview(voiceId: string, text: string, model = "eleven_flash_v2_5") {
  return eleven().textToSpeech.stream(voiceId, { text, modelId: model, outputFormat: "mp3_44100_64" });
}

export async function transcribe(file: Blob, language?: string) {
  const r = (await eleven().speechToText.convert({ file, modelId: "scribe_v2", languageCode: language || undefined, tagAudioEvents: false })) as { text?: string; languageCode?: string };
  return { text: r.text ?? "", language: r.languageCode ?? "" };
}

// ---------- Conversations ----------

export function mapTranscript(t: { role: string; message?: string | null; timeInCallSecs?: number; toolCalls?: { toolName?: string }[] }[] | undefined): TranscriptTurn[] {
  return (t ?? [])
    .filter((x) => x.message || x.toolCalls?.length)
    .map((x) => ({
      role: x.role === "user" ? "user" : "agent",
      message: (x.message ?? "").replace(/\[[a-z][a-z \-]{1,30}\]\s*/gi, "").trim(), // drop v4 audio tags
      t: x.timeInCallSecs,
      tool: x.toolCalls?.map((c) => c.toolName).filter(Boolean).join(", ") || undefined,
    }));
}

export async function fetchConversation(id: string) {
  return eleven().conversationalAi.conversations.get(id);
}

export async function listConversations(agentId: string) {
  const r = await eleven().conversationalAi.conversations.list({ agentId, pageSize: 50 });
  return r.conversations;
}

type ConvDetail = Awaited<ReturnType<typeof fetchConversation>>;

// Native ElevenLabs analysis -> our call record (Claude insights are layered on top by the caller).
export function toCallRecord(conv: ConvDetail, rec: AgentRecord): Omit<CallRecord, "summary" | "sentiment" | "needsAttention"> & { nativeSummary: string; nativeSuccess: string } {
  const a = conv.analysis;
  const evaluation = Object.entries(a?.evaluationCriteriaResults ?? {}).map(([id, r]) => ({
    id,
    name: [...rec.config.successCriteria].find((c) => c.id === id)?.name ?? id.replace(/_/g, " "),
    result: String(r.result),
    rationale: r.rationale ?? "",
  }));
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a?.dataCollectionResults ?? {})) data[k] = v.value;
  const md = conv.metadata;
  const phone = (md as { phoneCall?: { externalNumber?: string } })?.phoneCall;
  const dyn = (conv.conversationInitiationClientData?.dynamicVariables ?? {}) as Record<string, unknown>;
  const channel: CallRecord["channel"] = phone ? (dyn.campaign_id ? "campaign" : "phone") : dyn.ne_channel === "widget" ? "widget" : dyn.ne_channel === "test" ? "test" : "web";
  return {
    id: conv.conversationId,
    workspace: rec.workspace,
    agentId: rec.id,
    channel,
    callerKey: phone?.externalNumber ?? (typeof dyn.ne_visitor === "string" ? dyn.ne_visitor : undefined),
    startedAt: new Date((md?.startTimeUnixSecs ?? Date.now() / 1000) * 1000).toISOString(),
    durationSecs: md?.callDurationSecs ?? 0,
    status: String(conv.status),
    transcript: mapTranscript(conv.transcript as Parameters<typeof mapTranscript>[0]),
    outcome: typeof data.outcome === "string" ? data.outcome : "unresolved",
    evaluation,
    data,
    language: typeof data.language_used === "string" ? data.language_used : undefined,
    nativeSummary: a?.transcriptSummary ?? "",
    nativeSuccess: String(a?.callSuccessful ?? "unknown"),
  };
}
