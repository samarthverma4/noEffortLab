import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { nanoid } from "nanoid";
import { applyEdit, canReadPhotos, draftToConfig, hasBuilder, LlmDraftSchema, PHOTO_TYPES, readPhoto } from "../lib/builder.js";
import { eleven, listConversations, sessionCredentials } from "../lib/eleven.js";
import { ingestConversation } from "../lib/ingest.js";
import { finishIdleCalls, startCall } from "../lib/livecall.js";
import { pickVoice } from "../lib/sarvam.js";
import { designAgent } from "../lib/welcome.js";
import { sessionVars } from "../lib/memory.js";
import { runStressTest } from "../lib/stress.js";
import { getPack } from "../lib/packs.js";
import { createSample } from "../lib/samples.js";
import { getSim, startSim } from "../lib/simcall.js";
import { AgentConfig, BRIEF_MAX } from "../lib/schema.js";
import { env, usesSarvam } from "../lib/env.js";
import { get, list, put, remove, setSetting, type AgentRecord, type BookingRecord, type CallRecord, type CampaignRecord, type StressReport } from "../lib/store.js";
import { bad, h, loadAgent, newAgentRecord, pushToEleven, refreshSync, saveConfig, workspace } from "../lib/server.js";

export const agents = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// ---------- Write ----------

agents.get("/", h(async (_req, res) => {
  const all = await list<AgentRecord>("agents", workspace(res));
  res.json(all.map(refreshSync).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
}));

// Step 1 of creation: brief -> structured design, nothing created yet. The client shows it in
// the configuration workspace for the owner to review and edit.
agents.post("/draft", h(async (req, res) => {
  const parsed = z.object({ brief: z.string().min(10).max(BRIEF_MAX) }).safeParse(req.body);
  if (!parsed.success) throw bad(`Describe your agent in 10 to ${BRIEF_MAX} characters.`);
  if (!hasBuilder()) throw bad("No builder model is configured: set the Sarvam, Azure OpenAI or Anthropic variables in .env.", 500);
  res.json(await designAgent(parsed.data.brief));
}));

// Step 2: create the agent from the reviewed draft (or, for API callers, straight from a brief).
agents.post("/", h(async (req, res) => {
  const parsed = z.object({ brief: z.string().min(10).max(BRIEF_MAX), draft: LlmDraftSchema.optional() }).safeParse(req.body);
  if (!parsed.success) throw bad(`Describe your agent in 10 to ${BRIEF_MAX} characters.`);
  if (!usesSarvam() && !env.hasEleven) throw bad("Set the Sarvam key on the server to create agents.", 500);
  if (!parsed.data.draft && !hasBuilder()) throw bad("No builder model is configured: set the Sarvam, Azure OpenAI or Anthropic variables in .env.", 500);
  const draft = parsed.data.draft ?? (await designAgent(parsed.data.brief));
  if (!draft.languages.length) draft.languages = ["en"];
  if (!draft.goals.filter(Boolean).length) throw bad("Add at least one thing the agent should do.");
  const voice = await pickVoice(draft.voiceStyle, draft.languages);
  const rec = newAgentRecord(workspace(res), parsed.data.brief, draftToConfig(draft, voice));
  await pushToEleven(rec);
  await put("agents", rec);
  await setSetting(`slug:${rec.slug}`, rec.id);
  res.json(rec);
}));

agents.get("/:id", h(async (req, res) => res.json(await loadAgent(res, req.params.id))));

// Form and flow editors save the whole config.
agents.put("/:id", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const parsed = AgentConfig.safeParse(req.body?.config);
  if (!parsed.success) throw bad(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  res.json(await saveConfig(rec, parsed.data, req.body?.note ?? "Edited in the editor"));
}));

// Sidebar menu: rename, pin, archive, lock. Rename is a real edit (pushed live, versioned);
// the flags are housekeeping and do not touch the agent or its "last edited" order.
agents.patch("/:id", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const parsed = z
    .object({ name: z.string().trim().min(1).max(80).optional(), pinned: z.boolean().optional(), archived: z.boolean().optional(), locked: z.boolean().optional() })
    .safeParse(req.body);
  if (!parsed.success) throw bad("Give the agent a name between 1 and 80 characters.");
  const { name, ...flags } = parsed.data;
  // Unlocking first lets "unlock and rename" in one request work.
  if (flags.locked === false) rec.locked = false;
  if (name !== undefined && name !== rec.config.name) await saveConfig(rec, { ...rec.config, name }, `Renamed to ${name}`);
  Object.assign(rec, flags);
  res.json(await put("agents", rec));
}));

agents.delete("/:id", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  if (rec.elevenAgentId && env.hasEleven) await eleven().conversationalAi.agents.delete(rec.elevenAgentId).catch(() => {});
  await remove("agents", rec.id);
  res.json({ ok: true });
}));

// ---------- Simulated call (AI customer vs the live agent, in the browser) ----------

agents.post("/:id/simcall", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  if (!rec.elevenAgentId) throw bad(rec.syncError ? `Agent is not live yet: ${rec.syncError}` : "Agent is not live yet", 409);
  if (!hasBuilder()) throw bad("Test calls need the builder model: set the Sarvam, Azure OpenAI or Anthropic variables in .env.", 500);
  res.json({ id: startSim(rec).id });
}));

// Server-sent events: participants, status, turns, PCM audio, tool use, end.
agents.get("/:id/simcall/:sid/events", h(async (req, res) => {
  const sim = getSim(req.params.sid, await loadAgent(res, req.params.id));
  if (!sim) throw bad("This test call has ended.", 404);
  sim.attach(res);
}));

// The browser finished playing a customer line, so the agent may hear it now.
agents.post("/:id/simcall/:sid/played", h(async (req, res) => {
  const sim = getSim(req.params.sid, await loadAgent(res, req.params.id));
  res.json({ ok: Boolean(sim?.played(Number(req.body?.turn))) });
}));

agents.delete("/:id/simcall/:sid", h(async (req, res) => {
  getSim(req.params.sid, await loadAgent(res, req.params.id))?.end("stopped");
  res.json({ ok: true });
}));

agents.post("/:id/simcall/:sid/review", h(async (req, res) => {
  const sim = getSim(req.params.sid, await loadAgent(res, req.params.id));
  if (!sim) throw bad("This test call is no longer available.", 404);
  res.json(await sim.review());
}));

// ---------- Refine ----------

// "Make the welcome message shorter and warmer" -> new config, saved and pushed live.
agents.post("/:id/edit", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const instruction = String(req.body?.instruction ?? "").trim();
  if (instruction.length < 2 || instruction.length > 1000) throw bad("Type what you want to change.");
  const before = rec.config;
  const r = await applyEdit(before, instruction);
  const voice = r.voiceChange ? await pickVoice(r.draft.voiceStyle, r.draft.languages) : { id: before.voice.id, name: before.voice.name };
  const next = draftToConfig(r.draft, voice, before);
  next.voice.speed = Math.min(1.2, Math.max(0.7, r.speed || before.voice.speed));
  const saved = await saveConfig(rec, next, instruction);
  res.json({ agent: saved, summary: r.summary, before });
}));

// Undo: restore a previous version (0 = most recent).
agents.post("/:id/restore", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const v = rec.versions[Number(req.body?.index ?? 0)];
  if (!v) throw bad("No earlier version");
  res.json(await saveConfig(rec, v.config, `Restored version from ${new Date(v.at).toLocaleString("en-IN")}`));
}));

// Knowledge base: file (PDF, DOCX, TXT...), photo (read into text), URL or pasted text -> ElevenLabs KB.
agents.post("/:id/knowledge", upload.single("file"), h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  if (usesSarvam()) throw bad("Documents can't be used on Sarvam calls yet. For now, put prices and timings in the agent's steps or goals.");
  const kb = eleven().conversationalAi.knowledgeBase.documents;
  let doc: { id: string; name: string; type: "file" | "url" | "text" };
  if (req.file && (PHOTO_TYPES as readonly string[]).includes(req.file.mimetype)) {
    if (!canReadPhotos()) throw bad("Photos can't be read with the current builder model. Upload a PDF or text file instead.");
    const name = req.file.originalname.slice(0, 80);
    const text = await readPhoto(req.file.buffer, req.file.mimetype as (typeof PHOTO_TYPES)[number]);
    if (!text) throw bad(`Couldn't read any prices, timings or other details in ${name}. Try a sharper photo.`);
    const r = await kb.createFromText({ text: text.slice(0, 100_000), name });
    doc = { id: r.id, name, type: "text" };
  } else if (req.file) {
    const name = req.file.originalname.slice(0, 80);
    const r = await kb.createFromFile({ file: new File([new Uint8Array(req.file.buffer)], name, { type: req.file.mimetype }), name });
    doc = { id: r.id, name, type: "file" };
  } else if (req.body?.url) {
    if (!/^https?:\/\//.test(req.body.url)) throw bad("Enter a full web address starting with https://");
    const r = await kb.createFromUrl({ url: req.body.url, name: String(req.body.url).slice(0, 80) });
    doc = { id: r.id, name: String(req.body.url).slice(0, 80), type: "url" };
  } else if (req.body?.text) {
    const name = String(req.body.name || "Notes").slice(0, 80);
    const r = await kb.createFromText({ text: String(req.body.text).slice(0, 100_000), name });
    doc = { id: r.id, name, type: "text" };
  } else throw bad("Upload a file, a web address, or some text.");
  const config = { ...rec.config, knowledge: [...rec.config.knowledge, doc] };
  res.json(await saveConfig(rec, config, `Added knowledge: ${doc.name}`));
}));

agents.delete("/:id/knowledge/:docId", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const config = { ...rec.config, knowledge: rec.config.knowledge.filter((k) => k.id !== req.params.docId) };
  const saved = await saveConfig(rec, config, "Removed a knowledge document");
  if (env.hasEleven) await eleven().conversationalAi.knowledgeBase.documents.delete(req.params.docId, { force: true }).catch(() => {});
  res.json(saved);
}));

// ---------- Test ----------

// Signed URL for the in-browser test console. The API key never reaches the client.
agents.get("/:id/session", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const visitor = typeof req.query.visitor === "string" ? req.query.visitor : null;
  if (usesSarvam()) {
    if (rec.syncError) throw bad(rec.syncError, 409);
    return res.json(await startCall(rec, visitor, "test"));
  }
  if (!rec.elevenAgentId) throw bad(rec.syncError ? `Agent is not live yet: ${rec.syncError}` : "Agent is not live yet", 409);
  const channel = req.query.channel === "phone" ? "phone_sim" : "test";
  res.json({ ...(await sessionCredentials(rec.elevenAgentId)), dynamicVariables: await sessionVars(rec, visitor, channel) });
}));

// Stress test runs in the background; the client polls.
const jobs = new Map<string, { done: number; total: number; error?: string; running: boolean }>();

agents.post("/:id/stress", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  if (!hasBuilder()) throw bad("No builder model is configured: set the Sarvam, Azure OpenAI or Anthropic variables in .env.", 500);
  if (jobs.get(rec.id)?.running) return res.json(jobs.get(rec.id));
  const job = { done: 0, total: Number(req.body?.count ?? 6), running: true } as { done: number; total: number; error?: string; running: boolean };
  jobs.set(rec.id, job);
  runStressTest(rec, Math.min(8, Math.max(3, job.total)), (d, t) => Object.assign(job, { done: d, total: t }))
    .then(async (report: StressReport) => {
      const fresh = (await get<AgentRecord>("agents", rec.id)) ?? rec;
      fresh.readiness = report;
      await put("agents", fresh);
    })
    .catch((e) => (job.error = e instanceof Error ? e.message : String(e)))
    .finally(() => (job.running = false));
  res.json(job);
}));

agents.get("/:id/stress", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  res.json({ job: jobs.get(rec.id) ?? null, report: rec.readiness ?? null });
}));

// ---------- Observe ----------

agents.get("/:id/calls", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const calls = await list<CallRecord>("calls", rec.workspace, (c) => c.agentId === rec.id);
  const bookings = await list<BookingRecord>("bookings", rec.workspace, (b) => b.agentId === rec.id);
  res.json({ calls: calls.sort((a, b) => b.startedAt.localeCompare(a.startedAt)), bookings });
}));

// "Sync" pulls finished conversations from ElevenLabs (works on localhost without the webhook), or
// on Sarvam saves calls whose browser closed without hanging up.
agents.post("/:id/calls/sync", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  if (usesSarvam()) {
    const added = await finishIdleCalls(rec);
    return res.json({ added, total: added });
  }
  if (!rec.elevenAgentId) throw bad("Agent is not live yet", 409);
  const convs = await listConversations(rec.elevenAgentId);
  let added = 0;
  for (const c of convs) {
    if (await get("calls", c.conversationId)) continue;
    if (await ingestConversation(c.conversationId, rec, false)) added++;
  }
  res.json({ added, total: convs.length });
}));

// Privacy: the owner can delete a transcript (ours and ElevenLabs').
agents.delete("/:id/calls/:callId", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const call = await get<CallRecord>("calls", req.params.callId);
  if (!call || call.agentId !== rec.id) throw bad("Call not found", 404);
  await remove("calls", call.id);
  if (env.hasEleven && !call.id.startsWith("sv_")) await eleven().conversationalAi.conversations.delete(call.id).catch(() => {});
  res.json({ ok: true });
}));

// ---------- Deploy: phone ----------

agents.post("/:id/phone", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const phoneNumberId = String(req.body?.phoneNumberId ?? "");
  if (!rec.elevenAgentId) throw bad("Agent is not live yet", 409);
  if (!phoneNumberId) throw bad("Pick a phone number");
  await eleven().conversationalAi.phoneNumbers.update(phoneNumberId, { agentId: rec.elevenAgentId });
  rec.phoneNumberId = phoneNumberId;
  await put("agents", rec);
  res.json(rec);
}));

const E164 = /^\+[1-9]\d{7,14}$/;

agents.post("/:id/call", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const to = String(req.body?.to ?? "").replace(/[\s-]/g, "");
  if (!E164.test(to)) throw bad("Enter the number with country code, e.g. +919876543210");
  if (!rec.elevenAgentId || !rec.phoneNumberId) throw bad("Connect a phone number first", 409);
  const r = await eleven().conversationalAi.twilio.outboundCall({
    agentId: rec.elevenAgentId,
    agentPhoneNumberId: rec.phoneNumberId,
    toNumber: to,
    conversationInitiationClientData: { dynamicVariables: await sessionVars(rec, to, "phone") },
  });
  res.json(r);
}));

// ---------- Bulk outbound campaigns ----------

const istHour = (d: Date) => Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(d));

// TRAI / RBI calling windows: if now is outside the pack's window, schedule for the next window start.
export function nextAllowedTime(pack: string, now = new Date()): { at: Date; deferred: boolean; window: { start: number; end: number } } {
  const window = getPack(pack).outboundHours ?? { start: 9, end: 21 };
  const hr = istHour(now);
  if (hr >= window.start && hr < window.end) return { at: now, deferred: false, window };
  const ist = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const target = new Date(ist);
  target.setHours(window.start, 0, 0, 0);
  if (hr >= window.end) target.setDate(target.getDate() + 1);
  return { at: new Date(now.getTime() + (target.getTime() - ist.getTime())), deferred: true, window };
}

agents.get("/:id/campaigns", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const camps = await list<CampaignRecord>("campaigns", rec.workspace, (c) => c.agentId === rec.id);
  for (const c of camps.filter((c) => c.batchId && !["completed", "cancelled", "failed"].includes(c.status))) {
    try {
      const b = await eleven().conversationalAi.batchCalls.get(c.batchId!);
      c.status = String(b.status);
      c.recipients = c.recipients.map((r) => {
        const m = b.recipients.find((x) => x.phoneNumber === r.phone);
        return m ? { ...r, status: String(m.status), conversationId: m.conversationId } : r;
      });
      await put("campaigns", c);
    } catch {
      // keep last known status
    }
  }
  res.json(camps.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}));

agents.post("/:id/campaigns", h(async (req, res) => {
  const rec = await loadAgent(res, req.params.id);
  const body = z
    .object({ name: z.string().min(1).max(80), recipients: z.array(z.object({ phone: z.string(), name: z.string().optional() })).min(1).max(500), consent: z.literal(true) })
    .safeParse(req.body);
  if (!body.success) throw bad("Add a name, at least one number, and confirm the recipients agreed to be called.");
  const recipients = body.data.recipients.map((r) => ({ ...r, phone: r.phone.replace(/[\s-]/g, "") }));
  const invalid = recipients.filter((r) => !E164.test(r.phone));
  if (invalid.length) throw bad(`These numbers need a country code (+91...): ${invalid.slice(0, 5).map((r) => r.phone).join(", ")}`);
  const when = nextAllowedTime(rec.config.pack);
  const id = `cm_${nanoid(8)}`;
  const camp: CampaignRecord = {
    id,
    workspace: rec.workspace,
    agentId: rec.id,
    name: body.data.name,
    batchId: null,
    simulated: !(rec.elevenAgentId && rec.phoneNumberId),
    recipients: recipients.map((r) => ({ ...r, status: "pending" })),
    status: when.deferred ? "scheduled" : "pending",
    createdAt: new Date().toISOString(),
    scheduledFor: when.at.toISOString(),
  };
  if (!camp.simulated) {
    const b = await eleven().conversationalAi.batchCalls.create({
      callName: `${rec.config.name}: ${camp.name}`,
      agentId: rec.elevenAgentId!,
      agentPhoneNumberId: rec.phoneNumberId!,
      scheduledTimeUnix: when.deferred ? Math.floor(when.at.getTime() / 1000) : undefined,
      timezone: "Asia/Kolkata",
      recipients: recipients.map((r) => ({
        phoneNumber: r.phone,
        conversationInitiationClientData: { dynamicVariables: { caller_name: r.name ?? "", last_call_summary: "", ne_visitor: r.phone, ne_channel: "campaign", campaign_id: id } },
      })),
    });
    camp.batchId = b.id;
    camp.status = String(b.status);
  } else {
    camp.recipients = camp.recipients.map((r) => ({ ...r, status: "simulated" }));
    camp.status = "simulated";
  }
  await put("campaigns", camp);
  res.json({ campaign: camp, window: when.window, deferred: when.deferred });
}));

// "Try a sample assistant": explore every screen without writing a brief.
agents.post("/sample", h(async (_req, res) => {
  const voice = await pickVoice({ gender: "female", age: "young", accent: "indian", description: "warm" }, ["en"]).catch(() => ({ id: "", name: "Choose a voice" }));
  const rec = await createSample(workspace(res), voice);
  if (usesSarvam() || voice.id) await pushToEleven(rec);
  else rec.syncError = env.hasEleven ? "Pick a voice in Settings to put it live" : "ELEVENLABS_API_KEY is not set";
  await put("agents", rec);
  await setSetting(`slug:${rec.slug}`, rec.id);
  res.json(rec);
}));
