import { useEffect, useRef, useState } from "react";
import { ConversationProvider } from "@elevenlabs/react";
import { Square, Keyboard, Mic, ChevronDown } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useVoiceSession, type Turn } from "../../lib/useVoiceSession";
import { Orb } from "../Orb";

// autoStart: only when the owner pressed "Talk to Agent"; switching to the Talk tab just shows the stage.
type Props = { autoStart?: boolean; onBrief: (brief: string, transcript: Turn[]) => void; onTypeInstead: (transcript: Turn[]) => void };

export function ConversationStage(props: Props) {
  return (
    <ConversationProvider>
      <Conversation {...props} />
    </ConversationProvider>
  );
}

// Saathi (an ElevenLabs agent) interviews the owner and hands the brief back through the
// submit_brief client tool. Nothing here is scripted: every line comes from the live session.
function Conversation({ autoStart = false, onBrief, onTypeInstead }: Props) {
  const { t } = useI18n();
  const handedOff = useRef(false);
  const [finishing, setFinishing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [started, setStarted] = useState(false);
  const [orbSize] = useState(() => (window.innerWidth < 640 ? 170 : 220));
  const v = useVoiceSession({
    clientTools: {
      submit_brief: ({ brief }: { brief?: unknown }) => {
        if (typeof brief === "string" && brief.trim().length >= 10 && !handedOff.current) {
          handedOff.current = true;
          setFinishing(true);
          // Let Saathi finish saying it is building, then move on.
          setTimeout(() => {
            v.stop();
            onBrief(brief.trim(), v.turns);
          }, 2200);
        }
        return "ok";
      },
    },
  });

  const start = () => {
    handedOff.current = false;
    setFinishing(false);
    setStarted(true);
    v.start(() => api("/architect/session"));
  };
  // Only auto-start straight after a "Talk to Agent" click, so the mic request is user-initiated.
  useEffect(() => {
    if (autoStart) start();
    return () => v.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connected = v.status === "connected";
  const last = v.turns[v.turns.length - 1];
  const processing = connected && !v.isSpeaking && last?.role === "user";
  const status = v.error
    ? null
    : finishing
      ? t.stDone
      : v.status === "connecting"
        ? t.stConnecting
        : !connected
          ? started
            ? t.stEnded
            : t.stReady
          : v.isSpeaking
            ? t.stSpeaking
            : processing
              ? t.stProcessing
              : t.stListening;
  const turns = showAll ? v.turns : v.turns.slice(-2);

  return (
    <section className="stage-in mx-auto flex max-w-xl flex-col items-center pt-4 text-center sm:pt-10">
      <h1 className="text-balance text-3xl sm:text-[2.6rem] sm:leading-tight">{t.convTitle}</h1>
      <p className="mt-2 text-muted">{t.convSub}</p>

      <div className="my-8 sm:my-10">
        <Orb size={orbSize} active={connected} speaking={v.isSpeaking} processing={processing || finishing} getInput={v.getInput} getOutput={v.getOutput} />
      </div>

      <p className="h-6 text-sm font-medium text-fg-2" role="status" aria-live="polite">
        {status}
      </p>

      {v.error && (
        <div role="alert" className="mt-2 w-full rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">
          <p>{v.error}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button className="btn btn-ghost !h-9 text-sm" onClick={start}>
              <Mic className="size-4" /> {t.tryAgain}
            </button>
            <button className="btn btn-ghost !h-9 text-sm" onClick={() => onTypeInstead(v.turns)}>
              <Keyboard className="size-4" /> {t.typeInstead}
            </button>
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {connected || v.status === "connecting" ? (
          <button className="btn btn-primary" onClick={() => v.stop()} disabled={finishing}>
            <Square className="size-3.5" /> {t.endConversation}
          </button>
        ) : (
          !v.error &&
          !finishing && (
            <button className="btn btn-primary" onClick={start}>
              <Mic className="size-4" /> {t.talkToAgent}
            </button>
          )
        )}
        {!v.error && (
          <button className="btn btn-ghost" onClick={() => (v.stop(), onTypeInstead(v.turns))} disabled={finishing}>
            <Keyboard className="size-4" /> {t.typeInstead}
          </button>
        )}
      </div>

      {v.turns.length > 0 && (
        <div className="mt-8 w-full text-start">
          {v.turns.length > 2 && (
            <button className="mb-2 flex items-center gap-1 text-sm text-muted hover:text-fg" onClick={() => setShowAll((s) => !s)} aria-expanded={showAll}>
              <ChevronDown className={`size-4 transition ${showAll ? "rotate-180" : ""}`} /> {t.transcript} ({v.turns.length})
            </button>
          )}
          <ol className="space-y-2" aria-label={t.transcript}>
            {turns.map((turn) => (
              <li key={turn.id} className={`max-w-[88%] rounded-2xl px-4 py-2 text-[0.95rem] ${turn.role === "agent" ? "bg-subtle" : "ms-auto bg-primary text-white"}`}>
                {turn.text}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
