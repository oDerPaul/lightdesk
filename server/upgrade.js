import { DEFAULT_GENRES } from '../shared/genres.js';

/**
 * Brings shows from older versions up to date once. Only shipped programs and genres are touched, and only
 * values that nobody has changed: whatever was tuned by hand stays as it is.
 */
export const SHOW_VERSION = 3;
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

/** Version 3: dark room, few lamps. The formation is part of these looks. */
const lamps = (formation, layer) => ({ ...layer, formation });
export const DARK_PROGRAMS = [
  program('dunkel-spots', 'Zwei Akzente', 'dunkler Boden, zwei langsame Spots', 'combo', 32, paint(0.4, light('wave', 16, { min: 0.4 }), ['#ff0a14', '#0a28ff']), lamps('pair', { ...paint(0.8, light('static'), ['#ff9000', '#00e5ff']), ...move('sweep', 64, 0.6) })),
  program('w-bahn', 'Eine Bahn', 'nur eine Bahn Washer, Rot oder Blau', 'wash', 16, lamps('rail', paint(1, light('pulse', 1, { min: 0.3 }), RED_BLUE))),
  program('h-paar', 'Zwei Spots', 'nur links und rechts', 'heads', 16, null, lamps('pair', { ...paint(1, light('static'), 'pool'), ...move('fan', 32, 0.8) })),
  program('h-diagonal', 'Diagonale Blau / Cyan', 'schräger Beam-Fächer', 'heads', 16, null, lamps('diagonal', { ...paint(1, light('pulse', 1, { min: 0.4 }), ['#0030ff', '#00e5ff']), ...move('fan', 16, 0.9) })),
];

/** Retro party: bright and colourful, but never more than three colours at a time, washers and beams together. */
const party = (id, name, hint, wash, heads, formation = 'auto') => ({ ...program(id, name, hint, 'combo', 16, { ...wash, formation }, { ...heads, formation }), auto: false }); // for the disco genre
export const DISCO_PROGRAMS = [
  party('disco-fever', 'Disco Fever', 'Rot, Gelb, Blau im Wechsel', paint(1, light('alternate', 1, { min: 0.35 }), ['#ff0a14', '#ffc800', '#0a28ff'], 'checker'), { ...paint(1, light('pulse', 1, { min: 0.4 }), ['#ffe000', '#ff0010', '#0030ff'], 'rails'), ...move('fan', 8, 0.9) }, 'all'),
  party('disco-boden', 'Disco-Boden', 'wie der Leuchtboden von früher', paint(1, light('sparkle', 1, { min: 0.3 }), ['#ff10b0', '#00d8ff', '#ffc800'], 'checker'), { ...paint(0.9, light('chase', 1, { direction: 'left-right', tail: 1.5, min: 0.25 }), ['#ff00c8', '#00e5ff', '#ffe000'], 'rows'), ...move('circle', 16, 0.8, 1) }, 'all'),
  party('disco-pink', 'Pink / Türkis', 'Diagonale im Takt', paint(1, light('chase', 1, { direction: 'diagonal', tail: 3, min: 0.25 }), CYAN_MAGENTA, 'rails'), { ...paint(1, light('alternate', 1, { min: 0.2 }), ['#ff00c8', '#00e5ff'], 'rows'), ...move('eight', 16, 0.8) }),
  party('disco-sonne', 'Orange / Magenta', 'warme Wellen', paint(1, light('wave', 4, { min: 0.3 }), ['#ff7a00', '#ff10b0'], 'rows'), { ...paint(1, light('pulse', 2, { min: 0.45 }), ['#ff7a00', '#ff00c8'], 'rails'), ...move('sweep', 16, 0.9, 1) }),
  party('disco-neon', 'Neon', 'Grün, Magenta, Blau', paint(1, light('pingpong', 1, { direction: 'left-right', tail: 2, min: 0.25 }), ['#00ff50', '#ff10b0', '#0a28ff'], 'rails'), { ...paint(1, light('pulse', 1, { min: 0.35 }), ['#00ff30', '#ff00c8', '#0030ff'], 'rows'), ...move('cross-fan', 8, 0.9) }, 'all'),
];

export const HEADLIGHT = { id: 'headlight', name: 'Headlight', type: 'headlight', mode: 'toggle', timeout: 20, fadeIn: 400, fadeOut: 1500, level: 1, color: '#ffffff', restLevel: 0.35, pan: 0, tilt: 0 };

/** Heads that were always white (or always one colour) now change with the phrase. */
const HEAD_COLORS = { 'floor-chase': ['#ffffff', ['#00d8ff', '#ff10b0']], faecher: ['#ffffff', ['#ffa000', '#ff10b0']], funkeln: ['#ffffff', ['#00d8ff', '#ffb000', '#ff10b0']], 'beat-punkte': ['#ffffff', ['#ff0a14', '#ffffff']],
  'house-groove': ['#ffffff', ['#00d8ff', '#ff10b0']], 'dnb-neuro': ['#ffffff', ['#00d8ff', '#ffffff']], 'tekk-hammer': ['#ffffff', ['#ffffff', '#ff0000']], 'ping-pong': ['#00e5ff', ['#00e5ff', '#ff00c8']], gegenlauf: ['#00e5ff', ['#00e5ff', '#00ff30']] };

export const HOUSE_PROGRAMS = ['house-groove', 'house-lauf', 'w-schachbrett', 'techno-puls', 'red-blue', 'h-faecher-rb', 'cyber', 'w-rueckwelle', 'amber-blau', 'h-kreuz', 'w-matrix', 'faecher', 'w-mitte', 'gegenlauf', 'h-welle-cm'];

const POOL_HEADS = [['heads.colorSource', 'fixed', 'pool']]; // washers and beams share the pool
const PATCHES_3 = {
  programs: {
    'floor-chase': POOL_HEADS, gegenlauf: POOL_HEADS, funkeln: POOL_HEADS,
    'beat-punkte': [['wash.colors', ['#ff1430', '#ffffff'], ['#ff1430', '#0a28ff']], ['heads.colors', ['#ff0a14', '#ffffff'], ['#ff9000', '#ff0a14']]],
    'dnb-neuro': [['wash.colors', ['#00d8ff', '#ffffff'], ['#00d8ff', '#8020ff']], ['heads.colors', ['#00d8ff', '#ffffff'], ['#00d8ff', '#ff10b0']]],
    'tekk-chaser': [['wash.colors', ['#ff0008', '#ffffff'], ['#ff0008', '#ff6000']], ['hint', 'Rot / Weiß / Schwarz', 'Rot / Orange / Schwarz']],
    'tekk-hammer': [['heads.colors', ['#ffffff', '#ff0000'], ['#ff0000', '#ffffff']]],
  },
  genres: { house: [['programs', HOUSE_PROGRAMS, [...HOUSE_PROGRAMS, 'dunkel-spots', 'w-bahn', 'h-paar', 'h-diagonal']]],
    'dnb-neuro': [['programs', ['dnb-neuro', 'beat-punkte', 'x-techno', 'h-spots'], ['dnb-neuro', 'beat-punkte', 'h-spots', 'cyber', 'techno-puls', 'w-bahn', 'h-paar']]],
    hardtekk: [['programs', ['tekk-chaser', 'tekk-hammer', 'x-techno'], ['tekk-chaser', 'tekk-hammer', 'techno-puls', 'feuer', 'beat-punkte', 'w-bahn', 'h-diagonal']]] },
};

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

function patch(show, patches) {
  for (const [section, list] of Object.entries(patches)) {
    for (const [id, changes] of Object.entries(list)) {
      const item = show[section]?.find((x) => x.id === id);
      for (const [path, from, to] of item ? changes : []) {
        const keys = path.split('.'); const last = keys.pop();
        const at = keys.reduce((o, k) => o?.[k], item);
        if (at && same(at[last], from)) at[last] = structuredClone(to);
      }
    }
  }
}

function addPrograms(programs, list) {
  for (const p of list) if (!programs.some((x) => x.id === p.id) && programs.filter((x) => x.category === p.category).length < LIMIT) programs.push(structuredClone(p));
}

export function upgradeShow(v) {
  const from = v.version ?? 1;
  if (from >= SHOW_VERSION) return v;
  const show = structuredClone(v);
  show.version = SHOW_VERSION;
  const { programs, genres, specials } = show;
  if (!Array.isArray(programs) || !programs.some((p) => p?.id === 'house-groove')) return show; // not based on a shipped show
  if (from < 2) {
    addPrograms(programs, NEW_PROGRAMS);
    for (const [id, [old, colors]] of Object.entries(HEAD_COLORS)) {
      const h = programs.find((p) => p.id === id)?.heads;
      if (h && h.colorSource !== 'pool' && same(h.colors, [old])) Object.assign(h, { colors, colorMode: 'cycle' });
    }
    patch(show, PATCHES);
    if (Array.isArray(specials) && Array.isArray(genres) && !specials.some((s) => s.type === 'headlight') && specials.length < 12) specials.splice(2, 0, { ...HEADLIGHT });
  }
  addPrograms(programs, DARK_PROGRAMS);
  addPrograms(programs, DISCO_PROGRAMS);
  if (Array.isArray(genres) && genres.length < 8 && !genres.some((g) => g.id === 'disco')) genres.push(structuredClone(DEFAULT_GENRES.find((g) => g.id === 'disco')));
  patch(show, PATCHES_3);
  return show;
}
