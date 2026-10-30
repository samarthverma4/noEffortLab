import type { AgentRecord } from "./api";

// The sidebar, the studio and the Agents page each hold their own copy of an agent. A change
// made in one (rename from the sidebar, a chat edit in the studio) is broadcast here so the
// others update without refetching.
export type AgentChange = { agent: AgentRecord } | { deleted: string };

const EVENT = "ne:agent";

export function emitAgent(change: AgentChange) {
  window.dispatchEvent(new CustomEvent<AgentChange>(EVENT, { detail: change }));
}

export function onAgent(cb: (change: AgentChange) => void) {
  const fn = (e: Event) => cb((e as CustomEvent<AgentChange>).detail);
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

// Apply a change to a list held in state.
export function applyChange(list: AgentRecord[], change: AgentChange): AgentRecord[] {
  if ("deleted" in change) return list.filter((a) => a.id !== change.deleted);
  const i = list.findIndex((a) => a.id === change.agent.id);
  return i === -1 ? [change.agent, ...list] : list.map((a) => (a.id === change.agent.id ? change.agent : a));
}
