import { analyseCall, hasBuilder } from "./builder.js";
import { fetchConversation, toCallRecord } from "./eleven.js";
import { env } from "./env.js";
import { get, put, type AgentRecord, type CallRecord, type CallerRecord } from "./store.js";

// One path for every finished call (webhook or manual sync):
// ElevenLabs native analysis (when it ran the call) + owner-facing insights from the builder model -> call record, caller memory, Slack alert.

export const callerId = (agentId: string, key: string) => `${agentId}:${key.replace(/[^0-9a-zA-Z_+-]/g, "")}`;

export async function ingestConversation(conversationId: string, rec: AgentRecord, alert = true): Promise<CallRecord | null> {
  const conv = await fetchConversation(conversationId);
  if (String(conv.status) !== "done" && String(conv.status) !== "failed") return null;
  // Simulated calls (AI customer vs the agent) never become call records, caller memory or alerts.
  if (conv.conversationInitiationClientData?.dynamicVariables?.ne_channel === "simulation") return null;
  return saveCall(toCallRecord(conv, rec), rec, alert);
}

type FinishedCall = Omit<CallRecord, "summary" | "sentiment" | "needsAttention"> & { nativeSummary: string };

export async function saveCall(base: FinishedCall, rec: AgentRecord, alert = true): Promise<CallRecord> {
  const nativeFlag = base.data.needs_attention === true;
  let call: CallRecord = {
    ...base,
    summary: base.nativeSummary,
    sentiment: "neutral",
    needsAttention: nativeFlag || base.evaluation.some((e) => e.result === "failure"),
    attentionReason: base.evaluation.filter((e) => e.result === "failure").map((e) => `Failed check: ${e.name}`).join("; ") || undefined,
  };
  let memory = "";
  if (hasBuilder() && base.transcript.length > 1) {
    try {
      const ai = await analyseCall(rec.config, base.transcript);
      memory = ai.memory;
      call = {
        ...call,
        summary: ai.summary || call.summary,
        sentiment: ai.sentiment,
        outcome: base.data.outcome ? call.outcome : ai.outcome,
        needsAttention: call.needsAttention || ai.needsAttention,
        attentionReason: [call.attentionReason, ai.attentionReason].filter(Boolean).join("; ") || undefined,
      };
      if (!base.data.caller_name && ai.callerName) call.data.caller_name = ai.callerName;
    } catch (e) {
      console.error("analyseCall failed", e);
    }
  }
  const prev = await get<CallRecord>("calls", call.id);
  const { nativeSummary: _s, nativeSuccess: _n, ...clean } = call as CallRecord & { nativeSummary?: string; nativeSuccess?: string };
  await put("calls", clean);

  if (rec.config.memory && call.callerKey) {
    const id = callerId(rec.id, call.callerKey);
    const old = await get<CallerRecord>("callers", id);
    await put<CallerRecord>("callers", {
      id,
      workspace: rec.workspace,
      agentId: rec.id,
      key: call.callerKey,
      name: String(call.data.caller_name || old?.name || ""),
      summary: [memory || call.summary, old?.summary].filter(Boolean).join(" Earlier: ").slice(0, 600),
      calls: (old?.calls ?? 0) + (prev ? 0 : 1),
      lastCallAt: call.startedAt,
    });
  }

  if (alert && !prev && call.needsAttention && env.slackWebhook) {
    await fetch(env.slackWebhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `:warning: *${rec.config.name}* flagged a call: ${call.attentionReason ?? "needs attention"}\n>${call.summary}\n${env.appUrl}/agents/${rec.id}?tab=calls&call=${call.id}` }),
    }).catch(() => {});
  }
  return clean;
}
