import { promises as fs } from "fs";
import path from "path";
import mongoose from "mongoose";
import type { AgentConfig } from "./schema.js";

// Document store: MongoDB (one collection per kind, _id = our id), or JSON files under
// .data/ when MONGODB_URI is not set. Collections are small; workspaces scope every read.

export type Collection = "agents" | "calls" | "callers" | "campaigns" | "consents" | "settings" | "bookings" | "livecalls";

export type BookingRecord = { id: string; workspace: string; agentId: string; start: string; name: string; phone: string; reason?: string; source: "calcom" | "demo"; createdAt: string };

export type AgentRecord = {
  id: string;
  workspace: string;
  slug: string;
  elevenAgentId: string | null;
  brief: string;
  config: AgentConfig;
  versions: { at: string; note: string; config: AgentConfig }[];
  readiness?: StressReport;
  phoneNumberId?: string | null;
  syncError?: string | null;
  // Sidebar housekeeping. locked: owner edits are refused until unlocked (saveConfig).
  pinned?: boolean;
  archived?: boolean;
  locked?: boolean;
  createdAt: string;
  updatedAt: string;
};

export type TranscriptTurn = { role: "user" | "agent"; message: string; t?: number; tool?: string };

export type CallRecord = {
  id: string; // ElevenLabs conversation id, or sv_... for a Sarvam call
  workspace: string;
  agentId: string;
  channel: "web" | "phone" | "test" | "campaign" | "widget";
  callerKey?: string;
  startedAt: string;
  durationSecs: number;
  status: string;
  transcript: TranscriptTurn[];
  summary: string;
  sentiment: "positive" | "neutral" | "negative";
  outcome: string;
  needsAttention: boolean;
  attentionReason?: string;
  evaluation: { id: string; name: string; result: string; rationale: string }[];
  data: Record<string, unknown>;
  language?: string;
};

export type CallerRecord = { id: string; workspace: string; agentId: string; key: string; name: string; summary: string; calls: number; lastCallAt: string };

export type PersonaResult = {
  persona: { id: string; name: string; description: string; language: string; prompt: string; firstMessage: string; expectation: string };
  passed: boolean;
  score: number;
  failures: string[];
  transcript: TranscriptTurn[];
  engine: "elevenlabs" | "fallback";
};

export type StressReport = { at: string; score: number; results: PersonaResult[]; fixes: { id: string; title: string; why: string; patch: unknown }[] };

export type CampaignRecord = {
  id: string;
  workspace: string;
  agentId: string;
  name: string;
  batchId: string | null;
  simulated: boolean;
  recipients: { phone: string; name?: string; status: string; conversationId?: string }[];
  status: string;
  createdAt: string;
  scheduledFor?: string;
};

export type ConsentRecord = { id: string; workspace: string; voiceId: string; voiceName: string; speaker: string; sentence: string; transcript: string; similarity: number; at: string };

type Doc = { id: string; workspace: string };

const useMongo = () => Boolean(process.env.MONGODB_URI);
let connecting: Promise<typeof mongoose> | null = null;

export async function connectStore() {
  if (!useMongo()) return;
  connecting ??= mongoose.connect(process.env.MONGODB_URI!, { dbName: process.env.MONGODB_DB || "noeffortlabs" });
  await connecting;
  await Promise.all(
    (["agents", "calls", "callers", "campaigns", "consents", "bookings", "livecalls"] as Collection[]).map((c) =>
      coll(c).createIndex({ workspace: 1, updatedAt: -1 }).catch(() => {}),
    ),
  );
}

type MongoDoc = { _id: string; workspace: string; data: Doc; updatedAt: Date };
const coll = (c: Collection) => mongoose.connection.collection<MongoDoc>(`nel_${c}`);

// Vercel functions can only write to /tmp (per instance, wiped on cold start): set MONGODB_URI there.
const DATA_DIR = process.env.VERCEL ? "/tmp/.data" : path.join(process.cwd(), ".data");
async function readFile(col: Collection): Promise<Record<string, Doc>> {
  try {
    return JSON.parse(await fs.readFile(path.join(DATA_DIR, `${col}.json`), "utf8"));
  } catch {
    return {};
  }
}
const locks = new Map<Collection, Promise<unknown>>();
async function writeFile(col: Collection, mut: (all: Record<string, Doc>) => void) {
  const prev = locks.get(col) ?? Promise.resolve();
  const next = prev.then(async () => {
    const all = await readFile(col);
    mut(all);
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(path.join(DATA_DIR, `${col}.json`), JSON.stringify(all, null, 1));
  });
  locks.set(col, next.catch(() => {}));
  return next;
}

export async function get<T extends Doc>(col: Collection, id: string): Promise<T | null> {
  if (useMongo()) return ((await coll(col).findOne({ _id: id }))?.data as T) ?? null;
  return ((await readFile(col))[id] as T) ?? null;
}

export async function put<T extends Doc>(col: Collection, doc: T): Promise<T> {
  if (useMongo()) {
    await coll(col).replaceOne({ _id: doc.id }, { workspace: doc.workspace, data: doc, updatedAt: new Date() }, { upsert: true });
    return doc;
  }
  await writeFile(col, (all) => {
    all[doc.id] = doc;
  });
  return doc;
}

export async function list<T extends Doc>(col: Collection, workspace: string, filter?: (d: T) => boolean): Promise<T[]> {
  const docs = useMongo()
    ? (await coll(col).find({ workspace }).sort({ updatedAt: -1 }).limit(1000).toArray()).map((r) => r.data as T)
    : (Object.values(await readFile(col)).filter((d) => d.workspace === workspace) as T[]);
  return filter ? docs.filter(filter) : docs;
}

// Every document of a kind, across workspaces (server maintenance only).
export async function listAll<T extends Doc>(col: Collection): Promise<T[]> {
  if (useMongo()) return (await coll(col).find({}).toArray()).map((r) => r.data as T);
  return Object.values(await readFile(col)) as T[];
}

export async function remove(col: Collection, id: string) {
  if (useMongo()) {
    await coll(col).deleteOne({ _id: id });
    return;
  }
  await writeFile(col, (all) => {
    delete all[id];
  });
}

// Global settings live in workspace "_system".
export async function getSetting<T>(key: string): Promise<T | null> {
  const d = await get<Doc & { value: T }>("settings", key);
  return d?.value ?? null;
}
export async function setSetting<T>(key: string, value: T) {
  await put("settings", { id: key, workspace: "_system", value });
}

export const storeBackend = () => (useMongo() ? "mongodb" : "local-json");
