/**
 * Real-time beat, BPM and energy analysis. Plain JavaScript without DOM or Node
 * APIs: the same code runs in the browser's AudioWorklet and in the audio helper.
 *
 * Signal → low band → onset envelope (100 Hz) →
 *   1. autocorrelation gives the tempo,
 *   2. a comb over the envelope gives the phase, from which beats are *predicted*
 *      (so they arrive in time instead of after the fact),
 *   3. strong onsets are reported as kicks – these prove that a beat really plays.
 */
const RATE = 100; // envelope samples per second
const HISTORY = 800; // 8 s
const MIN_BPM = 72;
const MAX_BPM = 184;

class LowPass { // RBJ biquad
  constructor(freq, rate) {
    const w = (2 * Math.PI * freq) / rate; const alpha = Math.sin(w) / (2 * Math.SQRT1_2); const c = Math.cos(w);
    const a0 = 1 + alpha;
    this.b0 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - alpha) / a0;
    this.z1 = 0; this.z2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b0 * x - this.a2 * y;
    return y;
  }
}

export class BeatDetector {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.low = new LowPass(140, sampleRate);
    this.hop = sampleRate / RATE;
    this.hopEnd = this.hop;
    this.samples = 0; this.sumLow = 0; this.sumAll = 0;
    this.frame = 0;
    this.env = new Float32Array(HISTORY);
    this.prevLow = 0; this.prevAll = 0;
    this.refLow = 0; this.refAll = 0; this.smoothLow = 0; this.smoothAll = 0;
    this.lastKick = -100;
    this.bpm = 0; this.confidence = 0; this.candidates = [];
    this.nextBeat = Infinity;
  }

  /** Feeds mono samples and returns events: {type:'beat',bpm} | {type:'kick'} | {type:'level',...} */
  process(input) {
    const events = [];
    for (let i = 0; i < input.length; i++) {
      const x = Number.isFinite(input[i]) ? input[i] : 0;
      const l = this.low.run(x);
      this.sumLow += l * l; this.sumAll += x * x;
      if (++this.samples >= this.hopEnd) {
        this.#hop(events);
        this.hopEnd += this.hop; // keeps 44.1 kHz etc. exact on average
        if (this.samples > 1e9) { this.hopEnd -= this.samples; this.samples = 0; }
      }
    }
    return events;
  }

  #hop(events) {
    const low = Math.sqrt(this.sumLow / this.hop); const all = Math.sqrt(this.sumAll / this.hop);
    this.sumLow = 0; this.sumAll = 0;
    // References follow the loudest recent level, so mixer gain does not matter.
    const half = 0.5 ** (1 / (RATE * 45));
    this.refLow = Math.max(low, this.refLow * half, 1e-4);
    this.refAll = Math.max(all, this.refAll * half, 1e-3);
    this.smoothLow += (low - this.smoothLow) * 0.025; // ~400 ms
    this.smoothAll += (all - this.smoothAll) * 0.025;

    const riseLow = Math.max(0, low - this.prevLow) / this.refLow;
    const riseAll = Math.max(0, all - this.prevAll) / this.refAll;
    this.prevLow = low; this.prevAll = all;
    this.env[this.frame % HISTORY] = riseLow + riseAll * 0.3;

    // Rise over the last hops instead of a single one: kicks attack within 10-30 ms.
    this.attack = Math.max(riseLow, (this.attack ?? 0) * 0.6 + riseLow);
    if (this.attack > 0.3 && this.refLow > 2e-3 && this.frame - this.lastKick > 0.22 * RATE) {
      this.lastKick = this.frame;
      events.push({ type: 'kick' });
    }

    if (this.frame % 50 === 49 && this.frame >= 250) this.#analyse();
    if (this.frame >= this.nextBeat) {
      this.nextBeat += (60 * RATE) / this.bpm;
      // During breakdowns confidence collapses: stay quiet and let the master free-run.
      if (this.confidence > 0.25 && this.frame - this.lastKick < 2.5 * RATE) events.push({ type: 'beat', bpm: this.bpm });
    }
    if (this.frame % 8 === 0) {
      events.push({ type: 'level', bass: Math.min(1, (this.smoothLow / this.refLow) * 3.3), energy: Math.min(1, (this.smoothAll / this.refAll) * 3),
        silent: this.smoothAll < 1e-3, rms: this.smoothAll, bpm: this.bpm, confidence: this.confidence });
    }
    this.frame++;
  }

  #analyse() {
    const n = Math.min(this.frame + 1, HISTORY);
    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) { x[i] = this.env[(this.frame - n + 1 + i) % HISTORY]; mean += x[i]; }
    mean /= n;
    for (let i = 0; i < n; i++) x[i] -= mean;
    // Light smoothing makes the correlation tolerant to jitter between hops.
    for (let i = n - 1; i > 1; i--) x[i] = 0.25 * x[i] + 0.5 * x[i - 1] + 0.25 * x[i - 2];

    const maxLag = Math.min(Math.floor(n / 2), Math.ceil((60 * RATE * 4) / MIN_BPM) + 2);
    const ac = new Float32Array(maxLag + 1);
    for (let lag = 0; lag <= maxLag; lag++) {
      let s = 0;
      for (let i = lag; i < n; i++) s += x[i] * x[i - lag];
      ac[lag] = s / (n - lag);
    }
    if (ac[0] <= 1e-9) { this.confidence = 0; return; }
    const at = (lag) => { const i = Math.floor(lag); return i + 1 > maxLag ? null : ac[i] + (ac[i + 1] - ac[i]) * (lag - i); };

    // Score a tempo by its beat, 2-beat and 4-beat periodicity; long lags give the fine resolution.
    let best = -Infinity; let bestBpm = 0; let raw = 0;
    for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += 0.25) {
      const lag = (60 * RATE) / bpm;
      let s = 0; let w = 0;
      for (const [m, g] of [[1, 1], [2, 0.8], [3, 0.5], [4, 0.8]]) {
        const v = at(lag * m);
        if (v !== null) { s += v * g; w += g; }
      }
      s /= w;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / 126) / 0.75) ** 2);
      if (s * prior > best) { best = s * prior; bestBpm = bpm; raw = s; }
    }
    this.confidence = Math.max(0, Math.min(1, raw / ac[0]));
    if (this.confidence < 0.2) return;

    this.candidates.push(bestBpm);
    if (this.candidates.length > 5) this.candidates.shift();
    const median = [...this.candidates].sort((a, b) => a - b)[this.candidates.length >> 1];
    this.bpm = this.bpm && Math.abs(median - this.bpm) < 2 ? this.bpm + (median - this.bpm) * 0.35 : median;

    // Phase: which offset of a beat comb collects most onset energy (recent beats count more)?
    const period = (60 * RATE) / this.bpm;
    let top = -Infinity; let offset = 0;
    for (let o = 0; o < period; o += 0.5) {
      let s = 0; let g = 1;
      for (let t = n - 2 - o; t >= 1; t -= period) {
        const i = Math.floor(t);
        s += (x[i] + (x[i + 1] - x[i]) * (t - i)) * g; g *= 0.9;
      }
      if (s > top) { top = s; offset = o; }
    }
    const last = this.frame - 1 - offset - 1; // smoothing delays by one hop
    let next = last + period;
    while (next <= this.frame) next += period;
    // Do not fire twice when the new estimate lands just after a beat that was already sent.
    if (this.nextBeat !== Infinity && next < this.nextBeat - period * 0.6) next += period;
    this.nextBeat = next;
  }
}
