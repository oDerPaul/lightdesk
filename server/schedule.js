const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Opening hours. Works on local wall-clock dates, so nights across midnight and
 * daylight-saving changes come out right. A night belongs to the weekday on
 * which it starts.
 *
 * `openUntil` keeps the floor open beyond (or outside) the plan, `closedUntil`
 * ends a night early. Both are plain timestamps and survive a restart.
 */
export class Schedule {
  constructor(config, { openUntil = 0, closedUntil = 0 } = {}) {
    this.config = config;
    this.openUntil = openUntil;
    this.closedUntil = closedUntil;
  }

  configure(config) { this.config = config; this.openUntil = 0; this.closedUntil = 0; }

  #windows(now) {
    const d = new Date(now);
    const [sh, sm] = this.config.start.split(':').map(Number);
    const [eh, em] = this.config.end.split(':').map(Number);
    const nextDay = eh * 60 + em <= sh * 60 + sm ? 1 : 0;
    const list = [];
    for (let k = -8; k <= 8; k++) {
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, sh, sm);
      if (!this.config.days.includes(start.getDay())) continue;
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + k + nextDay, eh, em);
      list.push({ start: start.getTime(), end: end.getTime() });
    }
    return list;
  }

  status(now) {
    const c = this.config;
    if (!c.enabled) return { phase: 'off', closed: null, end: null, nextStart: null, warning: false };
    const windows = this.#windows(now);
    const nextStart = windows.find((w) => w.start > now)?.start ?? null;
    const current = windows.find((w) => w.start <= now && now < w.end);
    const forcedShut = now < this.closedUntil;

    if (!forcedShut && (current || now < this.openUntil)) {
      let end = Math.max(current?.end ?? 0, this.openUntil);
      for (const w of windows) if (w.start <= end && w.end > end) end = w.end; // runs into the next night
      return { phase: 'open', closed: null, end, nextStart, warning: end - now <= c.warnMinutes * MINUTE };
    }

    const lastEnd = forcedShut ? now : Math.max(this.openUntil <= now ? this.openUntil : 0, ...windows.filter((w) => w.end <= now).map((w) => w.end));
    const before = !forcedShut && nextStart !== null && nextStart - now < now - lastEnd;
    let mode = before ? c.before : c.after;
    if (mode === 'cleaning' && c.cleaningHours > 0) {
      const distance = before ? nextStart - now : now - lastEnd;
      if (distance > c.cleaningHours * HOUR) mode = 'standby';
    }
    return { phase: before ? 'before' : 'after', closed: mode, end: null, nextStart, warning: false };
  }

  /** One click while the closing countdown runs. Outside of it this does nothing. */
  extend(now) {
    const s = this.status(now);
    if (!s.warning) return false;
    this.openUntil = s.end + this.config.extendMinutes * MINUTE;
    return true;
  }

  /** Edit mode: open now, for two hours or until the regular night takes over. */
  openNow(now) { this.closedUntil = 0; this.openUntil = Math.max(this.openUntil, now + 2 * HOUR); }

  /** Edit mode: end the current night now; the next one opens as planned. */
  closeNow(now) {
    const s = this.status(now);
    this.openUntil = 0;
    if (s.phase === 'open') this.closedUntil = this.#windows(now).find((w) => w.start <= now && now < w.end)?.end ?? 0;
  }
}
