import os from 'node:os';

/** CPU load of the whole machine between two calls, plus memory. */
export class Monitor {
  constructor() { this.last = this.#times(); }

  #times() {
    let idle = 0; let total = 0;
    for (const c of os.cpus()) { idle += c.times.idle; for (const t of Object.values(c.times)) total += t; }
    return { idle, total };
  }

  read() {
    const now = this.#times();
    const total = now.total - this.last.total;
    const cpu = total > 0 ? 1 - (now.idle - this.last.idle) / total : 0;
    this.last = now;
    return { cpu: Math.round(Math.min(1, Math.max(0, cpu)) * 100), memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem() };
  }
}
