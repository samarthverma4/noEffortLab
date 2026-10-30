import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // allowedHosts: let a cloudflared quick tunnel reach the dev server (ElevenLabs tools and webhooks).
  server: { port: 5173, allowedHosts: [".trycloudflare.com"], proxy: { "/api": "http://localhost:8787" } },
});
