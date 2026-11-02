# noEffortLabs

**Describe a voice assistant in plain words, talk to it, fix it, and put it on a phone line. Built on ElevenLabs, made for India.**

Build Arena Hackathon, Problem Statement 2: No-Code Voice AI Agent Builder (ElevenLabs).

Meera runs a dental clinic. She types (or says, in Hindi) *"a friendly receptionist who speaks English and Hindi, books appointments, answers cleaning prices, and transfers to me if a patient is in pain"*. A minute later she is talking to it in the browser. She says *"make the welcome shorter"* and it changes. Six synthetic callers (an angry patient, a confused elderly caller, a fast Hinglish speaker, someone trying to trick it) test it and give her a readiness score with one-click fixes. She uploads her price list, connects her calendar, publishes it to her website and phone number, and the next morning sees transcripts, bookings, and one flagged call.

## What makes it different

ElevenLabs already lets developers build agents. noEffortLabs is the layer a non-technical owner in India needs on top:

1. **Speak your assistant into existence.** "Saathi", itself an ElevenLabs agent, interviews the owner in English, Hindi or Hinglish and hands the brief to the builder through a client tool.
2. **Readiness test before real callers.** the builder model writes Indian test personas; ElevenLabs' simulate-conversation API runs them against the live agent (tools mocked); the builder model grades each call; failures become one-click plain-language fixes.
3. **Industry compliance packs.** Healthcare, finance/collections, real estate, restaurants, education, e-commerce, civic. Each adds rules to the prompt, post-call checks (ElevenLabs evaluation criteria), expressive tone tags, and calling-hour limits (TRAI, RBI fair practices) for campaigns.
4. **India-ready deployment.** Web link, website widget, Twilio or **Exotel (+91)** numbers through ElevenLabs native telephony, and a simulated phone mode when no number is available.

## Features against the brief

| PRD item | Where |
|---|---|
| 4.1 Prompt-to-agent: one box, 1,000-char limit, examples, five use-case starters, structured editable config | Create page; `server/src/lib/claude.ts`, `schema.ts` |
| 4.2 ElevenAgents real-time voice; Flash and v4 TTS; Scribe STT; voice browse, filter, preview | `compile.ts`, `eleven.ts`, Settings → Voice |
| 4.3 Live test: mic, live transcript, per-turn response time, interruptions, tool calls | Talk & tweak; `client/src/lib/useVoiceSession.ts` |
| 4.4 Chat edits and visual editor | Chat panel (with undo and versions), React Flow canvas, form settings |
| 4.5 Share link, embeddable widget, phone (Twilio / Exotel) with outbound "call me", simulated phone flow | Share & phone; `client/public/widget.js` |
| 4.6 Calls, transcripts, AI summaries, metrics, flags | Calls tab; post-call webhook + manual sync; `ingest.ts` |
| 5.1 Multilingual: 10 Indian languages, language detection, mid-call switching, Hinglish mode, Hindi builder UI | `languages.ts`, `compile.ts`, `i18n.tsx` |
| 5.2 Voice cloning with consent: randomised sentence read aloud, verified with Scribe, consent record stored | Settings → Voice → Use my own voice; `routes/voices.ts` |
| 5.3 Knowledge base: PDF/DOCX/URL/text with RAG | Settings → Knowledge |
| 5.4 Actions: Cal.com booking (demo calendar fallback), Slack alerts, Zapier-style webhooks | `routes/hooks.ts` |
| 5.5 Automated simulated testing with synthetic callers | Readiness test; `stress.ts` |
| 5.6 Caller memory across calls | Conversation-initiation webhook + per-visitor dynamic variables; `memory.ts` |
| 5.7 Guardrails | Compliance packs, user rules, base rules, post-call evaluation |
| 5.8 Human hand-off | `transfer_to_number` system tool + Slack alert |
| 5.9 Bulk outbound campaigns from CSV with status tracking | Campaigns tab; ElevenLabs batch calling |
| 5.10 Call-screening awareness | Voicemail detection tool + one-line introduction rule |
| 5.11 Expressive mode | Eleven v4 with pack-specific audio tags |

## ElevenLabs features used

ElevenAgents (create/update, signed URLs, system tools: end call, language detection, transfer to number, voicemail detection; webhook and client tools; dynamic variables; language presets; Hinglish mode; knowledge base with RAG; evaluation criteria and data collection; simulate-conversation; batch calling; Twilio and Exotel phone numbers; post-call and conversation-initiation webhooks; conversation history), Text to Speech (Eleven Flash v2.5 for previews and live calls, Eleven v4 / v4 Turbo with expressive mode), Speech to Text (Scribe v2 for dictated briefs and consent verification), Voice Library search and adoption, Instant Voice Cloning.

## Architecture

```
React (Vite, Tailwind, React Flow, @elevenlabs/react)
   │  /api (cookie-scoped guest workspace)          ▲ live audio over WebSocket (signed URL)
   ▼                                                │
Express (TypeScript) ── MongoDB (agents, calls, callers, bookings, campaigns, consents)
   │  Builder model (Azure OpenAI GPT-6 Sol, or Claude Sonnet 5.5): brief → config, edits, personas, grading, fixes, call insights
   │  ElevenLabs SDK: agents, voices, TTS, STT, KB, phone, batch, simulation
   ▲
ElevenLabs → /api/webhooks/elevenlabs (post-call, HMAC verified)
           → /api/webhooks/init (caller memory)
           → /api/tools/* (Cal.com, Slack, relay; shared-secret header)
```

One `AgentConfig` (zod) is the single source of truth. Chat edits, the flow canvas and the forms all change it; `compile.ts` turns it into the ElevenAgents payload, and every save is versioned (undo restores the previous version). API keys never reach the browser: the client only gets short-lived signed URLs.

## Run it locally

Requirements: Node 22+, an ElevenLabs API key, and a builder model: an Azure OpenAI deployment (we use GPT-6 Sol) or an Anthropic API key. MongoDB is optional locally (without `MONGODB_URI` data goes to `server/.data/*.json`).

```bash
cp .env.example .env        # then fill in the keys
docker compose up -d mongo  # optional
npm install
npm run dev                 # UI on http://localhost:5173, API on :8787
```

Tools, webhooks and caller memory need a public URL that ElevenLabs can reach. For local testing, run a tunnel and set `APP_URL` to it:

```bash
cloudflared tunnel --url http://localhost:5173
```

No keys yet? Press **Try a sample clinic assistant** to explore every screen with sample data.

Tests: `npm test` (config compiler, disclosure, multilingual setup, tool auth, evaluation criteria, TRAI calling windows, consent matching).

## Deploy

One service: `npm run build`, then `node server/dist/index.js` serves the API and the React build on `$PORT`. `render.yaml` and `docker/Dockerfile` (build with `docker build -f docker/Dockerfile .`) are included; `vercel.json` deploys it on Vercel. Use MongoDB Atlas (free tier) for `MONGODB_URI`, and set `APP_URL` to the deployed URL; the server registers the ElevenLabs post-call webhook on start.

**Phone:** connect a Twilio number, or an Exotel number for India (+91), in Share & phone. Without a number, "Simulate a phone call" runs the same agent with phone settings, and calls are logged as phone tests.

## Responsible AI

- Every agent says it is an AI at the start of the call by default, and never claims to be human when asked.
- Voice cloning requires a consent checkbox plus the speaker reading a randomised sentence, verified by Scribe; the consent record is stored with the voice.
- Campaigns require confirmation that recipients agreed to be contacted, and calls are held to the pack's calling hours (IST).
- Transcripts can be deleted per call (here and on ElevenLabs). Caller memory can be switched off per agent.
- Pack rules block medical diagnosis, collection threats, investment promises, and requests for OTPs, PINs or Aadhaar.

## AI assistance

This project was built during the hackathon with AI help, disclosed here as required:

- **Claude Code (Claude Opus 5.5)** pair-programmed most of the code: the Express API, the ElevenAgents compiler, the React client, the tests, and this README, working from the team's spec (`docs/SPEC.md`) and decisions.
- **GPT-6 Sol (Azure OpenAI)** runs inside the product as the builder: it turns briefs into agent designs, applies edits, writes test personas, grades simulated calls and summarises real calls. Claude Sonnet 5.5 (Anthropic API) is supported as an alternative builder.
- The live caller conversations run on ElevenLabs ElevenAgents with the LLM selected in each agent's config.

## Licences

Code: MIT. Fonts: Inter, Geist Mono and Hind (SIL Open Font License), self-hosted via Fontsource. Icons: Lucide (ISC).
