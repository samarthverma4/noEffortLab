# VoiceForge Bharat: build spec

Build Arena Hackathon, Problem Statement 2 (No-Code Voice AI Agent Builder, ElevenLabs mandatory).
Agreed in the planning interview on 30 Oct 2026. Covers PRD sections 1 to 11.

## Positioning
ElevenLabs already ships agent creation, testing and a receptionist product. VoiceForge Bharat does not rebuild them. It is an India-first orchestration layer on top of ElevenAgents for non-technical owners (Meera's dental clinic), and it adds:
1. A Hinglish voice interview that creates the agent ("Architect" meta-agent).
2. Synthetic Indian caller stress tests, a Readiness score and one-click fixes.
3. Industry compliance packs (TRAI calling hours, DPDP, AI disclosure).
4. Phone deployment, with a documented +91 production path.

Flow: Interview → Generate → Stress-test → Ship → Observe.

## Stack (MERN)
- `server/`: Node + Express (TypeScript, ESM), MongoDB (Atlas or local Docker) via Mongoose, with a JSON-file fallback for keyless local runs. Serves `/api/*` and, in production, the built client.
- `client/`: React (Vite + TypeScript), Tailwind, React Flow, `@elevenlabs/react` for live voice.
- One deploy (Render or Railway): Express serves the React build. MongoDB Atlas free tier.
- ElevenLabs: ElevenAgents API (agent CRUD, signed URLs, knowledge base, system tools, simulate-conversation, batch calling, Twilio + Exotel phone numbers, post-call webhook, conversation-initiation webhook), TTS (Flash for previews and live use, v4 for expressive mode), Scribe STT, voice library, Instant Voice Cloning.
- Claude Sonnet 5.5 for the builder: brief → config, chat edits, personas, judging, fix suggestions, call summaries. Structured outputs validated with zod; server-side refusal fallback on.
- Keys stay server-side in `.env`. The browser only receives short-lived signed URLs. Guest workspaces via an httpOnly cookie.

## Agent config (single source of truth)
A zod `AgentConfig` holds: name, use case, industry pack, persona, goals, flow steps (id, title, instruction, next), welcome message, guardrails, hand-off rules, languages, voice (id, model, expressive), tools, knowledge base docs, and success / data-collection criteria.
`compile(config)` turns it into an ElevenAgents payload: a sectioned system prompt, first message, language + language-detection tool, TTS settings, system tools (end_call, transfer_to_number, language_detection, voicemail_detection), webhook tools, KB attachments, and evaluation + data-collection criteria.
Every save creates a version (stored in Supabase).

## Lifecycle (PRD section 3 / 4)
| Stage | Built |
|---|---|
| Write (4.1) | One prompt box (1,000-character limit, example prompts), starters (Lead Generation, Appointments, Support, Negotiation, Collections), voice interview mode, generated config review screen |
| Voice layer (4.2) | Voice browser filtered by use case / language / gender / accent, with TTS previews; model picker (Flash vs v4) in plain words |
| Test (4.3) | Browser console using the `@elevenlabs/react` conversation hook: live transcript, agent replies, per-turn latency (user end of speech → first agent audio), tool-call log, interruptions, and mic / network error states |
| Refine (4.4) | Chat panel (Claude produces a config patch, shown as a diff, applied instantly), React Flow flow editor, form tabs (Persona, Voice, Languages, Guardrails, Tools, Knowledge) |
| Deploy (4.5) | Public test link `/talk/[slug]`, embeddable widget snippet, Twilio number linked through ElevenLabs native telephony, documented simulated phone flow + Exotel/Plivo SIP path for +91 |
| Observe (4.6) | Call list, transcript + audio, Claude summary, sentiment, outcome tags, "needs attention" flags; metrics (calls, average duration, resolution rate, bookings, flagged count); webhook ingestion + manual Sync |

## Advanced features (PRD section 5)
1. Multilingual: Indian + global languages, native language detection with mid-call switching, Hindi builder UI toggle.
2. Voice cloning: consent checkbox + randomised consent sentence read aloud and verified with Scribe; consent record stored.
3. Knowledge base: PDF / DOC / URL upload to the ElevenLabs KB, with RAG on.
4. Tools: Cal.com availability + booking, Slack alerts, generic outbound webhook. Google Calendar, HubSpot and WhatsApp shown as "coming soon".
5. Simulated testing: 6 to 8 Claude-generated Indian personas, run through the native simulation API (own text simulation as fallback), producing a Readiness score and one-click fixes.
6. Caller memory: running summary per phone number / widget visitor, injected through the conversation-initiation webhook as dynamic variables.
7. Guardrails: plain-language rule toggles + industry packs, enforced in the prompt and checked after each call by evaluation criteria.
8. Human hand-off: transfer_to_number + Slack alert, triggered when the caller asks, the agent's confidence is low, or rules match (pain, anger).
9. Bulk outbound: CSV upload, ElevenLabs batch calling, status tracking, TRAI 9 AM to 9 PM IST check.
10. Call screening: voicemail / screener detection with a one-line introduction, then end the call or leave a message.
11. Expressive mode: v4 with emotion tags per pack (empathetic for support, energetic for sales).

## Showcase agents
- Meera Dental Clinic (English + Hindi, price-list PDF, Cal.com booking, hand-off on pain).
- Kisan Sahayak farmer helpline (Hindi + one regional language, scheme FAQ KB, simple language) for the Social Impact and Multilingual tracks.

## Responsible AI
AI disclosure in every welcome message by default. No cloning without consent verification. Transcripts kept only per workspace, with a delete option. Privacy note on the public talk page.

## Deliverables (PRD section 9)
README (setup, architecture, ElevenLabs features used, AI assistance section), demo video script (2 to 4 minutes), 5 to 8 slide deck, live demo checklist.

## Build order
M0 scaffold + schema → M1 Write + voices → M2 Test console → M3 Refine → M4 Deploy → M5 Observe → M6 India layer (interview, stress test, packs, Hindi UI) → M7 bonus features → M8 deliverables. Commit after each milestone.

## Cut order if behind (first cut first)
Call screening → bulk CSV campaigns → caller memory → voice cloning → Cal.com tool → others.
Never cut: multilingual, knowledge base, guardrails, human hand-off, synthetic testing, expressive mode.

## Needed from the user
- `.env` (see `.env.example`): `ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY`, `MONGODB_URI`, `APP_URL`, optional Cal.com, Slack, Twilio / Exotel credentials.
- `gh` CLI is not installed: install it or create the GitHub repo yourself.
- The real submission deadline (planning assumes about 48 hours).
