import express from "express";
import cookieParser from "cookie-parser";
import path from "path";
import { fileURLToPath } from "url";
import { existsSync } from "fs";
import { agents } from "./routes/agents.js";
import { voices } from "./routes/voices.js";
import { misc } from "./routes/misc.js";
import { hooks } from "./routes/hooks.js";
import { errorHandler, workspaceCookie } from "./lib/server.js";
import { connectStore, storeBackend } from "./lib/store.js";
import { ensurePostCallWebhook } from "./lib/eleven.js";
import { env, isPublicUrl } from "./lib/env.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// ElevenLabs -> us. Mounted before the JSON parser: the post-call webhook needs the raw body.
app.use("/api", hooks);

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use("/api", workspaceCookie);
app.use("/api/agents", agents);
app.use("/api/voices", voices);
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

const port = Number(process.env.API_PORT || process.env.PORT || 8787);
await connectStore();
app.listen(port, () => {
  console.log(`VoiceForge Bharat API on :${port} (store: ${storeBackend()}, public URL: ${env.appUrl})`);
  if (env.hasEleven && isPublicUrl())
    ensurePostCallWebhook()
      .then((id) => id && console.log(`Post-call webhook ready (${id})`))
      .catch((e) => console.warn("Could not register post-call webhook:", e?.message ?? e));
});
