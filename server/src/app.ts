import express from "express";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";
import { agents } from "./routes/agents.js";
import { voices } from "./routes/voices.js";
import { live } from "./routes/live.js";
import { misc } from "./routes/misc.js";
import { hooks } from "./routes/hooks.js";
import { errorHandler, pushToEleven, workspaceCookie } from "./lib/server.js";
import { connectStore, getSetting, listAll, put, setSetting, storeBackend, type AgentRecord } from "./lib/store.js";
import { ensurePostCallWebhook } from "./lib/eleven.js";
import { COMPILE_VERSION } from "./lib/compile.js";
import { env, isPublicUrl, usesSarvam } from "./lib/env.js";

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// ElevenLabs -> us. Mounted before the JSON parser: the post-call webhook needs the raw body.
app.use("/api", hooks);

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use("/api", workspaceCookie);
app.use("/api/agents", agents);
app.use("/api/voices", voices);
app.use("/api/live", live);
app.use("/api", misc);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
app.use(errorHandler);

// Production: serve the built React app; client-side routing falls back to index.html.
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, "../../client/dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(clientDist, "index.html")));
}

await connectStore();

// On Vercel there is no listen(): each cold start re-checks that ElevenLabs points at this deploy.
if (process.env.VERCEL && !usesSarvam() && env.hasEleven && isPublicUrl()) {
  syncPublicUrl().catch((e) => console.warn("Could not update ElevenLabs with the public URL:", e?.message ?? e));
}

export default app;

// Agents carry our public URL (tools, caller-memory hook, post-call webhook). When it changes,
// for example a new cloudflared tunnel, re-push every agent so ElevenLabs reaches us again.
export async function syncPublicUrl() {
  const hook = await ensurePostCallWebhook();
  if (hook.id) console.log(`Post-call webhook ready (${hook.id})`);
  const last = await getSetting<string>("publicAppUrl");
  const compiled = await getSetting<string>("compileVersion");
  if (!hook.changed && last === env.appUrl && compiled === COMPILE_VERSION) return;
  const agents = (await listAll<AgentRecord>("agents")).filter((a) => a.elevenAgentId);
  for (const a of agents) {
    await pushToEleven(a);
    await put("agents", a);
  }
  await setSetting("publicAppUrl", env.appUrl);
  await setSetting("compileVersion", COMPILE_VERSION);
  console.log(`Updated ${agents.length} agent(s) on ElevenLabs to use ${env.appUrl}`);
}
