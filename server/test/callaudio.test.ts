import { test } from "node:test";
import assert from "node:assert/strict";
import { SpeechGate, toWav } from "../../client/src/lib/callAudio.js";

// 20 ms frames at a steady loudness; returns what the gate reported and when.
function feed(g: SpeechGate, level: number, ms: number, agentSpeaking = false) {
  const out: string[] = [];
  for (let t = 0; t < ms; t += 20) {
    const e = g.push(level, 20, agentSpeaking);
    if (e) out.push(e);
  }
  return out;
}

test("speech starts, survives a short pause, and ends after a real one", () => {
  const g = new SpeechGate();
  assert.deepEqual(feed(g, 0.003, 500), []);
  assert.deepEqual(feed(g, 0.1, 600), ["start"]);
  assert.deepEqual(feed(g, 0.003, 300), []);
  assert.deepEqual(feed(g, 0.1, 300), []);
  assert.deepEqual(feed(g, 0.003, 1000), ["end"]);
});

test("a click or steady room noise is not speech", () => {
  const g = new SpeechGate();
  assert.deepEqual(feed(g, 0.3, 40), []);
  assert.deepEqual(feed(g, 0.01, 4000), []);
  assert.deepEqual(feed(g, 0.018, 1000), [], "a little louder than the room");
});

test("a noisy room does not leave the call listening forever", () => {
  assert.ok(feed(new SpeechGate(), 0.02, 10_000).includes("end"));
});

test("the agent's own voice leaking into the microphone does not cut it off, a caller does", () => {
  const g = new SpeechGate();
  assert.deepEqual(feed(g, 0.03, 2000, true), []);
  assert.deepEqual(feed(g, 0.15, 400, true), ["start"]);
});

test("recordings are sent as 16 kHz mono WAV", async () => {
  const wav = toWav([new Float32Array(48000).fill(0.5)], 48000);
  const v = new DataView(await wav.arrayBuffer());
  assert.equal(wav.type, "audio/wav");
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.byteLength, 44 + 16000 * 2);
  assert.ok(Math.abs(v.getInt16(1044, true) - 16383) < 3);
});
