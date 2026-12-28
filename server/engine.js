import { BeatClock } from './clock.js';
import { CalmDetector } from './calm.js';
import { POOL } from '../shared/colors.js';
import { GAIN_MAX, TARGET } from '../shared/beat-detector.js';
import { restValue, speedValue, valueIn } from '../shared/ranges.js';
import { formation, limit } from './formation.js';
import { isWhite, nextProgram } from './mix.js';
import { GenreGuesser, foldTempo } from './genre.js';
import { calmLevel, colorAt, emitters, hash, groove, headPosition, layout, lerp, lightLevel, onBeat, rgb, roam } from './effects.js';

export const FRAME_MS = 25; // 40 Hz
const HOLD_TIMEOUT_MS = 1500;
const CLEAR_FRAMES = 40; // zeros sent to an unpatched universe after a test, nodes would hold the last value
/** Washers and moving heads are separate layers with their own program, override, dimmer and pause. */
const LAYERS = ['wash', 'heads'];
const targets = (t) => (LAYERS.includes(t) ? [t] : LAYERS);
const HALF = (min, max) => (min + max) / 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Critically damped follower with speed limit: soft start, soft stop, no overshoot past `target`. */
export function smoothDamp(s, target, smoothTime, maxSpeed, dt) {
  if (dt <= 0) return s.pos;
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = clamp(s.pos - target, -maxSpeed * smoothTime, maxSpeed * smoothTime);
  const temp = (s.vel + omega * change) * dt;
  s.vel = (s.vel - omega * temp) * exp;
  let out = s.pos - change + (change + temp) * exp;
  if ((target - s.pos > 0) === (out > target) || Math.abs(target - out) < 0.001) { out = target; s.vel = 0; }
  s.pos = out;
  return out;
}

/** Fades light level and colour from a frozen snapshot to the live picture. */
const ease = (t) => t * t * (3 - 2 * t);

class Fader {
  constructor() { this.last = new Map(); this.from = null; }
  /** @param only optional set of fixture ids, everything else stays live */
  begin(now, ms, only = null) {
    this.from = ms > 0 ? this.last : null;
    this.only = only;
    this.start = now; this.ms = ms;
  }
  apply(scene, now) {
    const t = this.from ? (now - this.start) / this.ms : 1;
    if (t >= 1) this.from = null;
    else {
      const e = ease(Math.max(0, t));
      for (const [id, s] of scene) {
        const f = this.from.get(id);
        if (!f || (this.only && !this.only.has(id))) continue;
        if (f.l > 0.01) s.c = s.l > 0.01 ? s.c.map((v, i) => lerp(f.c[i], v, e)) : f.c;
        s.l = lerp(f.l, s.l, e);
      }
    }
    this.last = new Map([...scene].map(([id, s]) => [id, { l: s.l, c: s.c }]));
  }
}

/**
 * Renders the show. Layer order, bottom to top:
 *   program + overlay + calm look → floor mood → scene / manual stage → focus, Standlicht, masters
 *   (or cleaning light / standby outside opening hours) → strobe, blinder → blackouts
 *   → calibration of single lamps → raw values of the DMX tester
 * Every stage has its own crossfade, so a quick strobe never cuts a slow fade short.
 * Pan/tilt always pass the smoothing filter and the limits, whatever produced them.
 */
export class Engine {
  constructor({ show, settings, runtime, now = () => performance.now() }) {
    this.now = now;
    this.clock = new BeatClock(runtime.bpm);
    this.clock.speed = runtime.speed;
    this.autoMix = runtime.autoMix; this.autoSync = runtime.autoSync; this.master = runtime.master;
    this.audioAuto = runtime.audioAuto; this.audioGain = runtime.audioGain; // used by the station that analyses the music
    this.pool = runtime.pool;
    this.genreId = runtime.genre; this.genreAuto = runtime.genreAuto; this.guesser = new GenreGuesser(); this.remoteGenre = false;
    this.peak = null; this.peakMix = 0; // {since, endsAt}
    this.accent = null; this.accentPos = -Infinity;
    this.speedNow = 1; this.sizeNow = 1;
    this.programId = runtime.program; this.headProgramId = runtime.headProgram ?? runtime.program; // washers / heads
    this.held = { ...runtime.held }; // layers chosen on their own: auto mix leaves them alone
    this.layerMaster = { wash: runtime.washMaster, heads: runtime.headMaster };
    this.paused = { wash: null, heads: null }; // frozen positions
    this.phrase = { wash: { n: 0, since: 0, color: 0, turned: 0 }, heads: { n: 0, since: 0, color: 0, turned: 0 } };
    this.form = { wash: null, heads: null }; this.forms = 0; // lamps that take part right now
    this.beamLevels = new Map(); this.calmFor = 0; this.deep = 0; this.dropAt = -Infinity;
    this.tempoSource = runtime.tempoSource;
    this.closed = null; // outside opening hours: {mode: 'cleaning' | 'standby', items: Map}
    this.override = { wash: null, heads: null }; // {id, since, endsAt}
    this.specials = []; // [{id, since, endsAt, holders}]
    this.tests = new Map(); // fixtureId -> calibration override
    this.dmxTests = new Map(); // client -> {universe, full, values: Map(channel -> value)}
    this.clearing = new Map(); // unpatched universe under test -> frames left to send
    this.stageMaster = runtime.stageMaster; this.stageMode = runtime.stageMode; this.stageLook = runtime.stageLook; this.cue = runtime.cue;
    this.layerFade = { wash: new Fader(), heads: new Fader() }; this.cueFade = new Fader();
    this.moodFade = new Fader(); this.topFade = new Fader(); this.flashFade = new Fader();
    this.moves = new Map(); // fixtureId -> slow pan/tilt transition
    this.black = { all: 0, floor: 0 }; // blackout envelopes, 0..1
    this.mood = runtime.mood; this.stageMotionPos = 0;
    this.heads = new Map(); // fixtureId -> smoothing state
    this.wheels = new Map();
    this.wheelEpoch = 0;
    this.motionPos = 0; this.calmMix = 0; this.calmTime = 0; this.roam = 0; this.roamPos = 0; this.recent = []; this.colorPos = 0; this.energy = 1;
    this.calmActive = false;
    this.programSince = 0;
    this.calmDetector = new CalmDetector(settings.calm, settings.audio.signalLossSeconds);
    this.onChange = () => {}; this.onBeatTick = () => {};
    this.settings = settings;
    this.setShow(show);
    this.last = now();
    this.programSince = this.clock.pos;
  }

  setSettings(settings) {
    this.settings = settings;
    this.#applyGenre();
    this.onChange();
  }

  setShow(show) {
    const staticKey = JSON.stringify(show.statics);
    const staticsChanged = this.show && staticKey !== this.staticKey;
    const oldStatics = [...(this.statics?.keys() ?? [])];
    this.staticKey = staticKey;
    this.show = show;
    this.wheelEpoch++;
    const byId = (l) => new Map(l.map((x) => [x.id, x]));
    this.programs = byId(show.programs); this.overlays = byId(show.overlays); this.specialDefs = byId(show.specials);
    this.scenes = new Map(show.scenes.map((s) => [s.id, { ...s, items: new Map(s.items.map((t) => [t.fixtureId, t])) }]));
    if (this.cue !== null && !this.scenes.has(this.cue)) this.cue = null;
    this.moods = new Map(show.moods.map((m) => [m.id, { ...m, items: new Map(m.items.map((t) => [t.fixtureId, t])) }]));
    if (this.mood !== null && !this.moods.has(this.mood)) this.mood = null;
    if (!this.programs.has(this.programId)) this.programId = show.programs[0].id;
    this.genres = byId(show.genres);
    if (!this.genres.has(this.genreId)) this.genreId = show.genres[0].id;
    this.#applyGenre();
    if (!this.programs.has(this.headProgramId)) this.headProgramId = this.programId;
    for (const k of LAYERS) if (this.override[k] && !this.overlays.has(this.override[k].id)) this.override[k] = null;
    this.specials = this.specials.filter((s) => this.specialDefs.has(s.id));

    const profiles = byId(show.profiles);
    this.rig = show.fixtures.map((f) => {
      const p = profiles.get(f.profileId);
      const has = (t) => p.channels.some((c) => c.type === t);
      return { f, p, head: p.type === 'moving-head', moves: has('pan') || has('tilt'), hasDimmer: has('dimmer'),
        stage: f.zone === 'stage', has: { white: has('white'), amber: has('amber'), uv: has('uv') }, hasPanFine: has('panFine'), hasTiltFine: has('tiltFine'),
        rest: p.channels.map(restValue), wheel: p.channels.find((c) => c.type === 'colorWheel'), gobo: p.channels.find((c) => c.type === 'gobo'), rotation: p.channels.find((c) => c.type === 'goboRotation'), limits: f.limits ?? show.limits };
    });
    const lit = this.rig.filter((r) => r.p.type !== 'fogger');
    this.place = new Map(); // rows and rails are counted per zone and kind of lamp
    for (const stage of [false, true]) {
      for (const head of [false, true]) {
        for (const [id, p] of layout(lit.filter((r) => r.stage === stage && r.head === head).map((r) => r.f))) this.place.set(id, p);
      }
    }
    this.layerIds = { wash: new Set(lit.filter((r) => !r.head).map((r) => r.f.id)), heads: new Set(lit.filter((r) => r.head).map((r) => r.f.id)) };
    this.stageIds = new Set(this.rig.filter((r) => r.stage).map((r) => r.f.id));
    this.floorIds = new Set(this.rig.filter((r) => !r.stage).map((r) => r.f.id));
    this.statics = new Map();
    for (const list of show.statics) {
      if (!list.active) continue;
      for (const item of list.items) if (!this.statics.has(item.fixtureId)) this.statics.set(item.fixtureId, item);
    }
    const ids = new Set(show.fixtures.map((f) => f.id));
    for (const m of [this.heads, this.wheels, this.tests, this.moves]) for (const id of m.keys()) if (!ids.has(id)) m.delete(id);
    for (const r of this.rig) {
      if (r.moves && !this.heads.has(r.f.id)) {
        this.heads.set(r.f.id, { pan: { pos: (r.limits.minPan + r.limits.maxPan) / 2, vel: 0 },
          tilt: { pos: (r.limits.minTilt + r.limits.maxTilt) / 2, vel: 0 } });
      }
    }
    if (staticsChanged) this.#fade(this.topFade, 1500, null, [...oldStatics, ...this.statics.keys()]);
    // Keep existing buffers: they hold the last good frame should rendering ever fail.
    this.universes = new Map(show.fixtures.map((f) => [f.universe, this.universes?.get(f.universe) ?? new Uint8Array(512)]));
    this.onChange();
  }

  // ---- operator actions -------------------------------------------------

  /**
   * Starts a crossfade from what the lamps show right now. `moving` heads travel to
   * their new targets over the whole fade time instead of rushing there.
   */
  #fade(fader, ms, only = null, moving = []) {
    const now = this.now();
    fader.begin(now, ms, only);
    for (const id of moving) {
      const h = this.heads.get(id);
      if (h && ms > 0) this.moves.set(id, { pan: h.pan.pos, tilt: h.tilt.pos, start: now, ms });
    }
  }

  #seconds(preset) { return (preset?.fade ?? this.genre.fade ?? this.settings.fades.default) * 1000; }

  /** Softens the change to a completely different show. */
  fadeAll(ms) { this.#fade(this.topFade, ms, null, this.heads.keys()); }

  #fadeLayer(k, ms, moving = false) { this.#fade(this.layerFade[k], ms, this.layerIds[k], moving ? this.layerIds[k] : []); }

  programOf(k) { return this.programs.get(k === 'wash' ? this.programId : this.headProgramId); }

  /**
   * Choosing a main program also hands the floor back from a mood to the music.
   * `target`: 'all', or one layer ('wash' | 'heads') that auto mix then leaves alone.
   */
  setProgram(id, target = 'all', auto = false) {
    if (!this.programs.has(id)) return;
    const layers = targets(target);
    if (!auto) {
      if (layers.length === 2) this.held = { wash: false, heads: false };
      else this.held[layers[0]] = true;
      if (this.held.wash && this.held.heads) this.autoMix = false; // nothing left that it could change
    }
    this.programSince = this.clock.pos;
    this.recent = [...this.recent.filter((x) => x !== id), id].slice(-100);
    const fromMood = this.mood !== null;
    for (const k of layers) {
      if (this.programOf(k).id === id) continue;
      if (k === 'wash') this.programId = id; else this.headProgramId = id;
      this.phrase[k] = { n: 0, since: this.clock.pos, color: 0, turned: this.clock.pos };
      this.paused[k] = null;
      if (fromMood) continue;
      this.wheelEpoch++;
      this.#fadeLayer(k, this.#seconds(this.programs.get(id)), true);
    }
    if (fromMood) this.setMood(null);
    this.onChange();
  }

  get genre() { return this.genres.get(this.genreId); }

  /** General settings with whatever the profile overrides. */
  #applyGenre() {
    this.calm = { ...this.settings.calm, ...this.genre.calm };
    const look = { ...this.settings.look, ...this.genre.look };
    if (this.look && LAYERS.some((k) => look[k] !== this.look[k] || look.density !== this.look.density)) for (const k of LAYERS) if (!this.layerFade[k].from) this.#fadeLayer(k, 400);
    this.look = look;
    this.calmDetector.configure(this.calm, this.settings.audio.signalLossSeconds);
  }

  /** `auto`: chosen by the recognition. It moves on to a matching program only while auto mix runs. */
  setGenre(id, auto = false) {
    if (!this.genres.has(id)) return;
    if (!auto) this.genreAuto = false;
    this.genreId = id;
    this.#applyGenre();
    const list = this.#mixList();
    if ((!auto || this.autoMix) && this.mood === null && this.genre.programs.length) {
      for (const k of LAYERS) if (!this.held[k] && !this.genre.programs.includes(this.programOf(k).id)) this.setProgram(list[0].id, k, true);
    }
    this.onChange();
  }

  setGenreAuto(v) { this.genreAuto = v; this.guesser.reset(); this.onChange(); }

  /** Peak / Push: more light, bigger and faster beams for a while. */
  setPeak(on) {
    if (on === Boolean(this.peak)) return;
    const now = this.now();
    this.peak = on ? { id: 'peak', since: now, endsAt: now + this.settings.autoMix.peakSeconds * 1000 } : null;
    if (on && this.genre.peakStrobe) this.#accent(1, { ...this.genre.accent, type: 'strobe' });
    this.onChange();
  }

  /** Short automatic flash. Never in quiet passages, moods or closing time, and never more often than every 16 beats. */
  #accent(beats, { type, level, rate }) {
    if (!this.settings.accents || this.closed || this.calmActive || this.mood !== null || this.clock.pos - this.accentPos < 16) return;
    const now = this.now();
    this.accentPos = this.clock.pos;
    this.accent = { type, level, rate, since: now, until: now + Math.min(1000, (beats * 60_000) / this.clock.bpm) };
  }

  #mixList() {
    const list = this.genre.programs.length ? this.genre.programs.map((id) => this.programs.get(id)).filter(Boolean) : this.show.programs.filter((p) => p.auto);
    return list.length ? list : this.show.programs;
  }

  /** Freezes pattern, colours and movement of one layer; the other one goes on. */
  setPause(k, on) {
    if (!LAYERS.includes(k) || on === (this.paused[k] !== null)) return;
    if (on) this.paused[k] = this.#positions();
    else { this.paused[k] = null; this.#fadeLayer(k, 1000, true); }
    this.onChange();
  }

  setLayerMaster(k, v) { this.layerMaster[k] = clamp(v, 0, 1); this.onChange(); }

  #positions() { return { fx: this.clock.fxPos * this.genre.tempo * foldTempo(this.clock.bpm, this.genre.auto), motion: this.motionPos, stage: this.stageMotionPos, color: this.colorPos, size: this.sizeNow, calm: this.calmActive }; }

  /** Calm basic look for the floor; the stage and its scenes stay independent. `null` returns to the music. */
  setMood(id) {
    if (id !== null && !this.moods.has(id)) return;
    if (id === this.mood) return;
    const ms = this.#seconds(this.moods.get(id ?? this.mood));
    this.mood = id;
    this.wheelEpoch++;
    if (id === null) this.programSince = this.clock.pos;
    this.#fade(this.moodFade, ms, this.floorIds, this.floorIds);
    // A scene may have kept the floor dark: that hand-over needs the same fade.
    if (this.scenes.get(this.cue)?.floor === 'dark') this.cueFade.begin(this.now(), ms, this.floorIds);
    this.onChange();
  }

  /** Switches one pool colour. The last one stays on: a pool without colours would be an unlabelled blackout. */
  setPool(id, on) {
    const next = POOL.map((c) => c.id).filter((c) => (c === id ? on : this.pool.includes(c)));
    if (!next.length || next.length === this.pool.length) return;
    this.pool = next;
    for (const k of LAYERS) {
      if (this.programOf(k)[k].colorSource !== 'pool') continue;
      this.wheelEpoch++;
      this.#fadeLayer(k, this.settings.fades.overlay * 1000);
    }
    this.onChange();
  }

  /** The override shown to the stations: normally both layers have the same one. */
  get overlay() { return this.override.wash ?? this.override.heads; }

  setOverlay(id, target = 'all') {
    if (id !== null && !this.overlays.has(id)) return;
    const layers = targets(target).filter((k) => (this.override[k]?.id ?? null) !== id);
    if (!layers.length) return;
    const now = this.now(); const o = this.overlays.get(id);
    for (const k of layers) {
      // Aimed at the heads alone it always colours them, otherwise the override decides.
      this.override[k] = o && (k === 'wash' || target === 'heads' || o.includeHeads) ? { id, since: now, endsAt: o.timeout ? now + o.timeout * 1000 : null } : null;
      this.#fadeLayer(k, this.settings.fades.overlay * 1000);
    }
    this.wheelEpoch++;
    this.onChange();
  }

  setSpecial(id, on, client) {
    const def = this.specialDefs.get(id);
    if (!def) return;
    const now = this.now();
    const active = this.specials.find((s) => s.id === id);
    if (!on) {
      if (!active) return;
      if (active.holders) { active.holders.delete(client); if (active.holders.size) return; }
      this.#endSpecial(active);
      return;
    }
    if (active) { active.holders?.set(client, now); return; }
    // Two focus looks would fight for the same heads: the newer one wins.
    const aims = (t) => t === 'focus' || t === 'headlight';
    if (aims(def.type)) this.specials = this.specials.filter((s) => !aims(this.specialDefs.get(s.id).type));
    this.specials.push({ id, since: now, endsAt: def.timeout ? now + def.timeout * 1000 : null,
      holders: def.mode === 'hold' ? new Map([[client, now]]) : null });
    this.#specialFade(def, def.fadeIn);
    this.onChange();
  }

  /** Stations repeat this while a finger is down; a frozen tablet therefore releases by itself. */
  keepHold(client) { for (const s of this.specials) if (s.holders?.has(client)) s.holders.set(client, this.now()); }

  releaseClient(client) { for (const s of [...this.specials]) if (s.holders?.has(client)) this.setSpecial(s.id, false, client); }

  #endSpecial(s) {
    const def = this.specialDefs.get(s.id);
    this.specials = this.specials.filter((x) => x !== s);
    this.#specialFade(def, def.fadeOut);
    this.onChange();
  }

  #specialFade(def, ms) { // blackouts are envelopes and fade by themselves
    if (def.type === 'focus' || def.type === 'headlight') {
      this.wheelEpoch++;
      this.#fade(this.topFade, ms, null, def.type === 'focus' ? def.targets.map((t) => t.fixtureId) : this.layerIds.heads);
    } else if (def.type === 'strobe' || def.type === 'blinder') this.flashFade.begin(this.now(), ms);
  }

  setStageMaster(v) { this.stageMaster = clamp(v, 0, 1); this.onChange(); }

  /** 'follow' = stage dances with the floor, 'manual' = own colour or scene. */
  setStageMode(mode) {
    if (mode === this.stageMode) return;
    this.#cueChanged(this.cue, null, 1000);
    this.stageMode = mode;
    if (mode === 'follow') this.cue = null;
    this.onChange();
  }

  setStageLook(look) {
    this.#cueChanged(this.cue, null, 600);
    this.stageLook = look; this.stageMode = 'manual'; this.cue = null;
    this.onChange();
  }

  /** Shows a scene; the stage then belongs to the scenes until it is told to follow again. */
  setCue(id) {
    if (id !== null && !this.scenes.has(id)) return;
    if (id === this.cue) return;
    this.#cueChanged(this.cue, id, id === null ? 1000 : this.scenes.get(id).fade * 1000);
    this.cue = id; this.stageMode = 'manual';
    this.onChange();
  }

  stepCue(dir) {
    const list = this.show.scenes;
    const i = this.cue === null ? (dir > 0 ? 0 : -1) : list.findIndex((s) => s.id === this.cue) + dir;
    if (list[i]) this.setCue(list[i].id);
  }

  #cueChanged(from, to, ms) {
    const a = this.scenes.get(from); const b = this.scenes.get(to);
    const ids = new Set([...this.stageIds, ...(a?.items.keys() ?? []), ...(b?.items.keys() ?? [])]);
    // Only lamps that really change hands are faded, the floor program keeps running live.
    if ((a?.floor ?? 'program') !== (b?.floor ?? 'program')) for (const r of this.rig) ids.add(r.f.id);
    this.wheelEpoch++;
    this.#fade(this.cueFade, ms, ids, ids);
  }

  setMaster(v) { this.master = clamp(v, 0, 1); this.onChange(); }
  setSpeed(v) { this.clock.setSpeed(v); this.onChange(); }
  setAutoMix(v) { this.autoMix = v; if (v && this.held.wash && this.held.heads) this.held = { wash: false, heads: false }; this.programSince = this.clock.pos; this.onChange(); }
  setAutoSync(v) { this.autoSync = v; this.onChange(); }

  /**
   * Opening hours. `closed` = {mode, items} freezes the show in cleaning light or
   * standby; `null` opens the floor. `start` = {program, autoMix} is applied on opening.
   */
  setClosed(closed, { fadeMs = 0, start = null } = {}) {
    this.closed = closed && { mode: closed.mode, items: new Map(closed.items.map((t) => [t.fixtureId, t])) };
    this.wheelEpoch++;
    this.override = { wash: null, heads: null }; this.specials = []; this.peak = null; this.accent = null;
    if (start) {
      if (this.programs.has(start.program)) this.programId = this.headProgramId = start.program;
      else this.headProgramId = this.programId;
      this.held = { wash: false, heads: false }; this.paused = { wash: null, heads: null }; this.layerMaster = { wash: 1, heads: 1 };
      this.autoMix = start.autoMix;
      this.cue = null; this.mood = null; this.stageMode = 'follow';
      this.master = 1; // last night's fader must not keep the floor dark
      this.programSince = this.clock.pos;
    }
    for (const f of [this.layerFade.wash, this.layerFade.heads, this.cueFade, this.moodFade]) f.from = null;
    this.#fade(this.topFade, fadeMs, null, this.heads.keys());
    this.onChange();
  }

  /** Manual tempo always takes over from the audio analysis. */
  setTempo(bpm, align) {
    this.autoSync = false;
    this.tempoSource = align ? 'tap' : 'manual';
    if (bpm) this.clock.bpm = clamp(bpm, 40, 240);
    if (align) this.clock.align(0, 1);
    this.onChange();
  }

  // ---- audio analysis ---------------------------------------------------

  audioBeat(bpm) {
    if (!this.autoSync) return;
    const before = this.tempoSource === 'audio' ? Math.round(this.clock.bpm * 10) : null;
    this.tempoSource = 'audio';
    this.clock.onBeat(clamp(bpm, 40, 240), this.settings.audio.latencyMs);
    if (Math.round(this.clock.bpm * 10) !== before) this.onChange();
  }
  audioKick() { this.calmDetector.onKick(this.now()); this.guesser.onKick(this.now()); }
  audioLevel(level) { this.calmDetector.onLevel(this.now(), level); if (!this.calmActive) this.guesser.onBass(level.body ?? level.bass); this.body = level.body ?? level.bass; }
  /** The slave analyses its own music and names the style itself. */
  audioGenre(id) { if (this.genreAuto && !this.closed && id !== this.genreId) this.setGenre(id, true); }
  /** A hand on the gain ends the automatic, like tapping ends the tempo sync. */
  setAudioGain(v) { this.audioGain = clamp(v, -GAIN_MAX, GAIN_MAX); this.audioAuto = false; this.onChange(); }
  /** Switching the automatic off keeps the gain it has just found. */
  setAudioAuto(on) {
    if (!on && this.audioAuto && this.calmDetector.gain !== null) this.audioGain = clamp(Math.round(this.calmDetector.gain), -GAIN_MAX, GAIN_MAX);
    this.audioAuto = on;
    this.onChange();
  }
  audioGone() { this.calmDetector.drop(); this.onChange(); }

  // ---- calibration (edit mode only) ---------------------------------------

  setTest(client, items) {
    this.clearTests(client);
    for (const t of items) if (this.show.fixtures.some((f) => f.id === t.fixtureId)) this.tests.set(t.fixtureId, { ...t, client });
  }
  /** Ends everything a station is testing, also when it locks, disconnects or leaves the page. */
  clearTests(client) {
    for (const [id, t] of this.tests) if (t.client === client) this.tests.delete(id);
    if (this.dmxTests.delete(client)) this.onChange();
  }

  /** Raw DMX on top of everything, whether patched or not. `full`: all other channels of the universe are 0. */
  setDmxTest(client, test) {
    if (!test.values.size) { this.clearTests(client); return; }
    const fresh = !this.dmxTests.has(client);
    this.dmxTests.set(client, test);
    if (fresh) this.onChange();
  }

  // ---- rendering ----------------------------------------------------------

  tick(now = this.now()) {
    const dt = clamp((now - this.last) / 1000, 0, 0.25);
    this.last = now;
    this.#expire(now);
    this.#advance(now, dt);
    const scene = this.#base(dt);
    this.layerFade.wash.apply(scene, now); this.layerFade.heads.apply(scene, now);
    this.#floorMood(scene);
    this.moodFade.apply(scene, now);
    this.#scene(scene);
    this.cueFade.apply(scene, now);
    this.#top(scene);
    this.topFade.apply(scene, now);
    this.#flashes(scene, now);
    this.flashFade.apply(scene, now);
    this.#blackouts(scene);
    this.#calibrate(scene);
    this.#move(scene, dt, now);
    this.#write(scene);
    this.scene = scene;
    return this.universes;
  }

  #expire(now) {
    for (const k of LAYERS) if (this.override[k]?.endsAt && now >= this.override[k].endsAt) this.setOverlay(null, k);
    for (const s of [...this.specials]) {
      for (const [client, seen] of s.holders ?? []) if (now - seen > HOLD_TIMEOUT_MS) s.holders.delete(client);
      if ((s.endsAt && now >= s.endsAt) || s.holders?.size === 0) this.#endSpecial(s);
    }
  }

  #advance(now, dt) {
    const c = this.calm;
    if (this.peak && now >= this.peak.endsAt) this.setPeak(false);
    if (this.accent && now >= this.accent.until) { this.accent = null; this.flashFade.begin(now, 250); }
    this.peakMix = clamp(this.peakMix + (this.peak ? dt / 0.3 : -dt / 1.5), 0, 1);
    this.speedNow += (this.genre.speed * (this.peak ? 1.6 : 1) - this.speedNow) * Math.min(1, dt / 1.5);
    this.sizeNow += (this.genre.size * (this.peak ? 1.3 : 1) - this.sizeNow) * Math.min(1, dt / 1.5);
    const fxBefore = this.clock.fxPos;
    const beatBefore = Math.floor(this.clock.pos);
    this.clock.advance(dt);
    const calm = this.calmDetector.update(now);
    const signal = this.calmDetector.signal(now);
    if (calm !== this.calmActive || signal !== this.signal) {
      if (calm !== this.calmActive) {
        this.wheelEpoch++;
        this.calmEpoch = (this.calmEpoch ?? 0) + 1;
        if (!calm && signal === 'ok') this.#drop();
      }
      this.calmActive = calm; this.signal = signal;
      this.onChange();
    }
    // Calm down slowly, but be back within half a second when the beat drops.
    this.calmMix = clamp(this.calmMix + (calm ? dt / 2.5 : -dt / 0.5), 0, 1);
    this.calmTime += dt;
    this.roam = clamp(this.roam + (calm ? dt / 6 : -dt), 0, 1); // the way over to the slow paths takes its time
    this.roamPos += (dt * c.motionSpeed) / 3.4; // 0.12 is one round in about half a minute
    this.calmFor = calm ? this.calmFor + dt : 0;
    this.deep = clamp(this.deep + (calm && this.calmFor > c.breakSeconds ? dt / 5 : -dt / 0.5), 0, 1); // long break: almost dark
    const fx = this.clock.fxPos;
    const step = (fx - fxBefore) * lerp(1, c.motionSpeed, this.calmMix) * this.speedNow;
    this.#envelopes(dt);
    this.stageMotionPos += step;
    this.motionPos += step * (1 - ease(this.black.floor)); // motors stop with the light on floor blackout
    if (this.calmMix === 0 && this.black.floor === 0) { // drift back so that position changes land on the beat again
      const d = fx - this.motionPos;
      this.motionPos += (d - Math.round(d)) * Math.min(1, dt * 2);
    }
    if (this.calmMix === 0) { const d = fx - this.stageMotionPos; this.stageMotionPos += (d - Math.round(d)) * Math.min(1, dt * 2); }
    if (!calm) this.colorPos = fx;
    const e = signal === 'ok' ? Math.min(1, this.calmDetector.energy / TARGET) : 1;
    this.energy += (e - this.energy) * Math.min(1, dt * (e > this.energy ? 6 : 0.7)); // from beat to beat it stays up, only quieter music lowers it

    if (Math.floor(this.clock.pos) !== beatBefore) {
      this.onBeatTick();
      this.#guess(now, calm, signal);
      this.#phrases();
      if (this.autoMix && !calm && !this.closed && this.mood === null && this.clock.pos - this.programSince >= this.settings.autoMix.beats) this.#nextProgram();
    }
  }

  #envelopes(dt) {
    for (const [key, type] of [['all', 'blackout'], ['floor', 'floor-blackout']]) {
      const active = this.specials.map((s) => this.specialDefs.get(s.id)).find((d) => d.type === type);
      if (active) this.black[`${key}Def`] = active;
      const ms = active?.fadeIn ?? this.black[`${key}Def`]?.fadeOut ?? 0;
      const step = ms > 0 ? (dt * 1000) / ms : 1;
      this.black[key] = clamp(this.black[key] + (active ? step : -step), 0, 1);
    }
  }

  /** Patterns and colours change together, in musical blocks instead of beat by beat. */
  #phrases() {
    if (this.calmActive) return;
    for (const k of LAYERS) {
      const ph = this.phrase[k]; const beats = this.genre.phrase ?? this.programOf(k).phrase;
      if (this.paused[k] || this.clock.pos - ph.since < (beats || 32)) continue; // without phrases only the formation changes
      this.#turn(k);
      if (!this.layerFade[k].from) this.#fadeLayer(k, 400);
    }
    const { accent } = this.genre; // strong bass: a short accent every 32 beats
    if (accent.on === 'bass' && this.signal === 'ok' && this.body > 0.7 && this.clock.pos - this.accentPos >= 32) this.#accent(1, accent);
  }

  /**
   * Next phrase of one layer. Wheels may only turn every `holdBeats`, so the colours of the heads wait for them:
   * with a shorter phrase and two colours the wheel would otherwise miss every change and never leave the first one.
   */
  #turn(k, now = false) {
    const ph = this.phrase[k]; const { pos } = this.clock;
    if (now || k === 'wash' || pos - ph.turned >= this.settings.wheels.holdBeats - 0.5) { ph.color++; ph.turned = pos; }
    ph.n++; ph.since = pos;
  }

  #guess(now, calm, signal) {
    if (!this.genreAuto || this.closed || this.remoteGenre) return;
    const id = this.guesser.update(now, { genres: this.show.genres, bpm: this.clock.bpm, current: this.genreId, playing: !calm && signal === 'ok' && this.tempoSource === 'audio' });
    if (id) this.setGenre(id, true);
  }

  /** What the recognition hears, for the editor. */
  music() {
    const m = this.guesser.measure(this.now(), this.clock.bpm);
    return { ...m, guess: this.guesser.match(this.show.genres, m) };
  }

  /** The beat is back: new phrase from here, everything on at once. */
  #drop() {
    this.dropAt = this.clock.pos;
    if (this.genre.accent.on !== 'none') this.#accent(2, this.genre.accent);
    for (const k of LAYERS) if (!this.paused[k]) this.#turn(k, true);
  }

  #nextProgram() {
    const free = LAYERS.filter((k) => !this.held[k]);
    if (!free.length) return;
    const current = this.programOf(free[0]).id;
    const next = nextProgram(this.#mixList(), [...this.recent.filter((id) => id !== current), current], Math.floor(this.clock.pos));
    this.setProgram(next.id, free.length === 2 ? 'all' : free[0], true);
  }

  /** The few heads that stay on. They take turns; in a long break those nearest to the DJ are chosen. */
  #calmBeams(dt) {
    const c = this.calm;
    const long = this.calmFor > c.breakSeconds;
    const near = (r) => (long ? -this.place.get(r.f.id).row * 10 : 0) + hash(this.place.get(r.f.id).i, this.calmEpoch ?? 0, Math.floor(this.calmFor / 24));
    const chosen = new Set(this.calmActive ? this.rig.filter((r) => r.head && !r.stage && this.#inGroup(r, this.programOf('heads').heads))
      .sort((a, b) => near(a) - near(b)).slice(0, long ? c.breakBeams : c.beams).map((r) => r.f.id) : []);
    for (const id of this.layerIds.heads) {
      const v = this.beamLevels.get(id) ?? 0;
      this.beamLevels.set(id, clamp(v + (chosen.has(id) ? dt / 3 : -dt / 3), 0, 1));
    }
  }

  #inGroup(r, layer) { return !layer.groups.length || layer.groups.some((g) => r.f.groups.includes(g)); }

  /** What one lamp does in a quiet passage: dim coloured floor, single slow beams. */
  #calmLook(r, place, layer, c) {
    const { calm } = this;
    if (calm.style === 'breathe') return { l: calmLevel(place, this.calmTime) * calm.level * layer.level, c };
    if (r.head) return { l: ease(this.beamLevels.get(r.f.id) ?? 0) * calm.level, c: this.override.heads || calm.beamColor === 'program' ? c : [1, 1, 1] };
    return { l: calm.washLevel * lerp(1, r.stage ? 0.5 : 0.1, ease(this.deep)), c: this.override.wash ? c : rgb(calm.color) };
  }

  /** Light of the floor lamps of one layer, limited to the formation that is on. The stage always plays along. */
  #levels(k, layer, colors, n, pos, category, color) {
    const lamps = this.rig.filter((r) => r.head === (k === 'heads') && !r.stage && r.p.type !== 'fogger' && this.#inGroup(r, layer));
    if (!lamps.length || layer.level === 0) return { max: 0, levels: new Map() };
    let max = Math.max(1, Math.round(lamps.length * this.look.density));
    // White beams between coloured lamps are an accent, one or two of them. Real white programs may use more.
    const white = (c) => isWhite(c); const some = colors.some(white) && (layer.colorSource === 'fixed' ? category !== 'white' : !colors.every(white));
    if (k === 'heads' && this.look.density < 1 && some && !this.override.heads && lamps.some((r) => white(color(this.place.get(r.f.id))))) max = Math.min(max, 2);
    const key = [this.programOf(k).id, n, max, lamps.length, layer.formation, layer.light.type, layer.light.direction].join();
    if (this.form[k]?.key !== key) {
      this.form[k] = { key, ...formation(lamps.map((r) => this.place.get(r.f.id)), max, { kind: layer.formation, light: layer.light, last: this.form[k]?.kind, seed: this.forms++ }) };
    }
    const { ids, kind } = this.form[k];
    const raw = new Map(lamps.map((r) => { const p = this.place.get(r.f.id); return [r.f.id, ids.has(p.i) ? lightLevel(layer.light, p, pos.fx, n % 2 === 1) : 0]; }));
    return { levels: kind === 'all' && layer.formation !== 'all' ? limit(raw, max) : raw };
  }

  #base(dt) {
    const pool = POOL.filter((c) => this.pool.includes(c.id)).map(({ rgb: [r, g, b, uv = 0] }) => [r, g, b, uv]);
    const live = this.#positions();
    this.#calmBeams(dt);
    const parts = Object.fromEntries(LAYERS.map((k) => {
      const program = this.programOf(k); const layer = program[k]; const overlay = this.override[k] && this.overlays.get(this.override[k].id);
      const fromPool = layer.colorSource === 'pool';
      const colors = fromPool ? pool : layer.colors.map(rgb); const phrase = this.genre.phrase ?? program.phrase; const { n, color: turn } = this.phrase[k]; const pos = this.paused[k] ?? live;
      // "Only the first colour" makes no sense for a pool: there all of them take turns.
      const mode = fromPool && layer.colorMode === 'static' ? 'cycle' : layer.colorMode;
      // Both layers from the pool: the beams take the next colour, so they stand out from the washers.
      const shift = k === 'heads' && fromPool && this.programOf('wash').wash.level > 0 && this.programOf('wash').wash.colorSource === 'pool' ? 1 : 0;
      const color = (place) => (overlay ? colorAt(overlay.colors.map(rgb), overlay.mode, overlay.beats, place, pos.color)
        : phrase && mode !== 'gradient' ? colorAt(colors, mode, 1, place, turn + shift) : colorAt(colors, mode, layer.colorBeats, place, pos.color + shift * layer.colorBeats));
      return [k, { layer, overlay, color, n, pos, mix: this.paused[k] ? 0 : this.calmMix, ...this.#levels(k, layer, colors, n, pos, program.category, color) }];
    }));
    // Full surface for some beats after a drop, then two beats to settle into the pattern.
    const { dropBeats } = this.calm;
    const drop = dropBeats ? clamp((dropBeats - (this.clock.pos - this.dropAt)) / 2 + 1, 0, 1) : 0;
    const scene = new Map();
    for (const r of this.rig) {
      if (r.p.type === 'fogger') continue;
      const { layer, overlay, color, levels, n, pos, mix } = parts[r.head ? 'heads' : 'wash'];
      const paused = this.paused[r.head ? 'heads' : 'wash'] !== null;
      const place = this.place.get(r.f.id);
      const on = layer.level > 0 && this.#inGroup(r, layer);
      let c = color(place);
      let l = 0; let wheel = c;
      if (overlay?.full) l = 1;
      else if (on) {
        const dynamics = paused ? 1 : 1 - this.settings.audio.dynamics * (1 - this.energy) * (1 - mix);
        const beat = onBeat(layer.light) ? 1 : groove(this.genre.groove * (r.head ? 0.8 : 1), pos.fx);
        const full = paused ? 0 : Math.max(drop, this.peakMix); // peak and drop: every lamp, all the light
        const open = lightLevel(layer.light, place, pos.fx, n % 2 === 1);
        const pattern = r.stage ? open : lerp(levels.get(r.f.id) ?? 0, open, full);
        const cap = r.stage ? 1 : lerp(this.look[r.head ? 'heads' : 'wash'] ** (isWhite(c) ? 1.6 : 1), 1, full); // white is by far the brightest
        l = Math.max(pattern * dynamics * beat, paused ? 0 : drop, paused ? 0 : this.peakMix * 0.35) * (paused ? layer.level : lerp(layer.level, 1, this.peakMix)) * cap;
        if (mix > 0) {
          const q = this.#calmLook(r, place, layer, c);
          if (this.calmActive) wheel = q.c; // the wheel turns once, at the start and at the drop
          l = lerp(l, q.l, mix);
          c = [0, 1, 2, 3].map((i) => lerp(c[i] ?? 0, q.c[i] ?? 0, mix));
        }
      }
      const visible = ([cr, cg, cb, uv = 0]) => (uv ? [Math.min(1, cr + uv * 0.4), cg, Math.min(1, cb + uv)] : [cr, cg, cb]); // UV for lamps without a UV emitter
      const em = emitters(r.has, r.has.uv ? c.slice(0, 3) : visible(c));
      if (r.has.uv) em[5] = c[3] ?? 0;
      const s = { l, c: em, wheel: visible(wheel), gobo: '', rot: 0, spin: 0, pan: null, tilt: null };
      const beam = this.calmActive && !paused && this.calm.style === 'spots';
      if (r.head && !beam) { s.gobo = layer.gobo; s.rot = layer.goboRotation; s.spin = layer.goboSpin; }
      if (r.moves) {
        const m = r.head ? { ...layer.motion, size: clamp(layer.motion.size * (paused ? pos.size : this.sizeNow), 0, 1) } : { type: 'hold', size: 0, pan: 0, tilt: 0, beats: 1, spread: 0 };
        let [u, v] = headPosition(m, place, r.stage ? pos.stage : pos.motion);
        if (r.head && !paused && this.roam > 0 && this.calm.style === 'spots') {
          const e = ease(this.roam); const [a, b] = roam(place, this.roamPos);
          u = lerp(u, a, e); v = lerp(v, b, e);
        }
        if (r.f.invertPan) u = -u;
        if (r.f.invertTilt) v = -v;
        s.pan = lerp(r.limits.minPan, r.limits.maxPan, (u + 1) / 2);
        s.tilt = lerp(r.limits.minTilt, r.limits.maxTilt, (v + 1) / 2);
      }
      scene.set(r.f.id, s);
    }
    return scene;
  }

  /** A fixed look for one lamp (Standlicht, scene, cleaning light, calibration). */
  #paint(r, s, t) {
    const c = rgb(t.color);
    Object.assign(s, { l: t.level, c: emitters(r.has, c, t), wheel: c, gobo: t.gobo ?? '', rot: 0, spin: 0 });
    if (r.moves && t.pan != null) { s.pan = t.pan; s.tilt = t.tilt; }
  }

  #floorMood(scene) {
    const mood = this.moods.get(this.mood);
    if (!mood) return;
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (s && !r.stage) this.#paint(r, s, mood.items.get(r.f.id) ?? (r.head ? mood.heads : mood.wash));
    }
  }

  #scene(scene) {
    const cue = this.scenes.get(this.cue);
    const manual = this.stageMode === 'manual';
    if (!cue && !manual) return;
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s) continue;
      const item = cue?.items.get(r.f.id);
      if (item) this.#paint(r, s, item);
      else if (r.stage) {
        this.#paint(r, s, { ...this.stageLook, level: cue ? 0 : 1 });
        if (r.moves) { s.pan = HALF(r.limits.minPan, r.limits.maxPan); s.tilt = HALF(r.limits.minTilt, r.limits.maxTilt); }
      } else if (cue?.floor === 'dark' && this.mood === null) s.l = 0;
    }
  }

  /** Cleaning light / standby replaces the whole show. Lamps not in the scene are off, heads park centred. */
  #closedLook(scene) {
    const { mode, items } = this.closed;
    this.fogLevel = 0;
    const chosen = this.rig.some((r) => items.has(r.f.id)); // nothing chosen: all washers
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s) continue;
      const fixed = this.statics.get(r.f.id);
      let t = mode === 'cleaning' ? items.get(r.f.id) : null;
      if (mode === 'cleaning' && !chosen && !r.head && !r.stage) t = { level: 0.6, color: '#fff0dc', gobo: '' };
      if (!t && fixed && (mode === 'cleaning' || fixed.keepOnBlackout)) t = fixed;
      if (r.moves) { s.pan = HALF(r.limits.minPan, r.limits.maxPan); s.tilt = HALF(r.limits.minTilt, r.limits.maxTilt); }
      this.#paint(r, s, t ?? { level: 0, color: '#ffffff' });
    }
  }

  #active(type) { return this.specials.map((s) => ({ s, d: this.specialDefs.get(s.id) })).findLast((x) => x.d.type === type); }

  /** The stage keeps out of everything that happens on the floor while it runs a show of its own. */
  #independent(r) { return r.stage && this.stageMode === 'manual'; }

  #top(scene) {
    if (this.closed) { this.#closedLook(scene); return; }
    this.fogLevel = this.#active('fog')?.d.level ?? 0;
    const focus = this.#active('focus')?.d;
    const headlight = this.#active('headlight')?.d; const noHeads = !this.rig.some((r) => r.head && !r.stage);
    const targets = new Map(focus?.targets.map((t) => [t.fixtureId, t]));
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s) continue;
      const fixed = this.statics.get(r.f.id);
      if (fixed) { this.#paint(r, s, fixed); continue; } // neither specials nor masters touch Standlicht
      if (focus && !this.#independent(r)) {
        const t = targets.get(r.f.id);
        if (t) this.#paint(r, s, { ...t, level: focus.level, color: '#ffffff' });
        else s.l *= focus.restLevel;
      }
      if (headlight && !this.#independent(r)) {
        if (r.head ? !r.stage : noHeads && !r.stage) { // without moving heads the washers do it
          this.#paint(r, s, { level: headlight.level, color: headlight.color });
          if (r.moves) {
            const [u, v] = headPosition({ type: 'hold', size: 0, beats: 1, spread: 0, mirror: true, pan: headlight.pan, tilt: headlight.tilt }, this.place.get(r.f.id), 0);
            s.pan = lerp(r.limits.minPan, r.limits.maxPan, ((r.f.invertPan ? -u : u) + 1) / 2);
            s.tilt = lerp(r.limits.minTilt, r.limits.maxTilt, ((r.f.invertTilt ? -v : v) + 1) / 2);
          }
        } else s.l *= headlight.restLevel;
      }
      s.l *= this.#master(r);
    }
  }

  #master(r) { return r.stage ? this.stageMaster : this.master * this.layerMaster[r.head ? 'heads' : 'wash']; }

  /** Strobe and blinder. They leave the wheels alone: a one second flash must not make them clatter. */
  #flashes(scene, now) {
    const blinder = this.#active('blinder')?.d; const strobe = this.#active('strobe');
    const { accent } = this; const power = this.genre.flash;
    if (this.closed || (!blinder && !strobe && !accent)) return;
    let flash = null;
    const blink = (since, rate) => { // whole frames per flash, otherwise the strobe would beat against the 40 Hz
      const period = Math.max(2, Math.round(1000 / FRAME_MS / rate));
      return Math.floor((now - since) / FRAME_MS + 0.5) % period < period / 2 ? 1 : 0;
    };
    if (strobe) flash = blink(strobe.s.since, strobe.d.rate) * strobe.d.level * power;
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s || this.statics.has(r.f.id) || this.#independent(r)) continue;
      const master = this.#master(r);
      if (blinder && (!r.head || blinder.heads)) { s.l = blinder.level * power * master; s.c = this.#flash(r, blinder.color); }
      if (accent && !strobe && !blinder) { s.l = accent.level * master * (accent.type === 'strobe' ? blink(accent.since, accent.rate) : 1); s.c = this.#flash(r, accent.type === 'strobe' ? '#ffffff' : '#ffd9a0'); }
      if (strobe && (!r.head || strobe.d.heads)) { s.l = flash * master; s.c = this.#flash(r, strobe.d.color); }
    }
  }

  #blackouts(scene) {
    const all = 1 - ease(this.black.all); const floor = 1 - ease(this.black.floor);
    if (all === 1 && floor === 1) return;
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s || this.statics.get(r.f.id)?.keepOnBlackout) continue;
      if (!r.stage) s.l *= all * floor;
      else if (this.black.allDef?.includeStage !== false) s.l *= all;
    }
  }

  /** Full punch: the white emitter comes on top of the colour. */
  #flash(r, color) { const c = rgb(color); return [...c, r.has.white ? Math.min(...c) : 0, 0, 0]; }

  #calibrate(scene) {
    for (const r of this.tests.size ? this.rig : []) {
      const t = this.tests.get(r.f.id); const s = scene.get(r.f.id);
      if (!t || !s) continue;
      this.#paint(r, s, t);
      s.test = true; s.raw = t.raw;
    }
  }

  #move(scene, dt, now) {
    const time = this.settings.motion.smoothingMs / 1000;
    const speed = this.settings.motion.maxSpeed * 255;
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!r.moves || !s) continue;
      const h = this.heads.get(r.f.id);
      const axis = (a, target, min, max) => {
        // If the head is outside (limits were just tightened) it may only travel inwards.
        const lo = Math.min(min, a.pos); const hi = Math.max(max, a.pos);
        const p = smoothDamp(a, clamp(target, lo, hi), time, speed, dt);
        if (p < lo || p > hi) { a.pos = clamp(p, lo, hi); a.vel = 0; }
        return a.pos;
      };
      const m = this.moves.get(r.f.id);
      if (m && !s.test) {
        const t = (now - m.start) / m.ms;
        if (t >= 1) this.moves.delete(r.f.id);
        else { const e = ease(Math.max(0, t)); s.pan = lerp(m.pan, s.pan, e); s.tilt = lerp(m.tilt, s.tilt, e); }
      }
      const l = s.raw ? { minPan: 0, maxPan: 255, minTilt: 0, maxTilt: 255 } : r.limits;
      s.pan = axis(h.pan, s.pan, l.minPan, l.maxPan);
      s.tilt = axis(h.tilt, s.tilt, l.minTilt, l.maxTilt);
    }
  }

  /** Wheels move on scene changes, breakdown/drop, or after a full phrase, never beat by beat. */
  #wheel(r, s) {
    const want = this.#wheelTarget(r, s);
    const w = this.wheels.get(r.f.id);
    if (!w) { this.wheels.set(r.f.id, { ...want, epoch: this.wheelEpoch, beat: this.clock.pos }); return want; }
    const differs = want.color !== w.color || want.gobo !== w.gobo || want.rot !== w.rot;
    if (s.test || w.epoch !== this.wheelEpoch || (differs && this.clock.pos - w.beat >= this.settings.wheels.holdBeats)) {
      w.epoch = this.wheelEpoch;
      if (differs) Object.assign(w, want, { beat: this.clock.pos });
    }
    return w;
  }

  #wheelTarget(r, s) {
    let color = null;
    if (r.wheel?.ranges) {
      const max = Math.max(...s.wheel, 0.01); // compare hue, not brightness
      let best = Infinity;
      for (const x of r.wheel.ranges) {
        if (x.type !== 'color' && x.type !== 'off') continue; // never a rainbow by accident
        const d = rgb(x.color ?? '#ffffff').reduce((sum, v, i) => sum + (v - s.wheel[i] / max) ** 2, 0);
        if (d < best) { best = d; color = valueIn(r.wheel, x); }
      }
    }
    const gobo = s.gobo && r.gobo?.ranges?.find((g) => g.label === s.gobo);
    const turn = gobo && s.spin && r.rotation?.ranges?.find((x) => x.type === (s.spin < 0 ? 'left' : 'right'));
    return { color, gobo: gobo ? valueIn(r.gobo, gobo) : null, rot: turn ? speedValue(turn, Math.abs(s.spin)) : (gobo && s.rot) || null };
  }

  #write(scene) {
    for (const u of this.universes.values()) u.fill(0);
    for (const r of this.rig) {
      const out = this.universes.get(r.f.universe);
      const s = scene.get(r.f.id);
      const base = r.f.address - 1;
      const byte = (v) => clamp(Math.round(v * 255), 0, 255);
      const w = s && this.#wheel(r, s);
      const k = s ? (r.hasDimmer ? 1 : s.l) : 0; // no dimmer channel: dim through the colours
      const pan16 = s && r.moves ? Math.round(s.pan * 257) : 0;
      const tilt16 = s && r.moves ? Math.round(s.tilt * 257) : 0;
      r.p.channels.forEach((ch, i) => {
        let v = r.rest[i];
        if (s) {
          switch (ch.type) {
            case 'dimmer': v = byte(s.l); break;
            case 'red': v = byte(s.c[0] * k); break;
            case 'green': v = byte(s.c[1] * k); break;
            case 'blue': v = byte(s.c[2] * k); break;
            case 'white': v = byte(s.c[3] * k); break;
            case 'amber': v = byte(s.c[4] * k); break;
            case 'uv': v = byte(s.c[5] * k); break;
            case 'pan': v = r.hasPanFine ? pan16 >> 8 : Math.round(s.pan); break;
            case 'panFine': v = pan16 & 255; break;
            case 'tilt': v = r.hasTiltFine ? tilt16 >> 8 : Math.round(s.tilt); break;
            case 'tiltFine': v = tilt16 & 255; break;
            case 'colorWheel': v = w.color ?? v; break;
            case 'gobo': v = w.gobo ?? v; break;
            case 'goboRotation': v = w.rot ?? v; break;
          }
        } else if (ch.type === 'fog') v = byte(this.fogLevel);
        out[base + i] = v;
      });
    }
    this.#rawTests();
  }

  #rawTests() {
    const patched = new Set(this.rig.map((r) => r.f.universe));
    for (const [u, left] of this.clearing) {
      if (left > 0 && !patched.has(u)) this.clearing.set(u, left - 1);
      else { this.clearing.delete(u); if (!patched.has(u)) this.universes.delete(u); }
    }
    for (const t of this.dmxTests.values()) if (!patched.has(t.universe)) this.clearing.set(t.universe, CLEAR_FRAMES);
    for (const u of this.clearing.keys()) if (!this.universes.has(u)) this.universes.set(u, new Uint8Array(512));
    for (const t of this.dmxTests.values()) {
      const out = this.universes.get(t.universe);
      if (t.full) out.fill(0);
      for (const [channel, v] of t.values) out[channel - 1] = v;
      // Heads start their way back into the show from where the test has put them.
      for (const r of this.rig) {
        if (!r.moves || r.f.universe !== t.universe) continue;
        for (const axis of ['pan', 'tilt']) {
          const channel = r.f.address + r.p.channels.findIndex((c) => c.type === axis);
          if (channel >= r.f.address && (t.full || t.values.has(channel))) Object.assign(this.heads.get(r.f.id)[axis], { pos: out[channel - 1], vel: 0 });
        }
      }
    }
  }

  /** Last frame before exit: no strobe, no blackout and above all no fog left running. */
  shutdown() { this.specials = []; this.topFade.begin(0, 0); this.tests.clear(); this.dmxTests.clear(); return this.tick(); }

  // ---- views ----------------------------------------------------------------

  runtime() {
    return { pool: this.pool, genre: this.genreId, genreAuto: this.genreAuto, mood: this.mood, stageMaster: this.stageMaster, stageMode: this.stageMode, stageLook: this.stageLook, cue: this.cue, program: this.programId, headProgram: this.headProgramId, held: this.held, washMaster: this.layerMaster.wash, headMaster: this.layerMaster.heads, autoMix: this.autoMix, autoSync: this.autoSync, audioAuto: this.audioAuto, audioGain: this.audioGain, master: this.master,
      bpm: Math.round(this.clock.bpm * 10) / 10, speed: this.clock.speed, tempoSource: this.tempoSource };
  }

  state(now = this.now()) {
    const timer = (x) => ({ id: x.id, remaining: x.endsAt ? Math.max(0, x.endsAt - now) : null, duration: x.endsAt ? x.endsAt - x.since : null });
    return { ...this.runtime(), overlay: this.overlay && timer(this.overlay), overlays: { wash: this.override.wash?.id ?? null, heads: this.override.heads?.id ?? null },
      peak: this.peak && timer(this.peak), paused: { wash: this.paused.wash !== null, heads: this.paused.heads !== null }, specials: this.specials.map(timer),
      calm: this.calmActive, signal: this.signal ?? 'off', dmxTest: this.dmxTests.size > 0 };
  }

  /** Compact picture for the 2D view: [rgb, pan, tilt] per fixture in patch order. */
  live() {
    return this.rig.map((r) => {
      const s = this.scene?.get(r.f.id);
      if (!s) return [this.fogLevel ? 0x888888 : 0, 0, 0];
      // Wheel colours are approximated by the requested colour.
      const [cr, cg, cb, w, a, uv] = s.c;
      const c = [cr + w + a + uv * 0.3, cg + w + a * 0.5, cb + w + uv * 0.9].map((v) => clamp(Math.round(v * s.l * 255), 0, 255));
      return [(c[0] << 16) | (c[1] << 8) | c[2], Math.round(s.pan ?? 0), Math.round(s.tilt ?? 0)];
    });
  }
}

/** Drift-free 40 Hz loop. */
export function startLoop(render) {
  // Windows timers only have ~15 ms resolution: sleep early, then poll the event loop
  // until the frame is due. Costs part of one core there and next to nothing on Linux.
  const slack = Number(process.env.LIGHTDESK_TIMER_SLACK_MS ?? (process.platform === 'win32' ? 16 : 1.5));
  let next = performance.now() + FRAME_MS;
  let stopped = false;
  const stats = { late: 0, frames: 0 };
  const step = () => {
    if (stopped) return;
    const now = performance.now();
    if (now < next - 0.2) {
      const wait = next - now - slack;
      if (wait >= 1) setTimeout(step, wait); else setImmediate(step);
      return;
    }
    stats.frames++;
    if (now - next > FRAME_MS / 2) stats.late++;
    // After suspend or a long stall continue from now instead of replaying old frames.
    next = now - next > 250 ? now + FRAME_MS : next + FRAME_MS;
    render(now);
    setImmediate(step);
  };
  step();
  return { stop: () => { stopped = true; }, stats };
}
