const STALE_MS = 2000; // levels arrive twelve times per second
const STEADY_MS = 2000; // a returning source must hold this long before it takes over again

/** From best to worst, by the setting "Taktgeber". Other stations count as DJ side. */
const RANKS = { slave: ['slave', 'station', 'local'], local: ['local', 'slave', 'station'] };

/**
 * All stations that analyse music, and the one the show follows. The preferred side wins;
 * if it falls silent (cable, crash), the next one takes over and hands back later.
 */
export class AudioSources {
  constructor() { this.list = new Map(); this.active = null; }

  claim(client, name, kind, now) {
    const s = this.list.get(client) ?? { client, since: now };
    this.list.set(client, Object.assign(s, { name, kind, seen: now }));
  }

  drop(client) { return this.list.delete(client); }

  /** Any sign of life. Returns whether this source is the one that counts. */
  heard(client, now) {
    const s = this.list.get(client);
    if (!s) return false;
    if (now - s.seen > STALE_MS) s.since = now;
    s.seen = now;
    return this.active === s;
  }

  /** Returns true if another source is in charge from now on. */
  select(preferred, now) {
    const rank = (s) => RANKS[preferred].indexOf(s.kind);
    const alive = (s) => now - s.seen <= STALE_MS;
    const before = this.active;
    const current = before && this.list.get(before.client) === before ? before : null;
    const best = [...this.list.values()].filter(alive).sort((a, b) => rank(a) - rank(b))[0] ?? null;
    if (!current) this.active = best;
    else if (best && (!alive(current) || (rank(best) < rank(current) && now - best.since >= STEADY_MS))) this.active = best;
    return this.active !== before;
  }
}
