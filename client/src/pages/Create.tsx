import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Mic, Square, ArrowUp, Loader2, Home, CalendarDays, Headphones, Handshake, Wallet, Plus, AudioLines, ChevronDown, Keyboard, Paperclip, FileText, Image as ImageIcon, X, type LucideIcon } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { LANGS, useI18n, type Lang } from "../lib/i18n";
import type { Turn } from "../lib/useVoiceSession";
import { TopCenter } from "../components/Shell";
import { ConversationStage } from "../components/builder/ConversationStage";
import { ConfigWorkspace } from "../components/builder/ConfigWorkspace";
import { applyChip, EMPTY_FORM, formToDraft, unspecifiedDefaults, type Draft, type Form } from "../components/builder/draftForm";
import { STARTERS } from "../../../server/src/lib/packs";
import { BRIEF_MAX } from "../../../server/src/lib/schema";

const STARTER_ICONS: Record<string, LucideIcon> = { lead_generation: Home, appointments: CalendarDays, support: Headphones, negotiation: Handshake, collections: Wallet };
const MIN_BRIEF = 10;
// What the knowledge base takes; photos are read into text on the server.
const FILE_ACCEPT = ".pdf,.docx,.txt,.md,.html,.htm,.epub,image/jpeg,image/png,image/webp";
const FILE_OK = /\.(pdf|docx|txt|md|html?|epub|jpe?g|png|webp)$/i;
const MAX_FILES = 5;
const MAX_FILE_MB = 20;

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
  const [autoTalk, setAutoTalk] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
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
      // The agent exists now; a file that fails is reported in the studio rather than blocking it.
      let missed = 0;
      for (const f of files) {
        const fd = new FormData();
        fd.append("file", f);
        await api(`/agents/${rec.id}/knowledge`, { method: "POST", body: fd }).catch(() => missed++);
      }
      nav(`/agents/${rec.id}?new=1${missed ? `&missed=${missed}` : ""}`);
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

  // The top-bar switch only makes sense before the brief is handed over.
  const modeSwitch = (stage === "describe" || stage === "conversation") && (
    <TopCenter>
      <ModeSwitch
        talk={stage === "conversation"}
        onChange={(talk) => {
          setAutoTalk(false);
          setStage(talk ? "conversation" : "describe");
        }}
      />
    </TopCenter>
  );

  if (stage === "conversation")
    return (
      <>
        {modeSwitch}
        <ConversationStage
          autoStart={autoTalk}
          onBrief={(b) => extract(b.slice(0, BRIEF_MAX))}
          onTypeInstead={(turns) => {
            // Keep what the owner already said, so typing continues the conversation.
            const said = turns.filter((x: Turn) => x.role === "user").map((x) => x.text).join(" ");
            if (said && !brief.trim()) setBrief(said.slice(0, BRIEF_MAX));
            setStage("describe");
          }}
        />
      </>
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

  return (
    <>
      {modeSwitch}
      <Describe brief={brief} setBrief={setBrief} files={files} setFiles={setFiles} onCreate={() => extract(brief.trim())} onTalk={() => {
          setAutoTalk(true);
          setStage("conversation");
        }}
      />
    </>
  );
}

function ModeSwitch({ talk, onChange }: { talk: boolean; onChange: (talk: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="segmented" data-talk={talk} role="group" aria-label={t.heroTitle}>
      <span className="thumb" aria-hidden="true" />
      <button type="button" aria-pressed={!talk} onClick={() => onChange(false)}>
        <span className="seg-icon" aria-hidden="true">
          <Keyboard className="size-4" />
        </span>
        {t.modeType}
      </button>
      <button type="button" aria-pressed={talk} onClick={() => onChange(true)}>
        <span className="seg-icon" aria-hidden="true">
          <Mic className="size-4" />
        </span>
        {t.modeTalk}
      </button>
    </div>
  );
}

type DescribeProps = { brief: string; setBrief: (s: string) => void; files: File[]; setFiles: (f: File[]) => void; onCreate: () => void; onTalk: () => void };

function Describe({ brief, setBrief, files, setFiles, onCreate, onTalk }: DescribeProps) {
  const { t, lang, setLang } = useI18n();
  const box = useRef<HTMLTextAreaElement | null>(null);
  const [dictateErr, setDictateErr] = useState<string | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);

  const addFiles = (picked: File[]) => {
    const fits = (f: File) => FILE_OK.test(f.name) && f.size <= MAX_FILE_MB * 1024 * 1024;
    const bad = picked.find((f) => !FILE_OK.test(f.name));
    const big = picked.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    const next = [...files, ...picked.filter((f) => fits(f) && !files.some((g) => g.name === f.name && g.size === f.size))];
    setFiles(next.slice(0, MAX_FILES));
    setFileErr(
      bad
        ? t.fileType.replace("{name}", bad.name)
        : big
          ? t.fileTooBig.replace("{name}", big.name).replace("{mb}", String(MAX_FILE_MB))
          : next.length > MAX_FILES
            ? t.fileTooMany.replace("{n}", String(MAX_FILES))
            : null,
    );
  };
  const ready = brief.trim().length >= MIN_BRIEF;
  const empty = brief.trim().length === 0;

  return (
    <div className="stage-in mx-auto flex min-h-[calc(100dvh-7.5rem)] max-w-[768px] flex-col justify-center pb-[10vh]">
      <h1 className="text-balance text-center text-[1.6rem] font-medium leading-tight tracking-[-0.02em] sm:text-[1.95rem]">{t.heroTitle}</h1>

      <form
        className="prompt-pill mt-7 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onCreate();
        }}
      >
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-1.5 pb-1.5 pt-1" aria-label={t.addFiles}>
            {files.map((f) => {
              const Icon = f.type.startsWith("image/") ? ImageIcon : FileText;
              return (
                <li key={f.name + f.size} className="flex max-w-60 items-center gap-2 rounded-xl border border-line bg-subtle py-1.5 ps-2.5 pe-1 text-sm">
                  <Icon className="size-4 shrink-0 text-muted" />
                  <span className="truncate">{f.name}</span>
                  <button type="button" className="icon-btn !size-6 !rounded-md" onClick={() => setFiles(files.filter((g) => g !== f))} aria-label={`${t.removeFile} ${f.name}`}>
                    <X className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex items-end gap-1">
          <PlusMenu onPick={addFiles} />
          <label htmlFor="brief" className="sr-only">
            {t.heroTitle}
          </label>
          <textarea
            id="brief"
            ref={box}
            value={brief}
            onChange={(e) => setBrief(e.target.value.slice(0, BRIEF_MAX))}
            onKeyDown={(e) => {
              // Enter creates, Shift+Enter is a new line; never submit mid-IME composition (Hindi input).
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (ready) onCreate();
              }
            }}
            placeholder={t.pillPlaceholder}
            rows={1}
            className="block max-h-60 min-h-10 flex-1 resize-none self-center bg-transparent px-1.5 py-2 text-[1rem] leading-6 outline-none [field-sizing:content] placeholder:text-muted/80"
          />
          <span className="flex shrink-0 items-center gap-0.5">
            <label className="relative hidden items-center sm:flex">
              <span className="sr-only">{t.uiLanguage}</span>
              <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="h-10 cursor-pointer appearance-none rounded-full bg-transparent ps-3 pe-7 text-[0.94rem] text-muted outline-none hover:bg-subtle">
                {LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.native}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute end-2 size-4 text-muted" />
            </label>
            <Dictate lang={lang} onError={setDictateErr} onText={(txt) => setBrief((brief ? `${brief} ${txt}` : txt).slice(0, BRIEF_MAX))} />
            {empty ? (
              <button type="button" className="talk-btn grid size-10 place-items-center rounded-full" onClick={onTalk} aria-label={t.talkToAgent} title={t.talkToAgent}>
                <AudioLines className="size-5" />
              </button>
            ) : (
              <button className="grid size-10 place-items-center rounded-full bg-primary text-white transition disabled:opacity-30" disabled={!ready} aria-label={t.sendCreate} title={ready ? t.sendCreate : t.needMore}>
                <ArrowUp className="size-5" />
              </button>
            )}
          </span>
        </div>
      </form>
      <div className="mt-1.5 flex min-h-5 justify-between px-5 text-xs" aria-live="polite">
        <span className="text-bad">{fileErr ?? dictateErr}</span>
        {brief.length > BRIEF_MAX - 150 && <span className={`mono ${brief.length >= BRIEF_MAX ? "text-bad" : "text-muted"}`}>{brief.length}/{BRIEF_MAX}</span>}
      </div>

      <ul className="mt-4 space-y-0.5 px-2" aria-label={t.startWith}>
        {STARTERS.map((s) => {
          const Icon = STARTER_ICONS[s.id] ?? Home;
          return (
            <li key={s.id}>
              <button
                type="button"
                className="flex h-11 w-full items-center gap-3.5 rounded-xl px-3 text-start text-[1rem] text-muted transition hover:bg-subtle hover:text-fg aria-pressed:text-fg"
                aria-pressed={brief.trim() === s.prompt}
                onClick={() => {
                  setBrief(applyChip(brief, s.id));
                  box.current?.focus();
                }}
              >
                <Icon className="size-[18px] shrink-0" /> {lang === "hi" ? s.labelHi : s.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// "+" in the pill: attach documents or photos that become the agent's knowledge.
function PlusMenu({ onPick }: { onPick: (files: File[]) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={root} className="relative shrink-0">
      <button type="button" className="icon-btn !size-10 !rounded-full" onClick={() => setOpen((o) => !o)} aria-label={t.plusMenu} aria-expanded={open} aria-haspopup="menu">
        <Plus className="size-5" />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = ""; // so picking the same file again still fires
        }}
      />
      {open && (
        <div role="menu" className="absolute start-0 top-12 z-20 rounded-2xl border border-line bg-white p-1.5 shadow-lg">
          <button
            role="menuitem"
            type="button"
            className="side-item w-full whitespace-nowrap !pe-4"
            onClick={() => {
              setOpen(false);
              input.current?.click();
            }}
          >
            <Paperclip className="size-[18px] text-muted" /> {t.addFiles} <span className="text-muted">{t.addFilesSub}</span>
          </button>
        </div>
      )}
    </div>
  );
}

// Scribe dictation: speech straight into the description box (no conversation).
function Dictate({ onText, onError, lang }: { onText: (t: string) => void; onError: (e: string | null) => void; lang: string }) {
  const { t } = useI18n();
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => rec?.stream.getTracks().forEach((x) => x.stop()), [rec]);

  const start = async () => {
    onError(null);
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
          onError(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      };
      mr.start();
      setRec(mr);
    } catch {
      onError(t.micBlocked);
    }
  };

  if (rec)
    return (
      <button type="button" className="icon-btn !size-10 !rounded-full" onClick={() => (rec.stop(), setRec(null))} aria-label={t.stopDictation} title={t.stopDictation}>
        <Square className="size-4 fill-bad text-bad" />
      </button>
    );
  return (
    <button type="button" className="icon-btn !size-10 !rounded-full" onClick={start} disabled={busy} aria-label={busy ? t.transcribing : t.dictate} title={busy ? t.transcribing : t.dictate}>
      {busy ? <Loader2 className="size-5 animate-spin" /> : <Mic className="size-5" />}
    </button>
  );
}
