import { useEffect, useState } from "react";
import { api, type AgentRecord, type Status } from "./api";

// What the server is set up with. Fetched once and shared; a failure is retried on the next ask.
let cached: Promise<Status> | null = null;
export const getStatus = () =>
  (cached ??= api<Status>("/status").catch((e) => {
    cached = null;
    throw e;
  }));

export function useStatus() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    getStatus().then(setStatus).catch(() => {});
  }, []);
  return status;
}

// On Sarvam an agent is live once saved; on ElevenLabs it also has to exist there.
export const isLive = (a: AgentRecord, status: Status | null) => !a.syncError && (status?.calls === "sarvam" || Boolean(a.elevenAgentId));
