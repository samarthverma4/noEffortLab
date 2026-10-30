import { Router } from "express";
import multer from "multer";
import { architectAgentId } from "../lib/architect.js";
import { eleven, sessionCredentials, transcribe } from "../lib/eleven.js";
import { builderModel, builderProvider, hasBuilder } from "../lib/builder.js";
import { env, isPublicUrl } from "../lib/env.js";
import { sessionVars } from "../lib/memory.js";
import { get, getSetting, storeBackend, type AgentRecord } from "../lib/store.js";
import { bad, h } from "../lib/server.js";

export const misc = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// What is configured; the UI explains missing pieces in plain words.
misc.get("/status", (_req, res) => {
  res.json({
    elevenlabs: env.hasEleven,
    claude: hasBuilder(),
    builder: builderProvider() ? { provider: builderProvider(), model: builderModel() } : null,
    store: storeBackend(),
    publicUrl: isPublicUrl(),
    appUrl: env.appUrl,
    calcom: Boolean(env.calcomKey && env.calcomEventTypeId),
    slack: Boolean(env.slackWebhook),
  });
});

// Scribe: the "speak your brief" fallback when the Architect voice interview is unavailable.
misc.post("/stt", upload.single("audio"), h(async (req, res) => {
  if (!req.file || req.file.size < 1000) throw bad("No audio received. Check your microphone.");
  const f = new File([new Uint8Array(req.file.buffer)], req.file.originalname || "audio.webm", { type: req.file.mimetype });
  res.json(await transcribe(f, typeof req.body?.language === "string" ? req.body.language : undefined));
}));

// Voice interview that writes the brief.
misc.get("/architect/session", h(async (_req, res) => {
  if (!env.hasEleven) throw bad("ELEVENLABS_API_KEY is not set on the server.", 500);
  res.json(await sessionCredentials(await architectAgentId()));
}));

// Phone numbers on the ElevenLabs account (Twilio or Exotel).
misc.get("/phone-numbers", h(async (_req, res) => {
  const nums = await eleven().conversationalAi.phoneNumbers.list();
  res.json(nums.map((n) => ({ id: n.phoneNumberId, number: n.phoneNumber, label: n.label, provider: n.provider, agentId: (n as { assignedAgent?: { agentId?: string } }).assignedAgent?.agentId ?? null })));
}));

misc.post("/phone-numbers", h(async (req, res) => {
  const b = req.body ?? {};
  if (!/^\+[1-9]\d{7,14}$/.test(String(b.phoneNumber ?? ""))) throw bad("Number must include the country code, e.g. +14155550123 or +918047xxxxxx");
  const label = String(b.label || "noEffortLabs number");
  const r =
    b.provider === "exotel"
      ? await eleven().conversationalAi.phoneNumbers.create({
          provider: "exotel",
          phoneNumber: b.phoneNumber,
          label,
          accountSid: b.accountSid,
          apiKey: b.apiKey,
          apiToken: b.apiToken,
          apiSubdomain: b.apiSubdomain || "api.exotel.com",
          appId: b.appId,
        })
      : await eleven().conversationalAi.phoneNumbers.create({ provider: "twilio", phoneNumber: b.phoneNumber, label, sid: b.sid, token: b.token });
  res.json(r);
}));

// Public share link (/talk/:slug) and the embeddable widget: only agents that are live.
misc.get("/public/:slug", h(async (req, res) => {
  const id = await getSetting<string>(`slug:${req.params.slug}`);
  const rec = id ? await get<AgentRecord>("agents", id) : null;
  if (!rec?.elevenAgentId) throw bad("This assistant is not published.", 404);
  if (!req.query.session)
    return res.json({ name: rec.config.name, businessName: rec.config.businessName, languages: rec.config.languages, pack: rec.config.pack, welcome: rec.config.welcomeMessage });
  const visitor = typeof req.query.visitor === "string" ? req.query.visitor.slice(0, 64) : null;
  res.json({ ...(await sessionCredentials(rec.elevenAgentId)), dynamicVariables: await sessionVars(rec, visitor, req.query.channel === "widget" ? "widget" : "web") });
}));
