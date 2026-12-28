import fs from 'node:fs';
import { Engine } from '../server/engine.js';
import { parseRuntime, parseSettings, parseShow } from '../server/schema.js';

export const preset = () => JSON.parse(fs.readFileSync(new URL('../presets/club-4rail.json', import.meta.url), 'utf8'));

/** Without limits for density and brightness, for tests of the patterns themselves. */
const OPEN = { density: 1, wash: 1, heads: 1 };

/** Engine on a virtual clock. `run(seconds, cb)` renders 40 frames per second. */
export function rig({ change = () => {}, settings = {}, runtime = {} } = {}) {
  const show = preset();
  change(show);
  let t = 1000;
  const engine = new Engine({ show: parseShow(show), settings: parseSettings({ look: OPEN, ...settings }), runtime: parseRuntime({ bpm: 120, ...runtime }), now: () => t });
  const run = (seconds, cb = () => {}) => {
    for (let i = 0; i < Math.round(seconds * 40); i++) { t += 25; engine.tick(t); cb(engine.universes, i); }
  };
  const dmx = (fixtureId, offset = 0) => {
    const f = engine.show.fixtures.find((x) => x.id === fixtureId);
    return engine.universes.get(f.universe)[f.address - 1 + offset];
  };
  return { engine, run, dmx, now: () => t };
}

/** Synthetic club track: decaying 55 Hz kicks, off-beat hats, optional kick-free part. */
export function track({ bpm, seconds, rate = 44100, quiet = [Infinity, Infinity], gain = 0.6 }) {
  const out = new Float32Array(seconds * rate);
  const period = 60 / bpm;
  let seed = 1;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const inBeat = t % period;
    const calm = t >= quiet[0] && t < quiet[1];
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 1073741823.5 - 1;
    let v = 0.06 * Math.sin(2 * Math.PI * 440 * t) + 0.01 * noise;
    if (!calm) {
      v += Math.exp(-inBeat * 14) * Math.sin(2 * Math.PI * (55 * inBeat + 4 * (1 - Math.exp(-inBeat * 40))));
      const hat = (t + period / 2) % period;
      v += 0.25 * Math.exp(-hat * 60) * noise;
    }
    out[i] = v * gain;
  }
  return out;
}

/**
 * Mastered club music: kick with falling pitch over a loud sustained bass, pads and hats, squashed by a
 * limiter. `level(t)` is the loudness of the player, `parts(t)` tells what plays: {kick, bass}. `drive` > 1 distorts.
 */
export function club({ bpm, seconds, rate = 44100, level = () => 0.5, parts = () => ({}), bass = 0.45, offbeat = false, drive = 1.6, clip = false }) {
  const out = new Float32Array(Math.round(seconds * rate)); const period = 60 / bpm; let seed = 7; let p = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate; const b = t % period; const now = { kick: 1, bass: 1, ...parts(t) };
    if (b < 1 / rate) p = 0;
    p += (48 + 130 * Math.exp(-b * 45)) / rate;
    seed = (seed * 16807) % 2147483647;
    const noise = seed / 1073741823.5 - 1;
    const roll = offbeat ? Math.max(0, Math.sin((2 * Math.PI * t) / period - Math.PI / 2)) : 1;
    const duck = now.kick ? 1 - 0.5 * Math.exp(-b * 9) : 1;
    let v = now.kick * Math.exp(-b * 9) * Math.min(1, b * 400) * Math.sin(2 * Math.PI * p);
    v += now.bass * bass * roll * duck * (Math.sin(2 * Math.PI * 52 * t) + 0.4 * Math.sin(2 * Math.PI * 104 * t));
    v += 0.12 * Math.sin(2 * Math.PI * 330 * t) + 0.1 * Math.sin(2 * Math.PI * 495 * t) + 0.02 * noise;
    v += 0.25 * Math.exp(-((t + period / 2) % period) * 50) * noise;
    v = Math.tanh(v * drive) * level(t);
    out[i] = clip ? Math.max(-1, Math.min(1, v)) : v;
  }
  return out;
}
