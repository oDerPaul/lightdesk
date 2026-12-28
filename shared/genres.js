/**
 * Genre profiles shipped with LightDesk. A profile never touches the stored programs,
 * it only changes how they are played. `null` means: use the general setting.
 * `groove` lets slow patterns breathe on the beat (0 = not at all).
 * `auto` describes the music the automatic mode looks for; a profile without it is the fallback.
 */
const base = { fade: null, speed: 1, size: 1, tempo: 1, phrase: null, flash: 1, groove: 0, peakStrobe: false, programs: [],
  accent: { on: 'none', type: 'strobe', level: 0.8, rate: 8 }, calm: {}, look: {}, auto: null };

export const DEFAULT_GENRES = [
  { ...base, id: 'mix', name: 'MIX', groove: 0.45 },
  { ...base, id: 'house', name: 'HOUSE / TECHNO', fade: 3, speed: 0.9, size: 0.9, phrase: 16, groove: 0.5, peakStrobe: true,
    programs: ['house-groove', 'house-lauf', 'w-schachbrett', 'techno-puls', 'red-blue', 'h-faecher-rb', 'cyber', 'w-rueckwelle', 'amber-blau', 'h-kreuz', 'w-matrix', 'faecher', 'w-mitte', 'gegenlauf', 'h-welle-cm', 'dunkel-spots', 'w-bahn', 'h-paar', 'h-diagonal'],
    auto: { minBpm: 118, maxBpm: 136, minKicks: 0, maxKicks: 4, minBass: 0, maxBass: 1 } },
  { ...base, id: 'dnb-chill', name: 'DnB CHILL', fade: 8, speed: 0.4, size: 0.8, tempo: 0.5, phrase: 64, flash: 0.5, groove: 0.15,
    programs: ['dnb-liquid', 'deep-blue', 'schwenk', 'h-tunnel'],
    auto: { minBpm: 160, maxBpm: 185, minKicks: 0, maxKicks: 0.85, minBass: 0, maxBass: 0.6 } },
  { ...base, id: 'dnb-neuro', name: 'DnB NEURO', fade: 1, phrase: 32, programs: ['dnb-neuro', 'beat-punkte', 'h-spots', 'cyber', 'techno-puls', 'w-bahn', 'h-paar'],
    accent: { on: 'drop', type: 'strobe', level: 0.8, rate: 8 },
    calm: { holdSeconds: 2, motionSpeed: 0.1, washLevel: 0.12, beams: 2, breakSeconds: 12, breakBeams: 2, dropBeats: 4 },
    auto: { minBpm: 160, maxBpm: 185, minKicks: 0, maxKicks: 0.85, minBass: 0.6, maxBass: 1 } },
  { ...base, id: 'hardtekk', name: 'HARDTEKK', fade: 0.5, phrase: 16, programs: ['tekk-chaser', 'tekk-hammer', 'techno-puls', 'feuer', 'beat-punkte', 'w-bahn', 'h-diagonal'],
    accent: { on: 'bass', type: 'strobe', level: 1, rate: 10 }, calm: { holdSeconds: 2.5, dropBeats: 8 },
    auto: { minBpm: 145, maxBpm: 200, minKicks: 0.85, maxKicks: 4, minBass: 0, maxBass: 1 } },
  { ...base, id: 'disco', name: 'DISCO', fade: 1.5, phrase: 16, groove: 0.35, programs: ['disco-fever', 'h-paar', 'disco-boden', 'w-bahn', 'disco-pink', 'h-spots', 'disco-neon', 'disco-sonne'],
    look: { wash: 0.85, heads: 0.85 }, // may be bright; looks with the whole room take turns with single effects
    auto: { minBpm: 100, maxBpm: 117, minKicks: 0.85, maxKicks: 4, minBass: 0, maxBass: 1 } },
];
