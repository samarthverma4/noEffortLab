import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Plus, Sparkles, AudioLines, Menu, X } from "lucide-react";
import { api, type AgentRecord, type Status } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { OrbDot } from "./Orb";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <OrbDot size={size} />
      <span className="text-[1.05rem] font-semibold tracking-tight">
        noEffort<span className="font-normal text-muted">Labs</span>
      </span>
    </span>
  );
}

export function Shell() {
  const { t, lang, setLang } = useI18n();
  const loc = useLocation();
  const [status, setStatus] = useState<Status | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api<Status>("/status").then(setStatus).catch(() => {});
  }, []);
  useEffect(() => {
    setOpen(false);
    api<AgentRecord[]>("/agents").then(setAgents).catch(() => {});
  }, [loc.pathname]);

  const missing = status && [!status.elevenlabs && "ElevenLabs", !status.claude && "builder model (Azure OpenAI or Anthropic)"].filter(Boolean);
  const item = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.93rem] ${isActive ? "bg-white font-medium text-fg shadow-[0_0_0_1px_var(--color-line)]" : "text-fg-2 hover:bg-white/70"}`;

  const sidebar = (
    <div className="flex h-full flex-col gap-5 px-3 py-4">
      <Link to="/" className="px-2">
        <Logo />
      </Link>
      <Link to="/" className="btn btn-ghost justify-center">
        <Plus className="size-4" /> {t.newAssistant}
      </Link>
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        <NavLink to="/" end className={item}>
          <Sparkles className="size-4" /> Create
        </NavLink>
        <NavLink to="/agents" end className={item}>
          <AudioLines className="size-4" /> {t.myAssistants}
        </NavLink>
      </nav>
      {agents.length > 0 && (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <p className="px-2.5 pb-1 text-xs font-medium text-muted">Recent</p>
          <ul className="flex flex-col gap-0.5">
            {agents.slice(0, 12).map((a) => (
              <li key={a.id}>
                <NavLink to={`/agents/${a.id}`} className={item}>
                  <span className={`size-1.5 shrink-0 rounded-full ${a.elevenAgentId && !a.syncError ? "bg-ok" : "bg-line"}`} aria-hidden="true" />
                  <span className="truncate">{a.config.name}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-auto space-y-3 px-1">
        {missing && missing.length > 0 && (
          <p className="rounded-lg bg-bad-soft px-2.5 py-2 text-xs text-bad">
            Add the {missing.join(" and ")} API key{missing.length > 1 ? "s" : ""} to <code className="mono">.env</code>, then restart the server.
          </p>
        )}
        <div role="group" aria-label="Interface language" className="flex rounded-lg border border-line bg-white p-0.5 text-sm">
          {(["en", "hi"] as const).map((l) => (
            <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l} className={`flex-1 rounded-md py-1 ${lang === l ? "bg-fg text-white" : "text-muted"}`}>
              {l === "en" ? "English" : "हिन्दी"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r border-line bg-side md:block">{sidebar}</aside>
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-white/90 px-4 py-3 backdrop-blur md:hidden">
        <Link to="/">
          <Logo />
        </Link>
        <button className="ml-auto p-1.5" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </header>
      {open && <div className="fixed inset-x-0 bottom-0 top-[53px] z-20 bg-side md:hidden">{sidebar}</div>}
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
          <Outlet context={status} />
        </div>
      </main>
    </div>
  );
}
