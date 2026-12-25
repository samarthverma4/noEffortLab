import type { Request, Response, NextFunction } from "express";
import { nanoid } from "nanoid";
import { get, put, setSetting, getSetting, type AgentRecord } from "./store.js";
import { AgentConfig } from "./schema.js";
import { errText, syncAgent } from "./eleven.js";
import { env, usesSarvam } from "./env.js";
import { langName } from "./languages.js";
import { canSpeak } from "./sarvam.js";
import { savedWelcomes } from "./welcome.js";

export const WS_COOKIE = "ne_ws";

// Every browser gets a workspace id on first visit ("Try as guest"); data is scoped to it.
export function workspaceCookie(req: Request, res: Response, next: NextFunction) {
  let ws = req.cookies?.[WS_COOKIE] as string | undefined;
  if (!ws || !/^ws_[a-z0-9]{16}$/.test(ws)) {
    ws = `ws_${nanoid(16).toLowerCase().replace(/[^a-z0-9]/g, "0")}`;
    res.cookie(WS_COOKIE, ws, { httpOnly: true, sameSite: "lax", maxAge: 365 * 24 * 3600 * 1000, secure: env.appUrl.startsWith("https") });
  }
  res.locals.workspace = ws;
  next();
}

export const workspace = (res: Response): string => res.locals.workspace;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const bad = (message: string, status = 400) => new HttpError(status, message);

// Wrap async handlers so thrown errors reach the error middleware.
export const h =
  (fn: (req: Request<Record<string, string>>, res: Response) => Promise<unknown>) =>
  (req: Request<Record<string, string>>, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(502).json({ error: errText(err) });
}

export async function loadAgent(res: Response, id: string): Promise<AgentRecord> {
  const rec = await get<AgentRecord>("agents", id);
  if (!rec || rec.workspace !== workspace(res)) throw bad("Agent not found", 404);
  return refreshSync(rec);
}

// On Sarvam there is nothing to push: an agent is live as soon as it is saved, if Bulbul can speak
// one of its languages. Worked out on read, so agents saved while on ElevenLabs are right too.
export function refreshSync(rec: AgentRecord) {
  if (usesSarvam())
    rec.syncError = rec.config.languages.some(canSpeak) ? null : `Calls can't be spoken in ${rec.config.languages.map(langName).join(" or ")} yet. Add English or an Indian language in Settings.`;
  return rec;
}

export async function agentByEleven(elevenAgentId: string) {
  const id = await getSetting<string>(`agentmap:${elevenAgentId}`);
  return id ? get<AgentRecord>("agents", id) : null;
}

export const checkToolSecret = (req: Request) => req.get("x-noeffort-secret") === env.toolSecret;

// Save a new config: validate, version, push to ElevenLabs. ElevenLabs errors are kept on the
// record (syncError) instead of failing the save, so the owner never loses an edit.
export async function saveConfig(rec: AgentRecord, config: AgentConfig, note: string) {
  if (rec.locked) throw bad("This agent is locked. Unlock it from the ⋯ menu next to its name in the sidebar to make changes.", 423);
  const parsed = await savedWelcomes(AgentConfig.parse(config), rec.config);
  rec.versions = [{ at: new Date().toISOString(), note, config: rec.config }, ...rec.versions].slice(0, 30);
  rec.config = parsed;
  rec.updatedAt = new Date().toISOString();
  await pushToEleven(rec);
  return put("agents", rec);
}

export async function pushToEleven(rec: AgentRecord) {
  if (usesSarvam()) return void refreshSync(rec);
  if (!env.hasEleven) {
    rec.syncError = "ELEVENLABS_API_KEY is not set";
    return;
  }
  try {
    const id = await syncAgent(rec);
    if (id !== rec.elevenAgentId) {
      rec.elevenAgentId = id;
      await setSetting(`agentmap:${id}`, rec.id);
    }
    rec.syncError = null;
  } catch (e) {
    rec.syncError = errText(e);
  }
}

export function newAgentRecord(ws: string, brief: string, config: AgentConfig): AgentRecord {
  const now = new Date().toISOString();
  const slug = `${config.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 30)}-${nanoid(5).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  return { id: `ag_${nanoid(10)}`, workspace: ws, slug, elevenAgentId: null, brief, config, versions: [], createdAt: now, updatedAt: now };
}
