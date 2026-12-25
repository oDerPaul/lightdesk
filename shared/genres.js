/**
 * Genre profiles shipped with LightDesk. A profile never touches the stored programs,
 * it only changes how they are played. `null` means: use the general setting.
 * `auto` describes the music the automatic mode looks for; a profile without it is the fallback.
 */
const base = { fade: null, speed: 1, size: 1, tempo: 1, phrase: null, flash: 1, peakStrobe: false, programs: [],
  accent: { on: 'none', type: 'strobe', level: 0.8, rate: 8 }, calm: {}, auto: null };

export const DEFAULT_GENRES = [
  { ...base, id: 'mix', name: 'MIX' },
  { ...base, id: 'house', name: 'HOUSE / TECHNO', fade: 6, speed: 0.6, size: 0.8, phrase: 32, peakStrobe: true,
    programs: ['house-groove', 'red-blue', 'deep-blue', 'cyber', 'w-welle-laengs', 'h-kreuz', 'x-welle', 'schwenk'],
    auto: { minBpm: 118, maxBpm: 136, minKicks: 0, maxKicks: 4, minBass: 0, maxBass: 1 } },
  { ...base, id: 'dnb-chill', name: 'DnB CHILL', fade: 8, speed: 0.4, size: 0.8, tempo: 0.5, phrase: 64, flash: 0.5,
    programs: ['dnb-liquid', 'deep-blue', 'schwenk', 'h-tunnel'],
    auto: { minBpm: 160, maxBpm: 185, minKicks: 0, maxKicks: 0.85, minBass: 0, maxBass: 0.6 } },
  { ...base, id: 'dnb-neuro', name: 'DnB NEURO', fade: 1, phrase: 32, programs: ['dnb-neuro', 'beat-punkte', 'x-techno', 'h-spots'],
    accent: { on: 'drop', type: 'strobe', level: 0.8, rate: 8 },
    calm: { holdSeconds: 2, motionSpeed: 0, washLevel: 0.12, beams: 2, breakSeconds: 12, breakBeams: 1, dropBeats: 4 },
    auto: { minBpm: 160, maxBpm: 185, minKicks: 0, maxKicks: 0.85, minBass: 0.6, maxBass: 1 } },
  { ...base, id: 'hardtekk', name: 'HARDTEKK', fade: 0.5, phrase: 16, programs: ['tekk-chaser', 'tekk-hammer', 'x-techno'],
    accent: { on: 'bass', type: 'strobe', level: 1, rate: 10 }, calm: { holdSeconds: 2.5, dropBeats: 8 },
    auto: { minBpm: 145, maxBpm: 200, minKicks: 0.85, maxKicks: 4, minBass: 0, maxBass: 1 } },
];
