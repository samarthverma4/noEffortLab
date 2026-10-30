import { STARTERS } from "../../../../server/src/lib/packs";

// The builder model's draft (POST /agents/draft), as the client sees it. Fields the workspace
// does not show (flow, voice style, criteria…) pass through untouched to POST /agents.
export type Draft = {
  name: string;
  businessName: string;
  useCase: string;
  pack: string;
  tone: string;
  goals: string[];
  welcomeMessage: string;
  guardrails: string[];
  handOffConditions: string[];
  languages: string[];
  tools: ("calcom_booking" | "slack_notify" | "transfer_to_human")[];
  unspecified: Unspecified[];
  [k: string]: unknown;
};
export type Unspecified = "businessName" | "languages" | "tone" | "escalation" | "actions" | "instructions";

// What the owner reviews and edits. Lists are one item per line.
export type Form = {
  name: string;
  businessName: string;
  useCase: string;
  pack: string;
  objective: string;
  responsibilities: string;
  booking: boolean;
  alerts: boolean;
  transfer: boolean;
  languages: string[];
  tone: string;
  welcome: string;
  escalation: string;
  instructions: string;
};

export type FieldKey = "name" | "businessName" | "useCase" | "pack" | "objective" | "responsibilities" | "actions" | "languages" | "tone" | "welcome" | "escalation" | "instructions";

export const EMPTY_FORM: Form = {
  name: "",
  businessName: "",
  useCase: "",
  pack: "",
  objective: "",
  responsibilities: "",
  booking: false,
  alerts: false,
  transfer: false,
  languages: [],
  tone: "",
  welcome: "",
  escalation: "",
  instructions: "",
};

const lines = (xs: string[]) => xs.filter(Boolean).join("\n");
const unlines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function draftToForm(d: Draft): Form {
  const [objective = "", ...rest] = d.goals;
  return {
    name: d.name,
    businessName: d.businessName,
    useCase: d.useCase,
    pack: d.pack,
    objective,
    responsibilities: lines(rest),
    booking: d.tools.includes("calcom_booking"),
    alerts: d.tools.includes("slack_notify"),
    transfer: d.tools.includes("transfer_to_human") || d.handOffConditions.length > 0,
    languages: d.languages,
    tone: d.tone,
    welcome: d.welcomeMessage,
    escalation: lines(d.handOffConditions),
    instructions: lines(d.guardrails),
  };
}

export function formToDraft(f: Form, d: Draft): Draft {
  const tools: Draft["tools"] = [];
  if (f.booking) tools.push("calcom_booking");
  if (f.alerts) tools.push("slack_notify");
  if (f.transfer) tools.push("transfer_to_human");
  return {
    ...d,
    name: f.name.trim() || d.name,
    businessName: f.businessName.trim(),
    useCase: f.useCase || d.useCase,
    pack: f.pack || d.pack,
    goals: [f.objective, ...unlines(f.responsibilities)].map((x) => x.trim()).filter(Boolean),
    tools,
    languages: f.languages.length ? f.languages : ["en"],
    tone: f.tone || d.tone,
    welcomeMessage: f.welcome.trim() || d.welcomeMessage,
    handOffConditions: f.transfer ? unlines(f.escalation) : [],
    guardrails: unlines(f.instructions),
  };
}

// Which fields the owner never mentioned. Empty ones stay empty for them to fill; languages and
// tone keep the builder's default but are flagged for confirmation.
export const UNSPECIFIED_FIELD: Record<Unspecified, FieldKey> = {
  businessName: "businessName",
  languages: "languages",
  tone: "tone",
  escalation: "escalation",
  actions: "actions",
  instructions: "instructions",
};

export type FillStep =
  | { key: FieldKey; kind: "text"; field: "name" | "businessName" | "objective" | "responsibilities" | "welcome" | "escalation" | "instructions"; value: string }
  | { key: FieldKey; kind: "select"; field: "useCase" | "pack" | "tone"; value: string }
  | { key: "languages"; kind: "chips"; value: string[] }
  | { key: "actions"; kind: "toggles"; value: { booking: boolean; alerts: boolean; transfer: boolean } };

// The ghost cursor's route: only values the builder actually extracted, in reading order.
export function fillPlan(d: Draft): FillStep[] {
  const f = draftToForm(d);
  const skip = new Set(d.unspecified.map((u) => UNSPECIFIED_FIELD[u]));
  const steps: FillStep[] = [];
  const text = (field: Extract<FillStep, { kind: "text" }>["field"]) => {
    if (!skip.has(field) && f[field].trim()) steps.push({ key: field, kind: "text", field, value: f[field] });
  };
  const select = (field: "useCase" | "pack" | "tone") => {
    if (!skip.has(field) && f[field]) steps.push({ key: field, kind: "select", field, value: f[field] });
  };
  text("name");
  text("businessName");
  select("useCase");
  select("pack");
  text("objective");
  text("responsibilities");
  if (!skip.has("actions") && (f.booking || f.alerts || f.transfer)) steps.push({ key: "actions", kind: "toggles", value: { booking: f.booking, alerts: f.alerts, transfer: f.transfer } });
  if (!skip.has("languages") && f.languages.length) steps.push({ key: "languages", kind: "chips", value: f.languages });
  select("tone");
  text("welcome");
  text("escalation");
  text("instructions");
  return steps;
}

// Defaults the owner didn't state: shown filled but flagged. Truly unknown text stays empty.
export function unspecifiedDefaults(d: Draft): Partial<Form> {
  const f = draftToForm(d);
  const out: Partial<Form> = {};
  for (const u of d.unspecified) {
    if (u === "languages") out.languages = f.languages.length ? f.languages : ["en"];
    if (u === "tone") out.tone = f.tone;
    if (u === "actions") Object.assign(out, { booking: f.booking, alerts: f.alerts, transfer: f.transfer });
  }
  return out;
}

// Chip behaviour: an empty box (or one still holding another chip's example) gets the
// category's example; text the owner typed is kept and the category is appended to it.
const FOCUS: Record<string, string> = {
  lead_generation: "It should qualify leads and book follow-ups.",
  appointments: "It should book and manage appointments.",
  support: "It should answer customer questions and solve common problems.",
  negotiation: "It should handle price negotiation within limits I set.",
  collections: "It should send polite payment reminders.",
};
export function applyChip(current: string, id: string) {
  const starter = STARTERS.find((s) => s.id === id)!;
  const isExample = !current.trim() || STARTERS.some((s) => s.prompt === current.trim());
  if (isExample) return starter.prompt;
  if (current.includes(FOCUS[id])) return current;
  return `${current.trim()} ${FOCUS[id]}`;
}
