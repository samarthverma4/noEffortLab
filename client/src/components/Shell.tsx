import { useEffect, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { api, type Status } from "../lib/api";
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

// Quiet top bar: wordmark, agents, language. The work happens in the page, not in navigation.
export function Shell() {
  const { t, lang, setLang } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/status").then(setStatus).catch(() => {});
  }, []);
  const missing = status && [!status.elevenlabs && "ElevenLabs", !status.claude && "builder model (Azure OpenAI or Anthropic)"].filter(Boolean);
  const link = ({ isActive }: { isActive: boolean }) => `rounded-full px-3 py-1.5 text-sm ${isActive ? "bg-subtle font-medium text-fg" : "text-muted hover:text-fg"}`;

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:px-8">
          <Link to="/" aria-label="noEffortLabs home">
            <Logo />
          </Link>
          <nav className="ml-auto flex items-center gap-1" aria-label="Main">
            <NavLink to="/" end className={link}>
              {t.newAssistant}
            </NavLink>
            <NavLink to="/agents" className={link}>
              {t.myAssistants}
            </NavLink>
            <button
              onClick={() => setLang(lang === "en" ? "hi" : "en")}
              className="ml-1 grid size-8 place-items-center rounded-full border border-line text-xs font-medium text-fg-2 hover:bg-subtle"
              aria-label={lang === "en" ? "Switch interface to Hindi" : "Switch interface to English"}
            >
              {lang === "en" ? "हि" : "EN"}
            </button>
          </nav>
        </div>
        {missing && missing.length > 0 && (
          <p className="bg-bad-soft px-4 py-1.5 text-center text-xs text-bad">
            Add the {missing.join(" and ")} key{missing.length > 1 ? "s" : ""} to <code className="mono">.env</code>, then restart the server.
          </p>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
        <Outlet context={status} />
      </main>
    </div>
  );
}
