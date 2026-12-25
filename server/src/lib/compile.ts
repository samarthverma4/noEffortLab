import type { ElevenLabs } from "@elevenlabs/elevenlabs-js";
import type { AgentConfig } from "./schema.js";
import { BASE_RULES, getPack } from "./packs.js";
import { langName } from "./languages.js";

// AgentConfig -> ElevenAgents create/update payload.
// The system prompt follows ElevenLabs' prompting guide: short headed sections.

export type CompileContext = {
  appUrl: string; // public base URL that ElevenLabs can reach for tools / webhooks
  agentKey: string; // our internal agent id, passed to tool endpoints
  toolSecret: string;
  postCallWebhookId?: string;
};

// Backchannels mean "go on", not "stop talking". Without these, a caller saying "okay" or
// "haan" mid-sentence cuts the agent off. English, Hindi/Hinglish and common Indian fillers.
export const BACKCHANNELS = ["ok", "okay", "hmm", "hm", "uh huh", "mm", "yes", "yeah", "right", "sure", "haan", "han", "haa", "ji", "haan ji", "achha", "accha", "theek hai", "thik hai", "हाँ", "हां", "जी", "अच्छा", "ठीक है"];

export const OUTCOMES = ["booked", "qualified", "resolved", "promise_to_pay", "escalated", "callback", "not_interested", "unresolved"] as const;

// languageTool: ElevenLabs changes language through a tool; on Sarvam the model just replies in it.
export function systemPrompt(c: AgentConfig, { languageTool = true } = {}): string {
  const pack = getPack(c.pack);
  const langs = c.languages.map(langName);
  const rules = [...BASE_RULES, ...c.guardrails.filter((g) => g.enabled).map((g) => g.rule)];
  const tools = c.tools.filter((t) => t.enabled);
  const sections: string[] = [];

  sections.push(`# Personality\n${c.persona}`);
  sections.push(
    `# Environment\nYou answer voice calls${c.businessName ? ` for ${c.businessName}` : ""}, on the phone or on the website. ` +
      `Callers are in India unless they say otherwise. The current time is {{system__time}} ({{system__timezone}}).`,
  );
  sections.push(
    `# Tone\nBe ${c.tone}. Keep each reply to one or two short sentences: this is a phone call, not a chat. ` +
      `Ask one question at a time. Say numbers, dates and prices slowly and clearly. Use natural fillers sparingly.`,
  );
  sections.push(`# Goal\n${c.goals.map((g, i) => `${i + 1}. ${g}`).join("\n")}`);
  sections.push(
    `# Conversation flow\nFollow these steps in order, but adapt if the caller jumps ahead.\n` +
      c.flow.map((s, i) => `${i + 1}. **${s.title}**: ${s.instruction}`).join("\n"),
  );
  sections.push(
    `# Language\nSpeak ${langs.join(" or ")}. Start in ${langs[0]}. ` +
      (c.languages.length > 1
        ? `If the caller speaks another of these languages, ${languageTool ? "switch with the language detection tool and continue" : "reply"} in their language. `
        : "") +
      (c.hinglish ? `Callers often mix Hindi and English (Hinglish): reply in the same mix they use. ` : "") +
      (c.languages.some((l) => l !== "en") ? `In Indian languages use simple, everyday words a caller would use at home; keep English only for words people normally say in English (appointment, doctor, OK). ` : "") +
      `If a caller speaks a language you do not support, apologise briefly in English and offer a human callback.`,
  );
  // Always present: an agent with no documents used to get no such rule, and quoted made-up prices.
  const sources = ["these instructions", ...(c.knowledge.length ? ["your knowledge base"] : []), ...(tools.length ? ["what your tools return"] : [])];
  sections.push(
    `# Facts\nThe only facts you have about this business are in ${sources.join(" and ")}. ` +
      `Never state a price, stock level, brand, timing, address or policy that is not there, and never guess, estimate or round one. Quote prices exactly as written. ` +
      `If the caller asks for something you do not have, say the team will confirm and offer a callback. ` +
      `You can still note an order or request, but do not say the item is available or what it costs unless you have that fact.`,
  );
  const lines: string[] = [];
  for (const t of tools) {
    if (t.kind === "calcom_booking")
      lines.push("- `check_availability`: before offering times, check free slots for the date the caller wants.\n- `book_appointment`: once the caller confirms a slot and gives their name and phone, book it, then read the confirmation back.");
    if (t.kind === "slack_notify") lines.push("- `notify_owner`: send the owner a short note when something needs their attention (complaint, urgent request, VIP).");
    if (t.kind === "webhook" && t.name) lines.push(`- \`${t.name}\`: ${t.description ?? ""}`);
  }
  if (c.handOff.enabled && c.handOff.phone)
    lines.push(
      `- \`transfer_to_number\`: transfer to a human when: ${c.handOff.conditions.join("; ")}; or when you are not confident you can help. Tell the caller you are connecting them first.`,
    );
  // Said even with hand-off off, because goals and steps written by the owner or builder may still mention a transfer.
  else
    lines.push(
      `- You cannot transfer calls, even if a goal or step above says to. Never say you are transferring, connecting or holding the call for someone. When ${[...c.handOff.conditions, "the caller asks for a person"].join("; or ")}, say you cannot connect them on this call, take their name and number, and offer a call back from the team${tools.some((t) => t.kind === "slack_notify") ? ". Alert the owner with `notify_owner` (urgency high)" : ""}.`,
    );
  lines.push("- `end_call`: when the caller's need is met and they say goodbye.");
  sections.push(`# Tools\n${lines.join("\n")}`);
  if (c.memory)
    sections.push(
      `# Returning callers\nCaller name: {{caller_name}}. Previous conversation: {{last_call_summary}}. ` +
        `If these are not empty, greet the caller by name and pick up where the last call stopped. Never read the summary aloud word for word.`,
    );
  if (c.callScreening)
    sections.push(
      `# Call screening\nOn outbound calls, if a call-screening assistant or voicemail answers, say one line: who you are, which business, and why you are calling, then wait. If it is voicemail, leave that line and end the call.`,
    );
  sections.push(`# Guardrails\n${rules.map((r) => `- ${r}`).join("\n")}\n\n${pack.note}`);
  return sections.join("\n\n");
}

export function welcome(c: AgentConfig) {
  if (!c.aiDisclosure) return c.welcomeMessage;
  // Make sure disclosure is there without doubling it.
  // \b only knows Latin letters, so the Indian spellings of "AI" are matched without it.
  return /\b(AI|artificial|virtual assistant)\b|एआ[ईय]|এআই|ਏ\.? ?ਆਈ/i.test(c.welcomeMessage)
    ? c.welcomeMessage
    : `${c.welcomeMessage} (I'm an AI assistant.)`;
}

function toolUrl(ctx: CompileContext, path: string) {
  return `${ctx.appUrl}/api/tools/${path}?agent=${encodeURIComponent(ctx.agentKey)}`;
}

// Bump when compiled output changes in a way existing agents must pick up; the server re-pushes
// every agent on start when this differs from the stored value (syncPublicUrl).
export const COMPILE_VERSION = "2026-12-25.facts";

// Filled in by ElevenLabs, never by the model: lets the tool endpoints recognise a simulated
// call and answer from a sandbox instead of booking, alerting or relaying for real.
const CONVERSATION = { ne_conversation: { type: "string" as const, dynamicVariable: "system__conversation_id" } };

export function webhookTools(c: AgentConfig, ctx: CompileContext): ElevenLabs.PromptAgentApiModelInputToolsItem[] {
  const headers = { "x-noeffort-secret": ctx.toolSecret };
  const out: ElevenLabs.PromptAgentApiModelInputToolsItem[] = [];
  const str = (description: string) => ({ type: "string" as const, description });
  for (const t of c.tools.filter((t) => t.enabled)) {
    if (t.kind === "calcom_booking") {
      out.push({
        type: "webhook",
        name: "check_availability",
        description: "Get free appointment slots for a date.",
        apiSchema: {
          url: toolUrl(ctx, "calcom/availability"),
          method: "POST",
          requestHeaders: headers,
          requestBodySchema: { type: "object", required: ["date"], properties: { date: str("Date in YYYY-MM-DD"), ...CONVERSATION } },
        },
      });
      out.push({
        type: "webhook",
        name: "book_appointment",
        description: "Book a confirmed slot for the caller.",
        apiSchema: {
          url: toolUrl(ctx, "calcom/book"),
          method: "POST",
          requestHeaders: headers,
          requestBodySchema: {
            type: "object",
            required: ["start", "name", "phone"],
            properties: {
              start: str("Slot start time, ISO 8601 with timezone, exactly as returned by check_availability"),
              name: str("Caller's full name"),
              phone: str("Caller's phone number"),
              reason: str("Reason for the visit, in a few words"),
              ...CONVERSATION,
            },
          },
        },
      });
    }
    if (t.kind === "slack_notify")
      out.push({
        type: "webhook",
        name: "notify_owner",
        description: "Send the business owner a short alert.",
        apiSchema: {
          url: toolUrl(ctx, "notify"),
          method: "POST",
          requestHeaders: headers,
          requestBodySchema: {
            type: "object",
            required: ["message"],
            properties: { message: str("One-line alert for the owner"), urgency: { type: "string", description: "low, medium or high", enum: ["low", "medium", "high"] }, ...CONVERSATION },
          },
        },
      });
    if (t.kind === "webhook" && t.url && t.name)
      out.push({
        type: "webhook",
        name: t.name,
        description: t.description || "Send details to the owner's system.",
        apiSchema: {
          url: toolUrl(ctx, `relay/${encodeURIComponent(t.name)}`),
          method: "POST",
          requestHeaders: headers,
          requestBodySchema: { type: "object", required: ["details"], properties: { details: str("Everything relevant, as a short summary"), ...CONVERSATION } },
        },
      });
  }
  return out;
}

// ElevenLabs only accepts English-first agents on the English-only Flash/Turbo v2 models or
// on v4. Single-language English agents keep the fastest model; multilingual ones use v4 Turbo.
export function ttsModel(c: AgentConfig): string {
  const m = c.voice.model;
  if (c.languages[0] !== "en" || m.startsWith("eleven_v4")) return m;
  return c.languages.length > 1 ? "eleven_v4_turbo" : "eleven_flash_v2";
}

export function compile(c: AgentConfig, ctx: CompileContext) {
  const pack = getPack(c.pack);
  const [primary, ...others] = c.languages;
  // System tools go in the same `tools` list as webhook tools: when inline tools are sent,
  // ElevenLabs replaces the whole tool set and clears `built_in_tools`.
  const sys = (name: string, params: Record<string, unknown>) => ({ type: "system" as const, name, description: "", params: { systemToolType: name, ...params } });
  const systemTools = [sys("end_call", {})];
  if (others.length) systemTools.push(sys("language_detection", {}));
  if (c.callScreening) systemTools.push(sys("voicemail_detection", {}));
  if (c.handOff.enabled && c.handOff.phone)
    systemTools.push(
      sys("transfer_to_number", {
        transfers: [{ transferDestination: { type: "phone", phoneNumber: c.handOff.phone }, condition: c.handOff.conditions.join("; ") || "The caller asks for a human" }],
      }),
    );

  const languagePresets: Record<string, ElevenLabs.LanguagePresetInput> = {};
  for (const code of others)
    languagePresets[code] = {
      overrides: { agent: { language: code, firstMessage: c.welcomeTranslations[code] ?? undefined } },
    };

  const expressive = c.voice.expressive && (c.voice.model === "eleven_v4" || c.voice.model === "eleven_v4_turbo");

  const criteria = [...pack.checks, ...c.successCriteria].map((k) => ({
    id: k.id,
    name: k.name,
    type: "prompt" as const,
    conversationGoalPrompt: k.goal,
    useKnowledgeBase: false,
  }));

  const dataCollection: Record<string, ElevenLabs.AnalysisProperty> = {
    caller_name: { type: "string", description: "The caller's name if they said it, else empty." },
    outcome: { type: "string", description: `One of: ${OUTCOMES.join(", ")}. What best describes how the call ended.`, enum: [...OUTCOMES] },
    needs_attention: { type: "boolean", description: "True if the owner should look at this call: complaint, emergency, angry caller, or the agent could not help." },
    language_used: { type: "string", description: "Main language the caller spoke (ISO code such as en, hi, ta)." },
  };
  for (const f of c.dataFields) dataCollection[f.id] = { type: f.type, description: f.description };

  const conversationConfig: ElevenLabs.ConversationalConfig = {
    agent: {
      firstMessage: welcome(c),
      language: primary,
      hinglishMode: c.hinglish || undefined,
      dynamicVariables: { dynamicVariablePlaceholders: { caller_name: "", last_call_summary: "" } },
      prompt: {
        prompt: systemPrompt(c),
        llm: c.llm as ElevenLabs.Llm,
        temperature: 0.4,
        // SDK types the create body with output models; the wire shape is identical.
        tools: [...webhookTools(c, ctx), ...systemTools] as unknown as ElevenLabs.PromptAgentApiModelOutputToolsItem[],
        knowledgeBase: c.knowledge.map((k) => ({ type: k.type, name: k.name, id: k.id, usageMode: k.type === "text" ? "prompt" : "auto" })),
        rag: c.knowledge.length ? { enabled: true } : undefined,
        timezone: "Asia/Kolkata",
      },
    },
    tts: {
      voiceId: c.voice.id,
      modelId: ttsModel(c) as ElevenLabs.TtsConversationalModel,
      speed: c.voice.speed,
      expressiveMode: expressive || undefined,
      suggestedAudioTags: expressive ? pack.audioTags : undefined,
    },
    turn: {
      turnTimeout: c.pack === "civic" ? 10 : 7,
      silenceEndCallTimeout: 30,
      turnEagerness: c.pack === "civic" ? "patient" : "normal",
      interruptionIgnoreTerms: BACKCHANNELS,
      mergeWithDefaultIgnoreTerms: true,
    },
    languagePresets: Object.keys(languagePresets).length ? languagePresets : undefined,
  };

  const platformSettings: ElevenLabs.AgentPlatformSettingsRequestModel = {
    evaluation: { criteria },
    dataCollection,
    overrides: { enableConversationInitiationClientDataFromWebhook: c.memory },
    workspaceOverrides: {
      conversationInitiationClientDataWebhook: c.memory
        ? { url: `${ctx.appUrl}/api/webhooks/init?agent=${encodeURIComponent(ctx.agentKey)}`, requestHeaders: { "x-noeffort-secret": ctx.toolSecret } }
        : undefined,
      webhooks: ctx.postCallWebhookId ? { postCallWebhookId: ctx.postCallWebhookId } : undefined,
    },
  };

  return prune({ name: c.name, conversationConfig, platformSettings });
}

// The API rejects null for optional objects and the SDK serialises undefined as null,
// so drop unset fields before sending.
export function prune<T>(v: T): T {
  if (Array.isArray(v)) return v.map(prune) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && x !== null) out[k] = prune(x);
    return out as T;
  }
  return v;
}
