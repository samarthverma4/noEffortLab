import { useEffect, useMemo, useState } from "react";
import { Save, Plus, Trash2, Upload, Link2, FileText } from "lucide-react";
import { api, type AgentConfig, type AgentRecord } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { PACKS } from "../../../../server/src/lib/packs";
import { LANGUAGES } from "../../../../server/src/lib/languages";
import { TONES } from "../../../../server/src/lib/schema";
import { VoicePicker } from "./VoicePicker";
import type { StudioProps } from "../../pages/Studio";

const SECTIONS = [
  ["basics", "Basics"],
  ["voice", "Voice"],
  ["languages", "Languages"],
  ["rules", "Rules & hand-off"],
  ["tools", "Actions"],
  ["knowledge", "Knowledge"],
] as const;
type Section = (typeof SECTIONS)[number][0];

export function SettingsTab({ agent, save, setAgent }: StudioProps) {
  const [section, setSection] = useState<Section>("basics");
  const [draft, setDraft] = useState<AgentConfig>(agent.config);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setDraft(agent.config);
  }, [agent.config]);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(agent.config), [draft, agent.config]);
  const set = <K extends keyof AgentConfig>(k: K, v: AgentConfig[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const persist = async () => {
    setSaving(true);
    setMsg(null);
    try {
      await save(draft, `Changed ${SECTIONS.find((s) => s[0] === section)?.[1].toLowerCase()} settings`);
      setMsg("Saved and live.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 md:grid-cols-[200px_1fr]">
      <nav className="flex gap-1 overflow-x-auto md:flex-col" aria-label="Settings sections">
        {SECTIONS.map(([k, label]) => (
          <button key={k} onClick={() => setSection(k)} aria-current={section === k} className={`whitespace-nowrap rounded-xl px-3 py-2 text-left font-semibold ${section === k ? "bg-white text-ink" : "text-muted hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </nav>
      <section className="card p-5">
        {section === "basics" && <Basics draft={draft} set={set} />}
        {section === "voice" && <VoicePicker draft={draft} set={set} />}
        {section === "languages" && <Languages draft={draft} set={set} />}
        {section === "rules" && <Rules draft={draft} set={set} />}
        {section === "tools" && <Tools draft={draft} set={set} />}
        {section === "knowledge" && <Knowledge agent={agent} setAgent={setAgent} />}
        {section !== "knowledge" && (
          <div className="mt-6 flex items-center gap-3 border-t border-line pt-4">
            <button className="btn btn-primary" onClick={persist} disabled={!dirty || saving}>
              <Save className="size-4" /> {saving ? "Saving…" : "Save changes"}
            </button>
            {dirty && (
              <button className="btn btn-ghost" onClick={() => setDraft(agent.config)}>
                Discard
              </button>
            )}
            {msg && <span className="text-sm text-ink-2">{msg}</span>}
          </div>
        )}
      </section>
    </div>
  );
}

export type FormProps = { draft: AgentConfig; set: <K extends keyof AgentConfig>(k: K, v: AgentConfig[K]) => void };

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="label block">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

function ListEditor({ id, items, onChange, placeholder }: { id: string; items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  return (
    <div className="space-y-2" id={id}>
      {items.map((it, i) => (
        <div key={i} className="flex gap-2">
          <input className="field" value={it} aria-label={`${placeholder} ${i + 1}`} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))} />
          <button className="btn btn-ghost !px-3" aria-label="Remove" onClick={() => onChange(items.filter((_, k) => k !== i))}>
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
      <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => onChange([...items, ""])}>
        <Plus className="size-4" /> Add
      </button>
    </div>
  );
}

function Basics({ draft, set }: FormProps) {
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="b-name" label="Assistant name">
          <input id="b-name" className="field" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={60} />
        </Field>
        <Field id="b-biz" label="Business name">
          <input id="b-biz" className="field" value={draft.businessName} onChange={(e) => set("businessName", e.target.value)} />
        </Field>
      </div>
      <Field id="b-welcome" label="First thing it says" hint={`${draft.welcomeMessage.length}/400. Keep it under two sentences: callers wait while it talks.`}>
        <textarea id="b-welcome" className="field" rows={2} maxLength={400} value={draft.welcomeMessage} onChange={(e) => set("welcomeMessage", e.target.value)} />
      </Field>
      <Field id="b-persona" label="Who it is" hint="Written as instructions to the assistant: “You are…”">
        <textarea id="b-persona" className="field" rows={4} value={draft.persona} onChange={(e) => set("persona", e.target.value)} />
      </Field>
      <Field id="b-goals" label="What it should get done">
        <ListEditor id="b-goals" items={draft.goals} onChange={(v) => set("goals", v.filter((x, i) => x || i === v.length - 1))} placeholder="Goal" />
      </Field>
      <Field id="b-tone" label="How it sounds">
        <div id="b-tone" className="flex flex-wrap gap-2">
          {TONES.map((tone) => (
            <button key={tone} onClick={() => set("tone", tone)} aria-pressed={draft.tone === tone} className={`rounded-full border px-3 py-1.5 capitalize ${draft.tone === tone ? "border-ink bg-ink text-white" : "border-line"}`}>
              {tone}
            </button>
          ))}
        </div>
      </Field>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={draft.aiDisclosure} onChange={(e) => set("aiDisclosure", e.target.checked)} />
        <span>
          <span className="font-semibold">Say it is an AI at the start of every call</span>
          <span className="block text-sm text-muted">Recommended, and required in many places. Callers trust it more.</span>
        </span>
      </label>
    </div>
  );
}

function Languages({ draft, set }: FormProps) {
  const toggle = (code: string) => {
    const on = draft.languages.includes(code);
    if (on && draft.languages.length === 1) return;
    set("languages", on ? draft.languages.filter((l) => l !== code) : [...draft.languages, code]);
  };
  return (
    <div className="grid gap-5">
      <p className="text-ink-2">
        The first language is where every call starts. When a caller speaks another selected language, the assistant switches mid-call.
      </p>
      <ul className="flex flex-wrap gap-2">
        {LANGUAGES.map((l) => {
          const i = draft.languages.indexOf(l.code);
          return (
            <li key={l.code}>
              <button onClick={() => toggle(l.code)} aria-pressed={i >= 0} className={`rounded-full border px-3 py-1.5 ${i >= 0 ? "border-ink bg-ink text-white" : "border-line"}`}>
                {l.native}
                {l.native !== l.name && <span className="ml-1 opacity-70">{l.name}</span>}
                {i === 0 && <span className="ml-1.5 rounded bg-marigold px-1 text-xs text-ink">first</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {draft.languages.length > 1 && (
        <Field id="l-first" label="Start calls in">
          <select id="l-first" className="field max-w-xs" value={draft.languages[0]} onChange={(e) => set("languages", [e.target.value, ...draft.languages.filter((l) => l !== e.target.value)])}>
            {draft.languages.map((c) => (
              <option key={c} value={c}>
                {LANGUAGES.find((l) => l.code === c)?.name ?? c}
              </option>
            ))}
          </select>
        </Field>
      )}
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={draft.hinglish} onChange={(e) => set("hinglish", e.target.checked)} />
        <span>
          <span className="font-semibold">Callers mix Hindi and English (Hinglish)</span>
          <span className="block text-sm text-muted">The assistant replies in the same mix instead of switching fully to one language.</span>
        </span>
      </label>
      {draft.languages.slice(1).map((code) => (
        <Field key={code} id={`l-w-${code}`} label={`Welcome in ${LANGUAGES.find((l) => l.code === code)?.name ?? code}`}>
          <input id={`l-w-${code}`} className="field" value={draft.welcomeTranslations[code] ?? ""} onChange={(e) => set("welcomeTranslations", { ...draft.welcomeTranslations, [code]: e.target.value })} placeholder="Leave blank to use the main welcome" />
        </Field>
      ))}
    </div>
  );
}

function Rules({ draft, set }: FormProps) {
  const { lang } = useI18n();
  const pack = PACKS.find((p) => p.id === draft.pack)!;
  const changePack = (id: AgentConfig["pack"]) => {
    const next = PACKS.find((p) => p.id === id)!;
    set("pack", id);
    set("guardrails", [...next.rules.map((rule, i) => ({ id: `pack_${i}`, rule, enabled: true, source: "pack" as const })), ...draft.guardrails.filter((g) => g.source === "user")]);
  };
  return (
    <div className="grid gap-6">
      <Field id="r-pack" label="Industry rules" hint={pack.note}>
        <select id="r-pack" className="field max-w-sm" value={draft.pack} onChange={(e) => changePack(e.target.value as AgentConfig["pack"])}>
          {PACKS.map((p) => (
            <option key={p.id} value={p.id}>
              {lang === "hi" ? p.labelHi : p.label}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="space-y-2">
        <legend className="label mb-2">Rules it must follow</legend>
        {draft.guardrails.map((g) => (
          <div key={g.id} className="flex items-start gap-3 rounded-xl bg-chalk px-3 py-2">
            <input type="checkbox" className="mt-1.5" checked={g.enabled} aria-label="Rule on" onChange={(e) => set("guardrails", draft.guardrails.map((x) => (x.id === g.id ? { ...x, enabled: e.target.checked } : x)))} />
            {g.source === "user" ? (
              <input className="field !bg-transparent" value={g.rule} aria-label="Rule" onChange={(e) => set("guardrails", draft.guardrails.map((x) => (x.id === g.id ? { ...x, rule: e.target.value } : x)))} />
            ) : (
              <p className="flex-1 py-1">
                {g.rule} <span className="text-xs text-muted">industry rule</span>
              </p>
            )}
            {g.source === "user" && (
              <button aria-label="Delete rule" className="p-1.5 text-muted hover:text-kumkum" onClick={() => set("guardrails", draft.guardrails.filter((x) => x.id !== g.id))}>
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        ))}
        <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => set("guardrails", [...draft.guardrails, { id: `g_${Date.now()}`, rule: "", enabled: true, source: "user" }])}>
          <Plus className="size-4" /> Add a rule
        </button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label mb-2">Pass the call to a person</legend>
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={draft.handOff.enabled} onChange={(e) => set("handOff", { ...draft.handOff, enabled: e.target.checked })} />
          <span className="font-semibold">Allow transfers to a human</span>
        </label>
        <Field id="r-phone" label="Transfer to this number" hint="With country code. Phone calls are transferred; web callers are told someone will call back.">
          <input id="r-phone" className="field max-w-xs" value={draft.handOff.phone} placeholder="+919876543210" onChange={(e) => set("handOff", { ...draft.handOff, phone: e.target.value.replace(/[^\d+]/g, "") })} />
        </Field>
        <Field id="r-cond" label="When to transfer">
          <ListEditor id="r-cond" items={draft.handOff.conditions} onChange={(v) => set("handOff", { ...draft.handOff, conditions: v })} placeholder="Condition" />
        </Field>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label mb-2">Calls</legend>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={draft.callScreening} onChange={(e) => set("callScreening", e.target.checked)} />
          <span>
            <span className="font-semibold">Handle call screeners and voicemail</span>
            <span className="block text-sm text-muted">On outgoing calls it gives a one-line introduction to screening assistants, and leaves a short message on voicemail.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={draft.memory} onChange={(e) => set("memory", e.target.checked)} />
          <span>
            <span className="font-semibold">Remember returning callers</span>
            <span className="block text-sm text-muted">Greets them by name and picks up from the last call. You can delete any call record in Calls.</span>
          </span>
        </label>
      </fieldset>
    </div>
  );
}

function Tools({ draft, set }: FormProps) {
  const has = (k: string) => draft.tools.some((t) => t.kind === k && t.enabled);
  const toggle = (kind: "calcom_booking" | "slack_notify") =>
    set("tools", has(kind) ? draft.tools.filter((t) => t.kind !== kind) : [...draft.tools, { kind, enabled: true }]);
  const hooks = draft.tools.filter((t) => t.kind === "webhook");
  const others = draft.tools.filter((t) => t.kind !== "webhook");
  const setHook = (i: number, patch: Partial<AgentConfig["tools"][number]>) => set("tools", [...others, ...hooks.map((h, k) => (k === i ? { ...h, ...patch } : h))]);
  return (
    <div className="grid gap-4">
      <p className="text-ink-2">Things the assistant can actually do during a call.</p>
      <Toggle on={has("calcom_booking")} onChange={() => toggle("calcom_booking")} title="Book appointments" body="Checks free times and books them in your Cal.com calendar. Without Cal.com connected on the server, bookings are kept here in a demo calendar." />
      <Toggle on={has("slack_notify")} onChange={() => toggle("slack_notify")} title="Alert me on Slack" body="Sends you a short message for urgent requests, complaints and VIP callers." />
      <div className="rounded-xl border border-line p-4">
        <p className="font-semibold">Send details to another app</p>
        <p className="text-sm text-muted">Works with Zapier, Make, Google Sheets scripts or your own system. The assistant posts a short summary to the web address you give.</p>
        {hooks.map((h, i) => (
          <div key={i} className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <input className="field" placeholder="send_lead" aria-label="Action name" value={h.name ?? ""} onChange={(e) => setHook(i, { name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40) })} />
            <input className="field" placeholder="https://hooks.zapier.com/..." aria-label="Web address" value={h.url ?? ""} onChange={(e) => setHook(i, { url: e.target.value })} />
            <button className="btn btn-ghost !px-3" aria-label="Remove" onClick={() => set("tools", [...others, ...hooks.filter((_, k) => k !== i)])}>
              <Trash2 className="size-4" />
            </button>
            <input className="field sm:col-span-3" placeholder="When to use it, e.g. after a lead shares their budget" aria-label="When to use it" value={h.description ?? ""} onChange={(e) => setHook(i, { description: e.target.value })} />
          </div>
        ))}
        <button className="btn btn-ghost mt-3 !py-1.5 text-sm" onClick={() => set("tools", [...draft.tools, { kind: "webhook", enabled: true, name: "send_details", url: "", description: "" }])}>
          <Plus className="size-4" /> Add a connection
        </button>
      </div>
      <p className="text-sm text-muted">Coming next: Google Calendar, HubSpot and WhatsApp.</p>
    </div>
  );
}

function Toggle({ on, onChange, title, body }: { on: boolean; onChange: () => void; title: string; body: string }) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-line p-4">
      <input type="checkbox" className="mt-1" checked={on} onChange={onChange} />
      <span>
        <span className="font-semibold">{title}</span>
        <span className="block text-sm text-muted">{body}</span>
      </span>
    </label>
  );
}

function Knowledge({ agent, setAgent }: { agent: AgentRecord; setAgent: (a: AgentRecord) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const run = async (fn: () => Promise<AgentRecord>) => {
    setBusy(true);
    setErr(null);
    try {
      setAgent(await fn());
      setUrl("");
      setText("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const upload = (f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    run(() => api(`/agents/${agent.id}/knowledge`, { method: "POST", body: fd }));
  };
  return (
    <div className="grid gap-5">
      <p className="text-ink-2">Price lists, menus, FAQs, policies. The assistant answers facts only from these, and offers a callback when something is missing.</p>
      <ul className="space-y-2">
        {agent.config.knowledge.length === 0 && <li className="rounded-xl bg-chalk px-3 py-3 text-muted">Nothing added yet. Without documents, it won't quote prices or timings.</li>}
        {agent.config.knowledge.map((k) => (
          <li key={k.id} className="flex items-center gap-3 rounded-xl bg-chalk px-3 py-2">
            {k.type === "url" ? <Link2 className="size-4" /> : <FileText className="size-4" />}
            <span className="flex-1 truncate">{k.name}</span>
            <button className="p-1.5 text-muted hover:text-kumkum" aria-label={`Remove ${k.name}`} disabled={busy} onClick={() => run(() => api(`/agents/${agent.id}/knowledge/${k.id}`, { method: "DELETE" }))}>
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <label className="btn btn-ghost w-fit cursor-pointer">
        <Upload className="size-4" /> {busy ? "Adding…" : "Upload a PDF, Word or text file"}
        <input type="file" className="sr-only" accept=".pdf,.doc,.docx,.txt,.md,.html,.epub" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api(`/agents/${agent.id}/knowledge`, { method: "POST", json: { url } }));
        }}
      >
        <input className="field" type="url" placeholder="https://yourclinic.in/prices" aria-label="Web page address" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn btn-ghost" disabled={busy || !url}>
          Add page
        </button>
      </form>
      <div className="space-y-2">
        <textarea className="field" rows={4} placeholder="Or paste text: Cleaning ₹800, Root canal from ₹4,500, open Mon–Sat 10am–7pm…" aria-label="Paste text" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-ghost" disabled={busy || text.trim().length < 10} onClick={() => run(() => api(`/agents/${agent.id}/knowledge`, { method: "POST", json: { text, name: "Pasted notes" } }))}>
          Add text
        </button>
      </div>
      {err && (
        <p role="alert" className="text-sm text-kumkum">
          {err}
        </p>
      )}
    </div>
  );
}
