import { callerId } from "./ingest.js";
import { get, type AgentRecord, type CallerRecord } from "./store.js";

// Dynamic variables for a web/widget session: who is calling and what we remember about them.
export async function sessionVars(rec: AgentRecord, visitor: string | null, channel: string) {
  const caller = rec.config.memory && visitor ? await get<CallerRecord>("callers", callerId(rec.id, visitor)) : null;
  return {
    caller_name: caller?.name ?? "",
    last_call_summary: caller?.summary ?? "",
    ne_visitor: visitor ?? "",
    ne_channel: channel,
  };
}
