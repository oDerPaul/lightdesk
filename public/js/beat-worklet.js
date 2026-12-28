import { BeatDetector } from '/shared/beat-detector.js';

registerProcessor('beat-detector', class extends AudioWorkletProcessor {
  constructor() { super(); this.detector = new BeatDetector(sampleRate); this.mono = new Float32Array(128); this.port.onmessage = ({ data }) => this.detector.setGain(data); }
  process([input]) {
    const n = input.length ? input[0].length : 128;
    if (this.mono.length !== n) this.mono = new Float32Array(n);
    this.mono.fill(0);
    for (const ch of input) for (let i = 0; i < n; i++) this.mono[i] += ch[i] / input.length;
    for (const e of this.detector.process(this.mono)) this.port.postMessage(e);
    return true;
  }
});
