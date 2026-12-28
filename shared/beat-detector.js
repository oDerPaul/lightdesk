/**
 * Real-time beat, BPM and energy analysis. Plain JavaScript without DOM or Node
 * APIs: the same code runs in the browser's AudioWorklet and in the audio helper.
 *
 * Signal → low band → onset envelope (100 Hz) →
 *   1. autocorrelation gives the tempo,
 *   2. a comb over the envelope gives the phase, from which beats are *predicted*
 *      (so they arrive in time instead of after the fact).
 * Signal → four bands from 90 to 230 Hz → rise in dB (spectral flux) →
 *   3. kicks, against a threshold that follows the music. They prove that a beat really plays.
 * Signal → gain (automatic or by hand) → limiter →
 *   4. levels for bass and energy. The gain never touches the detection above.
 */
const RATE = 100; // envelope samples per second
const HISTORY = 800; // 8 s
const MIN_BPM = 72;
const MAX_BPM = 184;

export const GAIN_MAX = 24; // dB, reach of the manual gain in both directions
const NOMINAL_DB = -18; // peak level of the bass that needs no gain
const AUTO_MAX = 36; // very quiet inputs
export const TARGET = 0.7; // where the automatic gain puts the beats of the music
const LEVEL_FLOOR = -75; // dB, below this nothing is playing
const KICK_BANDS = [90, 125, 170, 230]; // Hz, above the bass line: there the falling pitch of a kick stands out
const FLUX_HOPS = 9; // a kick rises within 90 ms

const db = (power) => 10 * Math.log10(power + 1e-10);

class Biquad { // RBJ
  constructor(type, freq, q, rate) {
    const w = (2 * Math.PI * freq) / rate; const alpha = Math.sin(w) / (2 * q); const c = Math.cos(w);
    const a0 = 1 + alpha; const low = type === 'low';
    this.b0 = (low ? (1 - c) / 2 : alpha) / a0; this.b1 = (low ? 1 - c : 0) / a0; this.b2 = (low ? (1 - c) / 2 : -alpha) / a0;
    this.a1 = (-2 * c) / a0; this.a2 = (1 - alpha) / a0;
    this.z1 = 0; this.z2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** Smoothed power. Without it a 50 Hz bass beats against the 100 Hz envelope and looks like a rhythm. */
class Power {
  constructor(rate) { this.k = 1 - Math.exp((-2 * Math.PI * 22) / rate); this.a = 0; this.v = 0; }
  run(x) { this.a += (x * x - this.a) * this.k; this.v += (this.a - this.v) * this.k; }
}

/** Slowly followed peak level in dB: the reference of the automatic gain. */
class Reference {
  constructor() { this.db = NOMINAL_DB; this.known = false; }
  /** Once per second with the loudest value of that second. */
  follow(peak, kicks) {
    if (peak < LEVEL_FLOOR) return;
    const d = peak - this.db;
    if (d > 0) this.db += d * 0.6; // too loud: down within two seconds
    // Quieter music raises the gain only while kicks prove that it is music and not a breakdown.
    else if (kicks) this.db += this.known ? d * 0.25 : d;
    this.known ||= kicks;
  }
}

/** Transparent up to 80 %, above that it bends and never quite reaches 100 %. */
const limit = (v) => (v <= 0.8 ? v : 1 - 0.2 * Math.exp((0.8 - v) / 0.2));

export class BeatDetector {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.low = new Biquad('low', 140, Math.SQRT1_2, sampleRate);
    this.lowPower = new Power(sampleRate); this.allPower = new Power(sampleRate);
    this.bands = KICK_BANDS.map((hz) => ({ filter: new Biquad('band', hz, 3, sampleRate), power: new Power(sampleRate), past: new Float32Array(FLUX_HOPS).fill(-100) }));
    this.hop = sampleRate / RATE;
    this.hopEnd = this.hop;
    this.samples = 0;
    this.frame = 0;
    this.env = new Float32Array(HISTORY);
    this.prevLow = 0; this.prevAll = 0; this.peakLow = 0; this.peakAll = 0; this.smoothLow = 0; this.smoothAll = 0;
    // kicks
    this.fluxMean = 0; this.fluxDev = 1; this.hitFlux = 0; this.kickPeak = -100; this.armed = true; this.lastKick = -1000;
    // gain and levels
    this.auto = true; this.manualDb = 0;
    this.refLow = new Reference(); this.refAll = new Reference(); this.loudLow = -100; this.loudAll = -100;
    this.bass = 0; this.energy = 0; this.topBass = 0; this.topEnergy = 0; this.clipped = 0; this.clip = 0;
    this.bpm = 0; this.confidence = 0; this.candidates = [];
    this.nextBeat = Infinity;
  }

  /** Automatic gain, or a fixed one in dB. */
  setGain({ auto, db: manual }) {
    this.auto = auto !== false;
    if (Number.isFinite(manual)) this.manualDb = Math.min(GAIN_MAX, Math.max(-GAIN_MAX, manual));
  }

  /** The gain in use, in dB. */
  get gain() { return this.auto ? Math.min(AUTO_MAX, NOMINAL_DB - this.refLow.db) : this.manualDb; }

  /** Feeds mono samples and returns events: {type:'beat',bpm} | {type:'kick'} | {type:'level',...} */
  process(input) {
    const events = [];
    for (let i = 0; i < input.length; i++) {
      const x = Number.isFinite(input[i]) ? input[i] : 0;
      this.lowPower.run(this.low.run(x)); this.allPower.run(x);
      for (const b of this.bands) b.power.run(b.filter.run(x));
      if (x >= 0.99 || x <= -0.99) this.clipped++;
      if (++this.samples >= this.hopEnd) {
        this.#hop(events);
        this.hopEnd += this.hop; // keeps 44.1 kHz etc. exact on average
        if (this.samples > 1e9) { this.hopEnd -= this.samples; this.samples = 0; }
      }
    }
    return events;
  }

  #hop(events) {
    const low = Math.sqrt(this.lowPower.v); const all = Math.sqrt(this.allPower.v);
    // Onset envelope for the tempo, relative to the loudest recent level.
    const half = 0.5 ** (1 / (RATE * 45));
    this.peakLow = Math.max(low, this.peakLow * half, 1e-4);
    this.peakAll = Math.max(all, this.peakAll * half, 1e-3);
    const kick = this.#kick(); // also measures `onset`, which still sees the kicks where a limiter has flattened the level
    this.env[this.frame % HISTORY] = Math.max(0, low - this.prevLow) / this.peakLow + (Math.max(0, all - this.prevAll) / this.peakAll) * 0.3 + this.onset / 10;
    this.prevLow = low; this.prevAll = all;
    this.smoothLow += (low - this.smoothLow) * 0.025; // ~400 ms
    this.smoothAll += (all - this.smoothAll) * 0.025;

    if (kick) { this.lastKick = this.frame; events.push({ type: 'kick' }); }

    if (this.frame % 50 === 49 && this.frame >= 250) this.#analyse();
    if (this.frame >= this.nextBeat) {
      this.nextBeat += (60 * RATE) / this.bpm;
      // During breakdowns confidence collapses: stay quiet and let the master free-run.
      if (this.confidence > 0.25 && this.frame - this.lastKick < 2.5 * RATE) events.push({ type: 'beat', bpm: this.bpm });
    }
    this.#levels(events);
    this.frame++;
  }

  /**
   * A kick is a fast rise in all bass bands at once: each one is compared with its own minimum of the last 90 ms.
   * A standing sub bass or an off-beat bass line lifts only one or two of them. The threshold follows mean and
   * spread of the rise between the kicks. All of this is in dB and thus independent of how loud the music is.
   */
  #kick() {
    let flux = 0; let power = 0; let rise = 0;
    for (const b of this.bands) {
      const v = Math.max(-90, db(b.power.v));
      flux += Math.min(24, Math.max(0, v - Math.min(...b.past)));
      power += b.power.v;
      rise += Math.min(6, Math.max(0, v - b.past[(this.frame + FLUX_HOPS - 1) % FLUX_HOPS]));
      b.past[this.frame % FLUX_HOPS] = v;
    }
    flux /= this.bands.length;
    const level = db(power);
    this.kickPeak = Math.max(level, this.kickPeak - 1 / RATE);
    this.onset = level > this.kickPeak - 24 && level > LEVEL_FLOOR ? rise / this.bands.length : 0;
    const threshold = Math.max(3, this.fluxMean + 3.3 * this.fluxDev);
    this.hitFlux *= Math.exp(-1 / (8 * RATE));
    if (flux < threshold * 0.5) this.armed = true;
    const hit = this.armed && flux > threshold && level > LEVEL_FLOOR && level > this.kickPeak - 24 && flux > this.hitFlux * 0.5 && this.frame - this.lastKick > 0.22 * RATE;
    if (hit) { this.armed = false; this.hitFlux += (flux - this.hitFlux) * (flux > this.hitFlux ? 0.5 : 0.15); }
    else if (this.armed && flux < threshold) { // statistics only between the kicks
      this.fluxMean += (flux - this.fluxMean) / (1.5 * RATE);
      this.fluxDev = Math.max(0.3, this.fluxDev + (Math.abs(flux - this.fluxMean) - this.fluxDev) / (1.5 * RATE));
    }
    return hit;
  }

  #levels(events) {
    const low = db(this.lowPower.v); const all = db(this.allPower.v);
    this.loudLow = Math.max(this.loudLow, low); this.loudAll = Math.max(this.loudAll, all);
    if (this.frame % RATE === RATE - 1) {
      const kicks = this.frame - this.lastKick < 1.5 * RATE;
      this.refLow.follow(this.loudLow, kicks); this.refAll.follow(this.loudAll, kicks);
      this.loudLow = -100; this.loudAll = -100;
      this.clip = this.clipped / this.sampleRate; this.clipped = 0;
    }
    // Both bars share the gain. The usual difference between bass and full sound is evened out, or one bar would always lead.
    const gain = this.gain; const tilt = this.refLow.db - this.refAll.db;
    const bar = (v) => limit(TARGET * 10 ** ((1.5 * (v + gain - NOMINAL_DB)) / 20)); // 1.5: a bit more contrast than the bare level
    const kick = 0.75 + 0.25 * Math.exp((this.lastKick - this.frame) / 15); // a squashed mix has no level changes left, the kicks still show
    this.bass = Math.max(bar(low) * kick, this.bass * 0.9); this.energy = Math.max(bar(all + tilt), this.energy * 0.9);
    this.topBass = Math.max(this.topBass, this.bass); this.topEnergy = Math.max(this.topEnergy, this.energy);
    if (this.frame % 8 !== 0) return;
    // `body`: how much bass stands between the kicks, for the genre. Independent of the gain.
    events.push({ type: 'level', bass: this.topBass, energy: this.topEnergy, body: Math.min(1, (this.smoothLow / 10 ** (this.refLow.db / 20)) * 1.5),
      gain, clip: this.clip, silent: this.smoothAll < 1e-3, rms: this.smoothAll, bpm: this.bpm, confidence: this.confidence });
    this.topBass = 0; this.topEnergy = 0;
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
