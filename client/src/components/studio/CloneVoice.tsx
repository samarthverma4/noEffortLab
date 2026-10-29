import { useRef, useState } from "react";
import { Mic, Square, Upload, ShieldCheck, Loader2 } from "lucide-react";
import { api } from "../../lib/api";

// Brand-voice cloning, gated on consent: the speaker reads a randomised sentence aloud and
// the server checks it with Scribe before the clone is created.
export function CloneVoice({ onCloned }: { onCloned: (voiceId: string, name: string) => void }) {
  const [speaker, setSpeaker] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [owns, setOwns] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);
  const [consent, setConsent] = useState<Blob | null>(null);
  const [samples, setSamples] = useState<Blob[]>([]);
  const [recording, setRecording] = useState<"consent" | "sample" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);

  const getSentence = async () => setSentence((await api<{ sentence: string }>(`/voices/consent-sentence?speaker=${encodeURIComponent(speaker)}`)).sentence);

  const record = async (kind: "consent" | "sample") => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mr.mimeType });
        if (kind === "consent") setConsent(blob);
        else setSamples((s) => [...s, blob]);
        setRecording(null);
      };
      mr.start();
      rec.current = mr;
      setRecording(kind);
    } catch {
      setErr("Microphone is blocked. Allow it in the address bar.");
    }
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
      fd.append("consent", consent, "consent.webm");
      samples.forEach((s, i) => fd.append("samples", s, s instanceof File ? s.name : `sample-${i}.webm`));
      const r = await api<{ voiceId: string; name: string }>("/voices/clone", { method: "POST", body: fd });
      onCloned(r.voiceId, r.name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = owns && speaker.trim() && consent && samples.length > 0;

  return (
    <div className="rounded-2xl border-2 border-dashed border-line p-4">
      <h3 className="flex items-center gap-2 text-lg font-bold">
        <ShieldCheck className="size-5 text-peacock" /> Use your own brand voice
      </h3>
      <p className="mt-1 text-sm text-ink-2">Only clone a voice you own or have written permission to use. Never a celebrity or public figure. The speaker must record the consent sentence themselves.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <input className="field" placeholder="Speaker's full name" aria-label="Speaker's full name" value={speaker} onChange={(e) => setSpeaker(e.target.value)} />
        <input className="field" placeholder="Voice name, e.g. Meera Clinic Voice" aria-label="Voice name" value={voiceName} onChange={(e) => setVoiceName(e.target.value)} />
      </div>
      <label className="mt-3 flex items-start gap-3">
        <input type="checkbox" className="mt-1" checked={owns} onChange={(e) => setOwns(e.target.checked)} />
        <span className="text-sm">This is my voice, or the speaker has agreed to it being cloned for this business.</span>
      </label>

      <ol className="mt-4 space-y-3">
        <li className="rounded-xl bg-chalk p-3">
          <p className="font-semibold">1. Voice samples (1–3 minutes total works best)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {recording === "sample" ? (
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => rec.current?.stop()}>
                <Square className="size-4 text-kumkum" /> Stop
              </button>
            ) : (
              <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => record("sample")} disabled={!!recording}>
                <Mic className="size-4" /> Record a sample
              </button>
            )}
            <label className="btn btn-ghost cursor-pointer !py-1.5 text-sm">
              <Upload className="size-4" /> Upload audio
              <input type="file" accept="audio/*" multiple className="sr-only" onChange={(e) => setSamples((s) => [...s, ...Array.from(e.target.files ?? [])].slice(0, 5))} />
            </label>
            <span className="self-center text-sm text-muted">{samples.length} added</span>
          </div>
        </li>
        <li className="rounded-xl bg-chalk p-3">
          <p className="font-semibold">2. The speaker reads this sentence aloud</p>
          {sentence ? (
            <p className="mt-2 rounded-lg bg-white p-3 font-display text-lg">“{sentence}”</p>
          ) : (
            <button className="btn btn-ghost mt-2 !py-1.5 text-sm" disabled={!speaker.trim()} onClick={getSentence}>
              Show the sentence
            </button>
          )}
          {sentence && (
            <div className="mt-2 flex items-center gap-2">
              {recording === "consent" ? (
                <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => rec.current?.stop()}>
                  <Square className="size-4 text-kumkum" /> Stop
                </button>
              ) : (
                <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => record("consent")} disabled={!!recording}>
                  <Mic className="size-4" /> {consent ? "Record again" : "Record consent"}
                </button>
              )}
              {consent && <span className="text-sm text-peacock">Recorded</span>}
            </div>
          )}
        </li>
      </ol>
      <button className="btn btn-primary mt-4" disabled={!ready || busy} onClick={submit}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />} {busy ? "Checking consent and cloning…" : "Check consent and create voice"}
      </button>
      {err && (
        <p role="alert" className="mt-2 text-sm text-kumkum">
          {err}
        </p>
      )}
    </div>
  );
}
