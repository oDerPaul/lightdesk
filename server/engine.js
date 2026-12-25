import { BeatClock } from './clock.js';
import { CalmDetector } from './calm.js';
import { calmLevel, colorAt, emitters, headPosition, layout, lerp, lightLevel, rgb } from './effects.js';

export const FRAME_MS = 25; // 40 Hz
const HOLD_TIMEOUT_MS = 1500;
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
 * Every stage has its own crossfade, so a quick strobe never cuts a slow fade short.
 * Pan/tilt always pass the smoothing filter and the limits, whatever produced them.
 */
export class Engine {
  constructor({ show, settings, runtime, now = () => performance.now() }) {
    this.now = now;
    this.clock = new BeatClock(runtime.bpm);
    this.clock.speed = runtime.speed;
    this.autoMix = runtime.autoMix; this.autoSync = runtime.autoSync; this.master = runtime.master;
    this.programId = runtime.program; this.tempoSource = runtime.tempoSource;
    this.closed = null; // outside opening hours: {mode: 'cleaning' | 'standby', items: Map}
    this.overlay = null; // {id, since, endsAt}
    this.specials = []; // [{id, since, endsAt, holders}]
    this.tests = new Map(); // fixtureId -> calibration override
    this.stageMaster = runtime.stageMaster; this.stageMode = runtime.stageMode; this.stageLook = runtime.stageLook; this.cue = runtime.cue;
    this.baseFade = new Fader(); this.cueFade = new Fader();
    this.moodFade = new Fader(); this.topFade = new Fader(); this.flashFade = new Fader();
    this.moves = new Map(); // fixtureId -> slow pan/tilt transition
    this.black = { all: 0, floor: 0 }; // blackout envelopes, 0..1
    this.mood = runtime.mood; this.stageMotionPos = 0;
    this.heads = new Map(); // fixtureId -> smoothing state
    this.wheels = new Map();
    this.wheelEpoch = 0;
    this.motionPos = 0; this.calmMix = 0; this.calmTime = 0; this.colorPos = 0; this.energy = 1;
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
    this.calmDetector.configure(settings.calm, settings.audio.signalLossSeconds);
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
    if (this.overlay && !this.overlays.has(this.overlay.id)) this.overlay = null;
    this.specials = this.specials.filter((s) => this.specialDefs.has(s.id));

    const profiles = byId(show.profiles);
    this.rig = show.fixtures.map((f) => {
      const p = profiles.get(f.profileId);
      const has = (t) => p.channels.some((c) => c.type === t);
      return { f, p, head: p.type === 'moving-head', moves: has('pan') || has('tilt'), hasDimmer: has('dimmer'),
        stage: f.zone === 'stage', has: { white: has('white'), amber: has('amber'), uv: has('uv') }, hasPanFine: has('panFine'), hasTiltFine: has('tiltFine'),
        wheel: p.channels.find((c) => c.type === 'colorWheel'), limits: f.limits ?? show.limits };
    });
    const lit = this.rig.filter((r) => r.p.type !== 'fogger');
    this.place = new Map(); // rows and rails are counted per zone and kind of lamp
    for (const stage of [false, true]) {
      for (const head of [false, true]) {
        for (const [id, p] of layout(lit.filter((r) => r.stage === stage && r.head === head).map((r) => r.f))) this.place.set(id, p);
      }
    }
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

  #seconds(preset) { return (preset?.fade ?? this.settings.fades.default) * 1000; }

  /** Softens the change to a completely different show. */
  fadeAll(ms) { this.#fade(this.topFade, ms, null, this.heads.keys()); }

  /** Choosing a main program also hands the floor back from a mood to the music. */
  setProgram(id) {
    if (!this.programs.has(id)) return;
    if (this.mood !== null) {
      this.programId = id;
      this.programSince = this.clock.pos;
      this.setMood(null);
      return;
    }
    this.programSince = this.clock.pos;
    if (id !== this.programId) {
      this.programId = id;
      this.wheelEpoch++;
      this.#fade(this.baseFade, this.#seconds(this.programs.get(id)), null, this.heads.keys());
    }
    this.onChange();
  }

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

  setOverlay(id) {
    const now = this.now();
    if (id !== null && !this.overlays.has(id)) return;
    if (id === (this.overlay?.id ?? null)) return;
    const o = this.overlays.get(id);
    this.overlay = o ? { id, since: now, endsAt: o.timeout ? now + o.timeout * 1000 : null } : null;
    this.wheelEpoch++;
    this.baseFade.begin(now, this.settings.fades.overlay * 1000);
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
    if (def.type === 'focus') this.specials = this.specials.filter((s) => this.specialDefs.get(s.id).type !== 'focus');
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
    if (def.type === 'focus') {
      this.wheelEpoch++;
      this.#fade(this.topFade, ms, null, def.targets.map((t) => t.fixtureId));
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
  setAutoMix(v) { this.autoMix = v; this.programSince = this.clock.pos; this.onChange(); }
  setAutoSync(v) { this.autoSync = v; this.onChange(); }

  /**
   * Opening hours. `closed` = {mode, items} freezes the show in cleaning light or
   * standby; `null` opens the floor. `start` = {program, autoMix} is applied on opening.
   */
  setClosed(closed, { fadeMs = 0, start = null } = {}) {
    this.closed = closed && { mode: closed.mode, items: new Map(closed.items.map((t) => [t.fixtureId, t])) };
    this.wheelEpoch++;
    this.overlay = null; this.specials = [];
    if (start) {
      if (this.programs.has(start.program)) this.programId = start.program;
      this.autoMix = start.autoMix;
      this.cue = null; this.mood = null; this.stageMode = 'follow';
      this.master = 1; // last night's fader must not keep the floor dark
      this.programSince = this.clock.pos;
    }
    for (const f of [this.baseFade, this.cueFade, this.moodFade]) f.from = null;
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
  audioKick() { this.calmDetector.onKick(this.now()); }
  audioLevel(level) { this.calmDetector.onLevel(this.now(), level); }
  audioGone() { this.calmDetector.drop(); this.onChange(); }

  // ---- calibration (edit mode only) ---------------------------------------

  setTest(client, items) {
    this.clearTests(client);
    for (const t of items) if (this.show.fixtures.some((f) => f.id === t.fixtureId)) this.tests.set(t.fixtureId, { ...t, client });
  }
  clearTests(client) { for (const [id, t] of this.tests) if (t.client === client) this.tests.delete(id); }

  // ---- rendering ----------------------------------------------------------

  tick(now = this.now()) {
    const dt = clamp((now - this.last) / 1000, 0, 0.25);
    this.last = now;
    this.#expire(now);
    this.#advance(now, dt);
    const scene = this.#base();
    this.baseFade.apply(scene, now);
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
    if (this.overlay?.endsAt && now >= this.overlay.endsAt) this.setOverlay(null);
    for (const s of [...this.specials]) {
      for (const [client, seen] of s.holders ?? []) if (now - seen > HOLD_TIMEOUT_MS) s.holders.delete(client);
      if ((s.endsAt && now >= s.endsAt) || s.holders?.size === 0) this.#endSpecial(s);
    }
  }

  #advance(now, dt) {
    const c = this.settings.calm;
    const fxBefore = this.clock.fxPos;
    const beatBefore = Math.floor(this.clock.pos);
    this.clock.advance(dt);
    const calm = this.calmDetector.update(now);
    const signal = this.calmDetector.signal(now);
    if (calm !== this.calmActive || signal !== this.signal) {
      if (calm !== this.calmActive) this.wheelEpoch++;
      this.calmActive = calm; this.signal = signal;
      this.onChange();
    }
    // Calm down slowly, but be back within half a second when the beat drops.
    this.calmMix = clamp(this.calmMix + (calm ? dt / 2.5 : -dt / 0.5), 0, 1);
    this.calmTime += dt;
    const fx = this.clock.fxPos;
    const step = (fx - fxBefore) * lerp(1, c.motionSpeed, this.calmMix);
    this.#envelopes(dt);
    this.stageMotionPos += step;
    this.motionPos += step * (1 - ease(this.black.floor)); // motors stop with the light on floor blackout
    if (this.calmMix === 0 && this.black.floor === 0) { // drift back so that position changes land on the beat again
      const d = fx - this.motionPos;
      this.motionPos += (d - Math.round(d)) * Math.min(1, dt * 2);
    }
    if (this.calmMix === 0) { const d = fx - this.stageMotionPos; this.stageMotionPos += (d - Math.round(d)) * Math.min(1, dt * 2); }
    if (!calm) this.colorPos = fx;
    const e = signal === 'ok' ? this.calmDetector.energy : 1;
    this.energy += (e - this.energy) * Math.min(1, dt * 2);

    if (Math.floor(this.clock.pos) !== beatBefore) {
      this.onBeatTick();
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

  #nextProgram() {
    const list = this.show.programs.filter((p) => p.auto || p.id === this.programId);
    const next = list[(list.findIndex((p) => p.id === this.programId) + 1) % list.length];
    this.setProgram(next.id);
  }

  #base() {
    const program = this.programs.get(this.programId);
    const overlay = this.overlay && this.overlays.get(this.overlay.id);
    const palette = (l) => l.colors.map(rgb);
    const wash = palette(program.wash); const head = palette(program.heads);
    const over = overlay && palette(overlay);
    const dynamics = 1 - this.settings.audio.dynamics * (1 - this.energy) * (1 - this.calmMix);
    const scene = new Map();
    for (const r of this.rig) {
      if (r.p.type === 'fogger') continue;
      const layer = r.head ? program.heads : program.wash;
      const place = this.place.get(r.f.id);
      const inGroup = !layer.groups.length || layer.groups.some((g) => r.f.groups.includes(g));
      const useOver = overlay && (!r.head || overlay.includeHeads);
      const c = useOver ? colorAt(over, overlay.mode, overlay.beats, place, this.colorPos)
        : colorAt(r.head ? head : wash, layer.colorMode, layer.colorBeats, place, this.colorPos);
      let l = 0;
      if (useOver && overlay.full) l = 1;
      else if (inGroup) {
        const live = lightLevel(layer.light, place, this.clock.fxPos) * dynamics;
        l = lerp(live, calmLevel(place, this.calmTime) * this.settings.calm.level, this.calmMix) * layer.level;
      }
      const s = { l, c: emitters(r.has, c), wheel: c, gobo: '', rot: 0, pan: null, tilt: null };
      if (r.head) { s.gobo = program.heads.gobo; s.rot = program.heads.goboRotation; }
      if (r.moves) {
        const m = r.head ? program.heads.motion : { type: 'hold', size: 0, pan: 0, tilt: 0, beats: 1, spread: 0 };
        let [u, v] = headPosition(m, place, r.stage ? this.stageMotionPos : this.motionPos);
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
    Object.assign(s, { l: t.level, c: emitters(r.has, c, t), wheel: c, gobo: t.gobo ?? '', rot: 0 });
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
      s.l *= r.stage ? this.stageMaster : this.master;
    }
  }

  /** Strobe and blinder. They leave the wheels alone: a one second flash must not make them clatter. */
  #flashes(scene, now) {
    const blinder = this.#active('blinder')?.d; const strobe = this.#active('strobe');
    if (this.closed || (!blinder && !strobe)) return;
    let flash = null;
    if (strobe) { // whole frames per flash, otherwise the strobe would beat against the 40 Hz
      const period = Math.max(2, Math.round(1000 / FRAME_MS / strobe.d.rate));
      flash = Math.floor((now - strobe.s.since) / FRAME_MS + 0.5) % period < period / 2 ? strobe.d.level : 0;
    }
    for (const r of this.rig) {
      const s = scene.get(r.f.id);
      if (!s || this.statics.has(r.f.id) || this.#independent(r)) continue;
      const master = r.stage ? this.stageMaster : this.master;
      if (blinder && (!r.head || blinder.heads)) { s.l = blinder.level * master; s.c = this.#flash(r, blinder.color); }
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
    if (r.wheel?.slots.length) {
      const max = Math.max(...s.wheel, 0.01); // compare hue, not brightness
      let best = Infinity;
      for (const slot of r.wheel.slots) {
        const d = rgb(slot.color).reduce((sum, v, i) => sum + (v - s.wheel[i] / max) ** 2, 0);
        if (d < best) { best = d; color = slot.value; }
      }
    }
    const slot = r.p.channels.find((c) => c.type === 'gobo')?.slots.find((g) => g.name === s.gobo);
    return { color, gobo: slot?.value ?? null, rot: slot ? s.rot : null };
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
        let v = ch.default;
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
            case 'colorWheel': v = w.color ?? ch.default; break;
            case 'gobo': v = w.gobo ?? ch.default; break;
            case 'goboRotation': v = w.rot ?? ch.default; break;
          }
        } else if (ch.type === 'fog') v = byte(this.fogLevel);
        out[base + i] = v;
      });
    }
  }

  /** Last frame before exit: no strobe, no blackout and above all no fog left running. */
  shutdown() { this.specials = []; this.topFade.begin(0, 0); this.tests.clear(); return this.tick(); }

  // ---- views ----------------------------------------------------------------

  runtime() {
    return { mood: this.mood, stageMaster: this.stageMaster, stageMode: this.stageMode, stageLook: this.stageLook, cue: this.cue, program: this.programId, autoMix: this.autoMix, autoSync: this.autoSync, master: this.master,
      bpm: Math.round(this.clock.bpm * 10) / 10, speed: this.clock.speed, tempoSource: this.tempoSource };
  }

  state(now = this.now()) {
    const timer = (x) => ({ id: x.id, remaining: x.endsAt ? Math.max(0, x.endsAt - now) : null, duration: x.endsAt ? x.endsAt - x.since : null });
    return { ...this.runtime(), overlay: this.overlay && timer(this.overlay), specials: this.specials.map(timer),
      calm: this.calmActive, signal: this.signal ?? 'off' };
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
