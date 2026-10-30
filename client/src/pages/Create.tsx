import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, Square, ArrowUp, Loader2, Home, CalendarDays, Headphones, Handshake, Wallet, type LucideIcon } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import type { Turn } from "../lib/useVoiceSession";
import { SampleButton } from "./Agents";
import { ConversationStage } from "../components/builder/ConversationStage";
import { ConfigWorkspace } from "../components/builder/ConfigWorkspace";
import { applyChip, EMPTY_FORM, formToDraft, unspecifiedDefaults, type Draft, type Form } from "../components/builder/draftForm";
import { STARTERS } from "../../../server/src/lib/packs";
import { BRIEF_MAX } from "../../../server/src/lib/schema";

const STARTER_ICONS: Record<string, LucideIcon> = { lead_generation: Home, appointments: CalendarDays, support: Headphones, negotiation: Handshake, collections: Wallet };
const MIN_BRIEF = 10;

// IDLE/DESCRIBING -> LISTENING (optional) -> EXTRACTING -> AUTO_FILLING -> REVIEW -> CREATING -> studio.
// Errors keep the stage and everything entered, with a retry.
type Stage = "describe" | "conversation" | "extracting" | "filling" | "review" | "creating";

export function Create() {
  const nav = useNavigate();
  const [stage, setStage] = useState<Stage>("describe");
  const [brief, setBrief] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [creatingStep, setCreatingStep] = useState(0);
  const extractId = useRef(0);

  const extract = async (text: string) => {
    const id = ++extractId.current;
    setBrief(text);
    setError(null);
    setDraft(null);
    setForm(EMPTY_FORM);
    setStage("extracting");
    try {
      const d = await api<Draft>("/agents/draft", { method: "POST", json: { brief: text } });
      if (id !== extractId.current) return; // a newer request or the owner went back
      setForm({ ...EMPTY_FORM, ...unspecifiedDefaults(d) });
      setDraft(d);
      setStage("filling");
    } catch (e) {
      if (id === extractId.current) setError(e instanceof Error ? e.message : String(e));
    }
  };

  const create = async () => {
    if (!draft) return;
    setStage("creating");
    setError(null);
    setCreatingStep(0);
    const timer = setInterval(() => setCreatingStep((s) => Math.min(s + 1, 2)), 4000);
    try {
      const rec = await api<AgentRecord>("/agents", { method: "POST", json: { brief, draft: formToDraft(form, draft) } });
      nav(`/agents/${rec.id}?new=1`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStage("review");
    } finally {
      clearInterval(timer);
    }
  };

  const back = () => {
    extractId.current++;
    setError(null);
    setStage("describe");
  };

  if (stage === "conversation")
    return (
      <ConversationStage
        onBrief={(b) => extract(b.slice(0, BRIEF_MAX))}
        onTypeInstead={(turns) => {
          // Keep what the owner already said, so typing continues the conversation.
          const said = turns.filter((x: Turn) => x.role === "user").map((x) => x.text).join(" ");
          if (said && !brief.trim()) setBrief(said.slice(0, BRIEF_MAX));
          setStage("describe");
        }}
      />
    );

  if (stage !== "describe")
    return (
      <ConfigWorkspace
        phase={stage === "creating" ? "creating" : stage}
        brief={brief}
        draft={draft}
        form={form}
        setForm={setForm}
        onFilled={() => setStage((s) => (s === "filling" ? "review" : s))}
        onCreate={create}
        onBack={back}
        onRetry={() => (draft ? create() : extract(brief))}
        error={error}
        creatingStep={creatingStep}
      />
    );

  return <Describe brief={brief} setBrief={setBrief} onCreate={() => extract(brief.trim())} onTalk={() => setStage("conversation")} />;
}

function Describe({ brief, setBrief, onCreate, onTalk }: { brief: string; setBrief: (s: string) => void; onCreate: () => void; onTalk: () => void }) {
  const { t, lang } = useI18n();
  const ready = brief.trim().length >= MIN_BRIEF;

  return (
    <div className="stage-in mx-auto max-w-[820px] pt-6 sm:pt-16">
      <section className="text-center">
        <h1 className="text-balance text-[2rem] leading-tight sm:text-[2.9rem] sm:leading-[1.08]">{t.heroTitle}</h1>
        <p className="mx-auto mt-4 max-w-xl text-balance text-[1rem] text-muted">{t.describeSub}</p>
      </section>

      <form
        className="mt-8 rounded-2xl border border-line bg-subtle p-3 transition focus-within:border-fg/25 focus-within:bg-white focus-within:shadow-[0_0_0_4px_rgba(17,17,20,0.04)]"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate();
        }}
      >
        <label htmlFor="brief" className="sr-only">
          {t.heroTitle}
        </label>
        <textarea
          id="brief"
          value={brief}
          onChange={(e) => setBrief(e.target.value.slice(0, BRIEF_MAX))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready) onCreate();
          }}
          placeholder={t.briefPlaceholder}
          rows={3}
          className="block max-h-80 min-h-24 w-full resize-none bg-transparent px-3 py-2 text-[1rem] leading-relaxed outline-none [field-sizing:content] placeholder:text-muted/75"
        />
        <div className="mt-1 flex flex-wrap items-center gap-2 px-1">
          <button type="button" className="btn btn-primary !h-9 !px-3.5 text-sm" onClick={onTalk}>
            <Mic className="size-4" /> {t.talkToAgent}
          </button>
          <Dictate lang={lang} onText={(txt) => setBrief((brief ? `${brief} ${txt}` : txt).slice(0, BRIEF_MAX))} />
          <span className={`mono ml-auto ${brief.length > BRIEF_MAX - 50 ? "text-bad" : "text-muted"}`} aria-live="polite">
            {brief.length}/{BRIEF_MAX}
          </span>
          <button className="btn btn-primary !h-9 !pr-2 text-sm" disabled={!ready} title={ready ? undefined : t.needMore}>
            {t.build}
            <span className="grid size-6 place-items-center rounded-full bg-white/15">
              <ArrowUp className="size-3.5" />
            </span>
          </button>
        </div>
      </form>

      <div className="mt-4 flex flex-wrap justify-center gap-2" role="group" aria-label={t.startWith}>
        {STARTERS.map((s) => {
          const Icon = STARTER_ICONS[s.id] ?? Home;
          return (
            <button key={s.id} type="button" className="chip !text-[0.85rem]" aria-pressed={brief.trim() === s.prompt} onClick={() => setBrief(applyChip(brief, s.id))}>
              <Icon className="size-3.5" /> {lang === "hi" ? s.labelHi : s.label}
            </button>
          );
        })}
      </div>

      <p className="mt-10 text-center text-sm text-muted">{t.describeVoiceHint}</p>
      <div className="mt-2 flex justify-center text-sm">
        <SampleButton />
      </div>
    </div>
  );
}

// Scribe dictation: speech straight into the description box (no conversation).
function Dictate({ onText, lang }: { onText: (t: string) => void; lang: string }) {
  const { t } = useI18n();
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => () => rec?.stream.getTracks().forEach((x) => x.stop()), [rec]);

  const start = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((x) => x.stop());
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
      setErr(t.micBlocked);
    }
  };

  return (
    <span className="flex items-center gap-2">
      {rec ? (
        <button type="button" className="btn btn-ghost !h-9 !px-3 text-sm" onClick={() => (rec.stop(), setRec(null))}>
          <Square className="size-3.5 text-bad" /> {t.stopDictation}
        </button>
      ) : (
        <button type="button" className="btn btn-ghost !h-9 !px-3 text-sm" onClick={start} disabled={busy} aria-label={t.dictate}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null} {busy ? t.transcribing : t.dictate}
        </button>
      )}
      {err && <span className="text-sm text-bad">{err}</span>}
    </span>
  );
}
