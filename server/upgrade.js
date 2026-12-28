/**
 * Brings shows from older versions up to date once. Only shipped programs and genres are touched, and only
 * values that nobody has changed: whatever was tuned by hand stays as it is.
 */
export const SHOW_VERSION = 2;
const LIMIT = 16; // programs per tab

const light = (type, beats = 1, more = {}) => ({ type, direction: 'front-back', beats, tail: 1, min: 0, ...more });
const off = { level: 0, light: light('static'), colorSource: 'fixed', colors: ['#ffffff'], colorMode: 'static', colorBeats: 8 };
const noHeads = { ...off, motion: { type: 'hold', beats: 16, size: 0, spread: 0.5, mirror: true, pan: 0, tilt: 0 }, gobo: '', goboSpin: 0, goboRotation: 0 };
const paint = (level, l, colors, colorMode = 'cycle', colorBeats = 32) => ({ level, light: l, colorSource: colors === 'pool' ? 'pool' : 'fixed', colors: colors === 'pool' ? ['#ffffff'] : colors, colorMode, colorBeats });
const move = (type, beats, size = 0.7, spread = 0.5) => ({ gobo: '', goboSpin: 0, goboRotation: 0, motion: { type, beats, size, spread, mirror: true, pan: 0, tilt: 0 } });
const program = (id, name, hint, category, phrase, wash, heads) => ({ id, name, hint, category, auto: true, phrase, fade: null, wash: wash ?? off, heads: heads ?? noHeads });

const RED_BLUE = ['#ff0a14', '#0a28ff']; const CYAN_MAGENTA = ['#00d8ff', '#ff10b0']; const AMBER_BLUE = ['#ffa000', '#0a28ff']; const GREEN_VIOLET = ['#00ff40', '#8020ff'];

export const NEW_PROGRAMS = [
  program('house-lauf', 'House Lauflicht', 'Reihen im Takt, weicher Nachlauf', 'looks', 16, paint(1, light('chase', 1, { tail: 2.5, min: 0.12 }), AMBER_BLUE), { ...paint(0.9, light('pulse', 1, { min: 0.35 }), ['#ff10b0', '#00d8ff']), ...move('fan', 16) }),
  program('techno-puls', 'Techno Puls', 'Fläche und Beams wechseln sich ab', 'looks', 16, paint(1, light('pulse', 1, { min: 0.12 }), ['#00d8ff', '#6a20ff', '#ff10b0'], 'split'), { ...paint(0.9, light('alternate', 1, { min: 0.15 }), ['#0030ff', '#ff0010']), ...move('cross-fan', 16, 0.8) }),
  program('amber-blau', 'Amber / Blau', 'warm gegen kalt', 'looks', 16, paint(1, light('alternate', 2, { min: 0.25 }), AMBER_BLUE, 'rows'), { ...paint(0.9, light('wave', 4, { min: 0.3 }), ['#0030ff', '#ff9000']), ...move('sweep', 16, 0.7, 1) }),
  program('gruen-violett', 'Grün / Violett', 'Diagonale im Beat', 'looks', 16, paint(1, light('chase', 1, { direction: 'diagonal', tail: 3, min: 0.1 }), GREEN_VIOLET), { ...paint(0.9, light('chase', 2, { direction: 'left-right', tail: 1.5, min: 0.2 }), ['#8020ff', '#00ff40']), ...move('eight', 32) }),
  program('w-kontrast', 'Schachbrett Rot / Blau', 'zwei Farben tauschen im Beat', 'wash', 0, paint(1, light('pulse', 2, { min: 0.4 }), RED_BLUE, 'checker', 2)),
  program('w-rueckwelle', 'Cyan / Magenta', 'rollt hinten → vorne', 'wash', 16, paint(1, light('wave', 4, { direction: 'back-front', min: 0.06 }), CYAN_MAGENTA, 'rows')),
  program('w-puls', 'Flächen-Puls', 'alle Washer auf den Beat', 'wash', 16, paint(1, light('pulse', 1, { min: 0.15 }), 'pool', 'rails')),
  program('w-mitte', 'Mitte ↔ Rand', 'öffnet sich im Takt', 'wash', 16, paint(1, light('pingpong', 1, { direction: 'center-out', tail: 1.5, min: 0.08 }), AMBER_BLUE)),
  program('h-faecher-rb', 'Fächer Rot / Blau', 'Bahnen in zwei Farben', 'heads', 16, null, { ...paint(1, light('pulse', 2, { min: 0.45 }), ['#ff0010', '#0030ff'], 'rails'), ...move('fan', 16, 0.9) }),
  program('h-welle-cm', 'Beam-Welle', 'Beams rollen durch den Raum', 'heads', 16, null, { ...paint(1, light('wave', 4, { min: 0.1 }), ['#00e5ff', '#ff00c8'], 'rows'), ...move('wave', 16, 0.8, 1) }),
  program('h-kreise-ab', 'Kreise Amber / Blau', 'versetzte Kreise', 'heads', 32, null, { ...paint(1, light('chase', 2, { direction: 'left-right', tail: 1.5, min: 0.25 }), ['#ff9000', '#0030ff'], 'rows'), ...move('circle', 16, 0.7, 1) }),
  program('h-schach', 'Beam-Schachbrett', 'Reihen und Bahnen im Wechsel', 'heads', 16, null, { ...paint(1, light('alternate', 1), ['#00ff30', '#ff00c8', '#00e5ff']), ...move('cross-fan', 32, 0.8) }),
];

export const HEADLIGHT = { id: 'headlight', name: 'Headlight', type: 'headlight', mode: 'toggle', timeout: 20, fadeIn: 400, fadeOut: 1500, level: 1, color: '#ffffff', restLevel: 0.35, pan: 0, tilt: 0 };

/** Heads that were always white (or always one colour) now change with the phrase. */
const HEAD_COLORS = { 'floor-chase': ['#ffffff', ['#00d8ff', '#ff10b0']], faecher: ['#ffffff', ['#ffa000', '#ff10b0']], funkeln: ['#ffffff', ['#00d8ff', '#ffb000', '#ff10b0']], 'beat-punkte': ['#ffffff', ['#ff0a14', '#ffffff']],
  'house-groove': ['#ffffff', ['#00d8ff', '#ff10b0']], 'dnb-neuro': ['#ffffff', ['#00d8ff', '#ffffff']], 'tekk-hammer': ['#ffffff', ['#ffffff', '#ff0000']], 'ping-pong': ['#00e5ff', ['#00e5ff', '#ff00c8']], gegenlauf: ['#00e5ff', ['#00e5ff', '#00ff30']] };

export const HOUSE_PROGRAMS = ['house-groove', 'house-lauf', 'w-schachbrett', 'techno-puls', 'red-blue', 'h-faecher-rb', 'cyber', 'w-rueckwelle', 'amber-blau', 'h-kreuz', 'w-matrix', 'faecher', 'w-mitte', 'gegenlauf', 'h-welle-cm'];

const PATCHES = { // section → id → [path, old value, new value]
  programs: {
    'house-groove': [['wash.light.beats', 2, 1], ['wash.light.min', 0.35, 0.2]],
    schwenk: [['auto', true, false]], 'beams-red': [['auto', true, false]], // for the warm-up and the intro
  },
  genres: {
    mix: [['groove', undefined, 0.45]],
    house: [['groove', undefined, 0.5], ['fade', 6, 3], ['speed', 0.6, 0.9], ['size', 0.8, 0.9], ['phrase', 32, 16],
      ['programs', ['house-groove', 'red-blue', 'deep-blue', 'cyber', 'w-welle-laengs', 'h-kreuz', 'x-welle', 'schwenk'], HOUSE_PROGRAMS]],
    'dnb-chill': [['groove', undefined, 0.15]],
    'dnb-neuro': [['calm.motionSpeed', 0, 0.1], ['calm.breakBeams', 1, 2]],
  },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function upgradeShow(v) {
  if ((v.version ?? 1) >= SHOW_VERSION) return v;
  const show = structuredClone(v);
  show.version = SHOW_VERSION;
  const { programs, genres, specials } = show;
  if (!Array.isArray(programs) || !programs.some((p) => p?.id === 'house-groove')) return show; // not based on a shipped show
  for (const p of NEW_PROGRAMS) if (!programs.some((x) => x.id === p.id) && programs.filter((x) => x.category === p.category).length < LIMIT) programs.push(structuredClone(p));
  for (const [id, [old, colors]] of Object.entries(HEAD_COLORS)) {
    const h = programs.find((p) => p.id === id)?.heads;
    if (h && h.colorSource !== 'pool' && same(h.colors, [old])) Object.assign(h, { colors, colorMode: 'cycle' });
  }
  for (const [section, list] of Object.entries(PATCHES)) {
    for (const [id, changes] of Object.entries(list)) {
      const item = show[section]?.find((x) => x.id === id);
      for (const [path, from, to] of item ? changes : []) {
        const keys = path.split('.'); const last = keys.pop();
        const at = keys.reduce((o, k) => o?.[k], item);
        if (at && same(at[last], from)) at[last] = to;
      }
    }
  }
  if (Array.isArray(specials) && Array.isArray(genres) && !specials.some((s) => s.type === 'headlight') && specials.length < 12) specials.splice(2, 0, { ...HEADLIGHT });
  return show;
}
