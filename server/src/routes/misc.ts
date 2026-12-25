import { Router } from "express";
import multer from "multer";
import { architectAgentId } from "../lib/architect.js";
import { eleven, errText, sessionCredentials } from "../lib/eleven.js";
import { transcribe } from "../lib/sarvam.js";
import { builderModel, builderProvider, hasBuilder } from "../lib/builder.js";
import { env, isPublicUrl, usesSarvam } from "../lib/env.js";
import { startCall } from "../lib/livecall.js";
import { sessionVars } from "../lib/memory.js";
import { get, getSetting, storeBackend, type AgentRecord } from "../lib/store.js";
import { bad, h, refreshSync } from "../lib/server.js";

export const misc = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// What is configured; the UI explains missing pieces in plain words.
misc.get("/status", (_req, res) => {
  res.json({
    elevenlabs: env.hasEleven,
    calls: usesSarvam() ? "sarvam" : "elevenlabs",
    claude: hasBuilder(),
    builder: builderProvider() ? { provider: builderProvider(), model: builderModel() } : null,
    store: storeBackend(),
    publicUrl: isPublicUrl(),
    appUrl: env.appUrl,
    calcom: Boolean(env.calcomKey && env.calcomEventTypeId),
    slack: Boolean(env.slackWebhook),
  });
});

// Saaras: the "speak your brief" fallback when the Architect voice interview is unavailable.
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

// Connecting a number fails for a handful of ordinary reasons. Turn each into something the
// owner can act on; anything unrecognised falls back to the provider's own sentence.
export function phoneConnectError(provider: string, phoneNumber: string, raw: string): string {
  const name = provider === "exotel" ? "Exotel" : "Twilio";
  if (/not ?found|no such/i.test(raw)) {
    // The usual cause for +91: Twilio does not sell Indian voice numbers, Exotel does.
    if (provider !== "exotel" && phoneNumber.startsWith("+91"))
      return `${phoneNumber} is not in your Twilio account. Indian numbers normally come from Exotel: switch to the “Exotel (India +91)” tab above and connect it there. If it really is a Twilio number, check it is typed exactly as Twilio shows it, and that the Account SID and auth token belong to the account that owns it.`;
    return `${phoneNumber} is not in your ${name} account. Check it is typed exactly as ${name} shows it (with the country code), and that the credentials belong to the account that owns the number.`;
  }
  if (/already|in use|duplicate|exists/i.test(raw)) return `${phoneNumber} is already connected. Close this form and pick it from the list above.`;
  if (/auth|credential|unauthori[sz]ed|forbidden|invalid.*(sid|token|key)|(sid|token|key).*invalid/i.test(raw))
    return `${name} did not accept those credentials. Copy the SID and token again from the ${name} console, and make sure there are no extra spaces.`;
  if (/not a voice|voice.*not|sms only|capab/i.test(raw)) return `${phoneNumber} cannot take voice calls. Use a number with voice enabled in ${name}.`;
  return raw;
}

misc.post("/phone-numbers", h(async (req, res) => {
  const b = req.body ?? {};
  const phoneNumber = String(b.phoneNumber ?? "").replace(/[\s-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw bad("Number must include the country code, e.g. +14155550123 or +918047xxxxxx");
  const label = String(b.label || "noEffortLabs number");
  try {
    const r =
      b.provider === "exotel"
        ? await eleven().conversationalAi.phoneNumbers.create({
            provider: "exotel",
            phoneNumber,
            label,
            accountSid: b.accountSid,
            apiKey: b.apiKey,
            apiToken: b.apiToken,
            apiSubdomain: b.apiSubdomain || "api.exotel.com",
            appId: b.appId,
          })
        : await eleven().conversationalAi.phoneNumbers.create({ provider: "twilio", phoneNumber, label, sid: b.sid, token: b.token });
    res.json(r);
  } catch (e) {
    throw bad(phoneConnectError(String(b.provider ?? "twilio"), phoneNumber, errText(e)));
  }
}));

// Public share link (/talk/:slug) and the embeddable widget: only agents that are live.
misc.get("/public/:slug", h(async (req, res) => {
  const id = await getSetting<string>(`slug:${req.params.slug}`);
  const rec = id ? await get<AgentRecord>("agents", id) : null;
  if (!rec || (usesSarvam() ? refreshSync(rec).syncError : !rec.elevenAgentId)) throw bad("This assistant is not published.", 404);
  if (!req.query.session)
    return res.json({ name: rec.config.name, businessName: rec.config.businessName, languages: rec.config.languages, pack: rec.config.pack, welcome: rec.config.welcomeMessage, calls: usesSarvam() ? "sarvam" : "elevenlabs" });
  const visitor = typeof req.query.visitor === "string" ? req.query.visitor.slice(0, 64) : null;
  if (usesSarvam()) return res.json(await startCall(rec, visitor, req.query.channel === "widget" ? "widget" : "web"));
  res.json({ ...(await sessionCredentials(rec.elevenAgentId!)), dynamicVariables: await sessionVars(rec, visitor, req.query.channel === "widget" ? "widget" : "web") });
}));
