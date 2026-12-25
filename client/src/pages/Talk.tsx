import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ConversationProvider } from "@elevenlabs/react";
import { Mic, Square } from "lucide-react";
import { api, visitorId } from "../lib/api";
import { useSarvamCall, type VoiceCall } from "../lib/useSarvamCall";
import { useVoiceSession } from "../lib/useVoiceSession";
import { Orb } from "../components/Orb";
import { Logo } from "../components/Shell";

type Info = { name: string; businessName: string; languages: string[]; welcome: string; calls: "sarvam" | "elevenlabs" };
type CallerProps = { slug: string; info: Info; mode: "page" | "widget" };

// Public share link (/talk/:slug) and the website widget (/widget/:slug, loaded in an iframe by widget.js).
export function Talk({ mode }: { mode: "page" | "widget" }) {
  const { slug } = useParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<Info>(`/public/${slug}`).then(setInfo).catch((e) => setErr(e.message));
  }, [slug]);

  if (err) return <p className="p-6 text-center text-bad">{err}</p>;
  if (!info) return <p className="p-6 text-center text-muted">Loading…</p>;
  if (info.calls === "sarvam") return <SarvamCaller slug={slug!} info={info} mode={mode} />;
  return (
    <ConversationProvider>
      <ElevenCaller slug={slug!} info={info} mode={mode} />
    </ConversationProvider>
  );
}

const sessionPath = ({ slug, mode }: CallerProps) => `/public/${slug}?session=1&visitor=${encodeURIComponent(visitorId())}&channel=${mode === "widget" ? "widget" : "web"}`;

function SarvamCaller(p: CallerProps) {
  const v = useSarvamCall();
  return <Caller {...p} v={v} begin={() => v.start(() => api(sessionPath(p)))} />;
}

function ElevenCaller(p: CallerProps) {
  const v = useVoiceSession();
  return <Caller {...p} v={v} begin={() => v.start(() => api(sessionPath(p)))} />;
}

function Caller({ info, mode, v, begin }: CallerProps & { v: VoiceCall; begin: () => void }) {
  const live = v.status === "connected" || v.status === "connecting";
  const last = v.turns.slice(mode === "widget" ? -2 : -4);
  const compact = mode === "widget";

  return (
    <div className={`flex min-h-dvh flex-col items-center ${compact ? "justify-between bg-white p-4" : "justify-center px-4 py-10"}`}>
      <div className="text-center">
        <p className="text-sm text-muted">{info.businessName}</p>
        <h1 className={`${compact ? "text-xl" : "text-4xl"} font-semibold`}>{info.name}</h1>
      </div>
      <div className="my-4">
        <Orb size={compact ? 150 : 240} active={v.status === "connected"} speaking={v.isSpeaking} processing={v.isThinking} getInput={v.getInput} getOutput={v.getOutput} />
      </div>
      {live ? (
        <button className="btn btn-ghost" onClick={() => v.stop()}>
          <Square className="size-4 text-bad" /> End call
        </button>
      ) : (
        <button className="btn btn-primary" onClick={begin}>
          <Mic className="size-5" /> Talk to us
        </button>
      )}
      {v.error && <p className="mt-3 max-w-sm text-center text-sm text-bad">{v.error}</p>}
      <ul className="mt-4 w-full max-w-md space-y-2" aria-live="polite">
        {last.map((t) => (
          <li key={t.id} className={`rounded-xl px-3 py-2 text-sm ${t.role === "agent" ? "bg-subtle" : "bg-fg text-white"}`}>
            {t.text}
          </li>
        ))}
      </ul>
      <footer className="mt-6 max-w-md text-center text-xs text-muted">
        You are talking to an AI assistant. The conversation is recorded and transcribed so {info.businessName || "the business"} can follow up; ask them to delete it any time.
        <span className="mt-2 flex items-center justify-center gap-1.5">
          <Logo /> Made with noEffortLabs · voice by {info.calls === "sarvam" ? "Sarvam" : "ElevenLabs"}
        </span>
      </footer>
    </div>
  );
}
