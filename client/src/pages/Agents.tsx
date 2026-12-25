import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { isLive, useStatus } from "../lib/useStatus";
import { getPack } from "../../../server/src/lib/packs";
import { langName } from "../../../server/src/lib/languages";
import { applyChange, emitAgent, onAgent } from "../lib/agentEvents";

export function Agents() {
  const { t, lang } = useI18n();
  const status = useStatus();
  const [agents, setAgents] = useState<AgentRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<AgentRecord[]>("/agents").then(setAgents).catch((e) => setError(e.message));
  }, []);
  useEffect(() => onAgent((c) => setAgents((list) => (list ? applyChange(list, c) : list))), []);

  if (error) return <p className="text-bad">{error}</p>;
  if (!agents) return <p className="text-muted">Loading…</p>;
  if (!agents.length)
    return (
      <section className="card mx-auto max-w-lg p-8 text-center">
        <h1 className="text-2xl font-semibold">No assistants yet</h1>
        <p className="mt-2 text-fg-2">Describe what you need in a sentence or two and the first one is ready in about a minute.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link to="/" className="btn btn-primary">
            {t.newAssistant}
          </Link>
          <SampleButton />
        </div>
      </section>
    );

  return (
    <section>
      <h1 className="text-3xl font-semibold">{t.myAssistants}</h1>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {agents.filter((a) => !a.archived).map((a) => {
          const pack = getPack(a.config.pack);
          return (
            <li key={a.id}>
              <Link to={`/agents/${a.id}`} className="card block h-full p-5 hover:border-fg-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className={`size-2 rounded-full ${isLive(a, status) ? "bg-ok" : "bg-bad"}`} aria-hidden="true" />
                  <span className="text-muted">{isLive(a, status) ? "Live" : "Not live"}</span>
                  {a.readiness && <span className="mono ms-auto rounded-full bg-subtle px-2 py-0.5">Ready {a.readiness.score}%</span>}
                </div>
                <h2 className="mt-2 text-xl font-semibold">{a.config.name}</h2>
                <p className="text-sm text-muted">{lang === "hi" ? pack.labelHi : pack.label}</p>
                <p className="mt-3 line-clamp-2 text-fg-2">{a.config.welcomeMessage}</p>
                <p className="mt-3 text-sm text-muted">{a.config.languages.map(langName).join(" · ")}</p>
              </Link>
            </li>
          );
        })}
      </ul>
      <ArchivedList agents={agents.filter((a) => a.archived)} />
    </section>
  );
}

function ArchivedList({ agents }: { agents: AgentRecord[] }) {
  const { t } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  if (!agents.length) return null;
  return (
    <section className="mt-10">
      <h2 className="text-lg">{t.mArchived}</h2>
      <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
        {agents.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
            <Link to={`/agents/${a.id}`} className="truncate hover:underline">
              {a.config.name}
            </Link>
            <button
              className="btn btn-ghost !h-8 ms-auto text-sm"
              onClick={async () => {
                setErr(null);
                try {
                  emitAgent({ agent: await api<AgentRecord>(`/agents/${a.id}`, { method: "PATCH", json: { archived: false } }) });
                } catch (e) {
                  setErr(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              {t.mUnarchive}
            </button>
          </li>
        ))}
      </ul>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
    </section>
  );
}

export function SampleButton() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        className="btn btn-ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const rec = await api<AgentRecord>("/agents/sample", { method: "POST" });
            nav(`/agents/${rec.id}`);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
            setBusy(false);
          }
        }}
      >
        {busy ? "Setting it up…" : "Try a sample clinic assistant"}
      </button>
      {err && <p className="w-full text-sm text-bad">{err}</p>}
    </>
  );
}
