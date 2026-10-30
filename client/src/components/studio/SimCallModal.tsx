import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Pause, Play, Volume2, VolumeX, PhoneOff, X, ChevronDown, Loader2, RotateCcw, Wrench, CheckCircle2, AlertTriangle } from "lucide-react";
import { api, type AgentRecord } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { OrbDot } from "../Orb";
import { langName } from "../../../../server/src/lib/languages";

// A test call between an AI customer and the owner's live agent. Everything heard here is
// generated during the call: the server streams both sides as 16 kHz PCM (server/src/lib/simcall.ts).

type Speaker = "agent" | "customer";
type SimEvent =
  | { type: "participants"; customer: { name: string; gender: string; language: string; intent: string }; agent: { name: string } }
  | { type: "status"; status: "connecting" | "ringing" | "connected" }
  | { type: "turn"; turn: number; speaker: Speaker; text: string }
  | { type: "text"; turn: number; text: string }
  | { type: "audio"; turn: number; pcm: string }
  | { type: "turn_end"; turn: number }
  | { type: "cancel"; turn: number }
  | { type: "tool"; name: string; ok: boolean }
  | { type: "end"; reason: "agent_hung_up" | "customer_hung_up" | "time_limit" | "stopped" | "error"; message?: string };
type Line = { turn: number; speaker: Speaker; text: string; tools: string[]; shown: boolean };
type Review = { intent: string; outcome: string; resolved: boolean; issues: string[] };
type Phase = "connecting" | "ringing" | "connected" | "ended";

const RATE = 16000;
const GAP = 0.35; // seconds of natural pause when the other person starts talking

// Schedules every chunk on one Web Audio timeline. Suspending the context pauses playback and
// the clock the call logic reads, so pause/resume holds the whole conversation.
class CallAudio {
  ctx = new AudioContext();
  master = this.ctx.createGain();
  analyser: Record<Speaker, AnalyserNode> = { agent: this.ctx.createAnalyser(), customer: this.ctx.createAnalyser() };
  private playhead = 0;
  private lastSpeaker: Speaker | null = null;
  private segs: { turn: number; speaker: Speaker; start: number; end: number; src: AudioBufferSourceNode; pcm: Int16Array }[] = [];
  connectedAt: number | null = null;

  constructor() {
    this.master.connect(this.ctx.destination);
    for (const a of Object.values(this.analyser)) {
      a.fftSize = 256;
      a.smoothingTimeConstant = 0.6;
      a.connect(this.master);
    }
  }

  push(turn: number, speaker: Speaker, b64: string) {
    const bin = atob(b64);
    const pcm = new Int16Array(bin.length >> 1);
    for (let i = 0; i < pcm.length; i++) pcm[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16;
    const buf = this.ctx.createBuffer(1, pcm.length, RATE);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.analyser[speaker]);
    const gap = this.lastSpeaker && this.lastSpeaker !== speaker ? GAP : 0;
    const start = Math.max(this.playhead + gap, this.ctx.currentTime + 0.06);
    src.start(start);
    this.playhead = start + buf.duration;
    this.lastSpeaker = speaker;
    this.segs.push({ turn, speaker, start, end: this.playhead, src, pcm });
    this.connectedAt ??= start;
  }

  turnEnd(turn: number) {
    return Math.max(0, ...this.segs.filter((s) => s.turn === turn).map((s) => s.end));
  }
  turnStart(turn: number) {
    const s = this.segs.find((x) => x.turn === turn);
    return s ? s.start : Infinity;
  }
  cancel(turn: number) {
    for (const s of this.segs.filter((x) => x.turn === turn)) {
      try {
        s.src.stop();
      } catch {
        /* not started yet */
      }
    }
    this.segs = this.segs.filter((x) => x.turn !== turn);
    this.playhead = Math.max(this.ctx.currentTime, ...this.segs.map((s) => s.end));
    this.lastSpeaker = this.segs[this.segs.length - 1]?.speaker ?? null;
  }
  speakingNow(): Speaker | null {
    const t = this.ctx.currentTime;
    return this.segs.find((s) => s.start <= t && t < s.end)?.speaker ?? null;
  }
  drained() {
    return this.ctx.currentTime >= this.playhead;
  }
  stopAll() {
    this.segs.forEach((s) => {
      try {
        s.src.stop();
      } catch {
        /* already done */
      }
    });
  }
  // The call as heard, gaps included, as a 16 kHz mono WAV for replay.
  recording(): Blob | null {
    const played = this.segs.filter((s) => s.start < this.ctx.currentTime);
    if (!played.length) return null;
    const t0 = played[0].start;
    const total = Math.ceil((Math.min(this.ctx.currentTime, Math.max(...played.map((s) => s.end))) - t0) * RATE);
    const out = new Int16Array(total);
    for (const s of played) {
      const at = Math.round((s.start - t0) * RATE);
      out.set(s.pcm.subarray(0, Math.max(0, Math.min(s.pcm.length, total - at))), at);
    }
    const head = new DataView(new ArrayBuffer(44));
    const w = (o: number, str: string) => [...str].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF");
    head.setUint32(4, 36 + out.byteLength, true);
    w(8, "WAVEfmt ");
    head.setUint32(16, 16, true);
    head.setUint16(20, 1, true);
    head.setUint16(22, 1, true);
    head.setUint32(24, RATE, true);
    head.setUint32(28, RATE * 2, true);
    head.setUint16(32, 2, true);
    head.setUint16(34, 16, true);
    w(36, "data");
    head.setUint32(40, out.byteLength, true);
    return new Blob([head, out], { type: "audio/wav" });
  }
}

const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function SimCallModal({ agent, onClose }: { agent: AgentRecord; onClose: () => void }) {
  const { t } = useI18n();
  const [run, setRun] = useState(0); // bump to call again
  const [phase, setPhase] = useState<Phase>("connecting");
  const [people, setPeople] = useState<Extract<SimEvent, { type: "participants" }> | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [speaking, setSpeaking] = useState<Speaker | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [showText, setShowText] = useState(true);
  const [ended, setEnded] = useState<{ reason: string; message?: string } | null>(null);
  const [review, setReview] = useState<Review | "loading" | { error: string } | null>(null);
  const [replay, setReplay] = useState<string | null>(null);
  const audio = useRef<CallAudio | null>(null);
  const simId = useRef<string | null>(null);
  const hangup = useRef<() => void>(() => {});
  const dialog = useRef<HTMLDivElement | null>(null);
  const lostText = useRef(t.scLost);
  lostText.current = t.scLost;

  useEffect(() => {
    const a = new CallAudio();
    audio.current = a;
    const turns = new Map<number, Speaker>();
    const reported = new Set<number>();
    const customerEnds = new Map<number, number>(); // turn -> when its audio finishes on the timeline
    let pendingTools: string[] = [];
    let endInfo: { reason: string; message?: string } | null = null;
    let es: EventSource | null = null;
    let closed = false;
    let url = "";
    setPhase("connecting");
    setPeople(null);
    setLines([]);
    setEnded(null);
    setReview(null);
    setReplay(null);
    setElapsed(0);
    setPaused(false);

    const finish = (info: { reason: string; message?: string }) => {
      if (closed) return;
      closed = true;
      es?.close();
      clearInterval(timer);
      a.stopAll();
      const wav = a.recording();
      if (wav) setReplay((url = URL.createObjectURL(wav)));
      setSpeaking(null);
      setPhase("ended");
      setEnded(info);
    };
    hangup.current = () => {
      if (simId.current) api(`/agents/${agent.id}/simcall/${simId.current}`, { method: "DELETE" }).catch(() => {});
      finish({ reason: "stopped" });
    };

    // Clock, active speaker, transcript reveal, and "the customer line has been heard".
    const timer = window.setInterval(() => {
      const now = a.ctx.currentTime;
      if (a.connectedAt != null) setElapsed(Math.max(0, now - a.connectedAt));
      setSpeaking(a.speakingNow());
      setLines((ls) => (ls.some((l) => !l.shown && a.turnStart(l.turn) <= now) ? ls.map((l) => (!l.shown && a.turnStart(l.turn) <= now ? { ...l, shown: true } : l)) : ls));
      for (const [turn, end] of customerEnds)
        if (!reported.has(turn) && now >= end) {
          reported.add(turn);
          api(`/agents/${agent.id}/simcall/${simId.current}/played`, { method: "POST", json: { turn } }).catch(() => {});
        }
      // The server has hung up: let whatever is still queued play out, then show the summary.
      if (endInfo && a.drained()) finish(endInfo);
    }, 80);

    (async () => {
      try {
        const { id } = await api<{ id: string }>(`/agents/${agent.id}/simcall`, { method: "POST" });
        if (closed) return void api(`/agents/${agent.id}/simcall/${id}`, { method: "DELETE" }).catch(() => {});
        simId.current = id;
        es = new EventSource(`/api/agents/${agent.id}/simcall/${id}/events`);
        es.onmessage = (m) => {
          const e = JSON.parse(m.data) as SimEvent;
          switch (e.type) {
            case "participants":
              return setPeople(e);
            case "status":
              return setPhase(e.status);
            case "turn": {
              turns.set(e.turn, e.speaker);
              // Read now: React runs the updater later, after pendingTools has been cleared.
              const tools = e.speaker === "agent" ? pendingTools : [];
              if (e.speaker === "agent") pendingTools = [];
              setLines((ls) => [...ls, { turn: e.turn, speaker: e.speaker, text: e.text, tools, shown: false }]);
              return;
            }
            case "text":
              return setLines((ls) => ls.map((l) => (l.turn === e.turn ? { ...l, text: e.text } : l)));
            case "audio":
              return a.push(e.turn, turns.get(e.turn) ?? "agent", e.pcm);
            case "turn_end":
              if (turns.get(e.turn) === "customer") customerEnds.set(e.turn, a.turnEnd(e.turn));
              return;
            case "cancel":
              a.cancel(e.turn);
              customerEnds.delete(e.turn);
              return setLines((ls) => ls.filter((l) => l.turn !== e.turn));
            case "tool":
              pendingTools = [...pendingTools, e.name];
              return;
            case "end":
              es?.close();
              if (e.reason === "stopped" || e.reason === "error") return finish(e);
              endInfo = e;
              return;
          }
        };
        es.onerror = () => !endInfo && !closed && finish({ reason: "error", message: lostText.current });
      } catch (err) {
        finish({ reason: "error", message: err instanceof Error ? err.message : String(err) });
      }
    })();

    return () => {
      if (!closed && simId.current) api(`/agents/${agent.id}/simcall/${simId.current}`, { method: "DELETE" }).catch(() => {});
      closed = true;
      es?.close();
      clearInterval(timer);
      a.stopAll();
      a.ctx.close();
      if (url) URL.revokeObjectURL(url);
      simId.current = null;
    };
  }, [agent.id, run]);

  // Summary once the call is over (only if there was a conversation to review).
  useEffect(() => {
    if (phase !== "ended" || !simId.current || lines.filter((l) => l.shown).length < 2) return;
    setReview("loading");
    api<Review>(`/agents/${agent.id}/simcall/${simId.current}/review`, { method: "POST" })
      .then(setReview)
      .catch((e) => setReview({ error: e instanceof Error ? e.message : String(e) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (audio.current) audio.current.master.gain.value = muted ? 0 : volume;
  }, [muted, volume]);

  // Escape hangs up and closes; focus starts inside the dialog.
  useEffect(() => {
    dialog.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = () => {
    hangup.current();
    onClose();
  };
  const togglePause = async () => {
    const a = audio.current;
    if (!a) return;
    if (paused) await a.ctx.resume();
    else await a.ctx.suspend();
    setPaused(!paused);
  };

  const live = phase !== "ended";
  const status = !live ? `${t.scEnded} · ${fmt(elapsed)}` : paused ? t.scPaused : phase === "connected" ? `${t.scConnected} · ${fmt(elapsed)}` : phase === "ringing" ? t.scRinging : t.scConnecting;
  const shown = lines.filter((l) => l.shown && l.text);
  const nameOf = (s: Speaker) => (s === "agent" ? agent.config.name : (people?.customer.name ?? t.scCustomer));

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="sim-title" className="sim-in flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl outline-none">
        <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
          <h2 id="sim-title" className="text-base">
            {t.scTitle}
          </h2>
          <span className="rounded-full bg-subtle px-2.5 py-0.5 text-xs text-muted">{t.scSandbox}</span>
          <button className="icon-btn ms-auto" onClick={close} aria-label={t.scClose}>
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          <p className="mono mt-4 text-center text-sm text-fg-2" role="status" aria-live="polite">
            {status}
          </p>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Participant
              who="customer"
              name={people?.customer.name ?? t.scFindingCaller}
              known={Boolean(people)}
              role={people ? `${t.scCustomer} · ${langName(people.customer.language)}` : t.scCustomer}
              note={people ? `${t.scWants} ${people.customer.intent}` : undefined}
              speaking={speaking === "customer" && !paused}
              analyser={audio.current?.analyser.customer}
              ringing={false}
            />
            <Participant
              who="agent"
              name={agent.config.name}
              role={t.scAgentRole}
              speaking={speaking === "agent" && !paused}
              analyser={audio.current?.analyser.agent}
              ringing={phase === "connecting" || phase === "ringing"}
            />
          </div>

          {live ? (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <Control onClick={togglePause} disabled={phase !== "connected"} label={paused ? t.scResume : t.scPause}>
                {paused ? <Play className="size-5 fill-current" /> : <Pause className="size-5 fill-current" />}
              </Control>
              <Control onClick={() => setMuted((m) => !m)} label={muted ? t.scUnmute : t.scMute} pressed={muted}>
                {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
              </Control>
              <label className="flex h-11 items-center gap-2 rounded-full bg-subtle px-3 text-sm text-fg-2">
                <span className="sr-only">{t.scVolume}</span>
                <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => (setVolume(Number(e.target.value)), setMuted(false))} className="w-20 accent-[var(--color-fg)] sm:w-24" aria-label={t.scVolume} />
              </label>
              <button className="ms-1 grid h-11 place-items-center rounded-full bg-bad px-5 text-white hover:opacity-90" onClick={() => hangup.current()} aria-label={t.scEnd}>
                <span className="flex items-center gap-2 text-sm font-medium">
                  <PhoneOff className="size-5" /> {t.scEnd}
                </span>
              </button>
            </div>
          ) : (
            <Summary ended={ended} review={review} replay={replay} elapsed={elapsed} onAgain={() => setRun((r) => r + 1)} onClose={close} />
          )}

          <section className="mt-5">
            <button className="flex items-center gap-1.5 text-sm text-muted hover:text-fg" onClick={() => setShowText((s) => !s)} aria-expanded={showText}>
              <ChevronDown className={`size-4 transition ${showText ? "" : "-rotate-90"}`} /> {t.scTranscript} {shown.length > 0 && `(${shown.length})`}
            </button>
            {showText && (
              <ol className="mt-2 space-y-2" aria-live="polite">
                {shown.length === 0 && <li className="py-3 text-center text-sm text-muted">{live ? t.scTranscriptEmpty : t.scNoConversation}</li>}
                {shown.map((l) => (
                  <li key={l.turn} className={`flex flex-col ${l.speaker === "customer" ? "items-end" : "items-start"}`}>
                    {l.tools.map((tool, i) => (
                      <span key={i} className="mb-1 flex items-center gap-1.5 text-xs text-muted">
                        <Wrench className="size-3.5" /> {t.scUsedTool.replace("{tool}", tool.replace(/_/g, " "))}
                      </span>
                    ))}
                    <span className="mb-0.5 text-xs text-muted">{nameOf(l.speaker)}</span>
                    <span className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[0.95rem] ${l.speaker === "customer" ? "bg-primary text-white" : "bg-subtle"}`}>{l.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Participant({ who, name, known = true, role, note, speaking, analyser, ringing }: { who: Speaker; name: string; known?: boolean; role: string; note?: string; speaking: boolean; analyser?: AnalyserNode; ringing: boolean }) {
  const { t } = useI18n();
  const initials = known ? name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() : "";
  return (
    <div className={`min-w-0 rounded-2xl border p-4 transition ${speaking ? "border-fg/25 bg-subtle" : "border-line"}`}>
      <div className="flex items-center gap-3">
        <span className={`relative grid size-12 shrink-0 place-items-center rounded-full ${ringing ? "sim-ring" : ""}`}>
          {who === "agent" ? <OrbDot size={48} /> : <span className="grid size-12 place-items-center rounded-full bg-[#8e8e96] text-sm font-medium text-white">{initials || <Loader2 className="size-4 animate-spin" />}</span>}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-sm text-muted">{role}</span>
        </span>
        <span className={`ms-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-medium transition ${speaking ? "bg-fg text-white" : "invisible"}`}>{t.scSpeaking}</span>
      </div>
      <Wave analyser={analyser} active={speaking} />
      {note && <p className="mt-2 line-clamp-2 text-sm text-fg-2">{note}</p>}
    </div>
  );
}

// Mirrored bars from the speaker's own analyser: they move only when that person's audio plays.
function Wave({ analyser, active }: { analyser?: AnalyserNode; active: boolean }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !analyser) return;
    const g = el.getContext("2d")!;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const dpr = window.devicePixelRatio || 1;
    const bars = 28;
    const id = window.setInterval(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== w * dpr) (el.width = w * dpr), (el.height = h * dpr);
      analyser.getByteFrequencyData(data);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#b455a8");
      grad.addColorStop(0.45, "#6b4fa6");
      grad.addColorStop(0.8, "#f2392e");
      grad.addColorStop(1, "#ff8c1a");
      g.fillStyle = grad;
      const step = (w - 4) / bars;
      for (let i = 0; i < bars; i++) {
        // Speech energy sits in the lower bins; spread those across the bars.
        const v = data[Math.floor((i / bars) * data.length * 0.6)] / 255;
        const bh = Math.max(3, v * h * 0.95);
        g.beginPath();
        g.roundRect(2 + i * step + step * 0.25, (h - bh) / 2, step * 0.5, bh, 2);
        g.fill();
      }
    }, 50);
    return () => clearInterval(id);
  }, [analyser]);
  return <canvas ref={canvas} className={`mt-3 block h-10 w-full transition-opacity ${active ? "opacity-100" : "opacity-35"}`} aria-hidden="true" />;
}

function Control({ onClick, label, disabled, pressed, children }: { onClick: () => void; label: string; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  return (
    <button className={`grid size-11 place-items-center rounded-full transition disabled:opacity-40 ${pressed ? "bg-fg text-white" : "bg-subtle text-fg hover:bg-line"}`} onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={pressed}>
      {children}
    </button>
  );
}

function Summary({ ended, review, replay, elapsed, onAgain, onClose }: { ended: { reason: string; message?: string } | null; review: Review | "loading" | { error: string } | null; replay: string | null; elapsed: number; onAgain: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const why: Record<string, string> = { agent_hung_up: t.scWhyAgent, customer_hung_up: t.scWhyCustomer, time_limit: t.scWhyLimit, stopped: t.scWhyStopped, error: t.scWhyError };
  return (
    <section className="mt-5 rounded-2xl border border-line p-4" aria-label={t.scSummary}>
      <p className="text-sm text-fg-2">
        {why[ended?.reason ?? "stopped"]} · {fmt(elapsed)}
      </p>
      {ended?.message && (
        <p role="alert" className="mt-2 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
          {ended.message}
        </p>
      )}
      {review === "loading" && (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" /> {t.scReviewing}
        </p>
      )}
      {review && typeof review === "object" && "error" in review && <p className="mt-3 text-sm text-bad">{review.error}</p>}
      {review && typeof review === "object" && "intent" in review && (
        <dl className="mt-3 grid gap-3 text-sm">
          <div>
            <dt className="text-muted">{t.scIntent}</dt>
            <dd className="mt-0.5">{review.intent}</dd>
          </div>
          <div>
            <dt className="text-muted">{t.scOutcome}</dt>
            <dd className="mt-0.5 flex items-start gap-1.5">
              {review.resolved ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />} {review.outcome}
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t.scIssues}</dt>
            <dd className="mt-0.5">
              {review.issues.length ? (
                <ul className="list-disc space-y-1 ps-5">
                  {review.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              ) : (
                t.scNoIssues
              )}
            </dd>
          </div>
        </dl>
      )}
      {replay && (
        <div className="mt-4">
          <p className="mb-1 text-sm text-muted">{t.scReplay}</p>
          <audio controls src={replay} className="w-full" />
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={onAgain}>
          <RotateCcw className="size-4" /> {t.scAgain}
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          {t.scClose}
        </button>
      </div>
    </section>
  );
}
