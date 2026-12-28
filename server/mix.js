import { hash, rgb } from './effects.js';

/** White or nearly white, from [r, g, b] in 0..1. */
export const isWhite = ([r, g, b]) => Math.min(r, g, b) > 0.75;
const family = (hex) => { // rough hue, enough to tell "again blue"
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  if (max - min < 50) return 'white';
  const h = max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  return ['red', 'yellow', 'green', 'cyan', 'blue', 'magenta'][Math.round(h) % 6];
};

/** What a program looks like from the dance floor. */
export function traits(p) {
  const kind = p.heads.level === 0 ? 'wash' : p.wash.level === 0 ? 'heads' : 'both';
  const main = kind === 'heads' ? p.heads : p.wash;
  return { kind, pattern: kind === 'heads' ? p.heads.motion.type : `${p.wash.light.type}/${p.wash.light.direction}`,
    colors: main.colorSource === 'pool' ? 'pool' : [...new Set(main.colors.map(family))].sort().join(),
    whiteHeads: p.heads.level > 0 && p.heads.colorSource === 'fixed' && p.heads.colors.every((c) => isWhite(rgb(c))) };
}

/**
 * The next program of the auto mix: none of the recent ones, and as different as possible from the last
 * ones in kind (washers, beams, both), pattern and colours. `recent` lists ids, newest last.
 */
export function nextProgram(list, recent, step) {
  const memory = recent.slice(-Math.min(list.length - 1, Math.max(1, Math.floor(list.length * 0.6))));
  const fresh = list.filter((p) => !memory.includes(p.id));
  const last = recent.slice(-3).reverse().map((id) => list.find((p) => p.id === id)).filter(Boolean).map(traits);
  let best = null; let low = Infinity;
  for (const [i, p] of (fresh.length ? fresh : list).entries()) {
    const t = traits(p);
    let cost = hash(i, step, 3) * 1.5;
    last.forEach((l, age) => {
      const w = [1, 0.5, 0.25][age];
      cost += w * ((l.kind === t.kind ? 2 : 0) + (l.pattern === t.pattern ? 2 : 0) + (l.colors === t.colors ? 2 : 0) + (l.whiteHeads && t.whiteHeads ? 6 : 0));
    });
    if (cost < low) { low = cost; best = p; }
  }
  return best;
}
