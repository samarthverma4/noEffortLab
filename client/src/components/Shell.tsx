import { useEffect, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { api, type Status } from "../lib/api";
import { useI18n } from "../lib/i18n";

export function Logo() {
  return (
    <svg width="30" height="30" viewBox="-32 -32 64 64" aria-hidden="true">
      <g fill="#F59E0B">
        {[0, 60, 120, 180, 240, 300].map((r) => (
          <ellipse key={r} rx="7" ry="15" transform={`rotate(${r}) translate(0 -13)`} />
        ))}
      </g>
      <circle r="9" fill="#1E1B4B" />
    </svg>
  );
}

export function Shell() {
  const { t, lang, setLang } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/status").then(setStatus).catch(() => {});
  }, []);
  const missing = status && [!status.elevenlabs && "ElevenLabs key", !status.claude && "Anthropic key"].filter(Boolean);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-chalk/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <Logo />
            <span className="font-display text-lg font-bold tracking-tight">
              VoiceForge <span className="text-marigold">Bharat</span>
            </span>
          </Link>
          <nav className="ml-4 hidden gap-1 sm:flex">
            <NavLink to="/agents" className={({ isActive }) => `rounded-full px-3 py-1.5 text-sm font-semibold ${isActive ? "bg-white text-ink" : "text-muted hover:text-ink"}`}>
              {t.myAssistants}
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="btn btn-primary hidden !py-1.5 text-sm sm:inline-flex">
              + {t.newAssistant}
            </Link>
            <div role="group" aria-label="Interface language" className="flex rounded-full border border-line bg-white p-0.5 text-sm">
              {(["en", "hi"] as const).map((l) => (
                <button key={l} onClick={() => setLang(l)} aria-pressed={lang === l} className={`rounded-full px-2.5 py-1 font-semibold ${lang === l ? "bg-ink text-white" : "text-muted"}`}>
                  {l === "en" ? "EN" : "हि"}
                </button>
              ))}
            </div>
          </div>
        </div>
        {missing && missing.length > 0 && (
          <p className="bg-kumkum-soft px-4 py-2 text-center text-sm text-kumkum">
            Server setup needed: add {missing.join(" and ")} to <code className="mono">.env</code> and restart the server.
          </p>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">
        <Outlet context={status} />
      </main>
    </div>
  );
}
