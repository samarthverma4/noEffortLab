// Hands microphone audio to the page in frames of about 20 ms.
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(Math.round(sampleRate / 50));
    this.at = 0;
  }
  process([input]) {
    for (const s of input[0] ?? []) {
      this.frame[this.at++] = s;
      if (this.at === this.frame.length) {
        this.port.postMessage(this.frame);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor("mic", Mic);
