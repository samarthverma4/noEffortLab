# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

noEffortLabs is a no-code voice-agent builder for non-technical Indian business owners, layered on
ElevenLabs ElevenAgents. An owner describes an assistant in one sentence (typed, dictated, or via a
voice interview), talks to it in the browser, fixes it in plain language, stress-tests it with
synthetic callers, and puts it on a share link, a website widget, or a phone number.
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
values (`packs.ts`, `schema.ts` in `Create.tsx`/`Studio.tsx`). Those modules must stay
browser-safe: no node imports, no env access.

### Two different LLMs
- **Builder model** (`server/src/lib/builder.ts`): ours, never talks to callers. Brief → config,
  plain-language edits, test personas, grading, fix suggestions, call summaries. Provider is Azure
  OpenAI or Anthropic, chosen by `BUILDER_LLM` with auto-fallback; both go through one `structured()`
  helper that parses into a zod schema. Structured-output schemas use **arrays of
  `{key, value}`, never records** (e.g. `welcomeTranslations`), then convert in `draftToConfig`.
- **Conversation LLM**: `config.llm` (default `gemini-3.5-flash`), runs inside ElevenAgents.

### Save path (every config change)
`saveConfig` in `server/src/lib/server.ts`: zod-parse → prepend to `rec.versions` (cap 30, powers
undo) → `pushToEleven` → persist. ElevenLabs failures are **stored on the record as `syncError`,
never thrown** — the owner must not lose an edit because the upstream API rejected it. The Studio
header surfaces `syncError`.

### compile.ts invariants (learned from live API errors; tests guard them)
- System tools (`end_call`, `language_detection`, `voicemail_detection`, `transfer_to_number`) go in
  the **same `tools` array** as webhook tools: sending inline tools replaces the whole tool set and
  clears `built_in_tools`.
- `prune()` strips `undefined`/`null` before sending; the API rejects nulls for optional objects.
- `ttsModel()` downgrades/upgrades the model because ElevenLabs only accepts English-first agents on
  English-only Flash/Turbo v2 or on v4.
- AI disclosure is appended to the welcome message unless already present.

### Store
`server/src/lib/store.ts` is a tiny document store over MongoDB (`nel_*` collections, `_id` = our
id) or JSON files, same API either way. Every record carries a `workspace`; `list()` scopes by it
and `loadAgent()` rejects cross-workspace reads. Browsers get an httpOnly `ne_ws` guest workspace
cookie (`workspaceCookie`). Global singletons live in the `settings` collection under
`workspace: "_system"` — `slug:<slug>`, `agentmap:<elevenAgentId>`, `postCallWebhook*`, `architect`.

### Inbound from ElevenLabs (`server/src/routes/hooks.ts`)
Mounted **before `express.json()`** in `index.ts`: the post-call webhook verifies an HMAC over the
raw body. Webhook tools and the conversation-initiation webhook authenticate with the
`x-noeffort-secret` header (`NOEFFORT_TOOL_SECRET`) and identify the agent via `?agent=<our id>`.
All finished calls — webhook or manual "Sync" — go through the single `ingestConversation` path
(`lib/ingest.ts`): native ElevenLabs analysis + builder-model insights → call record → caller
memory → Slack alert.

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

## Conventions

- **Plain language in anything a user sees.** Error strings, UI copy and the Saathi/architect prompt
  avoid "prompt", "LLM", "webhook", "API". Server errors are written to be shown verbatim
  (`bad("Enter the number with country code, e.g. +919876543210")`).
- Builder UI strings live in `client/src/lib/i18n.tsx` (`en` and `hi` keys in lockstep). Agent
  languages are a separate concept (`lib/languages.ts`).
- Visual language: monochrome, hairline borders, black pill buttons; colour only in the voice orb
  and the Talk button (the `--color-flame-*` purple-to-orange gradient). Layout is a left sidebar
  (rail when collapsed, drawer on phones) with a slim top bar; pages put a control in its centre via
  `<TopCenter>`. Design tokens and the `.card`/`.btn`/`.icon-btn` classes are in
  `client/src/index.css` — use them rather than ad-hoc Tailwind colours. New component classes go in
  `@layer components` (and element defaults in `@layer base`) so Tailwind utilities can override them.
- API keys never reach the browser: the client only ever receives short-lived signed URLs
  (`/agents/:id/session`, `/public/:slug?session=1`).
- Comments explain *why* (an API quirk, a safety rule), not *what*. Match that.
