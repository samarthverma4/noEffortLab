# noEffortLabs

noEffortLabs is a no-code builder for voice agents. You describe the agent you need, by typing or speaking, and Sarvam 105B designs it. Then you talk to it in the browser, change it by chatting, and share it with a link or a button on your website.

Try it at https://noeffortlabs.vercel.app. You don't need an account.

It is for teams that spend their day on calls: clinics, lenders, colleges, sales and support teams, shops. Here is a description that works:

> A Hindi-speaking phone assistant for Chacha Provision Store in Mathura. It takes grocery orders from customers, answers questions about product prices, and checks inventory availability. If needed, it transfers the call to the shop owner.

105B turns that into a welcome line, goals, conversation steps, rules, and a list of details to collect from each caller. You check the design before anything is created, and the app points out what you didn't mention.

## What Sarvam does

| Product | Where it is used | Code |
|---|---|---|
| Sarvam 105B | Designs agents, applies edits typed in plain words, and summarises finished calls | `server/src/lib/builder.ts` |
| Sarvam 105B Conversations | Decides what the agent says or does on each turn of a call | `server/src/lib/livecall.ts` |
| Saaras v4 | Hears callers, and takes dictated descriptions | `server/src/lib/sarvam.ts` |
| Bulbul v4 Flash | Speaks for the agent, and reads your welcome line when you compare voices | `server/src/lib/sarvam.ts` |
| Sarvam Translate | Writes the welcome line in each language the agent speaks | `server/src/lib/welcome.ts` |

Agents can speak English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam and Punjabi. If the caller changes language during a call, the agent answers in the new one with the same voice.

## How a call works

The browser records until the caller pauses for 0.7 seconds, then sends the audio to the server. Saaras writes down what was said. 105B reads the agent's instructions and the call so far, and either replies or does something first, such as checking the calendar. Bulbul speaks the reply, and the sound starts playing while the rest is still being made. Callers can cut in while the agent is talking.

On 25 December 2026 we timed a five-turn test call on the live site. After the audio was sent, the first sound of each reply arrived in 0.6 to 1.0 seconds.

The agent is told to state only what you gave it. In our first test call it quoted 320 rupees for a packet of tea that nobody had given it a price for. Now it says it doesn't have the price and offers a callback. It also tells callers plainly that it can't connect them to a person on a browser call.

Finished calls appear in the Calls tab with a transcript and a summary. Check bookings against the bookings list in that tab, because a summary can be wrong.

## What isn't on Sarvam yet

The project began in October 2026 on ElevenLabs. The Sarvam work started on 25 December 2026, and some features haven't been moved. Uploaded documents, the voice interview, simulated calls, voice cloning, phone numbers and calling campaigns still need ElevenLabs. Their buttons are visible but don't work on the live site. New agents can't run the readiness test on Sarvam yet either.

Until documents work, put prices and opening hours in the agent's goals or steps.

## Run it on your computer

You need Node 22 or later and a Sarvam API key from https://indus.sarvam.ai/key-management.

```bash
git clone https://github.com/samarthverma4/noEffortLab.git
cd noEffortLab
npm install
cp .env.example .env
```

Open `.env`, paste your key after `SARVAM_API_KEY=`, and start the app:

```bash
npm run dev
```

Open http://localhost:5173. Allow the microphone when the browser asks. Agents and calls are saved as files in `server/.data`, so you don't need a database.

To check a change, run `npm run typecheck` and `npm test`. The tests use stand-in replies and don't call Sarvam.

### Optional settings

These all go in `.env`.

- `MONGODB_URI` saves data in MongoDB. For a local copy, run `docker compose up -d mongo` and use `mongodb://localhost:27017`.
- `CALCOM_API_KEY` and `CALCOM_EVENT_TYPE_ID` book into a real Cal.com calendar. Without them, bookings go into a demo calendar.
- `SLACK_WEBHOOK_URL` sends alerts to Slack.
- `VOICE_PROVIDER=elevenlabs` with an `ELEVENLABS_API_KEY` runs calls on ElevenLabs, which brings back the features listed above.

## Put it online

The live site runs on Vercel from the `main` branch, using `vercel.json`. Set these in the Vercel project:

- `SARVAM_API_KEY`
- `BUILDER_LLM`, set to `sarvam`
- `MONGODB_URI`, because Vercel doesn't keep files between requests
- `APP_URL`, the address of your site
- `NOEFFORT_TOOL_SECRET`, any long random text

The server runs in Mumbai. When it ran in Washington, replies took 3.4 to 4.1 seconds. If you use a free MongoDB Atlas cluster, allow access from `0.0.0.0/0`, since Vercel's addresses change, and resume the cluster if Atlas pauses it.

## How the code is laid out

`client/` is React and Vite. `server/` is Express and TypeScript, and on Vercel it runs as one function. Every agent is a single `AgentConfig` object, defined in `server/src/lib/schema.ts`. Chat edits, the step editor and the settings forms all change that object, and each save can be undone.

API keys stay on the server. The browser never receives them.

## Safety

Agents say they are an AI at the start of a call unless you turn that off, and they are told never to claim to be a person. Each industry has its own rules. A clinic agent, for example, must not diagnose or suggest doses. You can delete a call and its transcript from the Calls tab, and turn off caller memory for any agent.

## AI assistance

Claude Code wrote most of the code, the tests and this README, working from the team's spec and decisions (Claude Opus 5.5 for the first version, Claude Opus 5.6 for the Sarvam work). Inside the app, Sarvam 105B designs the agents and answers calls. The first version used GPT-6 Sol on Azure OpenAI for the design work. That option and Anthropic's Claude are still supported through `BUILDER_LLM`.

## Licence

The code is under the MIT licence. The fonts (Inter, Geist Mono and Hind) use the SIL Open Font License, and the Lucide icons use the ISC licence.
