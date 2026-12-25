/** Which multiple of the measured tempo fits the wanted range? Trackers often report half or double time. */
export function foldTempo(bpm, auto) {
  if (!auto) return 1;
  for (const f of [1, 2, 0.5]) if (bpm * f >= auto.minBpm && bpm * f <= auto.maxBpm) return f;
  return 1;
}

const WINDOW_MS = 16_000;
const CONFIRM_MS = 10_000; // a guess must hold this long …
const STAY_MS = 45_000; // … and a profile is kept at least this long

/**
 * Guesses the profile from tempo, kick density (four-to-the-floor or broken beat)
 * and the amount of bass. Decides slowly on purpose: a wrong switch is worse than a late one.
 */
export class GenreGuesser {
  constructor() { this.reset(); }

  reset() { this.kicks = []; this.bass = 0; this.since = null; this.candidate = null; this.candidateSince = 0; this.changedAt = -Infinity; }

  onKick(now) { this.kicks.push(now); }
  onBass(v) { this.bass += (v - this.bass) * 0.01; } // about 8 s at 12 levels per second

  /** Measured values, also shown in the editor so that the limits can be tuned. */
  measure(now, bpm) {
    this.kicks = this.kicks.filter((t) => now - t < WINDOW_MS);
    return { bpm, kicks: this.kicks.length / (WINDOW_MS / 60_000) / bpm, bass: this.bass };
  }

  match(genres, m) {
    const hit = genres.find((g) => {
      if (!g.auto) return false;
      const f = foldTempo(m.bpm, g.auto); const bpm = m.bpm * f; const kicks = m.kicks / f; const a = g.auto;
      return bpm >= a.minBpm && bpm <= a.maxBpm && kicks >= a.minKicks && kicks <= a.maxKicks && m.bass >= a.minBass && m.bass <= a.maxBass;
    });
    return (hit ?? genres.find((g) => !g.auto) ?? genres[0]).id;
  }

  /** Returns the id to switch to, or null. `playing`: a beat is running and its tempo was measured. */
  update(now, { genres, bpm, playing, current }) {
    if (!playing) { this.since = null; this.candidate = null; return null; } // breakdowns say nothing about the style
    this.since ??= now;
    if (now - this.since < WINDOW_MS) return null;
    const id = this.match(genres, this.measure(now, bpm));
    if (id !== this.candidate) { this.candidate = id; this.candidateSince = now; }
    if (id === current || now - this.candidateSince < CONFIRM_MS || now - this.changedAt < STAY_MS) return null;
    this.changedAt = now;
    return id;
  }
}
