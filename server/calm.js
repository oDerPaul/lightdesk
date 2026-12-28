/**
 * Breakdown detection. "Active" means: bass is present AND real kicks were heard
 * recently. The bass arrives normalised by the automatic gain, so the threshold follows
 * the music of the last seconds; kicks are recognised by their attack, never by loudness.
 * An overdriven input therefore cannot pass for a breakdown. When that stops for `holdSeconds` the show goes calm; it wakes up
 * again after `resumeBeats` real kicks.
 *
 * A dead audio line must not freeze the show for the rest of the night, so
 * long silence or a vanished source counts as signal loss: the show then runs
 * on with the last known BPM.
 */
export class CalmDetector {
  constructor(config, signalLossSeconds) {
    this.calm = false;
    this.lastLevel = -Infinity;
    this.lastKick = -Infinity;
    this.lastActive = -Infinity;
    this.lastSound = -Infinity;
    this.bass = 0;
    this.energy = 0;
    this.gain = null; // dB, as reported by the analysing station
    this.kicks = [];
    this.configure(config, signalLossSeconds);
  }

  configure(config, signalLossSeconds) {
    this.config = config;
    this.signalLossMs = signalLossSeconds * 1000;
  }

  /** @param {{bass:number, energy:number, silent:boolean}} level relative levels, 0..1 */
  onLevel(now, { bass, energy, silent, gain = null }) {
    if (now - this.lastLevel > 3000) { // source (re)appeared: give it a full window
      this.lastActive = now;
      this.lastSound = now;
    }
    this.lastLevel = now;
    this.bass = bass;
    this.energy = energy;
    this.gain = gain;
    if (!silent) this.lastSound = now;
    if (bass >= this.config.bassThreshold && now - this.lastKick < 1500) this.lastActive = now;
  }

  onKick(now) {
    this.lastKick = now;
    this.kicks.push(now);
  }

  drop() { this.lastLevel = -Infinity; this.lastSound = -Infinity; this.energy = 0; this.bass = 0; this.gain = null; }

  /** 'off' = no source, 'lost' = source connected but dead silent, 'ok' = music. */
  signal(now) {
    if (now - this.lastLevel > 3000) return 'off';
    return now - this.lastSound > this.signalLossMs ? 'lost' : 'ok';
  }

  update(now) {
    this.kicks = this.kicks.filter((t) => now - t < 4000);
    if (!this.config.enabled || this.signal(now) !== 'ok') this.calm = false;
    else if (!this.calm) {
      if (now - this.lastActive > this.config.holdSeconds * 1000) { this.calm = true; this.kicks = []; }
    } else if (this.kicks.length >= this.config.resumeBeats && this.bass >= this.config.bassThreshold) {
      this.calm = false;
      this.lastActive = now;
    }
    return this.calm;
  }
}
