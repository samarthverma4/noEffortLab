import { useEffect, useRef, useState } from "react";
import { ConversationProvider } from "@elevenlabs/react";
import { Mic, Square, Send, Undo2, Wrench, Zap, PhoneCall } from "lucide-react";
import { api, visitorId, type AgentRecord } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useStatus } from "../../lib/useStatus";
import { useSarvamCall, type VoiceCall } from "../../lib/useSarvamCall";
import { useVoiceSession } from "../../lib/useVoiceSession";
import { Orb } from "../Orb";
import { SimCallModal } from "./SimCallModal";
import type { StudioProps } from "../../pages/Studio";

export function TalkTab(props: StudioProps) {
  const status = useStatus();
  return (
    <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
      {!status ? (
        <section className="card p-5 text-muted">Loading…</section>
      ) : status.calls === "sarvam" ? (
        <SarvamConsole agent={props.agent} />
      ) : (
        <ConversationProvider>
          <ElevenConsole agent={props.agent} />
        </ConversationProvider>
      )}
      <EditChat {...props} />
    </div>
  );
}

const sessionPath = (agent: AgentRecord) => `/agents/${agent.id}/session?visitor=${encodeURIComponent(visitorId())}`;

function SarvamConsole({ agent }: { agent: AgentRecord }) {
  const v = useSarvamCall();
  return <Console agent={agent} v={v} begin={() => v.start(() => api(sessionPath(agent)))} ready={!agent.syncError} canSimulate={false} />;
}

function ElevenConsole({ agent }: { agent: AgentRecord }) {
  const v = useVoiceSession();
  const ready = Boolean(agent.elevenAgentId);
  return <Console agent={agent} v={v} begin={() => v.start(() => api(sessionPath(agent)))} ready={ready} canSimulate={ready} />;
}

function Console({ agent, v, begin, ready, canSimulate }: { agent: AgentRecord; v: VoiceCall; begin: () => void; ready: boolean; canSimulate: boolean }) {
  const { t } = useI18n();
  const [simOpen, setSimOpen] = useState(false);
  const live = v.status === "connected";
  const scroller = useRef<HTMLOListElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [v.turns.length]);

  return (
    <section className="card p-5" aria-label="Test console">
      <div className="flex flex-col items-center">
        <Orb
          size={210}
          active={live}
          speaking={v.isSpeaking}
          processing={v.isThinking}
          getInput={v.getInput}
          getOutput={v.getOutput}
          label={live ? (v.isSpeaking ? "Assistant is speaking. You can cut in any time." : v.isThinking ? "Thinking…" : "Listening…") : v.status === "connecting" ? "Connecting…" : "Press start and talk like a caller would"}
        />
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {live || v.status === "connecting" ? (
            <button className="btn btn-ghost" onClick={() => v.stop()}>
              <Square className="size-4 text-bad" /> {t.endCall}
            </button>
          ) : (
            <button className="btn btn-primary" onClick={begin} disabled={!ready}>
              <Mic className="size-5" /> {t.startCall}
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => setSimOpen(true)} disabled={!canSimulate || live || v.status === "connecting"} title={t.scSimulateHint}>
            <PhoneCall className="size-4" /> {t.scSimulate}
          </button>
        </div>
        {simOpen && <SimCallModal agent={agent} onClose={() => setSimOpen(false)} />}
        {v.error && (
          <p role="alert" className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
            {v.error}
          </p>
        )}
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
        <Stat label="Typical response time" value={v.p50 != null ? `${(v.p50 / 1000).toFixed(2)} s` : "–"} hint="from when you stop talking to the first word back" />
        <Stat label="Interruptions handled" value={String(v.interruptions)} hint="times you cut in while it was speaking" />
        <Stat label="Actions taken" value={String(v.tools.length)} hint="bookings, alerts, transfers" />
      </dl>

      <ol ref={scroller} className="mt-4 max-h-[22rem] space-y-2 overflow-y-auto pe-1" aria-live="polite">
        {v.turns.length === 0 && <li className="py-6 text-center text-muted">The conversation appears here as you talk.</li>}
        {v.turns.map((turn) => (
          <li key={turn.id} className={`flex ${turn.role === "user" ? "justify-end" : ""}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${turn.role === "agent" ? "bg-subtle" : "bg-fg text-white"}`}>
              <p>{turn.text}</p>
              {turn.latencyMs != null && (
                <p className="mono mt-1 flex items-center gap-1 text-muted">
                  <Zap className="size-3" /> {(turn.latencyMs / 1000).toFixed(2)} s
                </p>
              )}
            </div>
          </li>
        ))}
        {v.tools.map((tool) => (
          <li key={tool.id} className="mono flex items-center gap-2 text-fg-2">
            <Wrench className="size-3.5" /> {tool.name.replace(/_/g, " ")}: {tool.status}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted">{t.disclaimer} Test calls appear in Calls after they end.</p>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl bg-subtle px-2 py-2" title={hint}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mono text-lg text-fg">{value}</dd>
    </div>
  );
}

type Msg = { role: "owner" | "builder"; text: string };

const SUGGESTIONS = ["Make the welcome message shorter and warmer", "Add Hindi", "Transfer to a human if the caller is angry", "Speak a little slower", "Use a male voice"];

function EditChat({ agent, setAgent }: StudioProps) {
  const { t } = useI18n();
  const [msgs, setMsgs] = useState<Msg[]>([{ role: "builder", text: `Talk to it on the left. When something sounds off, tell me here in plain words and I'll change it.` }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    setMsgs((m) => [...m, { role: "owner", text }]);
    setInput("");
    setBusy(true);
    try {
      const r = await api<{ agent: AgentRecord; summary: string }>(`/agents/${agent.id}/edit`, { method: "POST", json: { instruction: text } });
      setAgent(r.agent);
      setMsgs((m) => [...m, { role: "builder", text: `${r.summary}${r.agent.syncError ? " (Saved, but not live yet: see the message at the top.)" : " It's live: start a new call to hear it."}` }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "builder", text: e instanceof Error ? e.message : String(e) }]);
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    setBusy(true);
    try {
      setAgent(await api<AgentRecord>(`/agents/${agent.id}/restore`, { method: "POST", json: { index: 0 } }));
      setMsgs((m) => [...m, { role: "builder", text: "Undone. The previous version is live again." }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "builder", text: e instanceof Error ? e.message : String(e) }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card flex flex-col p-5" aria-label="Change the assistant">
      <div className="flex items-center">
        <h2 className="text-xl font-semibold">{t.changeIt}</h2>
        <button className="btn btn-ghost ms-auto !py-1 text-sm" onClick={undo} disabled={busy || !agent.versions.length}>
          <Undo2 className="size-4" /> {t.undo}
        </button>
      </div>
      <div className="mt-3 rounded-xl bg-subtle p-3">
        <p className="text-xs font-semibold text-muted">It says first</p>
        <p className="mt-1">“{agent.config.welcomeMessage}”</p>
      </div>
      <ol className="mt-3 flex-1 space-y-2 overflow-y-auto" aria-live="polite">
        {msgs.map((m, i) => (
          <li key={i} className={`rounded-xl px-3 py-2 ${m.role === "owner" ? "ms-8 bg-fg text-white" : "me-8 bg-subtle"}`}>
            {m.text}
          </li>
        ))}
        {busy && <li className="me-8 rounded-xl bg-subtle px-3 py-2 text-muted">Updating your assistant…</li>}
      </ol>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => send(s)} disabled={busy} className="chip !py-1 text-start !text-[0.84rem]">
            {s}
          </button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <label htmlFor="edit" className="sr-only">
          {t.changeIt}
        </label>
        <input id="edit" className="field" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t.changePlaceholder} maxLength={1000} />
        <button className="btn btn-primary" disabled={busy || !input.trim()} aria-label={t.apply}>
          <Send className="size-4" />
        </button>
      </form>
    </section>
  );
}
