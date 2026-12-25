
// APP_URL wins; fall back to Vercel's production URL, then localhost.
function appUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:5173";
}

export const env = {
  appUrl: appUrl(),
  toolSecret: process.env.NOEFFORT_TOOL_SECRET || "dev-tool-secret-change-me",
  webhookSecret: process.env.ELEVENLABS_WEBHOOK_SECRET || "",
  calcomKey: process.env.CALCOM_API_KEY || "",
  calcomEventTypeId: process.env.CALCOM_EVENT_TYPE_ID || "",
  slackWebhook: process.env.SLACK_WEBHOOK_URL || "",
  sarvamKey: process.env.SARVAM_API_KEY || "",
  hasEleven: Boolean(process.env.ELEVENLABS_API_KEY),
};

// Calls and voices run on Sarvam whenever its key is set. VOICE_PROVIDER=elevenlabs goes back.
export const usesSarvam = () => Boolean(env.sarvamKey) && process.env.VOICE_PROVIDER !== "elevenlabs";

// ElevenLabs can only call tools / webhooks on a public URL.
export const isPublicUrl = () => !/localhost|127\.0\.0\.1/.test(env.appUrl);
