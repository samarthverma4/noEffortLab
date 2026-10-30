import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { SquarePen, Search, LibraryBig, Sparkles, Languages, PanelLeftClose, PanelLeftOpen, Menu, X, Loader2, type LucideIcon } from "lucide-react";
import { api, type AgentRecord, type Status } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { OrbDot } from "./Orb";

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <OrbDot size={size} />
      <span className="text-[1rem] font-semibold tracking-tight">
        noEffort<span className="font-normal text-muted">Labs</span>
      </span>
    </span>
  );
}

// Pages put a control in the middle of the top bar (the Type/Talk switch) without the shell
// knowing about them.
const TOP_CENTER = "topbar-center";
export function TopCenter({ children }: { children: ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => setEl(document.getElementById(TOP_CENTER)), []);
  return el ? createPortal(children, el) : null;
}

const COLLAPSE_KEY = "ne_sidebar_collapsed";
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

// Left sidebar (full on desktop, a rail when collapsed, a drawer on phones) plus a slim top bar.
export function Shell() {
  const { t } = useI18n();
  const loc = useLocation();
  const [status, setStatus] = useState<Status | null>(null);
  const [agents, setAgents] = useState<AgentRecord[] | null>(null);
  const [collapsed, setCollapsedState] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    api<Status>("/status").then(setStatus).catch(() => {});
  }, []);
  // Refetch on navigation so a just-created agent appears in Recents.
  useEffect(() => {
    api<AgentRecord[]>("/agents").then(setAgents).catch(() => setAgents([]));
    setDrawer(false);
  }, [loc.pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const setCollapsed = (v: boolean) => {
    setCollapsedState(v);
    try {
      localStorage.setItem(COLLAPSE_KEY, v ? "1" : "0");
    } catch {
      /* private window: the choice just isn't remembered */
    }
  };
  const openSearch = () => {
    setCollapsed(false);
    setSearching(true);
  };
  const missing = status && [!status.elevenlabs && "ElevenLabs", !status.claude && "builder model (Azure OpenAI or Anthropic)"].filter(Boolean);

  return (
    <div className="min-h-dvh bg-paper">
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-side transition-[width] duration-200 lg:block ${collapsed ? "w-[60px]" : "w-[260px]"}`}
        aria-label="Sidebar"
      >
        {collapsed ? (
          <Rail onExpand={() => setCollapsed(false)} onSearch={openSearch} />
        ) : (
          <SidebarBody agents={agents} searching={searching} setSearching={setSearching} onCollapse={() => setCollapsed(true)} />
        )}
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Sidebar">
          <button className="absolute inset-0 bg-black/30" aria-label={t.sideClose} onClick={() => setDrawer(false)} />
          <div className="drawer-in absolute inset-y-0 left-0 w-[280px] max-w-[85vw] bg-side shadow-xl">
            <SidebarBody agents={agents} searching={searching} setSearching={setSearching} onCollapse={() => setDrawer(false)} closeIcon />
          </div>
        </div>
      )}

      <div className={`transition-[padding] duration-200 ${collapsed ? "lg:pl-[60px]" : "lg:pl-[260px]"}`}>
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur">
          <div className="relative flex h-14 items-center px-3">
            <button className="icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label={t.sideOpen}>
              <Menu className="size-5" />
            </button>
            <div id={TOP_CENTER} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
            <Link to="/" className="icon-btn ml-auto lg:hidden" aria-label={t.newAssistant}>
              <SquarePen className="size-5" />
            </Link>
          </div>
          {missing && missing.length > 0 && (
            <p className="bg-bad-soft px-4 py-1.5 text-center text-xs text-bad">
              Add the {missing.join(" and ")} key{missing.length > 1 ? "s" : ""} to <code className="mono">.env</code>, then restart the server.
            </p>
          )}
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-16 pt-2 sm:px-8">
          <Outlet context={status} />
        </main>
      </div>
    </div>
  );
}

function SidebarBody({
  agents,
  searching,
  setSearching,
  onCollapse,
  closeIcon,
}: {
  agents: AgentRecord[] | null;
  searching: boolean;
  setSearching: (v: boolean) => void;
  onCollapse: () => void;
  closeIcon?: boolean;
}) {
  const { t, lang, setLang } = useI18n();
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (searching) search.current?.focus();
  }, [searching]);
  const shown = (agents ?? []).filter((a) => !q.trim() || (a.config.name || "").toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 px-3">
        <Link to="/" className="rounded-lg px-1.5 py-1 hover:bg-black/5" aria-label="noEffortLabs home">
          <Logo />
        </Link>
        <button className="icon-btn ml-auto" onClick={() => setSearching(!searching)} aria-label={t.sideSearch} aria-expanded={searching}>
          <Search className="size-[18px]" />
        </button>
        <button className="icon-btn" onClick={onCollapse} aria-label={t.sideClose}>
          {closeIcon ? <X className="size-[18px]" /> : <PanelLeftClose className="size-[18px]" />}
        </button>
      </div>

      <nav className="space-y-0.5 px-2 pt-1" aria-label="Main">
        <SideLink to="/" end icon={SquarePen} label={t.newAssistant} />
        <SideLink to="/agents" end icon={LibraryBig} label={t.myAssistants} />
        <SampleItem />
        <button className="side-item w-full" onClick={() => setLang(lang === "en" ? "hi" : "en")} aria-label={t.uiLanguage}>
          <Languages className="size-[18px]" /> {lang === "en" ? "हिन्दी" : "English"}
        </button>
      </nav>

      <div className="mt-6 flex min-h-0 flex-1 flex-col px-2">
        {searching && (
          <input
            ref={search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setQ(""), setSearching(false))}
            placeholder={t.sideSearch}
            aria-label={t.sideSearch}
            className="mx-1 mb-3 h-9 rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-fg/30"
          />
        )}
        <p className="px-2.5 pb-1.5 text-sm text-muted">{t.sideRecents}</p>
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3">
          {agents && shown.length === 0 && <li className="px-2.5 py-1.5 text-sm text-muted">{t.sideNoAgents}</li>}
          {shown.map((a) => (
            <li key={a.id}>
              <NavLink to={`/agents/${a.id}`} className={({ isActive }) => `block truncate rounded-lg px-2.5 py-1.5 text-[0.94rem] ${isActive ? "bg-black/[0.06]" : "hover:bg-black/5"}`}>
                {a.config.name || a.brief.slice(0, 40)}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>

      <div className="shrink-0 border-t border-line p-2">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
          <Avatar />
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[0.94rem] font-medium">{t.sideGuest}</span>
            <span className="block truncate text-xs text-muted">{t.sideGuestSub}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

// Collapsed sidebar: icons only. The brand mark turns into the expand control on hover.
function Rail({ onExpand, onSearch }: { onExpand: () => void; onSearch: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex h-full flex-col items-center py-3">
      <button className="group icon-btn relative !size-10" onClick={onExpand} aria-label={t.sideOpen} title={t.sideOpen}>
        <span className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">
          <OrbDot size={22} />
        </span>
        <PanelLeftOpen className="absolute size-[18px] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
      <nav className="mt-4 flex flex-col items-center gap-1" aria-label="Main">
        <RailLink to="/" icon={SquarePen} label={t.newAssistant} />
        <button className="icon-btn !size-10" onClick={onSearch} aria-label={t.sideSearch} title={t.sideSearch}>
          <Search className="size-[18px]" />
        </button>
        <RailLink to="/agents" icon={LibraryBig} label={t.myAssistants} />
      </nav>
      <div className="mt-auto">
        <Avatar />
      </div>
    </div>
  );
}

function SideLink({ to, end, icon: Icon, label }: { to: string; end?: boolean; icon: LucideIcon; label: string }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `side-item ${isActive ? "bg-black/[0.06]" : ""}`}>
      <Icon className="size-[18px]" /> {label}
    </NavLink>
  );
}

function RailLink({ to, icon: Icon, label }: { to: string; icon: LucideIcon; label: string }) {
  return (
    <NavLink to={to} end className={({ isActive }) => `icon-btn !size-10 ${isActive ? "bg-black/[0.06]" : ""}`} aria-label={label} title={label}>
      <Icon className="size-[18px]" />
    </NavLink>
  );
}

function SampleItem() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button
        className="side-item w-full"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            const rec = await api<AgentRecord>("/agents/sample", { method: "POST" });
            nav(`/agents/${rec.id}`);
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="size-[18px] animate-spin" /> : <Sparkles className="size-[18px]" />} {busy ? t.sideSampleBusy : t.sideSample}
      </button>
      {err && <p className="px-2.5 text-xs text-bad">{err}</p>}
    </>
  );
}

function Avatar() {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#8e8e96] text-[0.7rem] font-medium text-white" aria-hidden="true">
      G
    </span>
  );
}
