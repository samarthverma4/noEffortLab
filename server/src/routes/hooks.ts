import express, { Router } from "express";
import { nanoid } from "nanoid";
import { eleven } from "../lib/eleven.js";
import { callerId, ingestConversation } from "../lib/ingest.js";
import { env } from "../lib/env.js";
import { get, getSetting, list, put, type AgentRecord, type BookingRecord, type CallerRecord } from "../lib/store.js";
import { agentByEleven, checkToolSecret, h } from "../lib/server.js";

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

// Caller memory: returns the caller's name and last-call summary as dynamic variables at call start.
hooks.post("/webhooks/init", ...guard, h(async (req, res) => {
  const rec = await agentOf(req);
  const key: string = req.body?.caller_id ?? req.body?.from_number ?? "";
  const caller = rec && key ? await get<CallerRecord>("callers", callerId(rec.id, key)) : null;
  res.json({
    type: "conversation_initiation_client_data",
    dynamic_variables: { caller_name: caller?.name ?? "", last_call_summary: caller?.summary ?? "", vf_visitor: key, vf_channel: "phone" },
  });
}));

// check_availability: real Cal.com slots when configured, otherwise a demo calendar
// (10:00-17:00 IST minus bookings already made) so the flow still works end to end.
hooks.post("/tools/calcom/availability", ...guard, h(async (req, res) => {
  const date = String(req.body?.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.json({ error: "date must be YYYY-MM-DD" });
  const agent = await agentOf(req);
  if (env.calcomKey && env.calcomEventTypeId) {
    const u = new URL("https://api.cal.com/v2/slots");
    for (const [k, v] of Object.entries({ eventTypeId: env.calcomEventTypeId, start: date, end: date, timeZone: "Asia/Kolkata" })) u.searchParams.set(k, v);
    const r = await fetch(u, { headers: { Authorization: `Bearer ${env.calcomKey}`, "cal-api-version": "2024-09-04" } });
    const j = (await r.json().catch(() => ({}))) as { data?: Record<string, { start: string }[]> };
    if (!r.ok) return res.json({ error: "Calendar is unavailable right now. Offer a callback." });
    return res.json({ date, slots: (j.data?.[date] ?? []).map((s) => s.start).slice(0, 8), timezone: "Asia/Kolkata" });
  }
  const taken = new Set(agent ? (await list<BookingRecord>("bookings", agent.workspace, (b) => b.agentId === agent.id)).map((b) => b.start) : []);
  const slots = [10, 11, 12, 14, 15, 16, 17].map((hr) => `${date}T${String(hr).padStart(2, "0")}:00:00+05:30`).filter((s) => !taken.has(s));
  res.json({ date, slots, timezone: "Asia/Kolkata", note: "Read times in 12-hour format, e.g. 'eleven in the morning'." });
}));

hooks.post("/tools/calcom/book", ...guard, h(async (req, res) => {
  const agent = await agentOf(req);
  if (!agent) return res.json({ error: "unknown agent" });
  const { start, name, phone, reason } = req.body ?? {};
  if (!start || !name || !phone) return res.json({ error: "start, name and phone are required" });
  let source: BookingRecord["source"] = "demo";
  if (env.calcomKey && env.calcomEventTypeId) {
    const r = await fetch("https://api.cal.com/v2/bookings", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.calcomKey}`, "cal-api-version": "2024-08-13", "content-type": "application/json" },
      body: JSON.stringify({
        start: new Date(start).toISOString(),
        eventTypeId: Number(env.calcomEventTypeId),
        attendee: { name, email: process.env.CALCOM_ATTENDEE_EMAIL || "bookings@example.com", timeZone: "Asia/Kolkata", phoneNumber: phone },
        bookingFieldsResponses: { notes: `${reason ?? ""} (booked by voice agent, caller phone ${phone})` },
      }),
    });
    if (!r.ok) return res.json({ error: "That slot could not be booked. Offer another time." });
    source = "calcom";
  }
  const b: BookingRecord = { id: `bk_${nanoid(8)}`, workspace: agent.workspace, agentId: agent.id, start, name, phone, reason, source, createdAt: new Date().toISOString() };
  await put("bookings", b);
  res.json({ booked: true, confirmation: b.id.slice(3).toUpperCase(), start, name });
}));

// notify_owner: Slack incoming webhook.
hooks.post("/tools/notify", ...guard, h(async (req, res) => {
  const agent = await agentOf(req);
  const { message, urgency = "medium" } = req.body ?? {};
  if (!message) return res.json({ error: "message is required" });
  if (!env.slackWebhook) return res.json({ sent: false, note: "Owner alerts are not connected; tell the caller the team will call back." });
  const icon = urgency === "high" ? ":rotating_light:" : urgency === "low" ? ":information_source:" : ":bell:";
  const r = await fetch(env.slackWebhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: `${icon} *${agent?.config.name ?? "Voice agent"}*: ${String(message).slice(0, 500)}` }),
  });
  res.json({ sent: r.ok });
}));

// Zapier-style outbound webhook: forwarded to the owner's URL so it never sees our tool secret.
hooks.post("/tools/relay/:name", ...guard, h(async (req, res) => {
  const agent = await agentOf(req);
  const t = agent?.config.tools.find((x) => x.kind === "webhook" && x.name === req.params.name && x.enabled);
  if (!t?.url || !/^https:\/\//.test(t.url)) return res.json({ error: "tool not configured" });
  const r = await fetch(t.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tool: t.name, agent: agent!.config.name, at: new Date().toISOString(), ...req.body }),
  }).catch(() => null);
  res.json({ delivered: Boolean(r?.ok) });
}));

