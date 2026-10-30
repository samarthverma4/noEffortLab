import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ArrowLeft, Loader2, RotateCcw } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { Orb } from "../Orb";
import { GhostCursor, type CursorState } from "./GhostCursor";
import { fillPlan, UNSPECIFIED_FIELD, type Draft, type FieldKey, type FillStep, type Form } from "./draftForm";
import { PACKS, STARTERS } from "../../../../server/src/lib/packs";
import { LANGUAGES } from "../../../../server/src/lib/languages";
import { TONES } from "../../../../server/src/lib/schema";

export type WorkspacePhase = "extracting" | "filling" | "review" | "creating";

type Props = {
  phase: WorkspacePhase;
  brief: string;
  draft: Draft | null;
  form: Form;
  setForm: (f: (prev: Form) => Form) => void;
  onFilled: () => void;
  onCreate: () => void;
  onBack: () => void;
  onRetry: () => void;
  error: string | null;
  creatingStep: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ConfigWorkspace(p: Props) {
  const { t, lang } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const fields = useRef<Partial<Record<FieldKey, HTMLElement | null>>>({});
  const [active, setActive] = useState<FieldKey | null>(null);
  const [done, setDone] = useState<Set<FieldKey>>(new Set());
  const [cursor, setCursor] = useState<CursorState>({ x: 40, y: 40, visible: false, duration: 0, clicking: false });
  const run = useRef({ cancelled: false, running: false, plan: [] as FillStep[], index: 0 });
  const unspecified = new Set((p.draft?.unspecified ?? []).map((u) => UNSPECIFIED_FIELD[u]));

  const pointFor = useCallback((key: FieldKey) => {
    const el = fields.current[key];
    const box = container.current;
    if (!el || !box) return null;
    const target = (el.querySelector("[data-target]") as HTMLElement | null) ?? el;
    const r = target.getBoundingClientRect();
    const c = box.getBoundingClientRect();
    return { x: r.left - c.left + Math.min(36, r.width / 3), y: r.top - c.top + Math.min(r.height / 2, 22) };
  }, []);

  const applyInstant = (step: FillStep) =>
    p.setForm((f) => {
      if (step.kind === "text" || step.kind === "select") return { ...f, [step.field]: step.value };
      if (step.kind === "chips") return { ...f, languages: step.value };
      return { ...f, ...step.value };
    });

  // The owner took over: finish the remaining values at once (they are real extracted data),
  // hide the cursor and hand the form over.
  const takeOver = useCallback(() => {
    const r = run.current;
    if (!r.running) return;
    r.cancelled = true;
    r.running = false;
    for (const step of r.plan.slice(r.index)) applyInstant(step);
    setDone(new Set(r.plan.map((s) => s.key)));
    setActive(null);
    setCursor((c) => ({ ...c, visible: false }));
    p.onFilled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.onFilled]);

  // Autofill: driven by the extracted draft; every value the cursor types is real state.
  useEffect(() => {
    if (p.phase !== "filling" || !p.draft || run.current.running) return;
    const plan = fillPlan(p.draft);
    run.current = { cancelled: false, running: true, plan, index: 0 };
    const reduce = reducedMotion();
    (async () => {
      await sleep(reduce ? 0 : 450);
      let last = { x: 40, y: 20 };
      for (let i = 0; i < plan.length; i++) {
        const r = run.current;
        if (r.cancelled) return;
        r.index = i;
        const step = plan[i];
        if (reduce) {
          applyInstant(step);
          setDone((d) => new Set(d).add(step.key));
          continue;
        }
        setActive(step.key);
        fields.current[step.key]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        await sleep(260);
        const pt = pointFor(step.key);
        if (!pt) continue;
        const dist = Math.hypot(pt.x - last.x, pt.y - last.y);
        const duration = Math.round(Math.min(800, Math.max(400, 320 + dist * 0.55)));
        setCursor({ ...pt, visible: true, duration, clicking: false });
        last = pt;
        await sleep(duration + 120);
        if (r.cancelled) return;
        setCursor((c) => ({ ...c, clicking: true }));
        await sleep(160);
        setCursor((c) => ({ ...c, clicking: false }));
        if (step.kind === "text") {
          const v = step.value;
          const chunk = Math.max(1, Math.ceil(v.length / 45));
          for (let n = chunk; n < v.length + chunk; n += chunk) {
            if (r.cancelled) return;
            p.setForm((f) => ({ ...f, [step.field]: v.slice(0, n) }));
            await sleep(16);
          }
        } else if (step.kind === "select") {
          applyInstant(step);
          await sleep(180);
        } else if (step.kind === "chips") {
          for (let n = 1; n <= step.value.length; n++) {
            if (r.cancelled) return;
            p.setForm((f) => ({ ...f, languages: step.value.slice(0, n) }));
            await sleep(220);
          }
        } else {
          for (const k of ["booking", "alerts", "transfer"] as const) {
            if (r.cancelled) return;
            if (step.value[k]) {
              p.setForm((f) => ({ ...f, [k]: true }));
              await sleep(200);
            }
          }
        }
        setDone((d) => new Set(d).add(step.key));
        await sleep(240);
      }
      if (run.current.cancelled) return;
      run.current.running = false;
      run.current.index = plan.length;
      setActive(null);
      setCursor((c) => ({ ...c, visible: false }));
      await sleep(250);
      p.onFilled();
    })();
    return () => {
      // Unmounting mid-run (Back, Start over): stop typing into a form that is going away.
      run.current.cancelled = true;
      run.current.running = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.phase, p.draft]);

  // Keep the cursor on its field when the layout shifts (window resize, fields revealing).
  useLayoutEffect(() => {
    const box = container.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      if (!active) return;
      const pt = pointFor(active);
      if (pt) setCursor((c) => ({ ...c, ...pt, duration: 0 }));
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [active, pointFor]);

  // Any real interaction (not the autopilot) means the owner is taking over.
  const onUserIntent = (e: React.SyntheticEvent) => {
    if (e.nativeEvent.isTrusted && run.current.running) takeOver();
  };

  const state = (key: FieldKey) => (p.phase === "extracting" ? "waiting" : active === key ? "active" : done.has(key) || p.phase === "review" ? "done" : p.phase === "filling" ? "waiting" : "done");
  const reg = (key: FieldKey) => (el: HTMLElement | null) => {
    fields.current[key] = el;
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => p.setForm((f) => ({ ...f, [k]: v }));
  const filling = p.phase === "filling";
  const status = p.error ? p.error : p.phase === "extracting" ? t.bReading : filling ? t.bSetting : p.phase === "creating" ? t.bCreating[p.creatingStep] ?? t.bCreating[0] : t.bReady;
  const locked = p.phase === "extracting" || p.phase === "creating";

  const field = (key: FieldKey, label: string, control: ReactNode, opts: { hint?: string } = {}) => {
    const st = state(key);
    const note = unspecified.has(key) && p.phase !== "extracting" ? (key === "languages" || key === "tone" || key === "actions" ? t.bDefaultPicked : t.bNotMentioned) : opts.hint;
    return (
      <div ref={reg(key)} className="cfg-field scroll-mb-28 scroll-mt-24 rounded-xl border border-line bg-white p-3.5" data-state={st}>
        <div className="mb-1.5 flex items-center gap-2">
          <span className="label">{label}</span>
          {st === "done" && done.has(key) && <Check className="size-3.5 text-ok" aria-label={t.bFilled} />}
          {unspecified.has(key) && p.phase !== "extracting" && <span className="ms-auto rounded-full bg-subtle px-2 py-0.5 text-[0.7rem] text-muted">{t.bConfirm}</span>}
        </div>
        <div data-target>{control}</div>
        {note && <p className="mt-1.5 text-xs text-muted">{note}</p>}
      </div>
    );
  };

  const input = (k: "name" | "businessName" | "objective", placeholder = "") => (
    <input className="w-full bg-transparent text-[0.97rem] outline-none placeholder:text-muted/60 disabled:cursor-not-allowed" value={p.form[k]} placeholder={placeholder} disabled={locked} onChange={(e) => set(k, e.target.value)} aria-label={k} />
  );
  const area = (k: "responsibilities" | "escalation" | "instructions" | "welcome", rows = 3) => (
    <textarea className="w-full resize-none bg-transparent text-[0.95rem] leading-relaxed outline-none [field-sizing:content] placeholder:text-muted/60" rows={rows} value={p.form[k]} placeholder={k === "welcome" ? "" : t.bOnePerLine} disabled={locked} onChange={(e) => set(k, e.target.value)} aria-label={k} />
  );
  const select = (k: "useCase" | "pack" | "tone", options: { value: string; label: string }[]) => (
    <select className="w-full bg-transparent text-[0.97rem] outline-none disabled:cursor-not-allowed" value={p.form[k]} disabled={locked} onChange={(e) => set(k, e.target.value)} aria-label={k}>
      <option value="" disabled>
        —
      </option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  const useCases = [...STARTERS.map((s) => ({ value: s.id, label: lang === "hi" ? s.labelHi : s.label })), { value: "other", label: t.bOther }];

  return (
    <section className="stage-in mx-auto max-w-4xl" onPointerDownCapture={onUserIntent} onKeyDownCapture={onUserIntent} aria-busy={filling || p.phase === "extracting"}>
      <div className="flex flex-wrap items-center gap-3">
        <Orb size={40} active={filling || p.phase === "extracting" || p.phase === "creating"} speaking={false} processing />
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${p.error ? "text-bad" : ""}`} role="status" aria-live="polite">
            {status}
          </p>
          <p className="truncate text-sm text-muted" title={p.brief}>
            {t.bFromDescription}: “{p.brief}”
          </p>
        </div>
        <button className="btn btn-ghost !h-9 shrink-0 !px-2.5 text-sm sm:!px-4" onClick={p.onBack} disabled={p.phase === "creating"} aria-label={t.bEditDescription}>
          <ArrowLeft className="size-4" /> <span className="hidden sm:inline">{t.bEditDescription}</span>
        </button>
      </div>

      <div ref={container} className="relative mt-6" onChange={onUserIntent}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title={t.bSecBasics}>
            {field("name", t.fName, input("name"))}
            {field("businessName", t.fBusiness, input("businessName"))}
            <div className="grid gap-3 sm:grid-cols-2">
              {field("useCase", t.fCategory, select("useCase", useCases))}
              {field("pack", t.fIndustry, select("pack", PACKS.map((x) => ({ value: x.id, label: lang === "hi" ? x.labelHi : x.label }))))}
            </div>
          </Section>
          <Section title={t.bSecWork}>
            {field("objective", t.fObjective, input("objective"))}
            {field("responsibilities", t.fResponsibilities, area("responsibilities"))}
            {field(
              "actions",
              t.fActions,
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["booking", t.actBooking],
                    ["alerts", t.actAlerts],
                    ["transfer", t.actTransfer],
                  ] as const
                ).map(([k, label]) => (
                  <button key={k} type="button" className="chip" aria-pressed={p.form[k]} disabled={locked} onClick={() => set(k, !p.form[k])}>
                    {label}
                  </button>
                ))}
              </div>,
            )}
          </Section>
          <Section title={t.bSecVoice}>
            {field(
              "languages",
              t.fLanguages,
              <div className="flex flex-wrap gap-1.5">
                {LANGUAGES.filter((l) => l.indian || p.form.languages.includes(l.code)).map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    className="chip !px-2.5 !py-1 !text-[0.82rem]"
                    aria-pressed={p.form.languages.includes(l.code)}
                    disabled={locked}
                    onClick={() => set("languages", p.form.languages.includes(l.code) ? p.form.languages.filter((x) => x !== l.code) : [...p.form.languages, l.code])}
                  >
                    {l.native}
                  </button>
                ))}
              </div>,
            )}
            {field("tone", t.fTone, select("tone", TONES.map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))))}
            {field("welcome", t.fWelcome, area("welcome", 2))}
          </Section>
          <Section title={t.bSecRules}>
            {field("escalation", t.fEscalation, area("escalation"))}
            {field("instructions", t.fInstructions, area("instructions"))}
          </Section>
        </div>
        <GhostCursor state={cursor} />
      </div>

      <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-3 border-t border-line bg-white/90 py-4 backdrop-blur">
        {p.phase === "review" && <p className="text-sm text-muted">{t.bReviewHint}</p>}
        {p.error && (
          <button className="btn btn-ghost" onClick={p.onRetry}>
            <RotateCcw className="size-4" /> {t.tryAgain}
          </button>
        )}
        <button className="btn btn-primary ms-auto" onClick={p.onCreate} disabled={p.phase !== "review" || !p.form.objective.trim()}>
          {p.phase === "creating" ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {t.bCreate}
        </button>
      </div>
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-2xl border border-line bg-subtle p-4">
      <legend className="sr-only">{title}</legend>
      <p className="text-xs font-medium uppercase tracking-wider text-muted">{title}</p>
      {children}
    </fieldset>
  );
}
