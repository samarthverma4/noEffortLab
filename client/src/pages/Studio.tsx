import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Lock } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { isLive, useStatus } from "../lib/useStatus";
import { getPack } from "../../../server/src/lib/packs";
import { emitAgent, onAgent } from "../lib/agentEvents";
import { TalkTab } from "../components/studio/TalkTab";
import { FlowTab } from "../components/studio/FlowTab";
import { SettingsTab } from "../components/studio/SettingsTab";
import { ReadinessTab } from "../components/studio/ReadinessTab";
import { ShareTab } from "../components/studio/ShareTab";
import { CallsTab } from "../components/studio/CallsTab";
import { CampaignsTab } from "../components/studio/CampaignsTab";

export type StudioProps = { agent: AgentRecord; setAgent: (a: AgentRecord) => void; save: (config: AgentRecord["config"], note: string) => Promise<void> };

const TABS = ["talk", "flow", "settings", "test", "share", "calls", "campaigns"] as const;
type Tab = (typeof TABS)[number];

export function Studio() {
  const { id } = useParams();
  const { t, lang } = useI18n();
  const status = useStatus();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get("tab") as Tab) ? params.get("tab") : "talk") as Tab;
  const [agent, setAgentState] = useState<AgentRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Edits made here (chat, forms, knowledge) are broadcast so the sidebar's name stays current.
  const setAgent = useCallback((a: AgentRecord) => {
    setAgentState(a);
    emitAgent({ agent: a });
  }, []);

  useEffect(() => {
    api<AgentRecord>(`/agents/${id}`).then(setAgentState).catch((e) => setError(e.message));
  }, [id]);
  // ...and changes from the sidebar menu (rename, lock) show up here.
  useEffect(() => onAgent((c) => "agent" in c && c.agent.id === id && setAgentState(c.agent)), [id]);

  const save = useCallback(
    async (config: AgentRecord["config"], note: string) => {
      setAgent(await api<AgentRecord>(`/agents/${id}`, { method: "PUT", json: { config, note } }));
    },
    [id, setAgent],
  );

  if (error)
    return (
      <p className="card p-6">
        {error} <Link to="/agents" className="underline">Back to my assistants</Link>
      </p>
    );
  if (!agent) return <p className="text-muted">Loading…</p>;

  const live = isLive(agent, status);
  const labels: Record<Tab, string> = { talk: t.tabTalk, flow: t.tabFlow, settings: t.tabSettings, test: t.tabTest, share: t.tabShare, calls: t.tabCalls, campaigns: t.tabCampaigns };
  const props: StudioProps = { agent, setAgent, save };

  return (
    <div>
      <header className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <p className="text-sm text-muted">{lang === "hi" ? getPack(agent.config.pack).labelHi : getPack(agent.config.pack).label}</p>
          <h1 className="text-2xl sm:text-3xl">{agent.config.name}</h1>
        </div>
        <div className="flex items-center gap-2 pb-1 text-sm">
          <span className={`size-2.5 rounded-full ${live ? "bg-ok" : "bg-bad"}`} aria-hidden="true" />
          <span>{live ? "Live" : "Not live"}</span>
          {agent.readiness && (
            <button onClick={() => setParams({ tab: "test" })} className="mono rounded-full border border-line px-2.5 py-0.5 hover:bg-subtle">
              Ready {agent.readiness.score}%
            </button>
          )}
        </div>
      </header>
      {agent.syncError && (
        <p role="alert" className="mt-3 rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">
          Your changes are saved here but are not live yet: {agent.syncError}
        </p>
      )}
      {params.get("new") && live && (
        <p className="mt-3 rounded-xl bg-ok-soft px-4 py-3 text-ok">Your assistant is ready. Press “{t.startCall}” and say hello.</p>
      )}
      {agent.locked && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-subtle px-4 py-3 text-sm text-fg-2">
          <Lock className="size-4 shrink-0" /> {t.mLockedNote}
        </p>
      )}
      {params.get("missed") && (
        <p role="alert" className="mt-3 rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">
          {t.filesMissed.replace("{n}", params.get("missed")!)}
        </p>
      )}

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setParams({ tab: k })}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-[0.93rem] ${tab === k ? "border-fg font-medium text-fg" : "border-transparent text-muted hover:text-fg"}`}
          >
            {labels[k]}
          </button>
        ))}
      </nav>

      <div className="mt-6">
        {tab === "talk" && <TalkTab {...props} />}
        {tab === "flow" && <FlowTab {...props} />}
        {tab === "settings" && <SettingsTab {...props} />}
        {tab === "test" && <ReadinessTab {...props} />}
        {tab === "share" && <ShareTab {...props} />}
        {tab === "calls" && <CallsTab {...props} />}
        {tab === "campaigns" && <CampaignsTab {...props} />}
      </div>
    </div>
  );
}
