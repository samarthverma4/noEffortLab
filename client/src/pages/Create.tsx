import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ConversationProvider } from "@elevenlabs/react";
import { Mic, Square, ArrowRight, Check, Loader2 } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useVoiceSession } from "../lib/useVoiceSession";
import { Orb } from "../components/Orb";
import { SampleButton } from "./Agents";
import { STARTERS, EXAMPLE_PROMPTS } from "../../../server/src/lib/packs";
import { BRIEF_MAX } from "../../../server/src/lib/schema";

export function Create() {
  const { t, lang } = useI18n();
  const nav = useNavigate();
  const [brief, setBrief] = useState("");
  const [building, setBuilding] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const build = async (text = brief) => {
    if (text.trim().length < 10) return setError("Add a little more detail: what the assistant should do, and for which business.");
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
      <section className="mx-auto flex max-w-xl flex-col items-center py-16 text-center">
        <Orb size={180} active={false} speaking={false} />
        <h1 className="mt-6 text-3xl font-bold">{brief.length > 80 ? `${brief.slice(0, 80)}…` : brief}</h1>
        <ol className="mt-8 w-full space-y-3 text-left" aria-live="polite">
          {t.building.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 rounded-xl px-4 py-3 ${i <= step ? "bg-white" : "opacity-50"}`}>
              {i < step ? <Check className="size-5 text-peacock" /> : i === step ? <Loader2 className="size-5 animate-spin text-marigold" /> : <span className="size-5" />}
              <span className="font-medium">{label}</span>
            </li>
          ))}
        </ol>
      </section>
    );

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr] lg:gap-12">
      <section>
        <p className="text-sm font-semibold uppercase tracking-widest text-marigold">{t.tagline}</p>
        <h1 className="mt-3 text-4xl font-bold leading-[1.05] sm:text-5xl">{t.heroTitle}</h1>
        <p className="mt-4 max-w-xl text-lg text-ink-2">{t.heroSub}</p>

        <form
          className="card mt-8 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            build();
          }}
        >
          <label htmlFor="brief" className="sr-only">
            Describe your assistant
          </label>
          <textarea
            id="brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value.slice(0, BRIEF_MAX))}
            placeholder={t.briefPlaceholder}
            rows={5}
            className="w-full resize-none bg-transparent text-lg leading-relaxed outline-none placeholder:text-muted/70"
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <SpeakBrief lang={lang} onText={(txt) => setBrief((b) => (b ? `${b} ${txt}` : txt).slice(0, BRIEF_MAX))} />
            <span className={`mono ml-auto ${brief.length > BRIEF_MAX - 50 ? "text-kumkum" : "text-muted"}`}>
              {brief.length}/{BRIEF_MAX}
            </span>
            <button className="btn btn-primary" disabled={brief.trim().length < 10}>
              {t.build} <ArrowRight className="size-4" />
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-kumkum-soft px-3 py-2 text-sm text-kumkum">
              {error}
            </p>
          )}
        </form>

        <h2 className="mt-8 text-sm font-semibold text-muted">{t.startWith}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <button key={s.id} type="button" onClick={() => setBrief(s.prompt)} className="rounded-full border border-line bg-white px-4 py-2 text-left font-semibold hover:border-ink-2">
              <span aria-hidden="true">{s.emoji}</span> {lang === "hi" ? s.labelHi : s.label}
            </button>
          ))}
        </div>
        <h2 className="mt-6 text-sm font-semibold text-muted">{t.tryExample}</h2>
        <ul className="mt-2 space-y-1">
          {EXAMPLE_PROMPTS.map((p) => (
            <li key={p}>
              <button type="button" onClick={() => setBrief(p)} className="text-left text-ink-2 underline decoration-line underline-offset-4 hover:decoration-marigold">
                {p}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5 text-sm text-muted">
          Just looking around? <SampleButton />
        </div>
      </section>

      <aside className="card flex flex-col items-center self-start p-6 text-center lg:sticky lg:top-24">
        <ConversationProvider>
          <Saathi
            onBrief={(b) => {
              setBrief(b.slice(0, BRIEF_MAX));
              build(b.slice(0, BRIEF_MAX));
            }}
          />
        </ConversationProvider>
      </aside>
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
    <>
      <h2 className="text-2xl font-bold">{t.orTalk}</h2>
      <p className="mt-1 text-ink-2">{t.saathiHint}</p>
      <div className="my-4">
        <Orb size={200} active={v.status === "connected"} speaking={v.isSpeaking} getInput={v.getInput} getOutput={v.getOutput} />
      </div>
      {live ? (
        <button className="btn btn-ghost" onClick={() => v.stop()}>
          <Square className="size-4" /> {t.endCall}
        </button>
      ) : (
        <button
          className="btn btn-voice text-lg"
          onClick={() => {
            done.current = false;
            v.start(() => api("/architect/session"));
          }}
        >
          <Mic className="size-5" /> {t.talkToSaathi}
        </button>
      )}
      {v.error && (
        <p role="alert" className="mt-3 text-sm text-kumkum">
          {v.error}
        </p>
      )}
      <ul className="mt-5 w-full space-y-2 text-left" aria-live="polite">
        {last.map((turn) => (
          <li key={turn.id} className={`rounded-xl px-3 py-2 text-sm ${turn.role === "agent" ? "bg-marigold-soft" : "bg-chalk"}`}>
            <span className="font-semibold">{turn.role === "agent" ? "Saathi" : "You"}: </span>
            {turn.text}
          </li>
        ))}
      </ul>
    </>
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
        <button type="button" className="btn btn-ghost !py-1.5 text-sm" onClick={() => (rec.stop(), setRec(null))}>
          <Square className="size-4 text-kumkum" /> Stop recording
        </button>
      ) : (
        <button type="button" className="btn btn-ghost !py-1.5 text-sm" onClick={start} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Mic className="size-4" />} {busy ? "Writing it down…" : "Dictate"}
        </button>
      )}
      {err && <span className="text-sm text-kumkum">{err}</span>}
    </span>
  );
}
