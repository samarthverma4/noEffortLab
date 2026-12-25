import type { AgentConfig } from "../../../server/src/lib/schema";
import type { AgentRecord, BookingRecord, CallRecord, CampaignRecord, StressReport } from "../../../server/src/lib/store";

export type { AgentConfig, AgentRecord, BookingRecord, CallRecord, CampaignRecord, StressReport };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let r: Response;
  try {
    r = await fetch(`/api${path}`, {
      credentials: "same-origin",
      ...rest,
      headers: json !== undefined ? { "content-type": "application/json", ...rest.headers } : rest.headers,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your internet connection and try again.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `Request failed (${r.status})`);
  return data as T;
}

export type Status = { elevenlabs: boolean; calls: "sarvam" | "elevenlabs"; claude: boolean; builder: { provider: string; model: string } | null; store: string; publicUrl: boolean; appUrl: string; calcom: boolean; slack: boolean };

export type VoiceOption = {
  id: string;
  name: string;
  gender: string;
  age: string;
  accent: string;
  useCase: string;
  description: string;
  language: string;
  previewUrl: string;
  source: "mine" | "library" | "sarvam";
  publicOwnerId?: string;
};

export type PhoneNumber = { id: string; number: string; label: string; provider: string; agentId: string | null };

// Stable per-browser visitor id so web callers get caller memory too.
export function visitorId() {
  try {
    let v = localStorage.getItem("ne_visitor");
    if (!v) {
      v = `web_${crypto.randomUUID().slice(0, 12)}`;
      localStorage.setItem("ne_visitor", v);
    }
    return v;
  } catch {
    return `web_${crypto.randomUUID().slice(0, 12)}`;
  }
}
