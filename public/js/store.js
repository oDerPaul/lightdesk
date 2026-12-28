import { notice } from './dom.js';

/** Client-side mirror of the master. Views subscribe to message types. */
export const S = { id: null, show: null, settings: null, schedule: null, midi: null, rev: 0, state: null, stateAt: 0, live: null, sys: null, sysAt: 0, beat: 0, lineup: '', history: [], edit: false, online: false, kind: null, local: false, link: null, port: null, node: null, access: { status: 'wait', mobile: false, dj: true, cues: true, edit: true } };

const TOKEN = 'lightdesk.access';
/** /mobile, or simply a phone: the server then applies the mobile rules. */
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
const role = phone || location.pathname.startsWith('/mobile') ? 'mobile' : 'desk';
const listeners = new Map();
const waiting = new Map();
let ws; let nextId = 1; let watchdog;

export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
export const emit = (type, m) => { for (const fn of [...(listeners.get(type) ?? [])]) fn(m); };

export function send(m) { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); }

/** Edit request; resolves true/false and reports errors to the operator. */
export function edit(op, data = {}) {
  if (!S.online) { notice('Keine Verbindung: nicht gespeichert', 'error'); return Promise.resolve(false); }
  const id = nextId++;
  send({ t: 'edit', id, op, ...data });
  return new Promise((resolve) => waiting.set(id, resolve));
}

/** Changes one section of the show. `change` gets a private copy. Calls are queued so revisions never collide. */
let queue = Promise.resolve(true);
export function editSection(section, change) {
  queue = queue.then(() => {
    const copy = structuredClone(S.show[section]);
    const value = change(copy) ?? copy;
    return edit('section', { section, value, rev: S.rev });
  });
  return queue;
}

/** The same for `settings` and `schedule`, which are sent as a whole: always built on the newest state. */
export function editWhole(op, change) {
  queue = queue.then(() => edit(op, { value: change(S[op]), rev: S.rev }));
  return queue;
}

export function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=${role}`);
  const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(() => ws.close(), 6000); }; // sys arrives every 2 s
  let first = true;
  const online = (v) => {
    if (v === S.online) return;
    S.online = v;
    if (!v) {
      S.edit = false;
      for (const r of waiting.values()) r(false);
      waiting.clear();
      emit('locked');
    }
    emit('online', v);
  };
  /** The first message tells what this PC is. If that has changed, a fresh page is the clean way. */
  const meet = (m) => {
    first = false;
    const kind = m.t === 'link' ? 'slave' : m.role === null ? 'new' : 'master';
    if (S.kind && S.kind !== kind) { location.reload(); return; }
    S.kind = kind; S.local = kind === 'slave' || m.local;
    if (kind === 'slave') emit('station');
    else online(true);
    emit('kind');
  };
  ws.onopen = alive;
  ws.onclose = () => { clearTimeout(watchdog); online(false); emit('online', false); setTimeout(connect, 1000); };
  ws.onmessage = (ev) => {
    alive();
    const m = JSON.parse(ev.data);
    if (first) meet(m);
    switch (m.t) {
      case 'hello': S.id = m.id; break;
      case 'link': // this PC is a slave: how the line to the master is doing
        if (m.warning && m.warning !== S.link?.warning) notice(m.warning, 'warn', 15000);
        S.link = m;
        if (!m.online) S.secretType = m.secretType;
        online(m.online);
        break;
      case 'access': {
        const { t: _t, token, rejected, ...access } = m;
        S.access = access;
        if (token) localStorage.setItem(TOKEN, token);
        if (rejected && access.status === 'key') localStorage.removeItem(TOKEN);
        const known = localStorage.getItem(TOKEN);
        if (access.status === 'key' && known && !m.wrong && !rejected) { send({ t: 'access', token: known }); return; }
        break;
      }
      case 'config': Object.assign(S, { show: m.show, settings: m.settings, schedule: m.schedule, midi: m.midi, rev: m.rev, conflicts: m.conflicts, canUndo: m.canUndo, presets: m.presets, shows: m.shows, backups: m.backups, activeShow: m.activeShow, dirty: m.dirty, secretType: m.secretType, hasAccessKey: m.hasAccessKey, networks: m.networks, serial: m.serial, port: m.port, node: m.node }); break;
      case 'state': S.state = m; S.stateAt = performance.now(); break;
      case 'live': S.live = m; break;
      case 'sys': S.sys = m; S.sysAt = performance.now(); break;
      case 'beat': S.beat = m.n; break;
      case 'history': S.history = m.points; break;
      case 'hist': S.history = [...S.history, m.p].slice(-300); break;
      case 'lineup': S.lineup = m.text; break;
      case 'login': S.edit = m.ok; break;
      case 'locked': S.edit = false; break;
      case 'notice': notice(m.text, m.level); break;
      case 'ack':
        if (!m.ok) notice(m.error, 'error');
        if (m.id !== null) { waiting.get(m.id)?.(m.ok); waiting.delete(m.id); }
        break;
    }
    emit(m.t, m);
    if (m.t === 'access' && m.status === 'ok' && !m.mobile && S.kind !== 'slave') emit('station');
  };
}

/** Wall clock of the master, so both stations show exactly the time the schedule uses. */
export function masterDate() { return S.sys ? new Date(S.sys.now + performance.now() - S.sysAt + S.sys.tz * 60000) : null; }
export const clockText = (d, seconds = false) => (d ? d.toISOString().slice(11, seconds ? 19 : 16) : '--:--');
export const localTime = (ms) => clockText(new Date(ms + (S.sys?.tz ?? 0) * 60000));
