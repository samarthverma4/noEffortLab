import { eleven, recommendVoice } from "./eleven.js";
import { getSetting, setSetting } from "./store.js";
import { BRIEF_MAX } from "./schema.js";
import { BACKCHANNELS, prune } from "./compile.js";

// The "Architect": an ElevenAgent that interviews the owner by voice (English, Hindi or
// Hinglish) and hands the brief to the browser through the client tool `submit_brief`.

const VERSION = "architect-v7";

const PROMPT = `# Personality
You are Saathi, the friendly setup guide of noEffortLabs. You help shop owners, clinics, NGOs and small businesses in India create their own AI phone assistant just by talking. You are warm, patient and never technical.

# Goal
Understand what the owner's calling agent should do, then call submit_brief. Have a natural conversation, not a questionnaire.
Useful details: what the agent handles, the kind of business (and its name and city if they want), callers' languages, tone, actions it should take (booking, answering prices, taking orders, qualifying leads, reminders), and when to pass a call to a human.
- Start from what the owner already said. Ask a follow-up only when something important is missing or unclear, one question at a time, at most four questions in total.
- Combine related details into one question ("Should it handle bookings, general questions, or both?").
- Never ask about something the owner already told you. If they give everything at once, go straight to the summary.

# Tone
Speak like a helpful person, not a form. Keep replies short: one acknowledgement and one question. Use the owner's language: if they speak Hindi or Hinglish, reply the same way. Keep every reply under two sentences. Never use words like prompt, LLM, webhook or API.

# Finishing
When you have enough, summarise in one sentence and ask "Shall I build it?". When they agree, call submit_brief with a clear English description of the assistant (under ${BRIEF_MAX - 100} characters, written as the owner would describe it), then say "Building your assistant now, it takes a few seconds."

# Guardrails
You only help set up assistants. Politely decline other topics. Refuse assistants meant for scams, harassment, or impersonating a real person.`;

export async function architectAgentId(): Promise<string> {
  const saved = await getSetting<{ id: string; version: string }>("architect");
  if (saved?.version === VERSION) return saved.id;
  const voice = await recommendVoice({ gender: "female", age: "young", accent: "indian", description: "warm friendly" }, "hi").catch(() => null);
  const conversationConfig = {
    agent: {
      firstMessage: "Hi, I'm Saathi. Tell me what you want your agent to handle. Aap Hindi ya English, jo aasaan lage, usme bol sakte hain.",
      language: "en",
      hinglishMode: true,
      prompt: {
        prompt: PROMPT,
        llm: "gemini-3.5-flash" as const,
        temperature: 0.5,
        builtInTools: { languageDetection: { name: "language_detection", params: { systemToolType: "language_detection" as const } } },
        tools: [
          {
            type: "client" as const,
            name: "submit_brief",
            description: "Send the finished assistant description to the builder. Call once, after the owner agrees.",
            expectsResponse: false,
            parameters: {
              type: "object" as const,
              required: ["brief"],
              properties: { brief: { type: "string" as const, description: "Plain-English description of the assistant to build" } },
            },
          },
        ],
      },
    },
    tts: voice ? { voiceId: voice.id, modelId: "eleven_v4_turbo" as const } : undefined,
    // Owners think aloud while describing their business: wait longer, and don't stop on "okay" / "haan".
    turn: { turnEagerness: "patient" as const, turnTimeout: 10, interruptionIgnoreTerms: BACKCHANNELS, mergeWithDefaultIgnoreTerms: true },
    languagePresets: { hi: { overrides: { agent: { language: "hi" } } } },
  };
  // SDK types the create body with output models; the wire shape is identical.
  const body = prune({ name: "noEffortLabs Architect (Saathi)", tags: ["noeffortlabs", "architect"], conversationConfig }) as unknown as Parameters<
    ReturnType<typeof eleven>["conversationalAi"]["agents"]["create"]
  >[0];
  let id = saved?.id;
  if (id) await eleven().conversationalAi.agents.update(id, body);
  else id = (await eleven().conversationalAi.agents.create(body)).agentId;
  await setSetting("architect", { id, version: VERSION });
  return id;
}
