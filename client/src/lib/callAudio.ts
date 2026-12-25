// Audio helpers for Sarvam calls. No browser APIs beyond Blob, so they can be tested in Node.

const START_MS = 120; // shorter bursts are clicks and knocks
const CUT_IN_MS = 240; // stricter while the agent talks: its own voice can leak into the microphone
const END_MS = 700; // a pause this long means the caller is done

// Decides when the caller starts and stops talking, from the loudness of each short frame.
export class SpeechGate {
  private room = 0.005; // running estimate of background loudness
  private loud = 0;
  private quiet = 0;
  private talking = false;

  push(level: number, ms: number, agentSpeaking: boolean): "start" | "end" | null {
    // Follows the quietest moments: drops at once, climbs slowly. Speech has gaps, a fan does not,
    // so steady noise stops counting as talking after a few seconds.
    if (!agentSpeaking) this.room = level < this.room ? this.room + (level - this.room) * 0.3 : Math.min(level, this.room * 1.005);
    const threshold = agentSpeaking ? Math.max(0.05, this.room * 4) : Math.max(0.015, this.room * 2.5);
    if (level > threshold) {
      this.loud += ms;
      this.quiet = 0;
    } else {
      this.quiet += ms;
      this.loud = 0;
    }
    if (!this.talking && this.loud >= (agentSpeaking ? CUT_IN_MS : START_MS)) {
      this.talking = true;
      return "start";
    }
    if (this.talking && this.quiet >= END_MS) {
      this.talking = false;
      return "end";
    }
    return null;
  }

  reset() {
    this.loud = this.quiet = 0;
    this.talking = false;
  }
}

export function loudness(frame: Float32Array) {
  let sum = 0;
  for (const s of frame) sum += s * s;
  return Math.sqrt(sum / (frame.length || 1));
}

// Speech recognition works at 16 kHz; sending more only makes the upload slower.
export function toWav(frames: Float32Array[], rate: number, out = 16_000): Blob {
  const all = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
  let at = 0;
  for (const f of frames) {
    all.set(f, at);
    at += f.length;
  }
  const step = Math.max(1, rate / out);
  const n = Math.floor(all.length / step);
  const v = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (pos: number, s: string) => [...s].forEach((c, i) => v.setUint8(pos + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate / step, true);
  v.setUint32(28, (rate / step) * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    // Averaging each group of samples keeps high frequencies from folding back as hiss.
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let k = from; k < to; k++) sum += all[k];
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
  }
  return new Blob([v.buffer as ArrayBuffer], { type: "audio/wav" });
}

export function fromPcm(base64: string): Float32Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const v = new DataView(bytes.buffer);
  const out = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = v.getInt16(i * 2, true) / 32768;
  return out;
}
