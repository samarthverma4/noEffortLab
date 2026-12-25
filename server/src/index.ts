import { app, syncPublicUrl } from "./app.js";
import { storeBackend } from "./lib/store.js";
import { env, isPublicUrl, usesSarvam } from "./lib/env.js";

const port = Number(process.env.API_PORT || process.env.PORT || 8787);
app.listen(port, () => {
  console.log(`noEffortLabs API on :${port} (store: ${storeBackend()}, public URL: ${env.appUrl})`);
  if (!usesSarvam() && env.hasEleven && isPublicUrl()) syncPublicUrl().catch((e) => console.warn("Could not update ElevenLabs with the public URL:", e?.message ?? e));
});
