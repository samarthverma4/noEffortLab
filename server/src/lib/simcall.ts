import { nanoid } from "nanoid";
import type { Response } from "express";
import { eleven, errText, searchVoices, signedUrl } from "./eleven.js";
import { makeSimCaller, reviewSimCall, simCallerLine, type SimCaller } from "./builder.js";
import type { AgentRecord, TranscriptTurn } from "./store.js";

// Simulated call: an AI customer phones the owner's real ElevenLabs agent, in the app.
//
// The business side is the live agent itself (its prompt, knowledge, voice and tools), reached
// over the same conversation WebSocket the browser widget uses; the server plays the caller and
// sends each customer line as a typed user turn. The customer side is the builder model (what to
// say) plus ElevenLabs text-to-speech in a different voice. Both audio streams are 16 kHz PCM and
// are forwarded to the browser as they arrive (server-sent events).
//
// Pacing: agent audio arrives ~3x faster than real time, and the agent treats a user turn that
// lands while its audio would still be "playing" as an interruption. So the next customer line is
// only sent after the browser reports it has finished playing that line, which also makes
// pause/resume a matter of the browser holding back that report.

const MAX_CUSTOMER_TURNS = 10;
const MAX_SECONDS = 5 * 60;
const AGENT_IDLE_MS = 1500; // silence after the last agent audio chunk that ends its turn
const AGENT_SILENT_LIMIT_MS = 30_000; // no reply at all after a customer line
const PAUSE_LIMIT_MS = 3 * 60_000;
const KEEP_AROUND_MS = 15 * 60_000; // ended sessions stay for the summary

type Speaker = "agent" | "customer";
export type EndReason = "agent_hung_up" | "customer_hung_up" | "time_limit" | "stopped" | "error";
export type SimEvent =
  | { type: "participants"; customer: { name: string; gender: string; language: string; intent: string }; agent: { name: string } }
  | { type: "status"; status: "connecting" | "ringing" | "connected" }
  | { type: "turn"; turn: number; speaker: Speaker; text: string }
  | { type: "text"; turn: number; text: string }
  | { type: "audio"; turn: number; pcm: string }
  | { type: "turn_end"; turn: number }
  | { type: "cancel"; turn: number }
  | { type: "tool"; name: string; ok: boolean }
  | { type: "end"; reason: EndReason; message?: string };

const sims = new Map<string, SimCall>();
const byConversation = new Map<string, SimCall>();
const activeByAgent = new Map<string, string>();

// Called by the tool endpoints: true when the call is one of ours, so they answer from a sandbox.
export function simulationTool(conversationId: string, _tool: string) {
  return Boolean(conversationId) && byConversation.has(conversationId);
}

export function startSim(rec: AgentRecord) {
  const prev = activeByAgent.get(rec.id);
  if (prev) sims.get(prev)?.end("stopped"); // one simulated call per agent at a time
  const sim = new SimCall(rec);
  sims.set(sim.id, sim);
  activeByAgent.set(rec.id, sim.id);
  sim.run();
  return sim;
}

export function getSim(id: string, rec: AgentRecord) {
  const s = sims.get(id);
  return s && s.agent.id === rec.id && s.agent.workspace === rec.workspace ? s : null;
}

const stripTags = (s: string) => s.replace(/\[[^\]]{1,40}\]\s*/g, "").trim();

let voiceCache: { at: number; voices: Awaited<ReturnType<typeof searchVoices>> } | null = null;
// An account voice of the caller's gender that is not the agent's, preferring Indian accents.
// Only voices already on the account are used, so a test call never adds voices to it.
async function customerVoice(gender: string, agentVoice: string) {
  if (!voiceCache || Date.now() - voiceCache.at > 10 * 60_000) voiceCache = { at: Date.now(), voices: await searchVoices({}) };
  const others = voiceCache.voices.filter((v) => v.id !== agentVoice);
  const pick =
    others.find((v) => v.gender === gender && /indian|hindi/i.test(`${v.accent} ${v.name} ${v.description}`)) ??
    others.find((v) => v.gender === gender) ??
    others.find((v) => /indian|hindi/i.test(`${v.accent} ${v.name}`)) ??
    others[0];
  if (!pick) throw new Error("This ElevenLabs account has no second voice for the test caller. Add any voice to the account and try again.");
  return pick.id;
}

class SimCall {
  readonly id = `sim_${nanoid(10)}`;
  caller: SimCaller | null = null;
  transcript: TranscriptTurn[] = [];
  endReason: EndReason | null = null;
  private sse: Response | null = null;
  private backlog: SimEvent[] = [];
  private ws: WebSocket | null = null;
  private wsClosed = false;
  private conversationId = "";
  private voiceId = "";
  private n = 0;
  private current: { turn: number; speaker: Speaker; text: string; open: boolean } | null = null;
  private pendingAgentText = "";
  private lastAgentAudio = 0;
  private connected = false;
  private phase: "starting" | "agent" | "generating" | "waiting_playback" | "ended" = "starting";
  private pendingCustomer: { turn: number; text: string; end: boolean } | null = null;
  private generation: AbortController | null = null;
  private customerTurns = 0;
  private endAfterAgent = false;
  private startedAt = Date.now();
  private phaseAt = Date.now();
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(readonly agent: AgentRecord) {}

  attach(res: Response) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    res.write(": connected\n\n");
    this.sse = res;
    for (const e of this.backlog.splice(0)) this.write(e);
    if (this.phase === "ended") res.end();
    // Closing the call window (or losing the connection) hangs up.
    res.on("close", () => {
      this.sse = null;
      if (this.phase !== "ended") this.end("stopped");
    });
  }

  async run() {
    this.emit({ type: "status", status: "connecting" });
    try {
      if (!this.agent.elevenAgentId) throw new Error("This agent is not live on ElevenLabs yet.");
      const caller = await makeSimCaller(this.agent.config);
      if (this.over()) return;
      this.caller = caller;
      this.voiceId = await customerVoice(caller.gender, this.agent.config.voice.id);
      this.emit({ type: "participants", customer: { name: caller.name, gender: caller.gender, language: caller.language, intent: caller.intent }, agent: { name: this.agent.config.name } });
      const url = await signedUrl(this.agent.elevenAgentId);
      if (this.over()) return;
      this.connect(url);
    } catch (e) {
      this.end("error", errText(e));
    }
  }

  private connect(url: string) {
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "conversation_initiation_client_data",
          // ne_channel=simulation keeps this call out of call history and caller memory (ingest.ts).
          dynamic_variables: { caller_name: "", last_call_summary: "", ne_visitor: "", ne_channel: "simulation" },
        }),
      );
      this.emit({ type: "status", status: "ringing" });
      this.phase = "agent";
      this.phaseAt = Date.now();
    };
    ws.onmessage = (m) => this.onAgentEvent(JSON.parse(String(m.data)));
    ws.onerror = () => this.phase !== "ended" && !this.connected && this.end("error", "Could not reach the agent on ElevenLabs. Try again in a moment.");
    ws.onclose = () => {
      this.wsClosed = true;
      if (this.conversationId) byConversation.delete(this.conversationId);
    };
    this.timers.push(setInterval(() => this.tick(), 200));
    // While the customer is "thinking" or the browser is still playing, tell the agent the
    // caller is there so it does not fill the silence with "are you still there?".
    this.timers.push(setInterval(() => this.phase !== "agent" && this.phase !== "ended" && this.send({ type: "user_activity" }), 3000));
  }

  // The call can be hung up while an await is in flight; TS cannot see that through `phase`.
  private over() {
    return this.phase === "ended";
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private onAgentEvent(e: Record<string, any>) {
    if (this.phase === "ended") return;
    switch (e.type) {
      case "conversation_initiation_metadata": {
        const meta = e.conversation_initiation_metadata_event ?? {};
        this.conversationId = meta.conversation_id ?? "";
        if (this.conversationId) byConversation.set(this.conversationId, this);
        if (meta.agent_output_audio_format && meta.agent_output_audio_format !== "pcm_16000")
          this.end("error", `The agent sends ${meta.agent_output_audio_format} audio; test calls support 16 kHz PCM only.`);
        return;
      }
      case "ping":
        return this.send({ type: "pong", event_id: e.ping_event?.event_id });
      case "audio":
        return this.onAgentAudio(e.audio_event?.audio_base_64 ?? "");
      case "agent_response":
        return this.onAgentText(stripTags(e.agent_response_event?.agent_response ?? ""));
      case "agent_tool_response": {
        const t = e.agent_tool_response ?? {};
        // System tools (end_call, language detection...) are plumbing, not something the owner needs to see.
        if (t.tool_type === "system") return;
        this.emit({ type: "tool", name: t.tool_name ?? "tool", ok: !t.is_error });
        this.transcript.push({ role: "agent", message: "", tool: t.tool_name });
        return;
      }
    }
  }

  private onAgentAudio(b64: string) {
    if (!b64) return;
    // The agent kept talking after a pause (e.g. "let me check" -> tool -> answer): drop the
    // customer line prepared for the pause and let the agent finish first.
    if (this.phase === "generating" || this.phase === "waiting_playback") this.cancelCustomer();
    if (!this.current || this.current.speaker !== "agent" || !this.current.open) {
      this.current = { turn: ++this.n, speaker: "agent", text: this.pendingAgentText, open: true };
      this.pendingAgentText = "";
      this.emit({ type: "turn", turn: this.current.turn, speaker: "agent", text: this.current.text });
    }
    if (!this.connected) {
      this.connected = true;
      this.startedAt = Date.now();
      this.emit({ type: "status", status: "connected" });
    }
    this.phase = "agent";
    this.lastAgentAudio = Date.now();
    this.emit({ type: "audio", turn: this.current.turn, pcm: b64 });
  }

  private onAgentText(text: string) {
    if (!text) return;
    if (this.current?.speaker === "agent" && this.current.open) {
      this.current.text = `${this.current.text} ${text}`.trim();
      this.emit({ type: "text", turn: this.current.turn, text: this.current.text });
    } else this.pendingAgentText = `${this.pendingAgentText} ${text}`.trim();
  }

  private tick() {
    if (this.phase === "ended") return;
    const now = Date.now();
    const cur = this.current;
    if (this.phase === "agent" && cur?.speaker === "agent" && cur.open && now - this.lastAgentAudio > AGENT_IDLE_MS) {
      cur.open = false;
      this.emit({ type: "turn_end", turn: cur.turn });
      this.transcript.push({ role: "agent", message: cur.text });
      if (this.wsClosed) return this.end("agent_hung_up");
      if (this.endAfterAgent) return this.end("customer_hung_up");
      if (now - this.startedAt > MAX_SECONDS * 1000) return this.end("time_limit");
      void this.nextCustomer();
      return;
    }
    if (this.phase === "agent" && this.wsClosed && !cur?.open) return this.end(this.endAfterAgent ? "customer_hung_up" : "agent_hung_up");
    if (this.phase === "agent" && !cur?.open && now - this.phaseAt > AGENT_SILENT_LIMIT_MS) return this.end("error", "The agent stopped responding.");
    if (this.phase === "waiting_playback" && now - this.phaseAt > PAUSE_LIMIT_MS) return this.end("stopped", "The call was paused for too long.");
  }

  private async nextCustomer() {
    if (!this.caller) return;
    this.phase = "generating";
    this.phaseAt = Date.now();
    const ctrl = new AbortController();
    this.generation = ctrl;
    try {
      const turnNo = this.customerTurns + 1;
      const { line, endCall } = await simCallerLine(this.agent.config, this.caller, this.transcript, turnNo, MAX_CUSTOMER_TURNS);
      if (ctrl.signal.aborted || this.phase !== "generating") return;
      const text = stripTags(line);
      this.customerTurns = turnNo;
      const turn = ++this.n;
      this.pendingCustomer = { turn, text, end: endCall || turnNo >= MAX_CUSTOMER_TURNS };
      this.current = { turn, speaker: "customer", text, open: true };
      this.emit({ type: "turn", turn, speaker: "customer", text });
      const stream = await eleven().textToSpeech.stream(this.voiceId, { text, modelId: "eleven_flash_v2_5", outputFormat: "pcm_16000" }, { abortSignal: ctrl.signal });
      let carry: Uint8Array | null = null; // PCM16 samples must not be split across events
      for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
        if (ctrl.signal.aborted) return;
        let bytes: Buffer = carry ? Buffer.concat([carry, chunk]) : Buffer.from(chunk);
        carry = bytes.length % 2 ? bytes.subarray(bytes.length - 1) : null;
        if (carry) bytes = bytes.subarray(0, bytes.length - 1);
        if (bytes.length) this.emit({ type: "audio", turn, pcm: Buffer.from(bytes).toString("base64") });
      }
      if (ctrl.signal.aborted) return;
      this.current.open = false;
      this.emit({ type: "turn_end", turn });
      this.phase = "waiting_playback";
      this.phaseAt = Date.now();
    } catch (e) {
      if (!ctrl.signal.aborted) this.end("error", `The test caller could not speak: ${errText(e)}`);
    }
  }

  private cancelCustomer() {
    this.generation?.abort();
    this.generation = null;
    if (this.pendingCustomer) {
      this.emit({ type: "cancel", turn: this.pendingCustomer.turn });
      this.customerTurns--;
    }
    this.pendingCustomer = null;
    if (this.current?.speaker === "customer") this.current = null;
    this.phase = "agent";
  }

  // The browser finished playing a customer line: now the agent hears it.
  played(turn: number) {
    const p = this.pendingCustomer;
    if (this.phase !== "waiting_playback" || !p || p.turn !== turn) return false;
    this.send({ type: "user_message", text: p.text });
    this.transcript.push({ role: "user", message: p.text });
    this.endAfterAgent = p.end;
    this.pendingCustomer = null;
    this.current = null;
    this.phase = "agent";
    this.phaseAt = Date.now();
    return true;
  }

  end(reason: EndReason, message?: string) {
    if (this.phase === "ended") return;
    this.phase = "ended";
    this.endReason = reason;
    // Hung up mid-sentence: what the agent had said so far still belongs in the review.
    if (this.current?.open && this.current.speaker === "agent" && this.current.text) this.transcript.push({ role: "agent", message: this.current.text });
    this.generation?.abort();
    this.timers.forEach(clearInterval);
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) this.ws.close();
    if (this.conversationId) byConversation.delete(this.conversationId);
    if (activeByAgent.get(this.agent.id) === this.id) activeByAgent.delete(this.agent.id);
    this.emit({ type: "end", reason, message });
    this.sse?.end();
    setTimeout(() => sims.delete(this.id), KEEP_AROUND_MS).unref?.();
  }

  async review() {
    if (!this.caller) throw new Error("The call never connected.");
    return reviewSimCall(this.agent.config, this.caller, this.transcript.filter((t) => t.message || t.tool));
  }

  private emit(e: SimEvent) {
    if (this.sse) this.write(e);
    else this.backlog.push(e);
  }

  private write(e: SimEvent) {
    this.sse?.write(`data: ${JSON.stringify(e)}\n\n`);
  }
}
