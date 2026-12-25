import { z } from "zod";

// The single source of truth for an agent. Everything the owner edits (chat, flow
// canvas, forms) changes this object; compile.ts turns it into an ElevenAgents payload.

export const USE_CASES = ["lead_generation", "appointments", "support", "negotiation", "collections", "other"] as const;
export const PACKS = ["healthcare", "finance", "real_estate", "restaurant", "education", "ecommerce", "civic", "general"] as const;
export const TONES = ["friendly", "professional", "empathetic", "energetic", "calm"] as const;

export const FlowStep = z.object({
  id: z.string(),
  title: z.string(),
  instruction: z.string(),
  next: z.array(z.string()).default([]),
  x: z.number().optional(),
  y: z.number().optional(),
});

export const ToolKind = z.enum(["calcom_booking", "slack_notify", "webhook", "transfer_to_human", "end_call"]);

export const AgentTool = z.object({
  kind: ToolKind,
  enabled: z.boolean().default(true),
  // webhook only
  name: z.string().optional(),
  url: z.string().optional(),
  description: z.string().optional(),
});

export const HandOff = z.object({
  enabled: z.boolean().default(true),
  phone: z.string().default(""),
  conditions: z.array(z.string()).default(["The caller asks for a human", "The caller is angry or upset"]),
});

export const Guardrail = z.object({
  id: z.string(),
  rule: z.string(),
  enabled: z.boolean().default(true),
  source: z.enum(["pack", "user"]).default("user"),
});

export const KnowledgeDoc = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["file", "url", "text"]),
});

export const SuccessCriterion = z.object({
  id: z.string(),
  name: z.string(),
  goal: z.string(),
});

export const DataField = z.object({
  id: z.string(),
  description: z.string(),
  type: z.enum(["string", "boolean", "number"]).default("string"),
});

export const AgentConfig = z.object({
  name: z.string().min(1).max(60),
  businessName: z.string().default(""),
  useCase: z.enum(USE_CASES).default("other"),
  pack: z.enum(PACKS).default("general"),
  tone: z.enum(TONES).default("friendly"),
  persona: z.string(),
  goals: z.array(z.string()).min(1),
  welcomeMessage: z.string().max(400),
  welcomeTranslations: z.record(z.string(), z.string()).default({}), // language code -> welcome message
  flow: z.array(FlowStep).min(1),
  guardrails: z.array(Guardrail).default([]),
  handOff: HandOff.default({ enabled: true, phone: "", conditions: [] }),
  languages: z.array(z.string()).min(1).default(["en"]), // first = primary, ElevenLabs codes
  hinglish: z.boolean().default(false),
  voice: z.object({
    id: z.string(),
    name: z.string().default(""),
    model: z.enum(["eleven_flash_v2_5", "eleven_v4_turbo", "eleven_v4", "eleven_multilingual_v2"]).default("eleven_flash_v2_5"),
    expressive: z.boolean().default(false),
    speed: z.number().min(0.7).max(1.2).default(1),
    sarvam: z.string().optional(), // Bulbul speaker, used when calls run on Sarvam; id and model above are for ElevenLabs
  }),
  tools: z.array(AgentTool).default([]),
  knowledge: z.array(KnowledgeDoc).default([]),
  successCriteria: z.array(SuccessCriterion).default([]),
  dataFields: z.array(DataField).default([]),
  aiDisclosure: z.boolean().default(true),
  callScreening: z.boolean().default(true),
  memory: z.boolean().default(true),
  llm: z.string().default("gemini-3.5-flash"),
});

export type AgentConfig = z.infer<typeof AgentConfig>;
export type FlowStep = z.infer<typeof FlowStep>;
export type Guardrail = z.infer<typeof Guardrail>;

export const BRIEF_MAX = 1000;
