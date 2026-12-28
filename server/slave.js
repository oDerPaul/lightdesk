import WebSocket from 'ws';
import { Gatekeeper, hashSecret } from './auth.js';
import { CalmDetector } from './calm.js';
import { GenreGuesser } from './genre.js';
import { networks } from './network.js';
import { assertOtherPc, parseNode } from './node.js';
import { parseShow, parseSystem } from './schema.js';
import { ShowFiles } from './shows.js';
import { Store } from './store.js';

const SILENCE_MS = 6000; // the master reports every two seconds
export const COPY = 'Kopie_vom_Master';

/** One connection to the master that comes back by itself and notices a pulled cable. */
class Link {
  constructor(url, { message, change }) {
    Object.assign(this, { url, message, change, online: false, error: '' });
    this.open();
    this.watch = setInterval(() => { if (this.online && performance.now() - this.seen > SILENCE_MS) this.ws.terminate(); }, 1000);
  }

  open() {
    const ws = new WebSocket(this.url, { perMessageDeflate: false, handshakeTimeout: 3000 });
    this.ws = ws;
    ws.on('open', () => { this.seen = performance.now(); this.online = true; this.error = ''; this.change(); });
    ws.on('message', (raw) => { this.seen = performance.now(); this.message(raw.toString()); });
    ws.on('error', (e) => { this.error = { ECONNREFUSED: 'Dort läuft kein LightDesk', EHOSTUNREACH: 'PC nicht erreichbar', ENETUNREACH: 'Kein Netzwerk', ETIMEDOUT: 'Keine Antwort' }[e.code] ?? 'Keine Antwort'; });
    ws.on('close', () => {
      const was = this.online;
      this.online = false;
      if (this.closed) return;
      if (was) this.change();
      this.retry = setTimeout(() => this.open(), 1000);
    });
  }

  send(m) { if (this.online && this.ws.readyState === 1) this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }

  close() { this.closed = true; clearInterval(this.watch); clearTimeout(this.retry); this.ws.on('error', () => {}); this.ws.terminate(); }
}

/**
 * LightDesk on the DJ PC. It has no output of its own: there is no Art-Net socket in this
 * class. Each window gets its own connection to the master, so locks and held buttons behave
 * as if it were there. One more connection carries the music analysis, which goes on
 * without the master and is in step again as soon as it is back.
 */
export class Slave {
  constructor({ dataDir, node, port = null, version = '', onRole = () => {} }) {
    this.store = new Store(dataDir);
    this.system = this.store.load('system', parseSystem, () => parseSystem(null));
    this.node = node ?? this.system.node;
    this.system.node = this.node;
    Object.assign(this, { port, version, onRole });
    this.files = new ShowFiles(this.store);
    this.gate = new Gatekeeper(this.system.auth);
    this.clients = new Set();
    this.audio = null; // {client, name}
    this.show = null; this.settings = null; this.state = null; this.warning = '';
    this.guesser = new GenreGuesser();
    const { host, port: to } = this.node.master;
    this.url = `ws://${host}:${to}/ws`;
    this.save();
    this.signal = new Link(`${this.url}?role=signal`, { message: (raw) => this.fromMaster(raw), change: () => this.linkChanged() });
    this.beatTimer = setInterval(() => { for (const c of this.clients) this.tell(c); }, 2000);
    this.pingTimer = setInterval(() => { for (const c of this.clients) { if (!c.alive) c.ws.terminate(); else { c.alive = false; c.ws.ping(); } } }, 5000);
  }

  get networks() { return networks(); }

  save() { this.store.save('system', { ...this.system, ...this.node, node: undefined, auth: this.gate.auth }); }

  health() { return { ok: true, role: 'slave', master: this.node.master, masterOnline: this.signal.online, stations: this.clients.size }; }

  // ---- music analysis -------------------------------------------------------

  linkChanged() {
    if (this.signal.online && this.audio) this.signal.send({ t: 'audioStart', name: this.audio.name });
    if (!this.signal.online) this.guesser.reset();
  }

  fromMaster(raw) {
    const m = JSON.parse(raw);
    if (m.t === 'hello') {
      this.warning = m.version !== this.version ? `Master und DJ-PC haben verschiedene Versionen (${m.version ?? 'älter'} und ${this.version}). Bitte auf beiden dieselbe verwenden.`
        : m.role === null ? 'Am FOH-PC ist noch keine Rolle gewählt, dort wird kein Licht ausgegeben.' : '';
    } else if (m.t === 'access') {
      if (m.status === 'key' && this.node.token && !m.rejected) this.signal.send({ t: 'access', token: this.node.token });
      if (m.status === 'ok' && this.audio) this.signal.send({ t: 'audioStart', name: this.audio.name });
    } else if (m.t === 'config') {
      this.settings = m.settings; this.show = m.show;
      this.tune(); this.keepCopy();
    } else if (m.t === 'state') {
      if (m.genreAuto && !this.state?.genreAuto) this.guesser.reset();
      const before = this.state?.genre;
      this.state = m;
      if (m.genre !== before) this.tune();
    }
  }

  /** Same limits for quiet passages as on the master, including those of the genre. */
  tune() {
    if (!this.settings) return;
    const calm = { ...this.settings.calm, ...this.show.genres.find((g) => g.id === this.state?.genre)?.calm };
    if (this.calm) this.calm.configure(calm, this.settings.audio.signalLossSeconds);
    else this.calm = new CalmDetector(calm, this.settings.audio.signalLossSeconds);
  }

  /** The show also lies on this PC, so that it can take over if the lighting PC dies. */
  keepCopy() {
    const text = JSON.stringify(this.show);
    if (text === this.copied) return;
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(async () => {
      try {
        const show = parseShow({ ...this.show, name: COPY });
        let old = null;
        try { old = JSON.stringify(this.files.load(COPY)); } catch { /* first copy */ }
        if (old !== JSON.stringify(show)) await this.files.save(COPY, show, true);
        this.copied = text;
      } catch (e) { console.error('[kopie]', e.message); }
    }, 3000);
  }

  analyse(m) {
    this.signal.send({ t: 'audio', level: m.level, kick: m.kick, beat: m.beat });
    if (!this.calm) return;
    const now = performance.now();
    if (m.level) { this.calm.onLevel(now, m.level); if (!this.calm.calm) this.guesser.onBass(m.level.body ?? m.level.bass); }
    if (m.kick === true) { this.calm.onKick(now); this.guesser.onKick(now); }
    const calm = this.calm.update(now);
    if (!Number.isFinite(m.beat) || !this.signal.online || !this.state?.genreAuto) return;
    const genre = this.guesser.update(now, { genres: this.show.genres, bpm: m.beat, current: this.state.genre, playing: !calm && this.calm.signal(now) === 'ok' });
    if (genre) this.signal.send({ t: 'audio', genre });
  }

  dropAudio(client) {
    if (this.audio?.client !== client) return;
    this.audio = null;
    this.signal.send({ t: 'audioStop' });
  }

  // ---- windows on this PC ----------------------------------------------------

  send(client, m) { if (client.ws.readyState === 1) client.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }

  /** Also serves as heartbeat for the window. */
  tell(c) {
    this.send(c, { t: 'link', ...this.node.master, online: c.up.online, error: c.up.error, warning: c.up.online ? this.warning : '', secretType: this.gate.auth.type });
  }

  connect(ws, address = '') {
    const client = { ws, address, alive: true, edit: false, secret: null };
    this.clients.add(client);
    client.up = new Link(`${this.url}?role=slave`, {
      message: (raw) => { this.inspect(client, raw); this.send(client, raw); },
      change: () => { if (!client.up.online) client.edit = false; this.tell(client); },
    });
    this.tell(client);
    ws.on('pong', () => { client.alive = true; });
    ws.on('error', (e) => console.error(`[ws] ${e.message}`));
    ws.on('close', () => { this.clients.delete(client); client.up.close(); this.dropAudio(client); });
    ws.on('message', (raw) => {
      client.alive = true;
      const text = raw.toString();
      try {
        Promise.resolve(this.handle(client, JSON.parse(text), text)).catch((e) => this.send(client, { t: 'ack', id: null, ok: false, error: e.message }));
      } catch (e) { this.send(client, { t: 'ack', id: null, ok: false, error: e.message }); }
    });
  }

  handle(client, m, text) {
    switch (m?.t) {
      case 'audioStart':
        this.audio = { client, name: String(m.name ?? 'Audio').slice(0, 60) };
        this.signal.send({ t: 'audioStart', name: this.audio.name });
        return undefined;
      case 'audioStop': return this.dropAudio(client);
      case 'audio': return this.audio?.client === client ? this.analyse(m) : undefined;
      case 'localLogin': return this.checkLocal(client, m, true);
      case 'role': return this.setRole(client, m);
      case 'verify': // leaving full screen must also work without the master
        if (!client.up.online) return this.checkLocal(client, m, false);
      // falls through
      case 'login': case 'extend': client.secret = m.secret; break;
      default:
    }
    client.up.send(text);
    return undefined;
  }

  async checkLocal(client, m, unlock) {
    const r = await this.gate.check(m.secret, client.address);
    if (r.ok && unlock) client.edit = true;
    this.send(client, { t: m.t, ok: r.ok, wait: r.wait });
  }

  /** Looks at replies of the master that also matter here. */
  inspect(client, raw) {
    if (!/^\{"t":"(login|verify|extend|locked|access|config)"/.test(raw)) return;
    const m = JSON.parse(raw);
    if (m.t === 'config') { client.type = m.secretType; return; }
    if (m.t === 'locked') { client.edit = false; return; }
    if (m.t === 'access') {
      if (m.token && m.token !== this.node.token) {
        this.node = { ...this.node, token: m.token };
        this.save();
        this.signal.send({ t: 'access', token: m.token });
      }
      return;
    }
    if (m.t === 'login') client.edit = m.ok;
    // The PIN of the master is the PIN of this PC, also while the master is away.
    if (m.ok && typeof client.secret === 'string' && client.type) {
      hashSecret(client.type, client.secret).then((auth) => { this.gate.auth = { ...auth, isDefault: false }; this.save(); }).catch((e) => console.error('[pin]', e.message));
    }
    client.secret = null;
  }

  async setRole(client, m) {
    try {
      if (!client.edit) throw new Error('Gesperrt: Bitte zuerst entsperren');
      const node = parseNode({ ...m.value, token: this.node.token });
      assertOtherPc(node, this.port, this.networks.map((n) => n.address));
      this.node = node;
      this.save();
      await this.store.flush();
      this.send(client, { t: 'roleSet', ok: true });
      this.onRole();
    } catch (e) { this.send(client, { t: 'roleSet', ok: false, error: e.message }); }
  }

  async close() {
    clearInterval(this.beatTimer); clearInterval(this.pingTimer); clearTimeout(this.copyTimer);
    this.signal.close();
    for (const c of this.clients) { c.up.close(); c.ws.terminate(); }
    await this.store.flush();
  }
}
