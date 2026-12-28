import net from 'node:net';
import { CATEGORIES, PER_CATEGORY, POOL, POOL_DEFAULT } from '../shared/colors.js';
import { parseNode } from './node.js';
import { DEFAULT_GENRES } from '../shared/genres.js';
import { GAIN_MAX } from '../shared/beat-detector.js';
import { SHOW_VERSION, upgradeShow } from './upgrade.js';
import { FORMATIONS } from './formation.js';
import { isPort } from './usbdmx.js';
import { RANGE_TYPES } from '../shared/ranges.js';
import { defaultAuth, parseAuth } from './auth.js';

/**
 * Validation for everything that enters the system (UI, import, files on disk).
 * Each function returns a fresh normalised object or throws an Error with a
 * message meant for the operator. The engine can therefore trust its data.
 */

export const CHANNEL_TYPES = ['dimmer', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'pan', 'panFine',
  'tilt', 'tiltFine', 'speed', 'strobe', 'colorWheel', 'gobo', 'goboRotation', 'prism', 'focus', 'zoom',
  'fog', 'fan', 'control'];
export const FIXTURE_TYPES = ['washer', 'par', 'bar', 'moving-head', 'fogger', 'other'];
export const LIGHT_TYPES = ['static', 'chase', 'pingpong', 'wave', 'pulse', 'alternate', 'sparkle', 'accent'];
export const DIRECTIONS = ['front-back', 'back-front', 'left-right', 'right-left', 'center-out', 'out-center', 'diagonal', 'diagonal-back', 'rings'];
export const COLOR_MODES = ['static', 'split', 'rows', 'rails', 'cycle', 'gradient', 'checker'];
export const MOTION_TYPES = ['hold', 'sweep', 'fan', 'wave', 'circle', 'eight', 'beat-positions', 'cross-fan', 'tunnel'];
export const SPECIAL_TYPES = ['headlight', 'focus', 'strobe', 'blinder', 'blackout', 'floor-blackout', 'fog'];
export const SPEEDS = [0.5, 1, 2];
/** The DJ screen never scrolls, so the number of tiles is bounded. */
export const MAX = { programs: CATEGORIES.length * PER_CATEGORY, overlays: 12, specials: 12, fixtures: 512, scenes: 100, moods: 6, genres: 8 };
export const ZONES = ['floor', 'stage'];

const fail = (where, msg) => { throw new Error(`${where}: ${msg}`); };
const obj = (v, w) => (v && typeof v === 'object' && !Array.isArray(v) ? v : fail(w, 'Objekt erwartet'));
const arr = (v, w, max = 1000) => {
  if (v === undefined) return [];
  if (!Array.isArray(v)) fail(w, 'Liste erwartet');
  if (v.length > max) fail(w, `höchstens ${max} Einträge`);
  return v;
};
const num = (v, def, min, max) => {
  const n = v === undefined || v === null || v === '' ? def : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const int = (v, def, min, max) => Math.round(num(v, def, min, max));
const bool = (v, def = false) => (typeof v === 'boolean' ? v : def);
const text = (v, def, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : def);
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const hex = (v, def = '#ffffff') => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : def);
const id = (v, w) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : fail(w, 'ungültige oder fehlende ID'));
const strict = (v, w, min, max) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isInteger(n) && n >= min && n <= max ? n : fail(w, `ganze Zahl von ${min} bis ${max} erwartet`);
};
const unique = (list, w) => {
  const seen = new Set();
  for (const x of list) { if (seen.has(x.id)) fail(w, `ID "${x.id}" ist doppelt`); seen.add(x.id); }
  return list;
};
const colors = (v, w, def) => { const c = arr(v, w, 8).map((x) => hex(x)); return c.length ? c : def; };

/** Profiles from before the ranges had `slots`: a name and one exact value. */
const fromSlots = (c, w) => arr(c.slots, w, 64).map((s, i) => ({ min: obj(s, w).value ?? 0, max: s.value ?? 0, label: text(s.name, `Slot ${i + 1}`), color: s.color,
  type: c.type === 'colorWheel' ? 'color' : /^(offen|open)$/i.test(s.name) ? 'off' : 'gobo' }));
const ranges = (c, w) => (c.ranges === undefined ? fromSlots(c, w) : arr(c.ranges, w, 64)).map((r, i) => {
  const at = `${w}, Bereich "${obj(r, w).label ?? i + 1}"`;
  const type = oneOf(r.type, RANGE_TYPES, 'other');
  const min = strict(r.min, `${at} von`, 0, 255); const max = strict(r.max, `${at} bis`, 0, 255);
  if (min > max) fail(at, '„von“ liegt über „bis“');
  return { min, max, label: text(r.label, `Bereich ${i + 1}`), type, ...(type === 'color' && { color: hex(r.color) }), ...(r.reverse === true && { reverse: true }) };
});

export function parseProfile(v) {
  const w = `Profil "${obj(v, 'Profil').name ?? '?'}"`;
  const channels = arr(v.channels, w, 512).map((c, i) => {
    if (!CHANNEL_TYPES.includes(obj(c, w).type)) fail(w, `Kanal ${i + 1}: unbekannter Typ "${c.type}"`);
    const list = ranges(c, `${w}, Kanal ${i + 1}`);
    return {
      type: c.type,
      ...(text(c.label, '') && { label: text(c.label, '') }),
      default: int(c.default, 0, 0, 255),
      ...(list.length && { ranges: list }),
    };
  });
  if (!channels.length) fail(w, 'mindestens ein Kanal nötig');
  for (const t of ['pan', 'tilt', 'panFine', 'tiltFine']) {
    if (channels.filter((c) => c.type === t).length > 1) fail(w, `Kanaltyp "${t}" darf nur einmal vorkommen`);
  }
  return { id: id(v.id, w), name: text(v.name, 'Profil'), manufacturer: text(v.manufacturer, ''),
    type: oneOf(v.type, FIXTURE_TYPES, 'other'), channels };
}

export function parseLimits(v, w = 'Limits') {
  obj(v, w);
  const l = {};
  for (const k of ['minPan', 'maxPan', 'minTilt', 'maxTilt']) l[k] = strict(v[k], `${w} ${k}`, 0, 255);
  if (l.minPan > l.maxPan) fail(w, 'Pan-Minimum liegt über dem Maximum');
  if (l.minTilt > l.maxTilt) fail(w, 'Tilt-Minimum liegt über dem Maximum');
  return l;
}

/** Crossfade in seconds; `null` = use the global default. */
const fade = (v) => (v === undefined || v === null || v === '' ? null : num(v, 4, 0.5, 15));

const light = (v = {}) => ({
  type: oneOf(v.type, LIGHT_TYPES, 'static'),
  direction: oneOf(v.direction, DIRECTIONS, 'front-back'),
  beats: num(v.beats, 1, 0.25, 64),
  tail: num(v.tail, 1, 0, 8),
  min: num(v.min, 0, 0, 1),
});

const motion = (v = {}) => ({
  type: oneOf(v.type, MOTION_TYPES, 'hold'),
  beats: num(v.beats, 16, 1, 128),
  size: num(v.size, 0.7, 0, 1),
  spread: num(v.spread, 0.5, 0, 2),
  mirror: bool(v.mirror, true),
  pan: num(v.pan, 0, -1, 1),
  tilt: num(v.tilt, 0, -1, 1),
});

const layer = (v = {}, w, groups) => ({
  level: num(v.level, 1, 0, 1),
  groups: arr(v.groups, w).filter((g) => groups.has(g)),
  light: light(v.light),
  formation: oneOf(v.formation, FORMATIONS, 'auto'),
  colorSource: oneOf(v.colorSource, ['fixed', 'pool'], 'fixed'),
  colors: colors(v.colors, w, ['#ffffff']),
  colorMode: oneOf(v.colorMode, COLOR_MODES, 'static'),
  colorBeats: num(v.colorBeats, 4, 1, 128),
});

function parseProgram(v, groups) {
  const w = `Programm "${obj(v, 'Programm').name ?? '?'}"`;
  return {
    id: id(v.id, w), name: text(v.name, 'Programm', 24), hint: text(v.hint, '', 40), category: oneOf(v.category, CATEGORIES.map(([k]) => k), 'combo'), auto: bool(v.auto, true), phrase: int(v.phrase, 0, 0, 256), fade: fade(v.fade),
    wash: layer(v.wash, w, groups),
    heads: { ...layer(v.heads, w, groups), motion: motion(v.heads?.motion), gobo: text(v.heads?.gobo, ''),
      goboSpin: num(v.heads?.goboSpin, 0, -1, 1), goboRotation: int(v.heads?.goboRotation, 0, 0, 255) }, // spin: left < 0 < right; rotation: plain DMX for profiles without ranges
  };
}

const parseOverlay = (v) => {
  const w = `Overlay "${obj(v, 'Overlay').name ?? '?'}"`;
  return {
    id: id(v.id, w), name: text(v.name, 'Farbe', 24), colors: colors(v.colors, w, ['#ffffff']),
    mode: oneOf(v.mode, COLOR_MODES, 'static'), beats: num(v.beats, 4, 1, 128),
    includeHeads: bool(v.includeHeads), full: bool(v.full), timeout: int(v.timeout, 0, 0, 3600),
  };
};

/** Fixed look of one lamp, shared by Standlicht, cleaning light and scenes. White/amber/UV `null` = derive from the colour. */
const extra = (v) => (v === undefined || v === null ? null : num(v, 0, 0, 1));
const look = (t, w, level, color) => ({
  fixtureId: id(obj(t, w).fixtureId, w), ...position(t, w), level: num(t.level, level, 0, 1), color: hex(t.color, color),
  white: extra(t.white), amber: extra(t.amber), uv: extra(t.uv), gobo: text(t.gobo, ''),
});

/** Calm basic look of the floor ("Bühnenprogramm", "Ambientelicht"): one look for washers, one for heads, plus exceptions. */
function parseMood(v, fixtures) {
  const w = `Grundlicht "${obj(v, 'Grundlicht').name ?? '?'}"`;
  const part = (t, level) => { const { fixtureId, ...rest } = look({ ...t, fixtureId: 'x' }, w, level, '#ffb060'); return rest; };
  const seen = new Set();
  return {
    id: id(v.id, w), name: text(v.name, 'Grundlicht', 24), fade: fade(v.fade), wash: part(v.wash, 0.2), heads: part(v.heads, 0),
    items: arr(v.items, w, MAX.fixtures).filter((t) => fixtures.has(t?.fixtureId) && !seen.has(t.fixtureId) && seen.add(t.fixtureId)).map((t) => look(t, w, 0.2, '#ffb060')),
  };
}

/** How a style of music plays the programs. `null` = general setting. */
function parseGenre(v, programs) {
  const w = `Genre "${obj(v, 'Genre').name ?? '?'}"`;
  const maybe = (x, lo, hi) => (x === undefined || x === null || x === '' ? null : num(x, null, lo, hi));
  const c = v.calm ?? {}; const a = v.auto; const ac = v.accent ?? {};
  const calm = { holdSeconds: maybe(c.holdSeconds, 1, 30), motionSpeed: maybe(c.motionSpeed, 0, 1), washLevel: maybe(c.washLevel, 0, 1), beams: maybe(c.beams, 0, 12),
    breakSeconds: maybe(c.breakSeconds, 5, 600), breakBeams: maybe(c.breakBeams, 0, 12), dropBeats: maybe(c.dropBeats, 0, 32) };
  const lo = v.look ?? {};
  const look = { density: maybe(lo.density, 0.1, 1), wash: maybe(lo.wash, 0.05, 1), heads: maybe(lo.heads, 0.05, 1) };
  const auto = a && { minBpm: num(a.minBpm, 60, 40, 240), maxBpm: num(a.maxBpm, 200, 40, 240), minKicks: num(a.minKicks, 0, 0, 4), maxKicks: num(a.maxKicks, 4, 0, 4), minBass: num(a.minBass, 0, 0, 1), maxBass: num(a.maxBass, 1, 0, 1) };
  if (auto && (auto.minBpm > auto.maxBpm || auto.minKicks > auto.maxKicks || auto.minBass > auto.maxBass)) fail(w, 'Minimum liegt über dem Maximum');
  return {
    id: id(v.id, w), name: text(v.name, 'Genre', 16), fade: fade(v.fade), speed: num(v.speed, 1, 0.1, 2), size: num(v.size, 1, 0.1, 1.5), tempo: oneOf(v.tempo, SPEEDS, 1),
    phrase: maybe(v.phrase, 8, 256), flash: num(v.flash, 1, 0, 1), groove: num(v.groove, 0, 0, 1), peakStrobe: bool(v.peakStrobe),
    programs: arr(v.programs, w, MAX.programs).filter((p) => programs.has(p)),
    accent: { on: oneOf(ac.on, ['none', 'drop', 'bass'], 'none'), type: oneOf(ac.type, ['strobe', 'blinder'], 'strobe'), level: num(ac.level, 0.8, 0, 1), rate: num(ac.rate, 8, 1, 12) },
    calm: Object.fromEntries(Object.entries(calm).filter(([, x]) => x !== null)), look: Object.fromEntries(Object.entries(look).filter(([, x]) => x !== null)), auto: auto || null,
  };
}

function parseScene(v, fixtures) {
  const w = `Szene "${obj(v, 'Szene').name ?? '?'}"`;
  const seen = new Set();
  return {
    id: id(v.id, w), name: text(v.name, 'Szene', 40), fade: num(v.fade, 1.5, 0, 20),
    floor: oneOf(v.floor, ['program', 'dark'], 'program'),
    items: arr(v.items, w, MAX.fixtures).filter((t) => fixtures.has(t?.fixtureId) && !seen.has(t.fixtureId) && seen.add(t.fixtureId)).map((t) => look(t, w, 1)),
  };
}

const position = (v, w) => ({ pan: num(obj(v, w).pan, 128, 0, 255), tilt: num(v.tilt, 128, 0, 255) });

function parseSpecial(v, fixtures) {
  const w = `Special "${obj(v, 'Special').name ?? '?'}"`;
  const type = oneOf(v.type, SPECIAL_TYPES, null) ?? fail(w, `unbekannter Typ "${v.type}"`);
  let timeout = int(v.timeout, 20, 0, 3600);
  // Fog must never run open-ended, whatever the config says.
  if (type === 'fog') timeout = timeout === 0 ? 10 : Math.min(timeout, 30);
  return {
    id: id(v.id, w), name: text(v.name, 'Special', 24), type,
    mode: oneOf(v.mode, ['hold', 'toggle'], 'toggle'), timeout,
    // Strobe and blinder are accents: they always hit within 100 ms.
    fadeIn: int(v.fadeIn, type === 'floor-blackout' ? 3000 : 0, 0, type === 'strobe' || type === 'blinder' ? 100 : 15000),
    fadeOut: int(v.fadeOut, type === 'floor-blackout' ? 4000 : 500, 0, 15000),
    level: num(v.level, 1, 0, 1),
    ...((type === 'strobe' || type === 'blinder') && { color: hex(v.color), heads: bool(v.heads, true) }),
    ...(type === 'headlight' && { color: hex(v.color), restLevel: num(v.restLevel, 0.35, 0, 1), pan: num(v.pan, 0, -1, 1), tilt: num(v.tilt, 0, -1, 1) }),
    ...(type === 'blackout' && { includeStage: bool(v.includeStage, true) }),
    ...(type === 'strobe' && { rate: num(v.rate, 8, 1, 12) }),
    ...(type === 'focus' && {
      restLevel: num(v.restLevel, 0.1, 0, 1),
      targets: arr(v.targets, w).filter((t) => fixtures.has(t?.fixtureId)).map((t) => ({ fixtureId: t.fixtureId, ...position(t, w) })),
    }),
  };
}

function parseStatic(v, fixtures) {
  const w = `Standlicht "${obj(v, 'Standlicht').name ?? '?'}"`;
  const seen = new Set();
  return {
    id: id(v.id, w), name: text(v.name, 'Standlicht', 40), active: bool(v.active),
    items: arr(v.items, w).filter((t) => fixtures.has(t?.fixtureId) && !seen.has(t.fixtureId) && seen.add(t.fixtureId)).map((t) => ({ ...look(t, w, 0.5, '#ffb46b'), keepOnBlackout: bool(t.keepOnBlackout, true) })),
  };
}

function parseFixture(v, profiles, groups) {
  const w = `Gerät "${obj(v, 'Gerät').name ?? '?'}"`;
  const profile = profiles.get(v.profileId) ?? fail(w, `Profil "${v.profileId}" existiert nicht`);
  const address = strict(v.address, `${w} DMX-Startadresse`, 1, 512);
  const last = address + profile.channels.length - 1;
  if (last > 512) fail(w, `braucht Kanal ${address} bis ${last}, ein Universum hat nur 512`);
  return {
    id: id(v.id, w), name: text(v.name, 'Gerät'), zone: oneOf(v.zone, ZONES, 'floor'), profileId: v.profileId,
    universe: strict(v.universe ?? 0, `${w} Universum`, 0, 32767), address,
    x: num(v.x, 0.5, 0, 1), y: num(v.y, 0.5, 0, 1), groups: arr(v.groups, w).filter((g) => groups.has(g)),
    invertPan: bool(v.invertPan), invertTilt: bool(v.invertTilt),
    limits: v.limits ? parseLimits(v.limits, `${w} Limits`) : null,
  };
}

export function parseShow(v) {
  obj(v, 'Show');
  if (v.format !== 'lightdesk-show') fail('Show', 'keine LightDesk-Show-Datei (format fehlt)');
  if (!(Number.isInteger(v.version) && v.version >= 1 && v.version <= SHOW_VERSION)) fail('Show', `Version ${v.version} wird nicht unterstützt`);
  v = upgradeShow(v);
  const profiles = unique(arr(v.profiles, 'Profile', 300).map(parseProfile), 'Profile');
  const groups = unique(arr(v.groups, 'Gruppen', 100).map((g) => ({ id: id(obj(g, 'Gruppe').id, 'Gruppe'), name: text(g.name, 'Gruppe') })), 'Gruppen');
  const byId = (l) => new Map(l.map((x) => [x.id, x]));
  const gs = byId(groups);
  const fixtures = unique(arr(v.fixtures, 'Geräte', MAX.fixtures).map((f) => parseFixture(f, byId(profiles), gs)), 'Geräte');
  const fs = byId(fixtures);
  const programs = unique(arr(v.programs, 'Programme', MAX.programs).map((p) => parseProgram(p, gs)), 'Programme');
  for (const [k, name] of CATEGORIES) if (programs.filter((p) => p.category === k).length > PER_CATEGORY) fail('Programme', `höchstens ${PER_CATEGORY} im Bereich „${name}“`);
  if (!programs.length) fail('Programme', 'mindestens ein Programm nötig');
  const genres = unique(arr(v.genres?.length ? v.genres : DEFAULT_GENRES, 'Genres', MAX.genres).map((g) => parseGenre(g, byId(programs))), 'Genres');
  return {
    format: 'lightdesk-show', version: SHOW_VERSION, name: text(v.name, 'Show'),
    room: { frontLabel: text(v.room?.frontLabel, 'FOH', 20), backLabel: text(v.room?.backLabel, 'DJ', 20), stageLabel: text(v.room?.stageLabel, 'Bühne', 20) },
    limits: parseLimits(v.limits ?? { minPan: 0, maxPan: 255, minTilt: 0, maxTilt: 255 }, 'Globale Limits'),
    profiles, groups, fixtures, programs, genres,
    overlays: unique(arr(v.overlays, 'Overlays', MAX.overlays).map(parseOverlay), 'Overlays'),
    specials: unique(arr(v.specials, 'Specials', MAX.specials).map((s) => parseSpecial(s, fs)), 'Specials'),
    moods: unique(arr(v.moods, 'Grundlicht', MAX.moods).map((m) => parseMood(m, fs)), 'Grundlicht'),
    scenes: unique(arr(v.scenes, 'Szenen', MAX.scenes).map((s) => parseScene(s, fs)), 'Szenen'),
    statics: unique(arr(v.statics, 'Standlicht', 20).map((s) => parseStatic(s, fs)), 'Standlicht'),
  };
}

export const SHOW_SECTIONS = ['name', 'room', 'limits', 'profiles', 'groups', 'fixtures', 'programs', 'genres', 'overlays', 'specials', 'moods', 'scenes', 'statics'];

export function parseSettings(v = {}) {
  // Defaults that have changed since: only untouched values of an older file move along.
  const was = (x, old, now) => (v.format === undefined && x === old ? now : x);
  const a = v.artnet ?? {}; const m = v.motion ?? {}; const c = v.calm ?? {}; const au = v.audio ?? {};
  const targets = arr(a.targets, 'Art-Net-Ziele', 16).map((t) => String(t).trim()).filter(Boolean);
  for (const t of targets) if (t !== 'auto' && !net.isIPv4(t)) fail('Art-Net', `"${t}" ist keine IPv4-Adresse`);
  const bindIp = text(a.bindIp, '');
  if (bindIp && !net.isIPv4(bindIp)) fail('Art-Net', `Netzwerkkarte: "${bindIp}" ist keine IPv4-Adresse`);
  const usbPort = text(v.usb?.port, '');
  if (usbPort && !isPort(usbPort)) fail('USB-DMX', `"${usbPort}" ist kein USB-Anschluss (COM3, /dev/ttyUSB0)`);
  return {
    format: 2,
    output: oneOf(v.output, ['artnet', 'usb', 'both'], 'artnet'), usb: { port: usbPort, universe: int(v.usb?.universe, 0, 0, 32767) },
    artnet: { enabled: bool(a.enabled, true), targets: targets.length ? targets : ['auto'],
      port: int(a.port, 6454, 1, 65535), bindIp },
    motion: { smoothingMs: int(m.smoothingMs, 350, 100, 2000), maxSpeed: num(m.maxSpeed, 0.6, 0.05, 2) },
    accents: bool(v.accents, true),
    wheels: { holdBeats: int(v.wheels?.holdBeats, 32, 8, 256) },
    calm: { enabled: bool(c.enabled, true), holdSeconds: num(c.holdSeconds, 4, 1, 30),
      bassThreshold: c.bassThreshold > 0.5 ? 0.3 : num(c.bassThreshold, 0.3, 0.05, 0.5), // higher values come from the time when the bars were always full
      resumeBeats: int(c.resumeBeats, 2, 1, 16),
      motionSpeed: num(c.motionSpeed, 0.12, 0, 1), level: num(c.level, 0.55, 0.05, 1),
      style: oneOf(c.style, ['spots', 'breathe'], 'spots'), color: hex(c.color, '#ff1020'), washLevel: num(c.washLevel, 0.18, 0, 1), beams: int(was(c.beams, 2, 3), 3, 0, 12), beamColor: oneOf(c.beamColor, ['program', 'white'], 'program'),
      breakSeconds: int(c.breakSeconds, 20, 5, 600), breakBeams: int(was(c.breakBeams, 1, 2), 2, 0, 12), dropBeats: int(c.dropBeats, 4, 0, 32) },
    audio: { latencyMs: int(au.latencyMs, 20, -200, 500), signalLossSeconds: int(au.signalLossSeconds, 45, 10, 600),
      dynamics: num(au.dynamics, 0.25, 0, 1), source: oneOf(au.source, ['slave', 'local'], 'slave') },
    look: { density: num(v.look?.density, 0.5, 0.1, 1), wash: num(v.look?.wash, 0.45, 0.05, 1), heads: num(v.look?.heads, 0.6, 0.05, 1) },
    autoMix: { beats: int(v.autoMix?.beats, 128, 16, 1024), peakSeconds: int(v.autoMix?.peakSeconds, 20, 5, 120) },
    fades: { default: num(v.fades?.default, 4, 0.5, 15), overlay: num(v.fades?.overlay, 0.8, 0, 15) },
    mobile: { enabled: bool(v.mobile?.enabled), dj: bool(v.mobile?.dj, true), cues: bool(v.mobile?.cues, true), allowEdit: bool(v.mobile?.allowEdit),
      deskIps: arr(v.mobile?.deskIps, 'Feste Stationen', 32).map((t) => String(t).trim()).filter(Boolean).map((t) => (net.isIPv4(t) ? t : fail('Feste Stationen', `"${t}" ist keine IPv4-Adresse`))) },
    editLockMinutes: int(was(v.editLockMinutes, 10, 60), 60, 0, 600),
  };
}

const time = (v, w) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fail(w, 'Uhrzeit als HH:MM erwartet'));

/** Fixture references are kept as they are: the engine skips lamps that no longer exist. */
export function parseSchedule(v = {}) {
  const w = 'Zeitplan';
  const enabled = bool(v.enabled);
  const days = v.days === undefined ? [0, 1, 2, 3, 4, 5, 6] : [...new Set(arr(v.days, w, 7).map((d) => strict(d, `${w} Wochentag`, 0, 6)))].sort();
  if (enabled && !days.length) fail(w, 'mindestens ein Öffnungstag nötig');
  return {
    enabled, start: time(v.start ?? '23:00', `${w} Start`), end: time(v.end ?? '05:00', `${w} Ende`), days,
    before: oneOf(v.before, ['cleaning', 'standby'], 'cleaning'), after: oneOf(v.after, ['cleaning', 'standby'], 'cleaning'),
    cleaningHours: num(v.cleaningHours, 0, 0, 24),
    startProgram: text(v.startProgram, ''), startAutoMix: bool(v.startAutoMix, true),
    fadeSeconds: num(v.fadeSeconds, 5, 0, 30), warnMinutes: int(v.warnMinutes, 5, 1, 60), extendMinutes: int(v.extendMinutes, 30, 5, 240),
    cleaning: arr(v.cleaning, w, MAX.fixtures).map((t) => look(t, w, 0.6, '#fff0dc')),
  };
}

/** data/system.json: everything that belongs to the venue and its hardware, not to a show. `null` = first start. */
export function parseSystem(v = {}) {
  const node = parseNode(v === null ? {} : { ...obj(v, 'system.json'), role: v.role === undefined ? 'master' : v.role }); // files from before the roles belong to a master
  v ??= {};
  return { node, activeShow: text(v.activeShow, ''), settings: parseSettings(v.settings), schedule: parseSchedule(v.schedule),
    auth: v.auth ? parseAuth(v.auth) : defaultAuth(), accessKey: v.accessKey ? parseAuth(v.accessKey) : null };
}

export const LINEUP_MAX = 4000;

/** Colour of the stage while it runs manually without a scene. */
export const parseStageLook = (v) => ({ color: hex(v?.color, '#ffc890'), white: extra(v?.white), amber: extra(v?.amber), uv: extra(v?.uv) });

export function parsePool(v) {
  const pool = POOL.map((c) => c.id).filter((x) => Array.isArray(v) && v.includes(x));
  return pool.length ? pool : [...POOL_DEFAULT];
}

export function parseRuntime(v = {}) {
  return { pool: parsePool(v.pool), genre: typeof v.genre === 'string' ? v.genre : null, genreAuto: bool(v.genreAuto), program: typeof v.program === 'string' ? v.program : null, headProgram: typeof v.headProgram === 'string' ? v.headProgram : null,
    held: { wash: bool(v.held?.wash), heads: bool(v.held?.heads) }, washMaster: num(v.washMaster, 1, 0, 1), headMaster: num(v.headMaster, 1, 0, 1), autoMix: bool(v.autoMix), autoSync: bool(v.autoSync, true), audioAuto: bool(v.audioAuto, true), audioGain: num(v.audioGain, 0, -GAIN_MAX, GAIN_MAX),
    master: num(v.master, 1, 0, 1), bpm: num(v.bpm, 124, 40, 240), speed: oneOf(v.speed, SPEEDS, 1), tempoSource: oneOf(v.tempoSource, ['audio', 'tap', 'manual'], 'manual'),
    stageMaster: num(v.stageMaster, 1, 0, 1), stageMode: oneOf(v.stageMode, ['follow', 'manual'], 'follow'), stageLook: parseStageLook(v.stageLook),
    mood: typeof v.mood === 'string' ? v.mood : null, cue: typeof v.cue === 'string' ? v.cue : null, closed: bool(v.closed), openUntil: num(v.openUntil, 0, 0, Number.MAX_SAFE_INTEGER), closedUntil: num(v.closedUntil, 0, 0, Number.MAX_SAFE_INTEGER) };
}

/** Raw values of the DMX tester: [[channel, value], …], regardless of the patch. No values = end of the test. */
export function parseDmxTest(v) {
  const w = 'DMX-Test';
  return { universe: strict(v.universe ?? 0, `${w} Universum`, 0, 32767), full: bool(v.full),
    values: new Map(arr(v.values, w, 512).map((x) => [strict(arr(x, w)[0], `${w} Kanal`, 1, 512), strict(x[1], `${w} Wert`, 0, 255)])) };
}

/** Overlapping DMX ranges are sometimes intended, so they are reported, not rejected. */
export function patchConflicts(show) {
  const used = new Map(); const out = new Map();
  for (const f of show.fixtures) {
    const n = show.profiles.find((p) => p.id === f.profileId).channels.length;
    for (let c = f.address; c < f.address + n; c++) {
      const key = `${f.universe}/${c}`;
      const other = used.get(key);
      if (other) out.set(`${other.id}|${f.id}`, [other.name, f.name]);
      else used.set(key, f);
    }
  }
  return [...out.values()];
}
