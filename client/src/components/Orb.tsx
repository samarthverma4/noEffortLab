import { useEffect, useRef } from "react";

// The voice orb: a soft pastel sphere. idle drifts slowly; listening follows the microphone;
// processing goes quiet and concentrated; speaking follows the agent's audio.

export type OrbMode = "idle" | "listening" | "processing" | "speaking";

type Props = {
  size?: number;
  active: boolean; // a session is running
  speaking: boolean; // agent is speaking
  processing?: boolean; // caller finished, agent hasn't answered yet
  getInput?: () => Uint8Array;
  getOutput?: () => Uint8Array;
  label?: string;
};

export function orbMode(active: boolean, speaking: boolean, processing = false): OrbMode {
  if (!active) return "idle";
  if (speaking) return "speaking";
  return processing ? "processing" : "listening";
}

export function Orb({ size = 220, active, speaking, processing = false, getInput, getOutput, label }: Props) {
  const el = useRef<HTMLDivElement | null>(null);
  const mode = orbMode(active, speaking, processing);

  useEffect(() => {
    // Only listening and speaking follow live audio; idle and processing use their CSS motion.
    if ((mode !== "listening" && mode !== "speaking") || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (el.current) el.current.style.transform = "";
      return;
    }
    let raf = 0;
    let level = 0;
    const base = mode === "listening" ? 1.04 : 1;
    const tick = () => {
      const data = (mode === "speaking" ? getOutput?.() : getInput?.()) ?? new Uint8Array(0);
      let sum = 0;
      const n = Math.min(data.length, 64);
      for (let i = 0; i < n; i++) sum += data[i];
      const v = n ? sum / n / 255 : 0;
      level = level * 0.8 + v * 0.2;
      if (el.current) el.current.style.transform = `scale(${base - 0.04 + level * 0.26})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, getInput, getOutput]);

  return (
    <figure className="flex flex-col items-center gap-4" aria-label={label}>
      <div ref={el} className="orb" data-mode={mode} style={{ width: size, height: size }} aria-hidden="true">
        <div className="orb-glow" />
        <div className="orb-body" />
      </div>
      {label && <figcaption className="text-sm text-muted">{label}</figcaption>}
    </figure>
  );
}

// Small static orb used as the brand mark.
export function OrbDot({ size = 22 }: { size?: number }) {
  return (
    <span className="orb inline-block" data-mode="static" style={{ width: size, height: size }} aria-hidden="true">
      <span className="orb-body" />
    </span>
  );
}
