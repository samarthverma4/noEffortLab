import { useEffect, useRef } from "react";

// The signature element: a marigold flower whose 12 petals open with live audio.
// Indigo while the caller speaks, marigold while the agent speaks.

type Props = {
  size?: number;
  active: boolean; // a session is running
  speaking: boolean; // agent is speaking
  getInput?: () => Uint8Array;
  getOutput?: () => Uint8Array;
  label?: string;
};

const PETALS = 12;

export function Orb({ size = 220, active, speaking, getInput, getOutput, label }: Props) {
  const petals = useRef<(SVGEllipseElement | null)[]>([]);
  const core = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    if (!active) {
      petals.current.forEach((p) => p?.setAttribute("ry", "34"));
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let smooth = new Array(PETALS).fill(0);
    const tick = () => {
      const data = (speaking ? getOutput?.() : getInput?.()) ?? new Uint8Array(0);
      const bins = data.length ? Math.floor(data.length / PETALS / 2) || 1 : 1;
      smooth = smooth.map((s, i) => {
        let sum = 0;
        for (let k = 0; k < bins; k++) sum += data[i * bins + k] ?? 0;
        const v = data.length ? sum / bins / 255 : 0;
        return s * 0.7 + v * 0.3;
      });
      petals.current.forEach((p, i) => p?.setAttribute("ry", String(30 + (reduce ? 0 : smooth[i] * 34))));
      const avg = smooth.reduce((a, b) => a + b, 0) / PETALS;
      core.current?.setAttribute("r", String(26 + (reduce ? 0 : avg * 10)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, speaking, getInput, getOutput]);

  const petalColor = !active ? "#fcd34d" : speaking ? "#f59e0b" : "#6d67c7";
  return (
    <figure className="flex flex-col items-center gap-3" aria-label={label}>
      <svg width={size} height={size} viewBox="-120 -120 240 240" className={active ? "" : "orb-idle"} role="img" aria-hidden="true">
        <g style={{ transition: "fill 0.4s" }} fill={petalColor} opacity={0.92}>
          {Array.from({ length: PETALS }, (_, i) => (
            <ellipse
              key={i}
              ref={(el) => {
                petals.current[i] = el;
              }}
              cx={0}
              cy={-52}
              rx={17}
              ry={34}
              transform={`rotate(${(360 / PETALS) * i})`}
              style={{ transformOrigin: "0 0" }}
            />
          ))}
        </g>
        <circle r={44} fill="#fff" opacity={0.35} />
        <circle ref={core} r={26} fill="#1e1b4b" />
      </svg>
      {label && <figcaption className="text-sm text-muted">{label}</figcaption>}
    </figure>
  );
}
