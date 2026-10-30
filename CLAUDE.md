# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

noEffortLabs is a no-code voice-agent builder for non-technical Indian business owners, layered on
ElevenLabs ElevenAgents. An owner describes an agent in one sentence (typed, dictated, or through a
voice interview), watches the design fill itself in, talks to it, tests it against synthetic
callers, and ships it to a share link, a website widget, or a phone number.
`README.md` maps every PRD item to its file; `docs/SPEC.md` is the agreed build spec.

## Commands

```bash
npm install
npm run dev          # server (tsx watch, :8787) + client (vite, :5173) via concurrently
npm run build        # client (tsc -b + vite) then server (tsc)
npm start            # production: node server/dist/index.js serves API + client/dist on $PORT
npm run typecheck    # both workspaces
npm test             # server tests only (node:test via tsx)
npm run lint -w client
```

Single test: `npx tsx --test --test-name-pattern "calling window" server/test/core.test.ts`
(run from the repo root; the suite is one file, `server/test/core.test.ts`).

Env lives in a single root `.env` (see `.env.example`); both workspaces load it with
`--env-file-if-exists=../.env`. Without `MONGODB_URI` the store writes JSON to `server/.data/`,
so the app runs with only `ELEVENLABS_API_KEY` plus one builder model.

**ElevenLabs needs a publicly reachable `APP_URL`** for webhook tools, caller memory and the
post-call webhook. Locally: `cloudflared tunnel --url http://localhost:5173`, then set `APP_URL`
to that host and restart the server — on boot it re-registers the post-call webhook and re-pushes
every agent so ElevenLabs points at the new address (`syncPublicUrl` in `server/src/index.ts`).
`client/vite.config.ts` allows `.trycloudflare.com` hosts for this.

## Architecture

```
client/  React 19 + Vite + Tailwind 4 + React Flow + @elevenlabs/react
server/  Express 5 (TypeScript, ESM) + Mongoose/JSON store + ElevenLabs SDK + builder LLM
```

### AgentConfig is the single source of truth
`server/src/lib/schema.ts` defines the zod `AgentConfig`. Chat edits, the React Flow canvas and the
settings forms all mutate that one object; `server/src/lib/compile.ts` turns it into the
ElevenAgents create/update payload. Anything an agent does must be expressible in `AgentConfig`.

The client imports from `server/src/lib/` by relative path — types (`api.ts`) and also runtime
values (`packs.ts`, `languages.ts`, `schema.ts`). Those modules must stay browser-safe: no node
imports, no env access.

### Two different LLMs
- **Builder model** (`server/src/lib/builder.ts`): ours, never talks to callers. Brief → draft,
  plain-language edits, photo transcription, test personas, grading, simulated-call lines, call
  summaries. Provider is Azure OpenAI or Anthropic, chosen by `BUILDER_LLM` with auto-fallback;
  both go through one `structured()` helper that parses into a zod schema. Structured-output
  schemas use **arrays of `{key, value}`, never records** (e.g. `welcomeTranslations`), converted
  in `draftToConfig`.
- **Conversation LLM**: `config.llm` (default `gemini-3.5-flash`), runs inside ElevenAgents.

### Creating an agent is two steps
`POST /agents/draft` returns an `LlmDraft` and creates nothing. The client reviews it in
`components/builder/ConfigWorkspace.tsx`, then `POST /agents` takes `{ brief, draft }` and builds
the real agent. The draft's `unspecified[]` lists what the owner never actually said, so the UI can
ask them to confirm those fields instead of silently accepting a guess.
`components/builder/draftForm.ts` owns the `Draft ↔ Form` mapping and the fill plan; fields the
workspace does not show pass through untouched.

`pages/Create.tsx` is a stage machine: `describe → conversation → extracting → filling → review →
creating`. "filling" is the animated auto-fill (ghost cursor writing into the form); the owner can
take over at any point, which completes the remaining real values at once.

### Save path (every config change)
`saveConfig` in `server/src/lib/server.ts`: refuse if `rec.locked` (423) → zod-parse → prepend to
`rec.versions` (cap 30, powers undo) → `pushToEleven` → persist. ElevenLabs failures are **stored
on the record as `syncError`, never thrown** — the owner must not lose an edit because the upstream
API rejected it. The Studio header surfaces `syncError`.

`PATCH /agents/:id` is sidebar housekeeping (rename, pin, archive, lock). Rename goes through
`saveConfig`; the flags do not touch ElevenLabs or the "last edited" order.

### compile.ts invariants (learned from live API errors; tests guard them)
- System tools (`end_call`, `language_detection`, `voicemail_detection`, `transfer_to_number`) go in
  the **same `tools` array** as webhook tools: sending inline tools replaces the whole tool set and
  clears `built_in_tools`.
- `prune()` strips `undefined`/`null` before sending; the API rejects nulls for optional objects.
- `ttsModel()` downgrades/upgrades the model because ElevenLabs only accepts English-first agents on
  English-only Flash/Turbo v2 or on v4.
- AI disclosure is appended to the welcome message unless already present.
- `BACKCHANNELS` (`interruptionIgnoreTerms`) stop "ok" / "haan" / "ठीक है" from cutting the agent off.
- **Bump `COMPILE_VERSION`** whenever compiled output changes in a way live agents must pick up;
  the server re-pushes every agent on the next start when it differs from the stored value.

### Store
`server/src/lib/store.ts` is a tiny document store over MongoDB (`nel_*` collections, `_id` = our
id) or JSON files, same API either way. Every record carries a `workspace`; `list()` scopes by it
and `loadAgent()` rejects cross-workspace reads. Browsers get an httpOnly `ne_ws` guest workspace
cookie (`workspaceCookie`). Global singletons live in the `settings` collection under
`workspace: "_system"` — `slug:<slug>`, `agentmap:<elevenAgentId>`, `postCallWebhook*`,
`publicAppUrl`, `compileVersion`, `architect`.

### Inbound from ElevenLabs (`server/src/routes/hooks.ts`)
Mounted **before `express.json()`** in `index.ts`: the post-call webhook verifies an HMAC over the
raw body. Webhook tools and the conversation-initiation webhook authenticate with the
`x-noeffort-secret` header (`NOEFFORT_TOOL_SECRET`) and identify the agent via `?agent=<our id>`.
Every tool body also carries `ne_conversation` (filled by ElevenLabs from
`system__conversation_id`, never by the model) so a tool call from a simulated call can be answered
from a sandbox instead of booking, alerting or relaying for real.

All finished calls — webhook or manual "Sync" — go through the single `ingestConversation` path
(`lib/ingest.ts`): native ElevenLabs analysis + builder-model insights → call record → caller
memory → Slack alert. Calls with `ne_channel: "simulation"` are dropped there.

### Simulated call (`server/src/lib/simcall.ts` + `components/studio/SimCallModal.tsx`)
An AI customer phones the owner's **real** live agent. The business side is the agent itself over
the same conversation WebSocket the widget uses; the customer side is the builder model (what to
say) plus ElevenLabs TTS in a different account voice. Both sides stream to the browser as 16 kHz
PCM over SSE. Pacing is the subtle part: agent audio arrives faster than real time and an early user
turn reads as an interruption, so the next customer line is only delivered after the browser posts
`/simcall/:sid/played` for the previous one — which is also what makes pause/resume work. One
simulated call per agent at a time; nothing it does is real.

### Live voice in the browser
`sessionCredentials()` returns a WebRTC token *and* a signed WebSocket URL; `useVoiceSession.ts`
prefers WebRTC (echo cancellation, noise suppression) and falls back to the WebSocket only if
WebRTC fails before connecting. v4 expressive audio tags (`[warmly]`) are stripped from transcripts
on both sides — they steer the voice, they are not words.

### Everything degrades instead of failing
These fallbacks are deliberate; preserve them when changing those paths.
No keys → "Try a sample clinic assistant" (`lib/samples.ts`) · no Cal.com key → demo calendar in
`/tools/calcom/availability` · simulate-conversation unavailable → text-only simulation in
`simulateText` · no phone number → simulated campaign / simulated phone call · voice library
unavailable → account voices (`recommendVoice`).

### Readiness test
`lib/stress.ts`: builder model writes Indian personas → ElevenLabs `simulateConversation` against
the live agent with mocked tools → builder model grades each call (it is given the knowledge-base
text and the agent's real `capabilities()`, so it does not penalise the agent for things it cannot
do) → score + one-click fixes, each fix being a plain-language instruction fed back through
`/edit`. Jobs are tracked in an **in-memory `Map` in `routes/agents.ts`** and lost on restart; the
client polls `GET /agents/:id/stress`.

### Compliance packs
`lib/packs.ts` is the one place industry behaviour lives: prompt rules, post-call evaluation
criteria, expressive audio tags, and `outboundHours` (TRAI/RBI windows enforced by
`nextAllowedTime` in `routes/agents.ts`, IST).

### Client state
There is no store library. `lib/agentEvents.ts` is a window-event bus: the sidebar, Agents page and
Studio each hold their own copy of an agent, and whoever changes one calls `emitAgent` so the others
update without refetching. `components/Shell.tsx` owns the collapsible sidebar and exposes
`TopCenter`, a portal that lets a page put a control in the middle of the top bar.

## Conventions

- **Plain language in anything a user sees.** Error strings, UI copy and the Saathi/architect prompt
  avoid "prompt", "LLM", "webhook", "API". Server errors are written to be shown verbatim
  (`bad("Enter the number with country code, e.g. +919876543210")`).
- Builder UI strings live in `client/src/lib/locales/<lang>.ts`, one file per language, listed in
  `LANGS` in `lib/i18n.tsx`. `en.ts` is the source of truth and exports the `Dict` type every other
  locale is annotated with, so a missing or stray key is a compile error — add a string to `en.ts`
  first, then to each locale. The UI language is separate from the languages an agent speaks
  (`lib/languages.ts`). Arabic sets `dir="rtl"` on the document, so layout must use logical
  utilities (`ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`, `border-s`/`border-e`) rather
  than `ml-`/`pl-`/`left-`; `left-1/2` paired with `-translate-x-1/2` is centring and stays.
- Visual language: monochrome, hairline borders, black pill buttons; colour only in the voice orb.
  Design tokens and the shared classes (`.card`, `.btn`, `.chip`, `.field`, `.side-item`,
  `.icon-btn`, the orb and animation classes) live in `client/src/index.css` — use them rather than
  ad-hoc Tailwind colours, and keep new animation in that file next to its siblings.
- API keys never reach the browser: the client only ever receives short-lived signed URLs or WebRTC
  tokens (`/agents/:id/session`, `/public/:slug?session=1`).
- Comments explain *why* (an API quirk, a safety rule), not *what*. Match that.
