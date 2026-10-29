import { useEffect, useRef } from "react";

// The voice orb: a soft gradient sphere. Cool tones while the caller speaks, warm while the
// agent speaks; it swells with live audio level.

type Props = {
  size?: number;
  active: boolean; // a session is running
  speaking: boolean; // agent is speaking
  getInput?: () => Uint8Array;
  getOutput?: () => Uint8Array;
  label?: string;
};

export function Orb({ size = 220, active, speaking, getInput, getOutput, label }: Props) {
  const el = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (el.current) el.current.style.transform = "";
      return;
    }
    let raf = 0;
    let level = 0;
    const tick = () => {
      const data = (speaking ? getOutput?.() : getInput?.()) ?? new Uint8Array(0);
      let sum = 0;
      const n = Math.min(data.length, 64);
      for (let i = 0; i < n; i++) sum += data[i];
      const v = n ? sum / n / 255 : 0;
      level = level * 0.75 + v * 0.25;
      if (el.current) el.current.style.transform = `scale(${0.94 + level * 0.32})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, speaking, getInput, getOutput]);

  return (
    <figure className="flex flex-col items-center gap-4" aria-label={label}>
      <div ref={el} className="orb" data-mode={!active ? "idle" : speaking ? "speaking" : "listening"} style={{ width: size, height: size }} aria-hidden="true">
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
