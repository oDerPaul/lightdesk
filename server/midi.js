import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FADERS = ['master', 'washMaster', 'headMaster', 'stageMaster', 'speed'];
export const BUTTONS = ['program', 'overlay', 'pool', 'genre', 'special', 'mood', 'cuePrev', 'cueNext', 'tap', 'autoMix', 'pauseWash', 'pauseHeads', 'peak', 'genreAuto', 'stageMode'];
const WITH_TARGET = ['program', 'overlay', 'pool', 'genre', 'special', 'mood'];

export function parseMidiMap(v = {}) {
  const seen = new Set();
  const map = [];
  for (const m of Array.isArray(v.map) ? v.map.slice(0, 500) : []) {
    if (!/^(note|cc):\d{1,2}:\d{1,3}$/.test(m?.key) || seen.has(m.key)) continue;
    if (!FADERS.includes(m.action) && !BUTTONS.includes(m.action)) continue;
    if (WITH_TARGET.includes(m.action) && typeof m.target !== 'string') continue;
    seen.add(m.key);
    map.push({ key: m.key, action: m.action, ...(WITH_TARGET.includes(m.action) && { target: m.target }) });
  }
  return { version: 1, pickup: v.pickup !== false, map };
}

/** Translates raw bytes; returns null for clock, active sensing and everything else we do not use. */
export function decodeMidi([status, number, value]) {
  const kind = status & 0xf0; const channel = status & 0x0f;
  if (kind === 0x90 || kind === 0x80) return { key: `note:${channel}:${number}`, note: true, down: kind === 0x90 && value > 0, value: value / 127 };
  if (kind === 0xb0) return { key: `cc:${channel}:${number}`, note: false, down: value >= 64, value: value / 127 };
  return null;
}

/** Maps a MIDI board onto the same messages a touch station would send. */
export class Midi {
  /** @param perform sends a DJ message, @param state returns the current show state */
  constructor({ config, perform, state, onChange }) {
    Object.assign(this, { config, perform, state, onChange });
    this.available = false; this.ports = [];
    this.pressed = new Map(); // key -> held special id
    this.down = new Set(); this.previous = new Map(); this.taps = [];
    this.learning = null;
  }

  start() {
    this.child = fork(fileURLToPath(new URL('./midi-worker.js', import.meta.url)), {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, // only matters inside the desktop app
    });
    this.child.on('message', (m) => {
      if (m.bytes) this.receive(m.bytes);
      if (m.ready !== undefined) { this.available = m.ready; this.onChange(); }
      if (m.ports) { this.ports = m.ports; this.releaseAll(); this.onChange(); }
    });
    this.child.on('error', () => {});
    this.child.on('exit', () => {
      this.releaseAll(); this.ports = [];
      if (this.stopped || !this.available) return;
      this.available = false; this.onChange();
      this.restart = setTimeout(() => this.start(), 5000);
    });
    this.keep ??= setInterval(() => { if (this.pressed.size) this.perform({ t: 'hold' }); }, 500);
  }

  stop() { this.stopped = true; clearInterval(this.keep); clearTimeout(this.restart); this.child?.kill(); }

  releaseAll() {
    for (const id of this.pressed.values()) this.perform({ t: 'special', id, on: false });
    this.pressed.clear(); this.down.clear(); this.previous.clear();
  }

  receive(bytes) {
    const e = decodeMidi(bytes);
    if (!e) return;
    if (this.learning) { this.#learn(e); return; }
    const m = this.config.map.find((x) => x.key === e.key);
    if (!m) return;
    if (FADERS.includes(m.action)) this.#fader(m, e); else this.#button(m, e);
  }

  #learn(e) {
    const { action, target, done } = this.learning;
    const fader = FADERS.includes(action);
    if (fader ? e.note : !e.down) return; // faders need a controller, buttons a press
    this.learning = null;
    this.down.add(e.key); // the learning press itself must not trigger
    const rest = this.config.map.filter((x) => x.key !== e.key && !(x.action === action && x.target === target));
    this.config = parseMidiMap({ ...this.config, map: [...rest, { key: e.key, action, target }] });
    done();
  }

  #fader(m, e) {
    if (m.action === 'speed') { this.perform({ t: 'speed', v: e.value < 1 / 3 ? 0.5 : e.value < 2 / 3 ? 1 : 2 }); return; }
    const current = this.state()[m.action];
    const last = this.previous.get(m.key);
    this.previous.set(m.key, e.value);
    if (this.config.pickup) {
      // Soft takeover: the fader takes hold only once it reaches the current level, so nothing jumps.
      const following = last !== undefined && Math.abs(last - current) < 0.03;
      const crossed = last !== undefined && (last - current) * (e.value - current) <= 0;
      if (!following && !crossed && Math.abs(e.value - current) > 0.03) return;
    }
    this.perform({ t: m.action, v: e.value });
  }

  #button(m, e) {
    if (!e.down) {
      this.down.delete(e.key);
      if (this.pressed.has(e.key)) { this.perform({ t: 'special', id: this.pressed.get(e.key), on: false }); this.pressed.delete(e.key); }
      return;
    }
    if (this.down.has(e.key)) return;
    this.down.add(e.key);
    const s = this.state();
    switch (m.action) {
      case 'program': this.perform({ t: 'program', id: m.target }); break;
      case 'overlay': this.perform({ t: 'overlay', id: s.overlay?.id === m.target ? null : m.target }); break;
      case 'special': {
        const hold = s.holdSpecials.includes(m.target);
        if (hold) this.pressed.set(e.key, m.target);
        this.perform({ t: 'special', id: m.target, on: hold || !s.specials.some((x) => x.id === m.target) });
        break;
      }
      case 'pool': this.perform({ t: 'pool', id: m.target, on: !s.pool.includes(m.target) }); break;
      case 'genre': this.perform({ t: 'genre', id: m.target }); break;
      case 'genreAuto': this.perform({ t: 'genreAuto', on: !s.genreAuto }); break;
      case 'peak': this.perform({ t: 'peak', on: !s.peak }); break;
      case 'pauseWash': this.perform({ t: 'pause', layer: 'wash', on: !s.paused.wash }); break;
      case 'pauseHeads': this.perform({ t: 'pause', layer: 'heads', on: !s.paused.heads }); break;
      case 'mood': this.perform({ t: 'mood', id: s.mood === m.target ? null : m.target }); break;
      case 'cuePrev': this.perform({ t: 'cue', dir: -1 }); break;
      case 'cueNext': this.perform({ t: 'cue', dir: 1 }); break;
      case 'autoMix': this.perform({ t: 'autoMix', on: !s.autoMix }); break;
      case 'stageMode': this.perform({ t: 'stageMode', v: s.stageMode === 'follow' ? 'manual' : 'follow' }); break;
      case 'tap': {
        const now = performance.now();
        if (now - (this.taps.at(-1) ?? 0) > 2000) this.taps = [];
        this.taps = [...this.taps, now].slice(-8);
        const n = this.taps.length - 1;
        this.perform({ t: 'tempo', align: true, bpm: n >= 2 ? (60000 * n) / (this.taps[n] - this.taps[0]) : null });
        break;
      }
    }
  }
}
