import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveEvent } from "../../../server/src/lib/livecall";
import { fromPcm, loudness, SpeechGate, toWav } from "./callAudio";
import type { ToolEvent, Turn } from "./useVoiceSession";

// A call on Sarvam: record until the caller pauses, send it, play the reply as it arrives.
// Returns the same shape as useVoiceSession, so the call screens work with either.

const PCM_RATE = 24_000; // matches livecall.ts
const LEAD_IN_MS = 400; // audio kept from before speech was detected, so first words are not clipped
const MAX_SPEECH_MS = 28_000; // speech recognition takes 30 seconds at most
const SILENT_MS = 30_000; // hang up when nobody talks

type Phase = "listening" | "thinking" | "speaking";
type Call = {
  id: string;
  ctx: AudioContext;
  mic: MediaStream;
  input: AnalyserNode;
  output: AnalyserNode;
  gate: SpeechGate;
  phase: Phase;
  leadIn: Float32Array[];
  speech: Float32Array[] | null; // set while the caller is talking
  quietSince: number;
  playing: Set<AudioBufferSourceNode>;
  playAt: number;
  request: AbortController | null;
};

export function useSarvamCall() {
  const [status, setStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");
  const [phase, setPhaseState] = useState<Phase>("listening");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [tools, setTools] = useState<ToolEvent[]>([]);
  const [interruptions, setInterruptions] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<Call | null>(null);
  const starting = useRef(0); // bumped to cancel a start that is still waiting on the microphone

  const stop = useCallback(() => {
    starting.current++;
    setStatus("disconnected");
    const c = live.current;
    if (!c) return;
    live.current = null;
    c.request?.abort();
    c.mic.getTracks().forEach((t) => t.stop());
    c.ctx.close().catch(() => {});
    // sendBeacon outlives the page, so closing the tab still saves the call.
    navigator.sendBeacon(`/api/live/${c.id}/end`);
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [stop]);

  const start = useCallback(
    async (getSession: () => Promise<{ callId: string }>) => {
      stop();
      const attempt = starting.current;
      setError(null);
      setStatus("connecting");
      // Created before any wait: Safari only allows sound that starts from the tap itself.
      const ctx = new AudioContext();
      let mic: MediaStream | null = null;
      const giveUp = (message?: string) => {
        mic?.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
        if (attempt !== starting.current) return;
        setStatus("disconnected");
        if (message) setError(message);
      };
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch {
        return giveUp("Microphone is blocked. Allow microphone access in your browser's address bar, then try again.");
      }
      let c: Call;
      try {
        const [{ callId }] = await Promise.all([getSession(), ctx.audioWorklet.addModule("/mic-worklet.js"), ctx.resume()]);
        if (attempt !== starting.current) return giveUp();
        const input = ctx.createAnalyser();
        const output = ctx.createAnalyser();
        output.connect(ctx.destination);
        const source = ctx.createMediaStreamSource(mic);
        const worklet = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 });
        source.connect(input);
        source.connect(worklet);
        c = { id: callId, ctx, mic, input, output, gate: new SpeechGate(), phase: "thinking", leadIn: [], speech: null, quietSince: Date.now(), playing: new Set(), playAt: 0, request: null };
        worklet.port.onmessage = (e: MessageEvent<Float32Array>) => hear(c, e.data);
      } catch (e) {
        return giveUp(e instanceof Error ? e.message : String(e));
      }
      live.current = c;
      setTurns([]);
      setTools([]);
      setInterruptions(0);
      setStatus("connected");
      take(c);

      function setPhase(c: Call, p: Phase) {
        c.phase = p;
        if (live.current === c) setPhaseState(p);
      }

      function listen(c: Call) {
        c.gate.reset();
        c.leadIn = [];
        c.speech = null;
        c.quietSince = Date.now();
        setPhase(c, "listening");
      }

      function hear(c: Call, frame: Float32Array) {
        if (live.current !== c || c.phase === "thinking") return;
        const ms = (frame.length / c.ctx.sampleRate) * 1000;
        const event = c.gate.push(loudness(frame), ms, c.phase === "speaking");
        if (event === "start") {
          if (c.phase === "speaking") {
            c.request?.abort();
            c.playing.forEach((s) => s.stop());
            c.playing.clear();
            setInterruptions((n) => n + 1);
            setPhase(c, "listening");
          }
          c.speech = c.leadIn;
          c.leadIn = [];
        }
        if (c.speech) {
          c.speech.push(frame);
          if (event !== "end" && c.speech.length * ms < MAX_SPEECH_MS) return;
          const audio = toWav(c.speech, c.ctx.sampleRate);
          c.speech = null;
          take(c, audio, event === "end" ? performance.now() - 700 : performance.now());
          return;
        }
        c.leadIn.push(frame);
        if (c.leadIn.length * ms > LEAD_IN_MS) c.leadIn.shift();
        if (c.phase === "listening" && Date.now() - c.quietSince > SILENT_MS) stop();
      }

      // One turn. spokeAt is when the caller stopped talking, for the response time shown on screen.
      async function take(c: Call, audio?: Blob, spokeAt?: number) {
        setPhase(c, "thinking");
        const request = (c.request = new AbortController());
        const current = () => live.current === c && !request.signal.aborted;
        let ended = false;
        let received = false;
        let latencyMs: number | undefined;
        // Back to listening once the reply has both fully arrived and finished playing.
        const settle = () => {
          if (!current() || !received || c.playing.size) return;
          if (ended) stop();
          else listen(c);
        };
        const on = (e: LiveEvent) => {
          if (e.type === "heard" && e.text) setTurns((t) => [...t, { id: `u${t.length}`, role: "user", text: e.text, at: Date.now() }]);
          if (e.type === "reply") setTurns((t) => [...t, { id: `a${t.length}`, role: "agent", text: e.text, at: Date.now() }]);
          if (e.type === "tool") setTools((t) => [...t.filter((x) => x.id !== e.id), { id: e.id, name: e.name, at: Date.now(), status: e.status }]);
          if (e.type === "error") setError(e.message);
          if (e.type === "done") ended = e.ended;
          if (e.type !== "audio") return;
          const samples = fromPcm(e.data);
          const buffer = c.ctx.createBuffer(1, samples.length, PCM_RATE);
          buffer.copyToChannel(samples, 0);
          const s = c.ctx.createBufferSource();
          s.buffer = buffer;
          s.connect(c.output);
          // A small cushion at the start hides uneven network delivery.
          c.playAt = Math.max(c.playAt, c.ctx.currentTime + (c.phase === "speaking" ? 0 : 0.08));
          s.start(c.playAt);
          c.playAt += buffer.duration;
          c.playing.add(s);
          s.onended = () => {
            c.playing.delete(s);
            settle();
          };
          if (c.phase !== "speaking") {
            c.gate.reset();
            setPhase(c, "speaking");
            if (spokeAt != null) {
              latencyMs = Math.round(performance.now() - spokeAt);
              setTurns((t) => t.map((x, i) => (i === t.length - 1 && x.role === "agent" ? { ...x, latencyMs } : x)));
            }
          }
        };
        try {
          const body = new FormData();
          if (audio) body.append("audio", audio, "speech.wav");
          setError(null);
          c.playAt = 0;
          const r = await fetch(`/api/live/${c.id}/turn`, { method: "POST", body, signal: request.signal });
          if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({})))?.error ?? "The assistant did not answer. Say that again.");
          const reader = r.body.getReader();
          const text = new TextDecoder();
          let rest = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (!current()) return;
            const lines = (rest + text.decode(value, { stream: !done })).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) if (line) on(JSON.parse(line) as LiveEvent);
            if (done) break;
          }
        } catch (e) {
          if (!current()) return;
          setError(e instanceof TypeError ? "The connection dropped. Check your internet, then say that again." : e instanceof Error ? e.message : String(e));
        }
        received = true;
        settle();
      }
    },
    [stop],
  );

  const level = (which: "input" | "output") => () => {
    const a = live.current?.[which];
    const data = new Uint8Array(a?.frequencyBinCount ?? 0);
    a?.getByteFrequencyData(data);
    return data;
  };
  const [getInput] = useState(() => level("input"));
  const [getOutput] = useState(() => level("output"));

  const sorted = turns.flatMap((t) => t.latencyMs ?? []).sort((a, b) => a - b);
  return {
    status,
    isSpeaking: status === "connected" && phase === "speaking",
    isThinking: status === "connected" && phase === "thinking",
    start,
    stop,
    getInput,
    getOutput,
    turns,
    tools,
    interruptions,
    p50: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
    error,
  };
}

// What the call screens need from either provider.
export type VoiceCall = Omit<ReturnType<typeof useSarvamCall>, "start" | "status" | "isThinking"> & { status: string; isThinking?: boolean };
