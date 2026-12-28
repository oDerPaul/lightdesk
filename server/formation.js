import { hash, lane } from './effects.js';

/**
 * Which lamps of one kind take part in a pattern. Few lamps in a dark room look stronger than all of them,
 * so in normal operation only a formation plays: one rail, two spots, a diagonal ... It changes with every phrase.
 */
export const FORMATIONS = ['auto', 'all', 'pair', 'rail', 'rails', 'row', 'rows', 'diagonal', 'corners'];
const MOVING = ['chase', 'pingpong', 'wave'];

/** All possible formations as [kind, places]. `places` are those of layout(). */
function shapes(places) {
  const { rows, rails } = places[0]; const out = [];
  const add = (kind, test) => { const l = places.filter(test); if (l.length) out.push([kind, l]); };
  const last = rails - 1;
  for (let a = 0; a < rails; a++) add('rail', (p) => p.rail === a);
  for (let a = 0; a < rails; a++) for (let b = a + 1; b < rails; b++) add('rails', (p) => p.rail === a || p.rail === b);
  for (let a = 0; a < rows; a++) {
    add('row', (p) => p.row === a);
    for (let b = a + 1; b < rows; b++) add('rows', (p) => p.row === a || p.row === b);
    for (let b = 0; b < rails / 2 && b !== last - b; b++) add('pair', (p) => p.row === a && (p.rail === b || p.rail === last - b));
  }
  const m = Math.max(rows, rails);
  for (let a = 0; a < m; a++) {
    add('diagonal', (p) => (p.row + p.rail) % m === a);
    add('diagonal', (p) => (p.row - p.rail + m) % m === a);
  }
  add('corners', (p) => (p.row === 0 || p.row === rows - 1) && (p.rail === 0 || p.rail === last));
  return [...out, ...out.filter(([k]) => k === 'rail' || k === 'row' || k === 'corners').map(([, l]) => ['most', places.filter((p) => !l.includes(p))])]; // for high densities
}

/** A pattern must stay visible: a chase needs lamps on every step, a checkerboard on both beats. */
function carries(list, all, light) {
  if (light.type === 'alternate') return new Set(list.map((p) => (p.row + p.rail) % 2)).size === 2;
  if (!MOVING.includes(light.type)) return true;
  const steps = (l) => new Set(l.map((p) => lane(light.direction, p)[0])).size;
  return steps(list) === steps(all);
}

/**
 * Picks a formation of at most `max` lamps. `kind` comes from the program, 'auto' takes turns and avoids
 * `last`, the kind shown before. Returns {kind, ids: Set of place.i}.
 */
export function formation(places, max, { kind = 'auto', light, last = null, seed = 0 }) {
  const all = { kind: 'all', ids: new Set(places.map((p) => p.i)) };
  if (kind === 'all' || places.length <= max) return all;
  // Single flashes are sparse by themselves and need the whole room.
  if (kind === 'auto' && light.type === 'accent') return all;
  let list = shapes(places).filter(([k, l]) => l.length <= max && l.length > 0 && (kind !== 'auto' || max <= places.length / 2 || l.length >= max * 0.6));
  if (kind !== 'auto' && list.some(([k]) => k === kind)) list = list.filter(([k]) => k === kind);
  else {
    const good = list.filter(([, l]) => l.length > 1 && carries(l, places, light));
    if (good.length) list = good;
    const fresh = list.filter(([k]) => k !== last);
    if (fresh.length) list = fresh;
    const kinds = [...new Set(list.map(([k]) => k))]; // first the kind, or the many diagonals would always win
    const k = kinds[Math.floor(hash(seed, 31) * kinds.length)];
    list = list.filter((x) => x[0] === k);
  }
  if (!list.length) return { kind: 'some', ids: new Set([...places].sort((a, b) => hash(a.i, seed) - hash(b.i, seed)).slice(0, max).map((p) => p.i)) };
  const [k, l] = list[Math.floor(hash(seed, 32) * list.length)];
  return { kind: k, ids: new Set(l.map((p) => p.i)) };
}

/** Never more than `max` lamps lit: takes the light of the next brighter one away from all. Without jumps. */
export function limit(levels, max) {
  if (levels.size <= max) return levels;
  const over = [...levels.values()].sort((a, b) => b - a)[max];
  if (over <= 0) return levels;
  return new Map([...levels].map(([k, v]) => [k, over < 1 ? Math.max(0, (v - over) / (1 - over)) : 0]));
}
