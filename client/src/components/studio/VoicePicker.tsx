import { useEffect, useRef, useState } from "react";
import { Play, Square, Check, Loader2, Mic } from "lucide-react";
import { api, type VoiceOption } from "../../lib/api";
import type { FormProps } from "./SettingsTab";
import { CloneVoice } from "./CloneVoice";
import { useStatus } from "../../lib/useStatus";

const USE_CASES = [
  ["conversational", "Conversation"],
  ["narrative_story", "Narration"],
  ["characters_animation", "Characters"],
  ["social_media", "Social media"],
  ["entertainment_tv", "Entertainment"],
  ["informative_educational", "Educational"],
] as const;

const MODELS = [
  ["eleven_flash_v2_5", "Fastest replies", "Eleven Flash: the lowest delay. Best for most phone calls."],
  ["eleven_v4_turbo", "Expressive and quick", "Eleven v4 Turbo: more emotion, still fast. Good for support and sales."],
  ["eleven_v4", "Most expressive", "Eleven v4: richest emotion, slightly slower."],
  ["eleven_multilingual_v2", "Steady multilingual", "Multilingual v2: very consistent across languages."],
] as const;

const LANG: Record<string, string> = { en: "English", hi: "Hindi", enhi: "Hindi and English", ta: "Tamil", te: "Telugu", bn: "Bengali", mr: "Marathi", gu: "Gujarati", kn: "Kannada", pa: "Punjabi" };

// Browse and filter voices, hear the agent's own welcome line in each before choosing.
export function VoicePicker({ draft, set }: FormProps) {
  // When calls run on Sarvam, only its voices and settings apply.
  const onSarvam = useStatus()?.calls === "sarvam";
  const [picked, setSource] = useState(draft.voice.sarvam ? "sarvam" : "library");
  const source = onSarvam ? "sarvam" : picked;
  const library = source === "library";
  const sarvam = source === "sarvam";
  const [useCase, setUseCase] = useState("conversational");
  const [gender, setGender] = useState("");
  const [accent, setAccent] = useState("indian");
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [adopting, setAdopting] = useState<string | null>(null);
  const [showClone, setShowClone] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setVoices(null);
    setErr(null);
    const q = sarvam ? new URLSearchParams({ source, gender, language: draft.languages.join(",") }) : new URLSearchParams({ library: library ? "1" : "0", useCase: library ? useCase : "", gender, accent: library ? accent : "", language: library ? draft.languages[0] : "" });
    api<VoiceOption[]>(`/voices?${q}`).then(setVoices).catch((e) => setErr(e.message));
  }, [source, library, sarvam, useCase, gender, accent, draft.languages]);

  useEffect(() => () => audio.current?.pause(), []);

  const preview = async (v: VoiceOption) => {
    audio.current?.pause();
    if (playing === v.id) return setPlaying(null);
    setPlaying(v.id);
    setErr(null);
    try {
      // Library voices have a sample; own and Bulbul voices speak the actual welcome line through TTS.
      let src = v.source === "library" && v.previewUrl ? v.previewUrl : "";
      if (!src) {
        const r = await fetch("/api/voices/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voiceId: v.id, model: draft.voice.model, speed: draft.voice.speed, ...(sarvam ? bulbulLine(v) : { text: draft.welcomeMessage }) }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error ?? "Preview failed");
        src = URL.createObjectURL(await r.blob());
      }
      audio.current = new Audio(src);
      audio.current.onended = () => setPlaying(null);
      await audio.current.play();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setPlaying(null);
    }
  };

  // A Bulbul voice reads the welcome line of its own language when the agent speaks it.
  const bulbulLine = (v: VoiceOption) => {
    const language = draft.languages.find((l) => (v.language === "enhi" ? l === "en" || l === "hi" : l === v.language)) ?? draft.languages[0];
    return { language, text: language === draft.languages[0] ? draft.welcomeMessage : draft.welcomeTranslations[language] || draft.welcomeMessage };
  };

  const choose = async (v: VoiceOption) => {
    if (v.source === "sarvam") return set("voice", { ...draft.voice, sarvam: v.id, ...(onSarvam && { name: v.name }) });
    let id = v.id;
    if (v.source === "library") {
      setAdopting(v.id);
      try {
        id = (await api<{ voiceId: string }>("/voices/adopt", { method: "POST", json: v })).voiceId;
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
        return;
      } finally {
        setAdopting(null);
      }
    }
    set("voice", { ...draft.voice, id, name: v.name });
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-subtle p-3">
        <span className="text-sm text-muted">Current voice</span>
        <span className="font-display text-lg font-semibold">{draft.voice.name || "Voice"}</span>
        {!onSarvam && (
          <button className="btn btn-ghost ms-auto !py-1.5 text-sm" onClick={() => setShowClone((s) => !s)}>
            <Mic className="size-4" /> Use my own voice
          </button>
        )}
      </div>
      {showClone && <CloneVoice onCloned={(id, name) => (set("voice", { ...draft.voice, id, name }), setShowClone(false))} />}

      <fieldset>
        <legend className="label mb-2">How it speaks</legend>
        {!onSarvam && (<>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODELS.map(([id, title, body]) => (
            <label key={id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${draft.voice.model === id ? "border-fg" : "border-line"}`}>
              <input type="radio" name="model" className="mt-1" checked={draft.voice.model === id} onChange={() => set("voice", { ...draft.voice, model: id, expressive: id.startsWith("eleven_v4") ? draft.voice.expressive : false })} />
              <span>
                <span className="font-semibold">{title}</span>
                <span className="block text-sm text-muted">{body}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="mt-3 flex items-start gap-3">
          <input type="checkbox" className="mt-1" disabled={!draft.voice.model.startsWith("eleven_v4")} checked={draft.voice.expressive} onChange={(e) => set("voice", { ...draft.voice, expressive: e.target.checked })} />
          <span>
            <span className="font-semibold">Expressive mode</span>
            <span className="block text-sm text-muted">Adapts its tone to the moment: reassuring with a worried patient, upbeat in sales. Needs an Eleven v4 option.</span>
          </span>
        </label>
        </>)}
        <label className="mt-3 block max-w-sm">
          <span className="label">Speaking speed: {draft.voice.speed.toFixed(2)}×</span>
          <input type="range" min={0.7} max={1.2} step={0.05} value={draft.voice.speed} onChange={(e) => set("voice", { ...draft.voice, speed: Number(e.target.value) })} className="w-full accent-[var(--color-fg)]" />
        </label>
      </fieldset>

      <fieldset>
        <legend className="label mb-2">Find a voice</legend>
        <div className="flex flex-wrap gap-2">
          {!onSarvam && <select className="field !w-auto" aria-label="Voice source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="sarvam">Sarvam Bulbul voices</option>
            <option value="library">ElevenLabs voice library</option>
            <option value="mine">My voices</option>
          </select>}
          {library && (
            <select className="field !w-auto" aria-label="Use case" value={useCase} onChange={(e) => setUseCase(e.target.value)}>
              {USE_CASES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <select className="field !w-auto" aria-label="Gender" value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">Any voice</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
          {library && (
            <select className="field !w-auto" aria-label="Accent" value={accent} onChange={(e) => setAccent(e.target.value)}>
              <option value="indian">Indian accent</option>
              <option value="">Any accent</option>
              <option value="american">American</option>
              <option value="british">British</option>
            </select>
          )}
        </div>
      </fieldset>

      {sarvam && !onSarvam && <p className="text-sm text-muted">You can hear and choose a Bulbul voice here. Calls still use {draft.voice.name || "the current voice"} for now.</p>}
      {err && (
        <p role="alert" className="text-sm text-bad">
          {err}
        </p>
      )}
      {!voices && !err && <p className="text-muted">Finding voices…</p>}
      {voices?.length === 0 && <p className="text-muted">{sarvam ? "No Bulbul voice here for this agent's languages." : "No voices match. Try “Any accent”."}</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {voices?.map((v) => {
          const current = sarvam ? draft.voice.sarvam === v.id : draft.voice.id === v.id || draft.voice.name === v.name;
          return (
            <li key={v.id} className={`flex items-center gap-3 rounded-xl border p-3 ${current ? "border-fg bg-subtle" : "border-line"}`}>
              <button className="grid size-10 shrink-0 place-items-center rounded-full bg-fg text-white" aria-label={`Play ${v.name}`} onClick={() => preview(v)}>
                {playing === v.id ? <Square className="size-4" /> : <Play className="size-4" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{v.name}</p>
                <p className="truncate text-sm capitalize text-muted">{[v.gender, v.age?.replace("_", " "), v.accent, sarvam && LANG[v.language], v.description].filter(Boolean).join(" · ")}</p>
              </div>
              {current ? (
                <Check className="size-5 text-ok" aria-label="Chosen" />
              ) : (
                <button className="btn btn-ghost !px-3 !py-1 text-sm" onClick={() => choose(v)} disabled={adopting === v.id}>
                  {adopting === v.id ? <Loader2 className="size-4 animate-spin" /> : "Choose"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
