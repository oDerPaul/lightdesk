import fs from 'node:fs';
import path from 'node:path';
import { Gatekeeper, accessToken, assertSecret, hashSecret, sameText } from './auth.js';
import { ArtNetOutput } from './artnet.js';
import { GAIN_MAX } from '../shared/beat-detector.js';
import { UsbDmxOutput, listPorts } from './usbdmx.js';
import { AudioSources } from './audio-sources.js';
import { assertOtherPc, parseNode } from './node.js';
import { Engine, startLoop } from './engine.js';
import { History, STEP_MS } from './history.js';
import { Monitor } from './monitor.js';
import { BUTTONS, FADERS, Midi, parseMidiMap } from './midi.js';
import { Schedule } from './schedule.js';
import { LINEUP_MAX, SHOW_SECTIONS, SPEEDS, parseDmxTest, parseRuntime, parseSchedule, parseSettings, parseShow, parseStageLook, parseSystem, patchConflicts } from './schema.js';
import { networks } from './network.js';
import { ShowFiles, showName } from './shows.js';
import { Store } from './store.js';

const UNDO_STEPS = 30;
/** What a phone may send, by released area. Everything else is refused by the server, not just hidden. */
const MOBILE_AREAS = {
  dj: ['program', 'overlay', 'pool', 'genre', 'genreAuto', 'peak', 'special', 'mood', 'autoMix', 'autoSync', 'audioGain', 'audioAuto', 'speed', 'master', 'washMaster', 'headMaster', 'pause', 'tempo'],
  cues: ['cue', 'stageMode', 'stageLook', 'stageMaster', 'mood'],
};
const ALWAYS = ['ping', 'hold', 'lock', 'extend', 'verify', 'access'];
const LOOPBACK = ['127.0.0.1', '::1'];
const finite = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

/** Glues engine, persistence, output and the connected stations together. */
export class App {
  constructor({ dataDir, presetDir, artnet = true, midi = true, wallClock = Date.now, node, port = null, version = '', onRole = () => {} }) {
    this.wallClock = wallClock;
    this.presetDir = presetDir;
    this.store = new Store(dataDir);
    this.store.onError = (name, e) => this.broadcast({ t: 'notice', level: 'error', text: `${name} konnte nicht gespeichert werden: ${e.message}` });
    this.clients = new Map();
    this.nextClient = 1;
    this.undo = [];
    this.rev = 1;
    this.sources = new AudioSources();
    this.hadSlave = false;
    Object.assign(this, { port, version, onRole });

    this.files = new ShowFiles(this.store);
    const system = this.store.load('system', parseSystem, () => parseSystem(null));
    this.node = node ?? system.node;
    artnet &&= this.node.role !== null; // two fresh installations must not both send DMX
    this.settings = system.settings;
    this.activeShow = system.activeShow;
    // show.json is the working copy: every edit lands there at once, the show file only on "Speichern".
    this.show = this.store.load('show', parseShow, () => {
      try { if (this.activeShow) return this.files.load(this.activeShow); } catch (e) { console.error('[show]', e.message); }
      return this.readPreset('club-4rail');
    });
    if (!this.activeShow) {
      this.activeShow = 'Club_Standard';
      if (!this.files.find(this.activeShow)) this.files.save(this.activeShow, this.show).then(() => this.checkDirty()).catch((e) => console.error('[show]', e.message));
    }
    this.store.save('show', this.show);
    this.lineup = this.store.loadText('lineup').slice(0, LINEUP_MAX);
    this.monitor = new Monitor();
    this.history = new History();
    this.gate = new Gatekeeper(system.auth);
    this.accessGate = new Gatekeeper(system.accessKey);
    const runtime = this.store.load('state', parseRuntime, () => parseRuntime());
    this.engine = new Engine({ show: this.show, settings: this.settings, runtime });
    this.outputAllowed = artnet;
    this.output = new ArtNetOutput(this.outputs().artnet);
    this.usb = new UsbDmxOutput(this.outputs().usb);
    this.serial = [];
    this.findPorts();
    this.networks = networks();

    this.schedule = new Schedule(system.schedule, runtime);
    this.saveSystem();
    this.checkDirty();
    // Remembering "closed" makes a PC that was off at opening time still start the show.
    this.plan = { phase: 'off', closed: runtime.closed ? 'standby' : null };
    this.engine.onChange = () => this.stateChanged();
    this.engine.onBeatTick = () => this.broadcast({ t: 'beat', n: Math.floor(this.engine.clock.pos) });
    this.updateSchedule(true);
    // The MIDI board acts like one more DJ station: same messages, same locks.
    this.midiClient = { id: 'midi', ready: true, edit: false, ws: { readyState: 0 } };
    this.midi = new Midi({
      config: this.store.load('midi-map', parseMidiMap, () => parseMidiMap()),
      perform: (m) => { try { this.handle(this.midiClient, m); } catch { /* locked outside opening hours */ } },
      state: () => ({ ...this.engine.state(), holdSpecials: this.show.specials.filter((s) => s.mode === 'hold').map((s) => s.id) }),
      onChange: () => this.broadcast(this.configMessage()),
    });
    if (midi) this.midi.start();
    let failed = '';
    this.loop = startLoop((now) => {
      try { this.transmit(this.engine.tick(now)); failed = ''; } catch (e) {
        // Keep the rig alive with the last complete frame, but say so (once per error).
        if (failed !== e.message) { console.error('[engine]', e); failed = e.message; }
        this.transmit(this.engine.universes);
      }
    });
    this.timers = [
      setInterval(() => this.sendLive(), 80),
      setInterval(() => this.selectAudio(), 250),
      setInterval(() => this.housekeeping(), 2000),
      setInterval(() => this.recordHistory(), STEP_MS),
      setInterval(() => this.updateSchedule(), 1000),
    ];
  }

  /** Which outputs are in use, from the settings. */
  outputs() {
    const { output, artnet, usb } = this.settings; const on = this.outputAllowed && artnet.enabled;
    return { artnet: { ...artnet, enabled: on && output !== 'usb' }, usb: { ...usb, enabled: on && output !== 'artnet' } };
  }

  transmit(universes) { this.output.send(universes); this.usb.send(universes); }

  async findPorts() {
    const found = await listPorts();
    if (this.closed || JSON.stringify(found) === JSON.stringify(this.serial)) return;
    this.serial = found;
    this.broadcast(this.configMessage());
  }

  /** Follows the opening hours. Called every second and after every change to the plan. */
  updateSchedule(boot = false) {
    const now = this.wallClock();
    const before = this.plan;
    const plan = this.schedule.status(now);
    this.plan = plan;
    if (plan.closed && (boot || plan.closed !== before.closed || this.cleaningChanged)) {
      this.engine.setClosed({ mode: plan.closed, items: this.schedule.config.cleaning }, { fadeMs: this.schedule.config.fadeSeconds * 1000 });
    } else if (!plan.closed && before.closed) {
      const c = this.schedule.config;
      this.engine.setClosed(null, { fadeMs: c.fadeSeconds * 1000,
        // Switching the plan off is not an opening: leave the DJ's program alone.
        start: plan.phase === 'open' ? { program: c.startProgram, autoMix: c.startAutoMix } : null });
    }
    this.cleaningChanged = false;
    if (['phase', 'closed', 'end', 'nextStart', 'warning'].some((k) => plan[k] !== before[k])) this.stateChanged();
  }

  runtime() {
    return { ...this.engine.runtime(), closed: Boolean(this.plan.closed), openUntil: this.schedule.openUntil, closedUntil: this.schedule.closedUntil };
  }

  readPreset(name) {
    if (!/^[\w-]+$/.test(name)) throw new Error('Ungültiger Preset-Name');
    return parseShow(JSON.parse(fs.readFileSync(path.join(this.presetDir, `${name}.json`), 'utf8')));
  }

  saveSystem() {
    this.store.save('system', { ...this.node, activeShow: this.activeShow, settings: this.settings, schedule: this.schedule.config, auth: this.gate.auth, accessKey: this.accessGate.auth });
  }

  /** Does the working copy differ from its show file? */
  checkDirty() {
    try { this.dirty = JSON.stringify(this.files.load(this.activeShow)) !== JSON.stringify(this.show); } catch { this.dirty = true; }
  }

  listPresets() {
    return fs.readdirSync(this.presetDir).filter((f) => f.endsWith('.json') && f !== 'fixtures.json').map((f) => f.slice(0, -5));
  }

  // ---- outgoing -------------------------------------------------------------

  send(client, msg) { if (client.ws.readyState === 1) client.ws.send(JSON.stringify(msg)); }

  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const c of this.clients.values()) if (c.ready && c.ws.readyState === 1) c.ws.send(data);
  }

  /** Coalesces the changes of one event-loop turn, then pushes immediately. */
  stateChanged() {
    if (this.stateQueued) return;
    this.stateQueued = true;
    setImmediate(() => {
      this.stateQueued = false;
      this.broadcast(this.stateMessage());
      clearTimeout(this.runtimeSave);
      this.runtimeSave = setTimeout(() => this.store.save('state', this.runtime()), 1000);
    });
  }

  stateMessage() {
    const now = this.wallClock();
    const { phase, closed, end, nextStart, warning } = this.plan;
    return { t: 'state', ...this.engine.state(), plan: { phase, closed, nextStart, warning, remaining: end && end - now, extend: this.schedule.config.extendMinutes }, audio: this.audioState(), slaves: this.slaves(), hadSlave: this.hadSlave,
      artnet: { enabled: this.output.config.enabled, error: this.output.problem }, usb: { enabled: this.usb.config.enabled, error: this.usb.problem } };
  }

  slaves() { return [...this.clients.values()].filter((c) => c.role === 'signal' && c.ready).length; }

  audioState() {
    const a = this.sources.active; const want = this.settings.audio.source;
    // Falling back is only worth a warning if the preferred side has been there before.
    return a && { name: a.name, kind: a.kind, fallback: want === 'slave' ? a.kind === 'local' && this.hadSlave : a.kind !== 'local' };
  }

  health() {
    return { ok: true, role: this.node.role, frames: this.loop.stats.frames, lateFrames: this.loop.stats.late, artnetPackets: this.output.frames, artnetError: this.output.problem, usbPackets: this.usb.frames, usbError: this.usb.problem, stations: this.stations(), slaves: this.slaves() };
  }

  /** Without the second line of a slave, which only carries its music analysis. */
  stations() { return [...this.clients.values()].filter((c) => c.role !== 'signal').length; }

  configMessage() {
    return { t: 'config', rev: this.rev, node: { role: this.node.role, ...this.node.master }, port: this.port, show: this.show, settings: this.settings, schedule: this.schedule.config,
      midi: { available: this.midi.available, ports: this.midi.ports, learning: this.midi.learning && { action: this.midi.learning.action, target: this.midi.learning.target }, ...this.midi.config },
      conflicts: patchConflicts(this.show),
      canUndo: this.undo.length > 0, presets: this.listPresets(), shows: this.files.list(), backups: this.files.backups(), activeShow: this.activeShow, dirty: this.dirty, secretType: this.gate.auth.type, hasAccessKey: Boolean(this.accessGate.auth), networks: this.networks, serial: this.serial };
  }

  systemMessage() {
    const now = this.wallClock();
    return { t: 'sys', ...this.system, now, tz: -new Date(now).getTimezoneOffset(), music: this.engine.music(), clients: this.stations(), late: this.loop.stats.late };
  }

  recordHistory() {
    const s = this.engine.state();
    this.broadcast({ t: 'hist', p: this.history.close({ bpm: s.bpm, calm: s.calm, heard: s.signal === 'ok' && s.tempoSource === 'audio' }) });
  }

  sendLive() {
    this.history.addEnergy(this.engine.calmDetector.energy);
    const data = JSON.stringify({ t: 'live', f: this.engine.live(), e: this.engine.calmDetector.energy, b: this.engine.calmDetector.bass, g: this.engine.calmDetector.gain });
    // Skip stations with a backlog, live pictures are worthless when late.
    for (const c of this.clients.values()) if (c.ready && c.role !== 'signal' && c.ws.readyState === 1 && c.ws.bufferedAmount < 64_000) c.ws.send(data);
  }

  // ---- connections ------------------------------------------------------------

  /**
   * Decides per connection what a device may do. The master itself and stations
   * listed by their fixed IP are desks. As soon as such a list exists, every other
   * device counts as mobile, no matter which page it opens.
   */
  accessOf(client) {
    const { enabled, dj, cues, allowEdit, deskIps } = this.settings.mobile;
    const trusted = LOOPBACK.includes(client.address) || deskIps.includes(client.address);
    if (['slave', 'signal'].includes(client.role)) {
      const listed = trusted || !deskIps.length;
      const key = this.accessGate.auth && !trusted && !sameText(client.token, accessToken(this.accessGate.auth));
      return { status: listed ? (key ? 'key' : 'ok') : 'unlisted', address: client.address, mobile: false, dj: true, cues: true, edit: client.role === 'slave' };
    }
    const mobile = client.role === 'mobile' || (!trusted && deskIps.length > 0);
    let status = 'ok';
    if (mobile && !enabled) status = 'disabled';
    else if (this.accessGate.auth && !trusted && !sameText(client.token, accessToken(this.accessGate.auth))) status = 'key';
    return { status, mobile, dj: !mobile || dj, cues: !mobile || cues, edit: !mobile || allowEdit };
  }

  /** (Re)evaluates a client and brings it up to date, or shuts it out. */
  admit(client, extra = {}) {
    const access = this.accessOf(client);
    const wasReady = client.ready;
    client.access = access;
    client.ready = access.status === 'ok';
    if (!client.ready) { this.engine.releaseClient(client.id); this.dropAudio(client); }
    if (client.edit && !(client.ready && access.edit)) this.lock(client);
    this.send(client, { t: 'access', ...access, ...extra });
    if (client.role === 'signal' && client.ready !== wasReady) { this.hadSlave ||= client.ready; this.stateChanged(); }
    if (!client.ready || wasReady) return;
    this.send(client, this.configMessage());
    this.send(client, { t: 'lineup', text: this.lineup });
    this.send(client, { t: 'history', points: this.history.points });
    this.system ??= this.monitor.read();
    this.send(client, this.systemMessage());
    this.send(client, this.stateMessage());
  }

  dropAudio(client) {
    if (this.sources.drop(client)) this.selectAudio();
  }

  /** Decides which analysis the show follows, several times per second. */
  selectAudio() {
    if (!this.sources.select(this.settings.audio.source, performance.now())) return;
    const a = this.sources.active;
    this.engine.remoteGenre = a?.kind === 'slave';
    if (!a) this.engine.audioGone();
    this.stateChanged();
  }

  async access(client, m) {
    const key = this.accessGate.auth;
    if (!key) { this.admit(client); return; }
    if (m.token !== undefined) { client.token = m.token; this.admit(client, { rejected: !sameText(m.token, accessToken(key)) }); return; }
    const r = await this.accessGate.check(m.secret, client.address);
    if (r.ok) client.token = accessToken(this.accessGate.auth);
    this.admit(client, r.ok ? { token: client.token } : { wrong: true, wait: r.wait });
  }

  connect(ws, address = '', role = 'desk') {
    address = address.replace(/^::ffff:/, '');
    const client = { id: this.nextClient++, ws, address, role, ready: false, edit: false, alive: true, lastEdit: 0 };
    this.clients.set(client.id, client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('error', (e) => console.error(`[ws] ${address}: ${e.message}`));
    ws.on('message', (raw) => {
      client.alive = true;
      if (client.edit && !/^\{"t":"(audio|ping|hold)"/.test(raw)) client.lastEdit = Date.now(); // every touch counts, also in the DJ view
      let msg = null;
      const refuse = (e) => this.send(client, { t: 'ack', id: msg?.id ?? null, ok: false, error: e.message });
      try {
        msg = JSON.parse(raw);
        Promise.resolve(this.handle(client, msg)).catch(refuse);
      } catch (e) { refuse(e); }
    });
    ws.on('close', () => this.disconnect(client));
    this.send(client, { t: 'hello', id: client.id, role: this.node.role, local: LOOPBACK.includes(address), version: this.version });
    this.admit(client);
  }

  disconnect(client) {
    this.clients.delete(client.id);
    this.engine.releaseClient(client.id);
    this.engine.clearTests(client.id);
    this.stopLearning(client);
    this.dropAudio(client);
    if (client.role === 'signal') this.stateChanged();
  }

  housekeeping() {
    const now = Date.now();
    for (const c of this.clients.values()) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
      if (c.edit && this.settings.editLockMinutes && now - c.lastEdit > this.settings.editLockMinutes * 60_000) this.lock(c);
    }
    this.system = this.monitor.read();
    this.broadcast(this.systemMessage());
    const nets = networks();
    if (JSON.stringify(nets) !== JSON.stringify(this.networks)) {
      this.networks = nets;
      this.output.refresh();
      this.broadcast(this.configMessage());
    }
    const problem = `${this.output.problem}|${this.usb.problem}`;
    if (problem !== this.lastProblem) { this.lastProblem = problem; this.stateChanged(); }
  }

  stopLearning(client) {
    if (this.midi.learning?.client !== client) return;
    this.midi.learning = null;
    this.broadcast(this.configMessage());
  }

  lock(client) {
    client.edit = false;
    this.stopLearning(client);
    this.engine.clearTests(client.id);
    this.send(client, { t: 'locked' });
  }

  // ---- incoming -----------------------------------------------------------------

  handle(client, m) {
    const e = this.engine;
    if (m?.t === 'access') return this.access(client, m);
    if (!client.ready) throw new Error('Kein Zugriff');
    if (m?.t === 'role') return this.setRole(client, m);
    if (client.role === 'signal' && !['audio', 'audioStart', 'audioStop'].includes(m?.t)) throw new Error('Unbekannte Nachricht');
    if (client.access?.mobile && !ALWAYS.includes(m?.t)) {
      const { dj, cues, edit } = client.access;
      const allowed = (dj && MOBILE_AREAS.dj.includes(m?.t)) || (cues && MOBILE_AREAS.cues.includes(m?.t)) || (edit && ['login', 'edit'].includes(m?.t));
      if (!allowed) throw new Error('Auf Mobilgeräten nicht freigegeben');
    }
    if (e.closed && (['program', 'overlay', 'pool', 'genre', 'genreAuto', 'peak', 'autoMix', 'master', 'washMaster', 'headMaster', 'pause', 'stageMaster', 'stageMode', 'stageLook', 'cue', 'mood'].includes(m?.t) || (m?.t === 'special' && m.on))) {
      throw new Error('Außerhalb der Betriebszeit ist die Show gesperrt');
    }
    switch (m?.t) {
      // DJ mode: selecting and playing only. Nothing here can alter the stored show.
      case 'program': return e.setProgram(m.id, m.target);
      case 'overlay': return e.setOverlay(m.id ?? null, m.target);
      case 'genre': return e.setGenre(m.id);
      case 'genreAuto': return e.setGenreAuto(m.on === true);
      case 'peak': return e.setPeak(m.on === true);
      case 'pause': return e.setPause(m.layer, m.on === true);
      case 'washMaster': case 'headMaster': { const v = finite(m.v, 0, 1); return v === null ? undefined : e.setLayerMaster(m.t === 'washMaster' ? 'wash' : 'heads', v); }
      case 'pool': return e.setPool(m.id, m.on ?? !e.pool.includes(m.id));
      case 'special': return e.setSpecial(m.id, m.on === true, client.id);
      case 'hold': return e.keepHold(client.id);
      case 'autoMix': return e.setAutoMix(m.on === true);
      case 'autoSync': return e.setAutoSync(m.on === true);
      case 'audioGain': { const v = finite(m.v, -GAIN_MAX, GAIN_MAX); return v === null ? undefined : e.setAudioGain(v); }
      case 'audioAuto': return e.setAudioAuto(m.on === true);
      case 'speed': return SPEEDS.includes(m.v) ? e.setSpeed(m.v) : undefined;
      case 'master': { const v = finite(m.v, 0, 1); return v === null ? undefined : e.setMaster(v); }
      case 'mood': return e.setMood(typeof m.id === 'string' ? m.id : null);
      case 'stageMaster': { const v = finite(m.v, 0, 1); return v === null ? undefined : e.setStageMaster(v); }
      case 'stageMode': return ['follow', 'manual'].includes(m.v) ? e.setStageMode(m.v) : undefined;
      case 'stageLook': return e.setStageLook(parseStageLook(m));
      case 'cue': return m.dir === 1 || m.dir === -1 ? e.stepCue(m.dir) : e.setCue(typeof m.id === 'string' ? m.id : null);
      case 'tempo': return e.setTempo(finite(m.bpm, 40, 240), m.align === true);
      case 'extend': { // needs the secret every time, but does not unlock the edit mode
        return this.gate.check(m.secret, client.address).then((r) => {
          const done = r.ok && this.schedule.extend(this.wallClock());
          if (done) this.updateSchedule();
          this.send(client, { t: 'extend', ok: r.ok, done, wait: r.wait });
        });
      }
      // Confirms the secret for something local (leaving full screen) without unlocking the edit mode.
      case 'verify': return this.gate.check(m.secret, client.address).then((r) => this.send(client, { t: 'verify', ok: r.ok, wait: r.wait }));
      case 'ping': return this.send(client, { t: 'pong', at: m.at });

      case 'audioStart': return this.claimAudio(client, m);
      case 'audioStop':
        this.dropAudio(client);
        return undefined;
      case 'audio': return this.sources.heard(client, performance.now()) ? this.audioData(m, client) : undefined;

      case 'login': return this.login(client, m);
      case 'lock': return this.lock(client);
      case 'edit':
        if (!client.edit) throw new Error('Gesperrt: Bitte zuerst entsperren');
        client.lastEdit = Date.now();
        return Promise.resolve(this.edit(client, m)).then(() => this.send(client, { t: 'ack', id: m.id, ok: true, rev: this.rev }));
      default: throw new Error('Unbekannte Nachricht');
    }
  }

  /** Every station may analyse; `selectAudio` picks the one that counts. */
  claimAudio(client, m) {
    const kind = client.role === 'signal' ? 'slave' : LOOPBACK.includes(client.address) ? 'local' : 'station';
    this.sources.claim(client, String(m.name ?? 'Audio').slice(0, 60), kind, performance.now());
    this.selectAudio();
    this.stateChanged();
  }

  /** Master or slave. The very first choice needs no PIN on the PC itself. */
  async setRole(client, m) {
    try {
      if (!client.edit && !(this.node.role === null && LOOPBACK.includes(client.address) && client.role === 'desk')) throw new Error('Gesperrt: Bitte zuerst entsperren');
      const node = parseNode({ ...m.value, token: this.node.token });
      if (!node.role) throw new Error('Bitte eine Rolle wählen');
      assertOtherPc(node, this.port, this.networks.map((n) => n.address));
      this.node = node;
      this.saveSystem();
      await this.store.flush();
      this.send(client, { t: 'roleSet', ok: true });
      this.onRole();
    } catch (e) { this.send(client, { t: 'roleSet', ok: false, error: e.message }); }
  }

  audioData(m, client) {
    const e = this.engine;
    if (client.role === 'signal' && typeof m.genre === 'string') e.audioGenre(m.genre);
    if (m.level) {
      e.audioLevel({ bass: finite(m.level.bass, 0, 1) ?? 0, energy: finite(m.level.energy, 0, 1) ?? 0, silent: m.level.silent === true,
        body: finite(m.level.body, 0, 1) ?? undefined, gain: finite(m.level.gain, -60, 60) });
    }
    if (m.kick === true) e.audioKick();
    const bpm = finite(m.beat, 40, 240);
    if (bpm !== null) e.audioBeat(bpm);
  }

  async login(client, m) {
    const r = await this.gate.check(m.secret, client.address);
    if (r.ok) { client.edit = true; client.lastEdit = Date.now(); }
    this.send(client, { t: 'login', ok: r.ok, wait: r.wait, isDefault: r.ok && this.gate.auth.isDefault });
  }

  /** FOH and DJ PC may edit at the same time: whoever built on an old state must not overwrite the newer one. */
  assertFresh(m) {
    if (m.rev !== this.rev) throw new Error('Wurde gerade an einem anderen PC geändert. Bitte noch einmal versuchen.');
  }

  edit(client, m) {
    switch (m.op) {
      case 'touch': return undefined;
      case 'ports': return this.findPorts();
      case 'section': {
        if (!SHOW_SECTIONS.includes(m.section)) throw new Error('Unbekannter Bereich');
        this.assertFresh(m);
        this.replaceShow(parseShow({ ...this.show, [m.section]: m.value }));
        return;
      }
      // Show files: `import` and `preset` become files of their own right away.
      case 'saveShow': return this.saveShow(m.name === undefined ? this.activeShow : showName(m.name), m.name === undefined || m.overwrite === true);
      case 'loadShow': return this.switchShow(this.files.load(String(m.name)), this.files.find(String(m.name)).name);
      case 'import': return this.addShow(m.name, parseShow(m.value));
      case 'preset': return this.addShow(m.name, this.readPreset(String(m.name)));
      case 'restore': {
        const show = this.files.loadBackup(String(m.file));
        return this.switchShow(show, String(m.file).slice(0, -'.2027-01-01T00-00-00-000Z.ldshow.json'.length));
      }
      case 'deleteShow':
        if (String(m.name).toLowerCase() === this.activeShow.toLowerCase()) throw new Error('Die geladene Show kann nicht gelöscht werden');
        return this.files.remove(String(m.name)).then(() => { this.broadcast(this.configMessage()); });
      case 'undo': {
        const show = this.undo.pop();
        if (show) this.applyShow(show);
        return;
      }
      case 'settings': {
        if (m.rev !== undefined) this.assertFresh(m);
        this.settings = parseSettings(m.value);
        this.saveSystem();
        this.engine.setSettings(this.settings);
        this.selectAudio();
        this.output.configure(this.outputs().artnet);
        this.usb.configure(this.outputs().usb);
        this.rev++;
        for (const c of this.clients.values()) this.admit(c);
        this.broadcast(this.configMessage());
        return;
      }
      case 'accessKey': return this.setAccessKey(m.secret ?? null);
      case 'schedule': {
        if (m.rev !== undefined) this.assertFresh(m);
        this.schedule.configure(parseSchedule(m.value));
        this.saveSystem();
        this.cleaningChanged = true;
        this.updateSchedule();
        this.rev++;
        this.broadcast(this.configMessage());
        return;
      }
      case 'midiLearn': {
        if (!FADERS.includes(m.action) && !BUTTONS.includes(m.action)) throw new Error('Unbekannte Funktion');
        this.midi.learning = { action: m.action, target: m.target, client, done: () => this.saveMidi() };
        this.broadcast(this.configMessage());
        return;
      }
      case 'midiCancel': this.stopLearning(client); return;
      case 'midi': this.midi.config = parseMidiMap(m.value); this.saveMidi(); return;
      case 'openNow': this.schedule.openNow(this.wallClock()); this.updateSchedule(); return;
      case 'closeNow': this.schedule.closeNow(this.wallClock()); this.updateSchedule(); return;
      case 'lineup': {
        if (typeof m.text !== 'string') throw new Error('Text erwartet');
        if (typeof m.base === 'string' && m.base !== this.lineup && m.text !== this.lineup) throw new Error('Das Lineup wurde gerade an einem anderen PC geändert. Bitte noch einmal eintragen.');
        this.lineup = m.text.slice(0, LINEUP_MAX);
        this.store.saveText('lineup', this.lineup);
        this.broadcast({ t: 'lineup', text: this.lineup });
        return;
      }
      case 'secret': {
        assertSecret(m.type, m.secret);
        return hashSecret(m.type, m.secret).then((a) => {
          this.gate.auth = { ...a, isDefault: false };
          this.saveSystem();
          this.broadcast(this.configMessage());
        });
      }
      case 'test': {
        const items = Array.isArray(m.items) ? m.items.slice(0, 512) : [];
        this.engine.setTest(client.id, items.map((t) => ({
          fixtureId: t.fixtureId, level: finite(t.level, 0, 1) ?? 1, color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#ffffff',
          white: finite(t.white, 0, 1), amber: finite(t.amber, 0, 1), uv: finite(t.uv, 0, 1),
          pan: finite(t.pan, 0, 255), tilt: finite(t.tilt, 0, 255) ?? 128, gobo: typeof t.gobo === 'string' ? t.gobo : '', raw: t.raw === true,
        })));
        return;
      }
      case 'dmx': return this.engine.setDmxTest(client.id, parseDmxTest(m));
      default: throw new Error('Unbekannte Änderung');
    }
  }

  async setAccessKey(secret) {
    if (secret !== null) assertSecret('pin', secret);
    this.accessGate.auth = secret === null ? null : await hashSecret('pin', secret);
    this.saveSystem();
    for (const c of this.clients.values()) this.admit(c);
    this.broadcast(this.configMessage());
  }

  saveMidi() {
    this.store.save('midi-map', this.midi.config);
    this.broadcast(this.configMessage());
  }

  async saveShow(name, overwrite) {
    const show = parseShow({ ...this.show, name });
    const saved = await this.files.save(name, show, overwrite);
    if (this.store.failed.size) throw new Error('Speichern fehlgeschlagen. Ist der Datenträger voll oder schreibgeschützt?');
    this.activeShow = saved;
    this.show = { ...this.show, name };
    this.store.save('show', this.show);
    this.saveSystem();
    this.checkDirty();
    this.rev++;
    this.broadcast(this.configMessage());
  }

  async addShow(name, show) {
    const free = this.files.freeName(showName(String(name ?? show.name).replace(/[^\p{L}\p{N} _().-]/gu, '_').slice(0, 60)));
    await this.files.save(free, { ...show, name: free }, false);
    await this.switchShow({ ...show, name: free }, free);
  }

  /** Changes to another show. Unsaved work is never lost: it goes into the backups first. */
  async switchShow(show, name) {
    if (this.dirty) await this.files.snapshot(this.activeShow, JSON.stringify(this.show, null, 2));
    this.activeShow = name;
    this.saveSystem();
    this.engine.fadeAll(1500);
    this.undo = [];
    this.applyShow(show);
  }

  replaceShow(show) {
    this.undo.push(this.show);
    if (this.undo.length > UNDO_STEPS) this.undo.shift();
    this.applyShow(show);
  }

  applyShow(show) {
    this.show = show;
    this.engine.setShow(show);
    this.store.save('show', show);
    this.checkDirty();
    this.rev++;
    this.broadcast(this.configMessage());
  }

  async close() {
    this.closed = true;
    this.loop.stop();
    this.midi.stop();
    this.timers.forEach(clearInterval);
    clearTimeout(this.runtimeSave);
    this.store.save('state', this.runtime());
    try { const dark = this.engine.shutdown(); this.output.send(dark); await this.usb.finish(dark); } catch (e) { console.error('[engine]', e); }
    await this.store.flush();
    await new Promise((r) => setTimeout(r, 50)); // let the last UDP frame leave
    this.output.close(); this.usb.close();
    for (const c of this.clients.values()) c.ws.terminate();
  }
}
