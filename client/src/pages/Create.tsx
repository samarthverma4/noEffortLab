import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ConversationProvider } from "@elevenlabs/react";
import { Mic, Square, ArrowUp, Check, Loader2, Home, CalendarDays, Headphones, Handshake, Wallet, type LucideIcon } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useVoiceSession } from "../lib/useVoiceSession";
import { Orb } from "../components/Orb";
import { SampleButton } from "./Agents";
import { STARTERS, EXAMPLE_PROMPTS } from "../../../server/src/lib/packs";
import { BRIEF_MAX } from "../../../server/src/lib/schema";

const STARTER_ICONS: Record<string, LucideIcon> = { lead_generation: Home, appointments: CalendarDays, support: Headphones, negotiation: Handshake, collections: Wallet };

export function Create() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const [brief, setBrief] = useState("");
  const [building, setBuilding] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const build = async (text = brief) => {
    if (text.trim().length < 10) return setError("Add a little more detail: what the agent should do, and for which business.");
    setError(null);
    setBuilding(true);
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, 3)), 3500);
    try {
      const rec = await api<AgentRecord>("/agents", { method: "POST", json: { brief: text.trim() } });
      nav(`/agents/${rec.id}?new=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBuilding(false);
    } finally {
      clearInterval(timer);
    }
  };

  if (building)
    return (
      <section className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
        <Orb size={160} active={false} speaking={false} />
        <p className="mt-8 line-clamp-2 text-fg-2">{brief}</p>
        <ol className="mt-6 w-full space-y-1 text-left" aria-live="polite">
          {t.building.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${i <= step ? "" : "opacity-40"}`}>
              {i < step ? <Check className="size-4 text-ok" /> : i === step ? <Loader2 className="size-4 animate-spin" /> : <span className="size-4" />}
              <span>{label}</span>
            </li>
          ))}
        </ol>
      </section>
    );

  return (
    <div className="mx-auto max-w-3xl">
      <section className="pt-4 text-center sm:pt-10">
        <p className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm text-fg-2">
          <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" /> {t.tagline}
        </p>
        <h1 className="mt-5 text-balance text-4xl sm:text-[3.4rem] sm:leading-[1.05]">{t.heroTitle}</h1>
        <p className="mx-auto mt-4 max-w-xl text-balance text-[1.05rem] text-muted">{t.heroSub}</p>
      </section>

      <form
        className="card mt-8 p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.12)] focus-within:border-fg/30"
        onSubmit={(e) => {
          e.preventDefault();
          build();
        }}
      >
        <label htmlFor="brief" className="sr-only">
          Describe your agent
        </label>
        <textarea
          id="brief"
          value={brief}
          onChange={(e) => setBrief(e.target.value.slice(0, BRIEF_MAX))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) build();
          }}
          placeholder={t.briefPlaceholder}
          rows={4}
          className="w-full resize-none bg-transparent px-2 py-1.5 text-[1.02rem] leading-relaxed outline-none placeholder:text-muted/80"
        />
        <div className="flex flex-wrap items-center gap-2 px-1">
          <SpeakBrief lang={lang} onText={(txt) => setBrief((b) => (b ? `${b} ${txt}` : txt).slice(0, BRIEF_MAX))} />
          <span className={`mono ml-auto ${brief.length > BRIEF_MAX - 50 ? "text-bad" : "text-muted"}`}>
            {brief.length}/{BRIEF_MAX}
          </span>
          <button className="btn btn-primary !pr-3" disabled={brief.trim().length < 10}>
            {t.build}
            <span className="grid size-6 place-items-center rounded-full bg-white/15">
              <ArrowUp className="size-3.5" />
            </span>
          </button>
        </div>
        {error && (
          <p role="alert" className="mx-1 mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
            {error}
          </p>
        )}
      </form>

      <div className="mt-4 flex flex-wrap justify-center gap-2" aria-label={t.startWith}>
        {STARTERS.map((s) => {
          const Icon = STARTER_ICONS[s.id] ?? Home;
          return (
            <button key={s.id} type="button" className="chip" aria-pressed={brief === s.prompt} onClick={() => setBrief(s.prompt)}>
              <Icon className="size-3.5" /> {lang === "hi" ? s.labelHi : s.label}
            </button>
          );
        })}
      </div>

      <div className="mt-10 grid gap-4 sm:grid-cols-2">
        <ConversationProvider>
          <Saathi
            onBrief={(b) => {
              setBrief(b.slice(0, BRIEF_MAX));
              build(b.slice(0, BRIEF_MAX));
            }}
          />
        </ConversationProvider>
        <section className="card flex flex-col p-5">
          <h2 className="text-[1.05rem]">{t.tryExample}</h2>
          <ul className="mt-2 divide-y divide-line">
            {EXAMPLE_PROMPTS.map((p) => (
              <li key={p}>
                <button type="button" onClick={() => setBrief(p)} className="w-full py-2.5 text-left text-sm text-fg-2 hover:text-fg">
                  {p}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-3 text-sm text-muted">
            <SampleButton />
          </div>
        </section>
      </div>
    </div>
  );
}

// Voice interview with the Architect agent; it hands back the brief via the submit_brief client tool.
function Saathi({ onBrief }: { onBrief: (brief: string) => void }) {
  const { t } = useI18n();
  const done = useRef(false);
  const v = useVoiceSession({
    clientTools: {
      submit_brief: ({ brief }: { brief?: unknown }) => {
        if (typeof brief === "string" && !done.current) {
          done.current = true;
          setTimeout(() => {
            v.stop();
            onBrief(brief);
          }, 2500); // let Saathi finish "building your assistant now"
        }
        return "ok";
      },
    },
  });
  const live = v.status === "connected" || v.status === "connecting";
  const last = v.turns.slice(-3);

  return (
    <section className="card flex flex-col p-5">
      <div className="flex items-center gap-4">
        <Orb size={56} active={v.status === "connected"} speaking={v.isSpeaking} getInput={v.getInput} getOutput={v.getOutput} />
        <div className="min-w-0">
          <h2 className="text-[1.05rem]">{t.orTalk}</h2>
          <p className="text-sm text-muted">{t.saathiHint}</p>
        </div>
      </div>
      <ul className="mt-3 space-y-1.5" aria-live="polite">
        {last.map((turn) => (
          <li key={turn.id} className={`rounded-xl px-3 py-2 text-sm ${turn.role === "agent" ? "bg-subtle" : "ml-6 bg-fg text-white"}`}>
            {turn.text}
          </li>
        ))}
      </ul>
      {v.error && (
        <p role="alert" className="mt-3 text-sm text-bad">
          {v.error}
        </p>
      )}
      <div className="mt-auto pt-4">
        {live ? (
          <button className="btn btn-ghost" onClick={() => v.stop()}>
            <Square className="size-3.5" /> {t.endCall}
          </button>
        ) : (
          <button
            className="btn btn-primary"
            onClick={() => {
              done.current = false;
              v.start(() => api("/architect/session"));
            }}
          >
            <Mic className="size-4" /> {t.talkToSaathi}
          </button>
        )}
      </div>
    </section>
  );
}

// Fallback: record, transcribe with Scribe, drop the text into the box.
function SpeakBrief({ onText, lang }: { onText: (t: string) => void; lang: string }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => rec?.stream.getTracks().forEach((t) => t.stop()), [rec]);

  const start = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setBusy(true);
        try {
          const fd = new FormData();
          fd.append("audio", new Blob(chunks, { type: mr.mimeType }), "brief.webm");
          if (lang === "hi") fd.append("language", "hi");
          const r = await api<{ text: string }>("/stt", { method: "POST", body: fd });
          if (r.text) onText(r.text);
        } catch (e) {
          setErr(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      };
      mr.start();
      setRec(mr);
    } catch {
      setErr("Microphone is blocked. Allow it in the address bar.");
    }
  };

  return (
    <span className="flex items-center gap-2">
      {rec ? (
        <button type="button" className="btn btn-ghost !h-9 text-sm" onClick={() => (rec.stop(), setRec(null))}>
          <Square className="size-3.5 text-bad" /> Stop
        </button>
      ) : (
        <button type="button" className="btn btn-ghost !h-9 text-sm" onClick={start} disabled={busy} aria-label="Dictate your description">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Mic className="size-4" />} {busy ? "Transcribing…" : "Dictate"}
        </button>
      )}
      {err && <span className="text-sm text-bad">{err}</span>}
    </span>
  );
}
