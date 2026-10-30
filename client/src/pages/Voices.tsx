import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Play, Square, Loader2, Check, MicVocal } from "lucide-react";
import { api, type AgentRecord } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { emitAgent, onAgent, applyChange } from "../lib/agentEvents";
import { CloneVoice } from "../components/studio/CloneVoice";

type Cloned = { voiceId: string; voiceName: string; speaker: string; at: string };

// Voice cloning on its own page: clone once (with the speaker's spoken consent), hear it, and
// put it on any agent. The clone flow itself is shared with the studio's voice picker.
export function Voices() {
  const { t } = useI18n();
  const [voices, setVoices] = useState<Cloned[] | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  useEffect(() => {
    api<Cloned[]>("/voices/cloned").then(setVoices).catch((e) => setError(e.message));
    api<AgentRecord[]>("/agents").then(setAgents).catch(() => {});
  }, []);
  useEffect(() => onAgent((c) => setAgents((list) => applyChange(list, c))), []);

  return (
    <div className="mx-auto max-w-3xl pt-4">
      <h1 className="text-3xl">{t.vTitle}</h1>
      <p className="mt-2 text-fg-2">{t.vSub}</p>

      <section className="mt-8">
        <h2 className="text-lg">{t.vYours}</h2>
        {error && <p className="mt-3 text-bad">{error}</p>}
        {!voices && !error && <p className="mt-3 text-muted">{t.vLoading}</p>}
        {voices?.length === 0 && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-subtle px-4 py-3 text-fg-2">
            <MicVocal className="size-4 shrink-0" /> {t.vEmpty}
          </p>
        )}
        {voices && voices.length > 0 && (
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
            {voices.map((v) => (
              <VoiceRow key={v.voiceId} voice={v} agents={agents.filter((a) => !a.archived)} isNew={fresh === v.voiceId} />
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="mb-3 text-lg">{t.vNew}</h2>
        <CloneVoice
          onCloned={(voiceId, voiceName) => {
            setVoices((list) => [{ voiceId, voiceName, speaker: "", at: new Date().toISOString() }, ...(list ?? [])]);
            setFresh(voiceId);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </section>
    </div>
  );
}

function VoiceRow({ voice, agents, isNew }: { voice: Cloned; agents: AgentRecord[]; isNew: boolean }) {
  const { t, lang } = useI18n();
  const [agentId, setAgentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<AgentRecord | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const using = agents.filter((a) => a.config.voice.id === voice.voiceId);

  const apply = async () => {
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) return;
    setBusy(true);
    setErr(null);
    setDone(null);
    try {
      const config = { ...agent.config, voice: { ...agent.config.voice, id: voice.voiceId, name: voice.voiceName } };
      const rec = await api<AgentRecord>(`/agents/${agent.id}`, { method: "PUT", json: { config, note: `Voice changed to ${voice.voiceName}` } });
      emitAgent({ agent: rec });
      setDone(rec);
      setAgentId("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`px-4 py-3.5 ${isNew ? "bg-ok-soft/60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Preview voiceId={voice.voiceId} text={lang === "hi" ? t.vPreviewHi : t.vPreviewEn} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{voice.voiceName}</p>
          <p className="truncate text-sm text-muted">
            {[voice.speaker && t.vSpokenBy.replace("{name}", voice.speaker), new Date(voice.at).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" })].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor={`use-${voice.voiceId}`}>
            {t.vUseOn}
          </label>
          <select id={`use-${voice.voiceId}`} className="field !h-9 !w-48 !py-0 text-sm" value={agentId} onChange={(e) => setAgentId(e.target.value)} disabled={!agents.length}>
            <option value="">{agents.length ? t.vUseOn : t.vNoAgents}</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id} disabled={a.config.voice.id === voice.voiceId}>
                {a.config.name}
              </option>
            ))}
          </select>
          <button className="btn btn-primary !h-9 text-sm" disabled={!agentId || busy} onClick={apply}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null} {t.vApply}
          </button>
        </div>
      </div>
      {using.length > 0 && <p className="mt-2 text-sm text-fg-2">{t.vUsedBy.replace("{names}", using.map((a) => a.config.name).join(", "))}</p>}
      {done && (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-ok" role="status">
          <Check className="size-4" /> {t.vApplied.replace("{name}", done.config.name)}{" "}
          <Link to={`/agents/${done.id}`} className="underline">
            {t.vOpenAgent}
          </Link>
        </p>
      )}
      {err && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {err}
        </p>
      )}
    </li>
  );
}

// Speaks a short line in the cloned voice (POST /voices/preview streams mp3).
function Preview({ voiceId, text }: { voiceId: string; text: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const toggle = async () => {
    if (state === "playing") {
      audio.current?.pause();
      setState("idle");
      return;
    }
    setState("loading");
    try {
      const res = await fetch("/api/voices/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voiceId, text }) });
      if (!res.ok) throw new Error();
      const el = new Audio(URL.createObjectURL(await res.blob()));
      el.onended = () => setState("idle");
      audio.current = el;
      await el.play();
      setState("playing");
    } catch {
      setState("idle");
    }
  };

  return (
    <button className="grid size-10 shrink-0 place-items-center rounded-full talk-btn" onClick={toggle} aria-label={state === "playing" ? t.vStop : t.vPlay} title={state === "playing" ? t.vStop : t.vPlay}>
      {state === "loading" ? <Loader2 className="size-4 animate-spin" /> : state === "playing" ? <Square className="size-3.5 fill-current" /> : <Play className="size-4 fill-current" />}
    </button>
  );
}
