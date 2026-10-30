import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, Square, Upload, ShieldCheck, Loader2, Play, Pause, X, RefreshCw } from "lucide-react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

// Brand-voice cloning, gated on consent: the speaker reads a randomised sentence aloud and
// the server checks it with Scribe before the clone is created.

type Clip = { id: string; blob: Blob; label: string; seconds?: number; url: string };
type Kind = "sample" | "consent";

// Passages to read while recording samples: everyday call lines with a spread of sounds,
// numbers and times, so the clone hears how the speaker handles real calls.
const SCRIPTS: Record<"en" | "hi" | "hinglish", string[]> = {
  en: [
    "Good morning, and thank you for calling. We're open from ten in the morning until eight at night, Monday to Saturday. If you'd like to place an order, I can note down your name, your address and what you need. We accept cash, UPI and all major cards. Is there anything else I can help you with today?",
    "Let me quickly check that for you. Your appointment is confirmed for Thursday the fourteenth, at half past four. Please arrive ten minutes early and bring any old reports with you. If something comes up, just call back and we'll happily move it to another day. Thank you, and have a wonderful evening!",
  ],
  hi: [
    "नमस्ते, कॉल करने के लिए धन्यवाद। हम सोमवार से शनिवार, सुबह दस बजे से रात आठ बजे तक खुले रहते हैं। अगर आप ऑर्डर देना चाहते हैं, तो हम आपका नाम, पता और ज़रूरी सामान लिख लेते हैं। हम नकद, UPI और कार्ड, तीनों लेते हैं। क्या हम आपकी और कोई मदद कर सकते हैं?",
    "एक मिनट, हम अभी देखकर बताते हैं। आपका अपॉइंटमेंट गुरुवार, चौदह तारीख़ को साढ़े चार बजे पक्का हो गया है। कृपया दस मिनट पहले आ जाइए और पुरानी रिपोर्ट साथ लाइए। अगर कोई दिक़्क़त हो, तो बस दोबारा कॉल कर दीजिए, हम दूसरा दिन तय कर देंगे। धन्यवाद, आपका दिन शुभ हो!",
  ],
  hinglish: [
    "Hello ji, call karne ke liye thank you! Hum Monday se Saturday, subah das baje se raat aath baje tak open rehte hain. Order dena ho toh bas apna naam, address aur kya chahiye, bata dijiye. Payment cash, UPI ya card, kisi se bhi kar sakte hain. Aur kuch help chahiye?",
    "Ek minute, hum abhi check karke batate hain. Aapka appointment Thursday, chaudah tareekh ko saadhe chaar baje confirm ho gaya hai. Please das minute pehle aa jaiye aur purani reports saath laiye. Koi problem ho toh dobara call kar dijiye, hum doosra din fix kar denge. Thank you, aapka din accha ho!",
  ],
};
const SCRIPT_LANGS = [
  ["en", "English"],
  ["hi", "हिन्दी"],
  ["hinglish", "Hinglish"],
] as const;
const MAX_TAKE = 180; // seconds per recording; longer takes add little and upload slowly
const GOOD_TOTAL = 60;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const uid = () => Math.random().toString(36).slice(2, 9);

export function CloneVoice({ onCloned }: { onCloned: (voiceId: string, name: string) => void }) {
  const { t, lang } = useI18n();
  const [speaker, setSpeaker] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [owns, setOwns] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);
  const [consent, setConsent] = useState<Clip | null>(null);
  const [consentStale, setConsentStale] = useState(false);
  const [samples, setSamples] = useState<Clip[]>([]);
  const [script, setScript] = useState<{ lang: keyof typeof SCRIPTS; i: number }>({ lang: lang === "hi" ? "hi" : "en", i: 0 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const words = useRef<string | null>(null);
  const shownSentence = useRef<string | null>(null);
  const consentRef = useRef<Clip | null>(null);
  consentRef.current = consent;
  const rec = useRecorder();
  const player = usePlayer();

  // The sentence is always on screen and follows the speaker's name; the code words stay put.
  useEffect(() => {
    const id = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ speaker: speaker.trim(), ...(words.current ? { words: words.current } : {}) });
        const r = await api<{ sentence: string; words: string[] }>(`/voices/consent-sentence?${q}`);
        words.current = r.words.join(",");
        // A consent take of an older wording would fail the server check, so ask for a new one.
        if (shownSentence.current && shownSentence.current !== r.sentence && consentRef.current) {
          URL.revokeObjectURL(consentRef.current.url);
          setConsent(null);
          setConsentStale(true);
        }
        shownSentence.current = r.sentence;
        setSentence(r.sentence);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    }, speaker ? 400 : 0);
    return () => clearTimeout(id);
  }, [speaker]);

  // Object URLs for every clip are released when the form goes away.
  const clips = useRef<Clip[]>([]);
  clips.current = [...samples, ...(consent ? [consent] : [])];
  useEffect(() => () => clips.current.forEach((c) => URL.revokeObjectURL(c.url)), []);

  const record = async (kind: Kind) => {
    setErr(null);
    player.stop();
    const ok = await rec.start((blob, seconds) => {
      const clip: Clip = { id: uid(), blob, seconds, url: URL.createObjectURL(blob), label: "" };
      if (kind === "consent") {
        setConsent((old) => (old && URL.revokeObjectURL(old.url), { ...clip, label: t.cConsentTake }));
        setConsentStale(false);
      } else setSamples((s) => [...s, { ...clip, label: t.cRecording.replace("{n}", String(s.length + 1)) }].slice(0, 5));
    }, kind);
    if (!ok) setErr(t.micBlocked);
  };

  const addFiles = (files: File[]) => {
    const room = 5 - samples.length;
    const picked = files.slice(0, room).map((f) => ({ id: uid(), blob: f as Blob, label: f.name, url: URL.createObjectURL(f) }));
    setSamples((s) => [...s, ...picked]);
    // Uploaded files report their own length; recordings are timed while they happen.
    picked.forEach((c) => {
      const a = new Audio(c.url);
      a.onloadedmetadata = () => Number.isFinite(a.duration) && setSamples((s) => s.map((x) => (x.id === c.id ? { ...x, seconds: a.duration } : x)));
    });
    if (files.length > room) setErr(t.cMaxSamples);
  };

  const removeSample = (c: Clip) => {
    if (player.playing === c.id) player.stop();
    URL.revokeObjectURL(c.url);
    setSamples((s) => s.filter((x) => x.id !== c.id));
  };

  const submit = async () => {
    if (!consent || !sentence) return;
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("name", voiceName || `${speaker}'s voice`);
      fd.append("speaker", speaker);
      fd.append("sentence", sentence);
      fd.append("owns", String(owns));
      fd.append("consent", consent.blob, "consent.webm");
      samples.forEach((s, i) => fd.append("samples", s.blob, s.blob instanceof File ? s.blob.name : `sample-${i}.webm`));
      const r = await api<{ voiceId: string; name: string }>("/voices/clone", { method: "POST", body: fd });
      onCloned(r.voiceId, r.name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const total = samples.reduce((n, s) => n + (s.seconds ?? 0), 0);
  const ready = owns && speaker.trim() && consent && samples.length > 0 && !rec.kind;
  const passage = SCRIPTS[script.lang][script.i % SCRIPTS[script.lang].length];

  return (
    <div className="rounded-2xl border-2 border-dashed border-line p-4">
      <h3 className="flex items-center gap-2 text-lg font-semibold">
        <ShieldCheck className="size-5 text-ok" /> {t.cTitle}
      </h3>
      <p className="mt-1 text-sm text-fg-2">{t.cRules}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <input className="field" placeholder={t.cSpeaker} aria-label={t.cSpeaker} value={speaker} onChange={(e) => setSpeaker(e.target.value)} maxLength={60} />
        <input className="field" placeholder={t.cVoiceName} aria-label={t.cVoiceName} value={voiceName} onChange={(e) => setVoiceName(e.target.value)} maxLength={60} />
      </div>
      <label className="mt-3 flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={owns} onChange={(e) => setOwns(e.target.checked)} />
        <span className="text-sm">{t.cOwns}</span>
      </label>

      <ol className="mt-4 space-y-3">
        <li className="rounded-xl bg-subtle p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">{t.cStep1}</p>
            <p className={`mono ${total >= GOOD_TOTAL ? "text-ok" : "text-muted"}`}>{t.cTotal.replace("{t}", fmt(total))}</p>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className="h-full rounded-full bg-ok transition-[width]" style={{ width: `${Math.min(100, (total / GOOD_TOTAL) * 100)}%` }} />
          </div>

          <div className="mt-3 rounded-lg bg-white p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="mr-auto text-sm font-medium text-fg-2">{t.cReadThis}</p>
              {SCRIPT_LANGS.map(([k, label]) => (
                <button key={k} type="button" className="chip !py-0.5 !text-xs" aria-pressed={script.lang === k} onClick={() => setScript({ lang: k, i: 0 })}>
                  {label}
                </button>
              ))}
              <button type="button" className="icon-btn size-7 rounded-md" onClick={() => setScript((s) => ({ ...s, i: s.i + 1 }))} aria-label={t.cAnother} title={t.cAnother}>
                <RefreshCw className="size-3.5" />
              </button>
            </div>
            <p className="mt-2 leading-relaxed" lang={script.lang === "hi" ? "hi" : "en"}>
              {passage}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {rec.kind === "sample" ? (
              <RecordingBar seconds={rec.seconds} stream={rec.stream} onStop={rec.stop} />
            ) : (
              <>
                <button className="btn btn-ghost !h-9 text-sm" onClick={() => record("sample")} disabled={!!rec.kind || samples.length >= 5}>
                  <Mic className="size-4" /> {t.cRecordSample}
                </button>
                <label className={`btn btn-ghost !h-9 text-sm ${rec.kind || samples.length >= 5 ? "pointer-events-none opacity-40" : "cursor-pointer"}`}>
                  <Upload className="size-4" /> {t.cUpload}
                  <input
                    type="file"
                    accept="audio/*"
                    multiple
                    className="sr-only"
                    disabled={!!rec.kind || samples.length >= 5}
                    onChange={(e) => {
                      addFiles(Array.from(e.target.files ?? []));
                      e.target.value = "";
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {samples.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label={t.cSamples}>
              {samples.map((c) => (
                <ClipRow key={c.id} clip={c} playing={player.playing === c.id} onPlay={() => player.toggle(c)} onDelete={() => removeSample(c)} deleteLabel={t.cDelete} />
              ))}
            </ul>
          )}
        </li>

        <li className="rounded-xl bg-subtle p-3">
          <p className="font-semibold">{t.cStep2}</p>
          <p className="mt-2 rounded-lg bg-white p-3 font-display text-lg leading-snug">{sentence ? `“${sentence}”` : <Loader2 className="size-4 animate-spin text-muted" />}</p>
          {!speaker.trim() && <p className="mt-1.5 text-sm text-muted">{t.cNameHint}</p>}
          {consentStale && <p className="mt-1.5 text-sm text-warn">{t.cSentenceChanged}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {rec.kind === "consent" ? (
              <RecordingBar seconds={rec.seconds} stream={rec.stream} onStop={rec.stop} />
            ) : consent ? (
              <ul className="w-full">
                <ClipRow
                  clip={consent}
                  playing={player.playing === consent.id}
                  onPlay={() => player.toggle(consent)}
                  onDelete={() => {
                    if (player.playing === consent.id) player.stop();
                    URL.revokeObjectURL(consent.url);
                    setConsent(null);
                  }}
                  deleteLabel={t.cDelete}
                  extra={
                    <button className="btn btn-ghost !h-8 text-sm" onClick={() => record("consent")}>
                      <Mic className="size-4" /> {t.cRecordAgain}
                    </button>
                  }
                />
              </ul>
            ) : (
              <button className="btn btn-ghost !h-9 text-sm" onClick={() => record("consent")} disabled={!!rec.kind || !sentence}>
                <Mic className="size-4" /> {t.cRecordConsent}
              </button>
            )}
          </div>
        </li>
      </ol>
      <button className="btn btn-primary mt-4" disabled={!ready || busy} onClick={submit}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />} {busy ? t.cChecking : t.cCreate}
      </button>
      {err && (
        <p role="alert" className="mt-2 text-sm text-bad">
          {err}
        </p>
      )}
    </div>
  );
}

function ClipRow({ clip, playing, onPlay, onDelete, deleteLabel, extra }: { clip: Clip; playing: boolean; onPlay: () => void; onDelete: () => void; deleteLabel: string; extra?: ReactNode }) {
  return (
    <li className="flex items-center gap-2 rounded-lg bg-white py-1.5 pl-1.5 pr-1">
      <button className="icon-btn size-8 rounded-full" onClick={onPlay} aria-label={`${playing ? "Pause" : "Play"} ${clip.label}`}>
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
      </button>
      <span className="min-w-0 flex-1 truncate text-sm">{clip.label}</span>
      {clip.seconds !== undefined && <span className="mono shrink-0 text-muted">{fmt(clip.seconds)}</span>}
      {extra}
      <button className="icon-btn size-8 shrink-0 rounded-md hover:!text-bad" onClick={onDelete} aria-label={`${deleteLabel} ${clip.label}`} title={deleteLabel}>
        <X className="size-4" />
      </button>
    </li>
  );
}

function RecordingBar({ seconds, stream, onStop }: { seconds: number; stream: MediaStream | null; onStop: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex w-full items-center gap-3 rounded-full bg-white py-1.5 pl-1.5 pr-4" role="status" aria-label={t.cRecordingNow}>
      <button className="grid size-8 shrink-0 place-items-center rounded-full bg-bad text-white" onClick={onStop} aria-label={t.cStop} title={t.cStop}>
        <Square className="size-3 fill-current" />
      </button>
      <Waveform stream={stream} />
      <span className="mono shrink-0 text-fg-2">{fmt(seconds)}</span>
    </div>
  );
}

// Live bars that scroll right to left as the speaker talks (Web Audio analyser on the mic).
function Waveform({ stream }: { stream: MediaStream | null }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !stream) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const g = el.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    let levels: number[] = [];
    // A fixed 20 Hz tick rather than requestAnimationFrame: rAF is throttled in background or
    // embedded windows, which would leave gaps in the waveform.
    const tick = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== w * dpr) (el.width = w * dpr), (el.height = h * dpr);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      levels.push(Math.min(1, Math.sqrt(sum / data.length) * 4));
      const bar = 3;
      const gap = 2;
      levels = levels.slice(-Math.floor(w / (bar + gap)));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      // Top-to-bottom flame gradient, so every bar shows the orb's colours whatever its position.
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#b455a8");
      grad.addColorStop(0.4, "#6b4fa6");
      grad.addColorStop(0.75, "#f2392e");
      grad.addColorStop(1, "#ff8c1a");
      g.fillStyle = grad;
      levels.forEach((lv, i) => {
        const bh = Math.max(2, lv * h);
        const x = w - (levels.length - i) * (bar + gap);
        g.beginPath();
        g.roundRect(x, (h - bh) / 2, bar, bh, 1.5);
        g.fill();
      });
    };
    const id = window.setInterval(tick, 50);
    return () => {
      clearInterval(id);
      ctx.close();
    };
  }, [stream]);
  return <canvas ref={canvas} className="h-8 min-w-0 flex-1" aria-hidden="true" />;
}

// One MediaRecorder at a time, with a running timer and the live stream for the waveform.
function useRecorder() {
  const [kind, setKind] = useState<Kind | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const mr = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      clearInterval(timer.current);
      if (mr.current?.state === "recording") mr.current.stop();
    },
    [],
  );

  const stop = () => mr.current?.state === "recording" && mr.current.stop();
  const start = async (onDone: (blob: Blob, seconds: number) => void, k: Kind) => {
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return false;
    }
    const recorder = new MediaRecorder(s);
    const chunks: Blob[] = [];
    const began = performance.now();
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(timer.current);
      s.getTracks().forEach((tr) => tr.stop());
      setStream(null);
      setKind(null);
      // MediaRecorder's webm reports no duration, so the take is timed here.
      onDone(new Blob(chunks, { type: recorder.mimeType }), (performance.now() - began) / 1000);
    };
    recorder.start();
    mr.current = recorder;
    setStream(s);
    setKind(k);
    setSeconds(0);
    timer.current = window.setInterval(() => {
      const el = (performance.now() - began) / 1000;
      setSeconds(el);
      if (el >= MAX_TAKE) recorder.stop();
    }, 250);
    return true;
  };
  return { kind, seconds, stream, start, stop };
}

// Plays one clip at a time.
function usePlayer() {
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const stop = () => {
    audio.current?.pause();
    setPlaying(null);
  };
  const toggle = (c: Clip) => {
    if (playing === c.id) return stop();
    audio.current?.pause();
    const a = new Audio(c.url);
    a.onended = () => setPlaying(null);
    audio.current = a;
    a.play().then(() => setPlaying(c.id)).catch(() => setPlaying(null));
  };
  return { playing, toggle, stop };
}
