/** Pure effect maths. All positions are in beats; nothing here knows about DMX. */

const TAU = Math.PI * 2;
export const lerp = (a, b, t) => a + (b - a) * t;
const mod = (a, n) => ((a % n) + n) % n;
export const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((c) => c / 255); };

/** Deterministic pseudo random 0..1, so every run and test looks the same. */
export function hash(a, b, c = 0) {
  let h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function lanes(values) { // clusters nearly equal coordinates into rows / rails
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const starts = [];
  let prev = -Infinity;
  for (const v of sorted) { if (v - prev > 0.03) starts.push(v); prev = v; }
  return { count: starts.length || 1, of: (v) => Math.max(0, starts.findLastIndex((s) => v >= s)) };
}

/** Colour of a lamp as [r, g, b, white, amber, uv] for exactly the emitters it has. */
export function emitters(has, [r, g, b], x) {
  if (!x || (x.white == null && x.amber == null && x.uv == null)) {
    const w = has.white ? Math.min(r, g, b) : 0;
    return [r - w, g - w, b - w, w, 0, 0];
  }
  const white = x.white ?? 0; const amber = x.amber ?? 0; const uv = x.uv ?? 0;
  const add = [0, 0, 0]; // emulate missing emitters so scenes also work on plain RGB lamps
  if (!has.white) add.forEach((_, i) => { add[i] += white; });
  if (!has.amber) { add[0] += amber; add[1] += amber * 0.5; }
  if (!has.uv) { add[0] += uv * 0.25; add[2] += uv; }
  return [r + add[0], g + add[1], b + add[2], has.white ? white : 0, has.amber ? amber : 0, has.uv ? uv : 0].map((v) => Math.min(1, v));
}

/** Derives rows (front→back) and rails (left→right) from the 2D positions, for any rig. */
export function layout(fixtures) {
  const rows = lanes(fixtures.map((f) => f.y));
  const rails = lanes(fixtures.map((f) => f.x));
  const ys = fixtures.map((f) => f.y);
  const top = Math.min(...ys); const depth = Math.max(...ys) - top || 1; // position within its own zone
  return new Map(fixtures.map((f, i) => [f.id, {
    i, n: fixtures.length, x: f.x, y: (f.y - top) / depth, row: rows.of(f.y), rows: rows.count, rail: rails.of(f.x), rails: rails.count,
  }]));
}

export function lane(direction, p) {
  const c = (p.rails - 1) / 2;
  const half = Math.ceil(p.rails / 2);
  const out = Math.floor(Math.abs(p.rail - c));
  switch (direction) {
    case 'back-front': return [p.rows - 1 - p.row, p.rows];
    case 'left-right': return [p.rail, p.rails];
    case 'right-left': return [p.rails - 1 - p.rail, p.rails];
    case 'center-out': return [out, half];
    case 'out-center': return [half - 1 - out, half];
    case 'diagonal': return [p.row + p.rail, p.rows + p.rails - 1];
    case 'diagonal-back': return [p.rows - 1 - p.row + p.rail, p.rows + p.rails - 1];
    case 'rings': return [Math.floor(Math.max(Math.abs(p.row - (p.rows - 1) / 2), Math.abs(p.rail - c))), Math.ceil(Math.max(p.rows, p.rails) / 2)];
    default: return [p.row, p.rows];
  }
}

/** Random lamp for one step. Even and odd steps draw from different lamps, so none is hit twice in a row. */
function pick(step, n) {
  if (n < 2) return 0;
  const odd = mod(step, 2);
  return odd + 2 * Math.floor(hash(step, 5) * Math.ceil((n - odd) / 2));
}

const decay = (age, tail) => (age < 1 ? 1 : tail > 0 ? Math.max(0, 1 - (age - 1) / tail) : 0);

/** Same pattern the other way round, for the change between two phrases. */
const REVERSE = { 'front-back': 'back-front', 'left-right': 'right-left', 'center-out': 'out-center', diagonal: 'diagonal-back' };
for (const [a, b] of Object.entries(REVERSE)) REVERSE[b] = a;

export function lightLevel(l, p, pos, reverse = false) {
  const t = pos / l.beats;
  const [k, n] = lane((reverse && REVERSE[l.direction]) || l.direction, p);
  let v = 1;
  switch (l.type) {
    case 'chase': v = n === 1 ? 1 : decay(mod(t - k, n), l.tail); break;
    case 'pingpong': {
      const len = Math.max(1, 2 * n - 2);
      v = n === 1 ? 1 : Math.max(decay(mod(t - k, len), l.tail), decay(mod(t - (len - k), len), l.tail));
      break;
    }
    case 'wave': v = (0.5 + 0.5 * Math.cos(TAU * (t - k / n))) ** 1.4; break;
    case 'pulse': v = (1 - mod(t, 1)) ** 1.5; break;
    case 'alternate': v = (p.row + p.rail + Math.floor(t)) % 2 === 0 ? 1 : 0; break;
    case 'sparkle': {
      const s = Math.floor(t);
      const at = (step) => (hash(p.i, step) < 0.35 ? 1 : 0);
      v = Math.max(at(s), at(s - 1) * Math.max(0, 1 - mod(t, 1) / Math.max(0.05, l.tail)));
      break;
    }
  }
  if (l.type === 'accent') { // one lamp at a time flashes on the beat and dies away
    v = 0;
    for (let back = 0; back <= Math.ceil(l.tail); back++) if (pick(Math.floor(t) - back, p.n) === p.i) v = Math.max(v, Math.max(0, 1 - (mod(t, 1) + back) / Math.max(0.25, l.tail)));
  }
  return l.min + (1 - l.min) * v;
}

/** Patterns that carry the beat by themselves. All others get it from the genre's `groove`. */
export const onBeat = (l) => l.type !== 'static' && l.type !== 'wave' && l.beats <= 1;

/** The breath of the whole room on every beat: up at once, softly down. `depth` 0..1. */
export const groove = (depth, pos) => 1 - depth * (1 - (1 - mod(pos, 1)) ** 1.3);

/** Quiet passages: every beam wanders on a slow path of its own. `t` in rounds, result like headPosition. */
export const roam = (p, t) => [0.7 * Math.sin(TAU * (t + hash(p.i, 21))), 0.55 * Math.sin(TAU * (t * 0.7 + hash(p.i, 22)))];

/** Slow independent breathing used while the music is calm. `t` in seconds. */
export function calmLevel(p, t) {
  const phase = hash(p.i, 7) * TAU;
  const a = 0.5 + 0.5 * Math.sin((t * TAU) / (11 + 5 * hash(p.i, 8)) + phase);
  return 0.12 + 0.88 * a * a;
}

export function colorAt(colors, mode, beats, p, pos) {
  const n = colors.length;
  const step = Math.floor(pos / beats);
  if (n === 1 || mode === 'static') return colors[0];
  if (mode === 'rows') return colors[mod(p.row + step, n)];
  if (mode === 'split') return colors[mod(Math.floor(Math.abs(p.rail - (p.rails - 1) / 2)) + step, n)]; // inner rails against outer rails
  if (mode === 'rails') return colors[mod(p.rail + step, n)];
  if (mode === 'checker') return colors[mod(p.row + p.rail + step, n)];
  if (mode === 'cycle') return colors[mod(step, n)];
  const g = mod(p.y * n + pos / beats, n); // gradient flowing along the room
  const i = Math.floor(g);
  const a = colors[i]; const b = colors[(i + 1) % n];
  return a.map((c, j) => lerp(c, b[j], g - i));
}

/**
 * Returns [pan, tilt] in room space, each -1..1. The engine maps that range
 * onto the allowed window of the individual head, so no effect can leave it.
 * `mirror` flips the right half of the room for symmetric looks.
 */
export function headPosition(m, p, pos) {
  const side = p.x > 0.5 ? 1 : -1;
  const t = pos / m.beats;
  const a = TAU * (t - p.y * m.spread);
  let u = 0; let v = 0;
  switch (m.type) {
    case 'sweep': u = Math.sin(a); v = 0.35 * Math.sin(a / 2); break;
    // Opens to the outside and closes to the middle; outer rails travel further.
    case 'fan': u = (0.35 + 0.65 * Math.min(1, Math.abs(p.x - 0.5) * 2)) * Math.sin(TAU * t); v = 0.3 * Math.cos(TAU * t); break;
    case 'wave': v = Math.sin(a); break;
    // Neighbouring rows open against each other, so their beams cross above the floor.
    case 'cross-fan': u = (0.35 + 0.65 * Math.min(1, Math.abs(p.x - 0.5) * 2)) * Math.sin(TAU * t) * (p.row % 2 ? -1 : 1); v = 0.25 * Math.cos(TAU * t); break;
    // Both sides lean inwards and form an arch that breathes from front to back.
    case 'tunnel': u = -0.55 - 0.3 * Math.sin(a); v = 0.5 * Math.cos(a); break;
    case 'circle': u = Math.sin(a); v = Math.cos(a); break;
    case 'eight': u = Math.sin(a); v = Math.sin(2 * a) * 0.6; break;
    case 'beat-positions': {
      const step = Math.floor(t);
      // Heads left and right of the centre share a seed so the picture stays symmetric.
      const seed = p.row * 16 + (m.mirror ? Math.min(p.rail, p.rails - 1 - p.rail) : p.rail);
      u = hash(seed, step, 1) * 2 - 1; v = hash(seed, step, 2) * 2 - 1;
      break;
    }
  }
  const flip = m.mirror || ['fan', 'cross-fan', 'tunnel'].includes(m.type) ? side : 1;
  const c = (x) => Math.max(-1, Math.min(1, x));
  return [c((u * m.size + m.pan) * flip), c(v * m.size + m.tilt)];
}
