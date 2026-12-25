import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw, Flag, Trash2, Phone, Globe, FlaskConical, Megaphone, CalendarCheck } from "lucide-react";
import { api, type BookingRecord, type CallRecord } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { getStatus, useStatus } from "../../lib/useStatus";
import { langName } from "../../../../server/src/lib/languages";
import type { StudioProps } from "../../pages/Studio";

const RESOLVED = new Set(["booked", "qualified", "resolved", "promise_to_pay"]);
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const CHANNEL_ICON = { phone: Phone, web: Globe, widget: Globe, test: FlaskConical, campaign: Megaphone } as const;

export function CallsTab({ agent }: StudioProps) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ calls: CallRecord[]; bookings: BookingRecord[] } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<"all" | "flagged">("all");
  const [err, setErr] = useState<string | null>(null);
  const selectedId = params.get("call");
  const status = useStatus();

  const load = () => api<{ calls: CallRecord[]; bookings: BookingRecord[] }>(`/agents/${agent.id}/calls`).then(setData).catch((e) => setErr(e.message));
  const sync = async () => {
    setSyncing(true);
    setErr(null);
    try {
      await api(`/agents/${agent.id}/calls/sync`, { method: "POST" });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  };
  useEffect(() => {
    load().then(async () => {
      if (agent.elevenAgentId || (await getStatus().catch(() => null))?.calls === "sarvam") sync();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id]);

  const calls = data?.calls ?? [];
  const m = useMemo(() => {
    const real = calls.filter((c) => c.durationSecs > 0);
    return {
      total: calls.length,
      avg: real.length ? real.reduce((s, c) => s + c.durationSecs, 0) / real.length : 0,
      resolved: calls.length ? Math.round((calls.filter((c) => RESOLVED.has(c.outcome)).length / calls.length) * 100) : 0,
      bookings: data?.bookings.length ?? 0,
      flagged: calls.filter((c) => c.needsAttention).length,
      positive: calls.length ? Math.round((calls.filter((c) => c.sentiment === "positive").length / calls.length) * 100) : 0,
    };
  }, [calls, data]);
  const shown = filter === "flagged" ? calls.filter((c) => c.needsAttention) : calls;
  const selected = calls.find((c) => c.id === selectedId) ?? null;

  const del = async (c: CallRecord) => {
    if (!confirm("Delete this call and its transcript? This cannot be undone.")) return;
    await api(`/agents/${agent.id}/calls/${c.id}`, { method: "DELETE" }).catch((e) => setErr(e.message));
    setParams({ tab: "calls" });
    load();
  };

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Calls" value={String(m.total)} />
        <Metric label="Average length" value={fmtDur(m.avg)} />
        <Metric label="Resolved" value={`${m.resolved}%`} />
        <Metric label="Bookings made" value={String(m.bookings)} />
        <Metric label="Happy callers" value={`${m.positive}%`} />
        <Metric label={t.flagged} value={String(m.flagged)} alert={m.flagged > 0} onClick={() => setFilter("flagged")} />
      </dl>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <section className="card p-4">
          <div className="flex items-center gap-2">
            <div role="group" className="flex rounded-full bg-subtle p-0.5 text-sm">
              {(["all", "flagged"] as const).map((f) => (
                <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 font-semibold ${filter === f ? "bg-white" : "text-muted"}`}>
                  {f === "all" ? "All calls" : t.flagged}
                </button>
              ))}
            </div>
            <button className="btn btn-ghost ms-auto !py-1 text-sm" onClick={sync} disabled={syncing || !(agent.elevenAgentId || status?.calls === "sarvam")}>
              <RefreshCw className={`size-4 ${syncing ? "animate-spin" : ""}`} /> {syncing ? "Checking…" : "Check for new calls"}
            </button>
          </div>
          {err && <p className="mt-2 text-sm text-bad">{err}</p>}
          <ul className="mt-3 space-y-1.5">
            {!data && <li className="text-muted">Loading…</li>}
            {data && shown.length === 0 && (
              <li className="rounded-xl bg-subtle p-4 text-muted">{filter === "flagged" ? "Nothing needs your attention." : "No calls yet. Talk to your assistant in Talk & tweak, or share the link."}</li>
            )}
            {shown.map((c) => {
              const Icon = CHANNEL_ICON[c.channel] ?? Globe;
              return (
                <li key={c.id}>
                  <button onClick={() => setParams({ tab: "calls", call: c.id })} className={`flex w-full items-start gap-3 rounded-xl p-3 text-start ${selectedId === c.id ? "bg-subtle" : "hover:bg-subtle"}`}>
                    <Icon className="mt-1 size-4 shrink-0 text-muted" aria-label={c.channel} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-semibold">{String(c.data.caller_name || "Caller")}</span>
                        <span className="mono text-muted">{new Date(c.startedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
                      </span>
                      <span className="line-clamp-2 text-sm text-fg-2">{c.summary || "No summary yet."}</span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <Outcome outcome={c.outcome} />
                      {c.needsAttention && <Flag className="size-4 text-bad" aria-label={t.flagged} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card p-5" aria-live="polite">
          {!selected ? (
            <p className="text-muted">Select a call to read the transcript and summary.</p>
          ) : (
            <div className="space-y-4">
              {selected.needsAttention && (
                <p className="flex items-start gap-2 rounded-xl bg-bad-soft p-3 text-bad">
                  <Flag className="mt-0.5 size-4 shrink-0" /> {selected.attentionReason || t.flagged}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                <Outcome outcome={selected.outcome} />
                <span>{fmtDur(selected.durationSecs)}</span>
                <span>· {selected.sentiment}</span>
                {selected.language && <span>· {langName(selected.language)}</span>}
                <span>· {selected.channel}</span>
                <button className="ms-auto p-1.5 hover:text-bad" aria-label="Delete call" onClick={() => del(selected)}>
                  <Trash2 className="size-4" />
                </button>
              </div>
              <p className="text-lg">{selected.summary}</p>
              {Object.entries(selected.data).filter(([k, v]) => v !== null && v !== "" && !["needs_attention", "outcome", "language_used"].includes(k)).length > 0 && (
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  {Object.entries(selected.data)
                    .filter(([k, v]) => v !== null && v !== "" && !["needs_attention", "outcome", "language_used"].includes(k))
                    .map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-subtle px-3 py-2">
                        <dt className="text-xs capitalize text-muted">{k.replace(/_/g, " ")}</dt>
                        <dd className="font-semibold">{String(v)}</dd>
                      </div>
                    ))}
                </dl>
              )}
              {selected.evaluation.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {selected.evaluation.map((e) => (
                    <li key={e.id} title={e.rationale} className="flex items-center gap-2">
                      <span className={`size-2 rounded-full ${e.result === "success" ? "bg-ok" : e.result === "failure" ? "bg-bad" : "bg-line"}`} />
                      {e.name}
                    </li>
                  ))}
                </ul>
              )}
              <ol className="max-h-96 space-y-1.5 overflow-y-auto border-t border-line pt-3 text-sm">
                {selected.transcript.map((turn, i) => (
                  <li key={i} className={`rounded-lg px-3 py-1.5 ${turn.role === "agent" ? "bg-subtle" : "bg-fg text-white"}`}>
                    <span className="font-semibold">{turn.role === "agent" ? "Assistant" : "Caller"}: </span>
                    {turn.message}
                    {turn.tool && <span className="mono ms-2 text-muted">[{turn.tool}]</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </div>

      {data && data.bookings.length > 0 && (
        <section className="card p-5">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <CalendarCheck className="size-5 text-ok" /> Bookings
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {data.bookings.map((b) => (
              <li key={b.id} className="flex flex-wrap gap-x-4 py-2">
                <span className="mono">{new Date(b.start).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })}</span>
                <span className="font-semibold">{b.name}</span>
                <span className="mono text-muted">{b.phone}</span>
                <span className="text-muted">{b.reason}</span>
                <span className="ms-auto text-xs text-muted">{b.source === "calcom" ? "Cal.com" : "Demo calendar"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Metric({ label, value, alert, onClick }: { label: string; value: string; alert?: boolean; onClick?: () => void }) {
  const C = onClick ? "button" : "div";
  return (
    <C onClick={onClick} className={`card p-3 text-start ${alert ? "border-bad bg-bad-soft" : ""}`}>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`font-display text-3xl font-semibold ${alert ? "text-bad" : ""}`}>{value}</dd>
    </C>
  );
}

function Outcome({ outcome }: { outcome: string }) {
  const good = RESOLVED.has(outcome);
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${good ? "bg-ok-soft text-ok" : outcome === "escalated" ? "bg-accent-soft text-fg" : "bg-subtle text-muted"}`}>{outcome.replace(/_/g, " ")}</span>;
}
