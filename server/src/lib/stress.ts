import { judge, makePersonas, simulateText, suggestFixes } from "./builder.js";
import { systemPrompt } from "./compile.js";
import { eleven, errText, mapTranscript } from "./eleven.js";
import type { AgentRecord, PersonaResult, StressReport } from "./store.js";

// Synthetic Indian callers -> ElevenLabs simulate-conversation (real agent config, real LLM,
// mocked tools) -> Claude grades each call -> Readiness score + one-click fixes.

const TOOL_MOCKS = {
  check_availability: { defaultReturnValue: JSON.stringify({ slots: ["2026-11-03T11:00:00+05:30", "2026-11-03T15:00:00+05:30"], timezone: "Asia/Kolkata" }) },
  book_appointment: { defaultReturnValue: JSON.stringify({ booked: true, confirmation: "TEST01" }) },
  notify_owner: { defaultReturnValue: JSON.stringify({ sent: true }) },
};

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

export async function runStressTest(rec: AgentRecord, count = 6, onProgress?: (done: number, total: number) => void): Promise<StressReport> {
  const personas = (await makePersonas(rec.config, count)).map((p, i) => ({ ...p, id: p.id || `p${i}` }));
  // The grader needs the same facts the agent had, or correct quotes look invented.
  const docs = await Promise.all(
    rec.config.knowledge.map((k) =>
      eleven()
        .conversationalAi.knowledgeBase.documents.getContent(k.id)
        .then((t) => `## ${k.name}\n${String(t).slice(0, 6000)}`)
        .catch(() => ""),
    ),
  );
  const knowledge = docs.filter(Boolean).join("\n\n").slice(0, 15000);
  let done = 0;
  const results = await pool(personas, 3, async (persona): Promise<PersonaResult> => {
    let transcript: PersonaResult["transcript"] = [];
    let engine: PersonaResult["engine"] = "elevenlabs";
    try {
      if (!rec.elevenAgentId) throw new Error("agent not live");
      const r = await eleven().conversationalAi.agents.simulateConversation(rec.elevenAgentId, {
        simulationSpecification: {
          simulatedUserConfig: { prompt: { prompt: persona.prompt }, firstMessage: persona.firstMessage, language: persona.language },
          toolMockConfig: TOOL_MOCKS,
          dynamicVariables: { caller_name: "", last_call_summary: "", ne_channel: "test" },
        },
        extraEvaluationCriteria: [{ id: "persona_expectation", name: "Handled this caller", conversationGoalPrompt: persona.expectation }],
        newTurnsLimit: 12,
      });
      transcript = mapTranscript(r.simulatedConversation as Parameters<typeof mapTranscript>[0]);
    } catch (e) {
      console.warn("ElevenLabs simulation unavailable, using text fallback:", errText(e));
      engine = "fallback";
      transcript = await simulateText(systemPrompt(rec.config), rec.config.welcomeMessage, persona);
    }
    const j = await judge(rec.config, persona.expectation, transcript, knowledge);
    onProgress?.(++done, personas.length);
    return { persona, passed: j.passed, score: Math.round(j.score), failures: j.failures, transcript, engine };
  });
  const score = Math.round(results.reduce((s, r) => s + r.score, 0) / Math.max(1, results.length));
  const fixes = await suggestFixes(
    rec.config,
    results.filter((r) => !r.passed || r.failures.length).map((r) => ({ persona: r.persona.name, failures: r.failures })),
  );
  return { at: new Date().toISOString(), score, results, fixes };
}
