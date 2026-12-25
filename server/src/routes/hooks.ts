import express, { Router } from "express";
import { bookAppointment, checkAvailability, notifyOwner, relay } from "../lib/calltools.js";
import { eleven } from "../lib/eleven.js";
import { callerId, ingestConversation } from "../lib/ingest.js";
import { env } from "../lib/env.js";
import { get, getSetting, type AgentRecord, type CallerRecord } from "../lib/store.js";
import { agentByEleven, checkToolSecret, h } from "../lib/server.js";
import { simulationTool } from "../lib/simcall.js";

// Endpoints ElevenLabs calls: post-call webhook, conversation-initiation webhook, and the
// agents' webhook tools. Tool calls are authenticated with a shared secret header.
export const hooks = Router();

// Post-call webhook needs the raw body to verify the HMAC signature.
hooks.post("/webhooks/elevenlabs", express.text({ type: "*/*", limit: "5mb" }), h(async (req, res) => {
  const raw = typeof req.body === "string" ? req.body : "";
  const secret = env.webhookSecret || (await getSetting<string>("postCallWebhookSecret")) || "";
  let event: { type?: string; data?: { agent_id?: string; conversation_id?: string } };
  try {
    event = secret ? await eleven().webhooks.constructEvent(raw, req.get("elevenlabs-signature") ?? "", secret) : JSON.parse(raw);
    if (!secret) console.warn("Post-call webhook received without a secret configured: signature not verified");
  } catch {
    return res.status(401).json({ error: "invalid signature" });
  }
  if (event.type !== "post_call_transcription" || !event.data?.agent_id || !event.data.conversation_id) return res.json({ ignored: true });
  const rec = await agentByEleven(event.data.agent_id);
  if (!rec) return res.json({ ignored: "unknown agent" });
  // Ack fast; ElevenLabs retries slow webhooks.
  res.json({ ok: true });
  ingestConversation(event.data.conversation_id, rec).catch((e) => console.error("ingest failed", e));
}));

const guard = [express.json(), (req: express.Request, res: express.Response, next: express.NextFunction) => (checkToolSecret(req) ? next() : res.status(403).json({ error: "forbidden" }))];
const agentOf = (req: express.Request) => get<AgentRecord>("agents", String(req.query.agent ?? ""));

// Simulated calls are recognised by their conversation id and answered from a sandbox.
const isTest = (req: express.Request) => (tool: string) => Boolean(simulationTool(String(req.body?.ne_conversation ?? ""), tool));

// Caller memory: returns the caller's name and last-call summary as dynamic variables at call start.
hooks.post("/webhooks/init", ...guard, h(async (req, res) => {
  const rec = await agentOf(req);
  const key: string = req.body?.caller_id ?? req.body?.from_number ?? "";
  const caller = rec && key ? await get<CallerRecord>("callers", callerId(rec.id, key)) : null;
  res.json({
    type: "conversation_initiation_client_data",
    dynamic_variables: { caller_name: caller?.name ?? "", last_call_summary: caller?.summary ?? "", ne_visitor: key, ne_channel: "phone" },
  });
}));

hooks.post("/tools/calcom/availability", ...guard, h(async (req, res) => res.json(await checkAvailability(await agentOf(req), req.body ?? {}, isTest(req)))));
hooks.post("/tools/calcom/book", ...guard, h(async (req, res) => res.json(await bookAppointment(await agentOf(req), req.body ?? {}, isTest(req)))));
hooks.post("/tools/notify", ...guard, h(async (req, res) => res.json(await notifyOwner(await agentOf(req), req.body ?? {}, isTest(req)))));
hooks.post("/tools/relay/:name", ...guard, h(async (req, res) => {
  const { ne_conversation: _internal, ...details } = req.body ?? {};
  res.json(await relay(await agentOf(req), req.params.name, details, isTest(req)));
}));
