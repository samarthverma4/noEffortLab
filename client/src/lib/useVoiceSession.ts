import { useCallback, useRef, useState } from "react";
import { useConversation, type ClientTools } from "@elevenlabs/react";

// Wraps the ElevenLabs conversation hook with what the test console shows:
// transcript, per-turn response time, tool calls and interruptions.
// Must be used inside <ConversationProvider>.

export type Turn = { id: string; role: "user" | "agent"; text: string; at: number; latencyMs?: number };
export type ToolEvent = { id: string; name: string; at: number; status: "running" | "done" | "error"; detail?: string };
export type SessionInfo = { conversationToken?: string; signedUrl?: string; dynamicVariables?: Record<string, string | number | boolean> };

const now = () => performance.now();

export function useVoiceSession(opts: { clientTools?: ClientTools } = {}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [tools, setTools] = useState<ToolEvent[]>([]);
  const [interruptions, setInterruptions] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const userEndedAt = useRef<number | null>(null);
  // WebSocket fallback, used only if the WebRTC connection fails before it connects.
  const fallback = useRef<SessionInfo | null>(null);
  const connected = useRef(false);
  const pendingLatency = useRef<number | null>(null);

  const conv = useConversation({
    clientTools: opts.clientTools,
    onMessage: (m) => {
      const role = m.source === "user" ? "user" : "agent";
      // v4 expressive audio tags ("[happy]", "[warmly]") steer the voice; they are not words.
      const text = m.message?.replace(/\[[a-z][a-z \-]{1,30}\]\s*/gi, "").trim();
      if (!text) return;
      if (role === "user") userEndedAt.current = now();
      fallback.current = null;
      setTurns((t) => {
        const last = t[t.length - 1];
        // Streamed/corrected agent replies arrive with the same response id: replace, don't duplicate.
        if (role === "agent" && last?.role === "agent" && m.response_id && last.id === m.response_id) return [...t.slice(0, -1), { ...last, text }];
        const latencyMs = role === "agent" && pendingLatency.current != null ? pendingLatency.current : undefined;
        if (role === "agent") pendingLatency.current = null;
        return [...t, { id: m.response_id ?? `${role}-${m.event_id}-${t.length}`, role, text, at: Date.now(), latencyMs }];
      });
    },
    onModeChange: ({ mode }) => {
      // Response time = caller stops talking (final transcript) -> first agent audio.
      if (mode === "speaking" && userEndedAt.current != null) {
        pendingLatency.current = Math.round(now() - userEndedAt.current);
        userEndedAt.current = null;
        setTurns((t) => {
          const last = t[t.length - 1];
          if (last?.role === "agent" && last.latencyMs == null && pendingLatency.current != null) {
            const v = pendingLatency.current;
            pendingLatency.current = null;
            return [...t.slice(0, -1), { ...last, latencyMs: v }];
          }
          return t;
        });
      }
    },
    onInterruption: () => setInterruptions((n) => n + 1),
    onAgentToolRequest: (p: { tool_name?: string; tool_call_id?: string }) =>
      setTools((t) => [...t, { id: p.tool_call_id ?? `${Date.now()}`, name: p.tool_name ?? "tool", at: Date.now(), status: "running" }]),
    onAgentToolResponse: (p: { tool_name?: string; tool_call_id?: string; is_error?: boolean }) =>
      setTools((t) => {
        const i = t.findIndex((x) => x.id === p.tool_call_id || (x.name === p.tool_name && x.status === "running"));
        const ev: ToolEvent = { id: p.tool_call_id ?? `${Date.now()}`, name: p.tool_name ?? "tool", at: Date.now(), status: p.is_error ? "error" : "done" };
        return i >= 0 ? t.map((x, k) => (k === i ? { ...x, status: ev.status } : x)) : [...t, ev];
      }),
    onConnect: () => {
      connected.current = true;
    },
    onDisconnect: () => {
      connected.current = false;
    },
    onError: (message: string) => {
      // WebRTC can report "connected" and still fail to carry audio (blocked UDP, strict NAT,
      // a VPN), so the WebSocket fallback stays available until the agent has actually spoken.
      const fb = fallback.current;
      if (fb?.signedUrl) {
        fallback.current = null;
        conv.startSession({ signedUrl: fb.signedUrl, connectionType: "websocket", dynamicVariables: fb.dynamicVariables });
        return;
      }
      setError(friendly(message));
    },
  });

  const start = useCallback(
    async (getSession: () => Promise<SessionInfo>) => {
      setError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        setError("Microphone is blocked. Allow microphone access in your browser's address bar, then try again.");
        return;
      }
      try {
        const s = await getSession();
        setTurns([]);
        setTools([]);
        setInterruptions(0);
        setStartedAt(Date.now());
        connected.current = false;
        if (!s.conversationToken && !s.signedUrl) throw new Error("The server did not return a way to connect. Try again.");
        if (s.conversationToken) {
          // WebRTC first: browser-grade echo cancellation and noise suppression, smoother audio.
          fallback.current = s;
          conv.startSession({ conversationToken: s.conversationToken, connectionType: "webrtc", dynamicVariables: s.dynamicVariables });
        } else {
          conv.startSession({ signedUrl: s.signedUrl!, connectionType: "websocket", dynamicVariables: s.dynamicVariables });
        }
      } catch (e) {
        setError(friendly(e instanceof Error ? e.message : String(e)));
      }
    },
    [conv],
  );

  const latencies = turns.map((t) => t.latencyMs).filter((v): v is number => typeof v === "number");
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;

  return {
    status: conv.status,
    isSpeaking: conv.isSpeaking,
    start,
    stop: conv.endSession,
    sendText: conv.sendUserMessage,
    getInput: conv.getInputByteFrequencyData,
    getOutput: conv.getOutputByteFrequencyData,
    conversationId: () => {
      try {
        return conv.getId();
      } catch {
        return "";
      }
    },
    turns,
    tools,
    interruptions,
    p50,
    error,
    startedAt,
    clearError: () => setError(null),
  };
}

// The voice SDK surfaces its transport's internals (LiveKit RPC, ICE, data channels). None of
// that means anything to a shop owner, so say what happened and what to do instead.
function friendly(msg: string) {
  if (/application error|method handler|rpc|ice |datachannel|peer ?connection|pc connection|publish|track/i.test(msg))
    return "The voice connection could not be set up on this network. Start the call again; if it keeps failing, try another Wi-Fi network or turn off any VPN.";
  if (/network|websocket|socket|closed|timeout/i.test(msg)) return "The connection dropped. Check your internet and start the call again.";
  if (/permission|microphone|notallowed/i.test(msg)) return "Microphone is blocked. Allow microphone access in your browser's address bar, then try again.";
  return msg;
}
