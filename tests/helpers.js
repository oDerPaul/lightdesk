import fs from 'node:fs';
import { Engine } from '../server/engine.js';
import { parseRuntime, parseSettings, parseShow } from '../server/schema.js';

export const preset = () => JSON.parse(fs.readFileSync(new URL('../presets/club-4rail.json', import.meta.url), 'utf8'));

/** Engine on a virtual clock. `run(seconds, cb)` renders 40 frames per second. */
export function rig({ change = () => {}, settings = {}, runtime = {} } = {}) {
  const show = preset();
  change(show);
  let t = 1000;
  const engine = new Engine({ show: parseShow(show), settings: parseSettings(settings), runtime: parseRuntime({ bpm: 120, ...runtime }), now: () => t });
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
