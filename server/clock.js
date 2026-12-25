/** Musical clock. Free-runs at `bpm` and is gently pulled onto detected beats. */
export class BeatClock {
  constructor(bpm = 124) {
    this.bpm = bpm;
    this.pos = 0; // beats since start, monotonic
    this.speed = 1;
    this.fxBase = 0; // whole beats, keeps fxPos continuous when speed changes
    this.pull = 0;
  }

  /** Effect position: integer values always coincide with a beat (or its multiple). */
  get fxPos() { return this.fxBase + this.pos * this.speed; }

  advance(dt) {
    const step = this.pull * Math.min(1, dt / 0.1);
    this.pull -= step;
    const d = Math.max(0, (dt * this.bpm) / 60 + step);
    this.pos += d;
    return d;
  }

  setSpeed(speed) {
    const before = this.fxPos;
    this.speed = speed;
    this.fxBase = Math.round(before - this.pos * speed);
  }

  /** A beat was heard `latencyMs` ago. */
  onBeat(bpm, latencyMs = 0) {
    if (bpm) this.bpm = Math.abs(bpm - this.bpm) > 4 ? bpm : this.bpm + (bpm - this.bpm) * 0.4;
    this.align(latencyMs, 0.35);
  }

  align(latencyMs = 0, gain = 1) {
    const heard = this.pos - (latencyMs / 60000) * this.bpm;
    this.pull = (Math.round(heard) - heard) * gain;
  }
}
