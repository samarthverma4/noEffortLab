import { nanoid } from "nanoid";
import { env } from "./env.js";
import { list, put, type AgentRecord, type BookingRecord } from "./store.js";

// What an agent can do during a call. ElevenLabs reaches these through routes/hooks.ts;
// Sarvam calls run them directly.

type Args = Record<string, unknown>;
type Result = Record<string, unknown>;
// Simulated calls get sandbox answers: nothing is booked, sent or relayed. The reply says so,
// so the agent (and the transcript) stay honest about it.
type IsTest = (tool: string) => boolean;
const real: IsTest = () => false;

const demoSlots = (date: string) => [10, 11, 12, 14, 15, 16, 17].map((hr) => `${date}T${String(hr).padStart(2, "0")}:00:00+05:30`);

// Real Cal.com slots when configured, otherwise a demo calendar (10:00-17:00 IST minus
// bookings already made) so the flow still works end to end.
export async function checkAvailability(agent: AgentRecord | null, args: Args, isTest = real): Promise<Result> {
  const date = String(args.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "date must be YYYY-MM-DD" };
  if (isTest("check_availability")) return { date, slots: demoSlots(date), timezone: "Asia/Kolkata", note: "Test call: these are sample slots, not the real calendar. Read times in 12-hour format.", sandbox: true };
  if (env.calcomKey && env.calcomEventTypeId) {
    const u = new URL("https://api.cal.com/v2/slots");
    for (const [k, v] of Object.entries({ eventTypeId: env.calcomEventTypeId, start: date, end: date, timeZone: "Asia/Kolkata" })) u.searchParams.set(k, v);
    const r = await fetch(u, { headers: { Authorization: `Bearer ${env.calcomKey}`, "cal-api-version": "2024-09-04" } });
    const j = (await r.json().catch(() => ({}))) as { data?: Record<string, { start: string }[]> };
    if (!r.ok) return { error: "Calendar is unavailable right now. Offer a callback." };
    return { date, slots: (j.data?.[date] ?? []).map((s) => s.start).slice(0, 8), timezone: "Asia/Kolkata" };
  }
  const taken = new Set(agent ? (await list<BookingRecord>("bookings", agent.workspace, (b) => b.agentId === agent.id)).map((b) => b.start) : []);
  return { date, slots: demoSlots(date).filter((s) => !taken.has(s)), timezone: "Asia/Kolkata", note: "Read times in 12-hour format, e.g. 'eleven in the morning'." };
}

export async function bookAppointment(agent: AgentRecord | null, args: Args, isTest = real): Promise<Result> {
  if (!agent) return { error: "unknown agent" };
  const { start, name, phone, reason } = args as Record<string, string | undefined>;
  if (!start || !name || !phone) return { error: "start, name and phone are required" };
  if (isTest("book_appointment")) return { booked: true, confirmation: `TEST-${nanoid(4).toUpperCase()}`, start, name, note: "Test call: nothing was actually booked.", sandbox: true };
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
    if (!r.ok) return { error: "That slot could not be booked. Offer another time." };
    source = "calcom";
  }
  const b: BookingRecord = { id: `bk_${nanoid(8)}`, workspace: agent.workspace, agentId: agent.id, start, name, phone, reason, source, createdAt: new Date().toISOString() };
  await put("bookings", b);
  return { booked: true, confirmation: b.id.slice(3).toUpperCase(), start, name };
}

// Slack incoming webhook.
export async function notifyOwner(agent: AgentRecord | null, args: Args, isTest = real): Promise<Result> {
  const { message, urgency = "medium" } = args;
  if (!message) return { error: "message is required" };
  if (isTest("notify_owner")) return { sent: false, note: "Test call: the owner was not alerted. Tell the caller the team will call back.", sandbox: true };
  if (!env.slackWebhook) return { sent: false, note: "Owner alerts are not connected; tell the caller the team will call back." };
  const icon = urgency === "high" ? ":rotating_light:" : urgency === "low" ? ":information_source:" : ":bell:";
  const r = await fetch(env.slackWebhook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: `${icon} *${agent?.config.name ?? "Voice agent"}*: ${String(message).slice(0, 500)}` }),
  });
  return { sent: r.ok };
}

// Zapier-style outbound webhook: forwarded to the owner's URL so it never sees our tool secret.
export async function relay(agent: AgentRecord | null, name: string, details: Args, isTest = real): Promise<Result> {
  const t = agent?.config.tools.find((x) => x.kind === "webhook" && x.name === name && x.enabled);
  if (!t?.url || !/^https:\/\//.test(t.url)) return { error: "tool not configured" };
  if (isTest(t.name!)) return { delivered: false, note: "Test call: nothing was sent to the owner's system.", sandbox: true };
  const r = await fetch(t.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tool: t.name, agent: agent!.config.name, at: new Date().toISOString(), ...details }),
  }).catch(() => null);
  return { delivered: Boolean(r?.ok) };
}

export function runTool(agent: AgentRecord, name: string, args: Args): Promise<Result> {
  if (name === "check_availability") return checkAvailability(agent, args);
  if (name === "book_appointment") return bookAppointment(agent, args);
  if (name === "notify_owner") return notifyOwner(agent, args);
  return relay(agent, name, args);
}
