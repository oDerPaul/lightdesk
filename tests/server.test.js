import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { App } from '../server/app.js';
import { AudioSources } from '../server/audio-sources.js';
import { buildArtDmx } from '../server/artnet.js';
import { Gatekeeper, assertSecret, defaultAuth } from '../server/auth.js';
import { broadcastOf, networks, resolveOutput } from '../server/network.js';
import { POINTS } from '../server/history.js';
import { createServer } from '../server/http.js';
import { parseSettings, parseShow, patchConflicts } from '../server/schema.js';
import { Store } from '../server/store.js';
import { preset } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lightdesk-'));

async function start(t, dir = tmp(), settings, options = {}) {
  if (settings) fs.writeFileSync(path.join(dir, 'system.json'), JSON.stringify({ settings }));
  const app = new App({ dataDir: dir, presetDir: path.join(root, 'presets'), artnet: Boolean(settings), midi: false, ...options });
  const { server } = createServer({ app, root, tlsDir: path.join(dir, 'tls') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.close(); await app.close(); });
  return { app, dir, port: server.address().port };
}

async function station(port, options, query = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${query}`, options);
  const log = []; const waiting = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw); log.push(m);
    for (const w of [...waiting]) if (w.match(m)) { waiting.splice(waiting.indexOf(w), 1); w.resolve(m); }
  });
  await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  let id = 0;
  const s = {
    ws, log, send: (m) => ws.send(JSON.stringify(m)),
    next: (match) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Zeitüberschreitung')), 3000);
      waiting.push({ match, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    }),
    edit: async (m) => { const n = ++id; const p = s.next((x) => x.t === 'ack' && x.id === n); s.send({ t: 'edit', id: n, ...m }); return p; },
    login: async (secret = '1234') => { const p = s.next((x) => x.t === 'login'); s.send({ t: 'login', secret }); return p; },
  };
  return s;
}

test('ArtDMX-Paket entspricht der Spezifikation', () => {
  const p = buildArtDmx(0x0123, 7, new Uint8Array(512).fill(9));
  assert.equal(p.length, 530);
  assert.equal(p.subarray(0, 8).toString('latin1'), 'Art-Net\0');
  assert.deepEqual([...p.subarray(8, 18)], [0x00, 0x50, 0, 14, 7, 0, 0x23, 0x01, 0x02, 0x00]);
  assert.equal(p[18], 9);
});

test('sendet Art-Net per UDP mit 40 Hz und fortlaufender Sequenz', async (t) => {
  const rx = dgram.createSocket('udp4');
  await new Promise((r) => rx.bind(0, '127.0.0.1', r));
  const packets = [];
  rx.on('message', (m) => packets.push(m));
  await start(t, tmp(), { artnet: { targets: ['127.0.0.1'], port: rx.address().port } });
  await new Promise((r) => setTimeout(r, 300)); packets.length = 0;
  await new Promise((r) => setTimeout(r, 2000)); rx.close();
  assert.ok(packets.length >= 77 && packets.length <= 83, `${packets.length} Pakete in 2 s`);
  for (let i = 1; i < packets.length; i++) assert.equal(packets[i][12], (packets[i - 1][12] % 255) + 1);
});

test('DJ-Modus kann nichts verändern, Edit-Modus erst nach PIN', async (t) => {
  const { app, port } = await start(t); const s = await station(port);
  const before = JSON.stringify([app.show, app.settings]);
  for (const m of [{ op: 'section', section: 'programs', value: [], rev: 1 }, { op: 'settings', value: {} }, { op: 'preset', name: 'club-4rail' },
    { op: 'undo' }, { op: 'secret', type: 'pin', secret: '0000' }, { op: 'test', items: [{ fixtureId: 'h-a1' }] }]) assert.equal((await s.edit(m)).ok, false);
  assert.equal(JSON.stringify([app.show, app.settings]), before); assert.equal(app.engine.tests.size, 0);
  assert.equal((await s.login('9999')).ok, false);
  assert.equal((await s.edit({ op: 'touch' })).ok, false);
  assert.equal((await s.login()).ok, true);
  assert.equal((await s.edit({ op: 'section', section: 'name', value: 'Neu', rev: app.rev })).ok, true);
  assert.equal(app.show.name, 'Neu');
  assert.equal((await s.edit({ op: 'section', section: 'name', value: 'Alt', rev: 1 })).ok, false, 'veralteter Stand');
  assert.equal((await s.edit({ op: 'section', section: 'programs', value: [], rev: app.rev })).ok, false);
  await s.edit({ op: 'undo' }); assert.notEqual(app.show.name, 'Neu');
  s.send({ t: 'lock' }); await s.next((m) => m.t === 'locked');
  assert.equal((await s.edit({ op: 'touch' })).ok, false);
});

test('Zustände erreichen die zweite Station in unter 20 ms', async (t) => {
  const { port } = await start(t); const a = await station(port); const b = await station(port);
  const times = [];
  for (let i = 0; i < 40; i++) {
    const v = i / 100; const t0 = performance.now();
    const p = b.next((m) => m.t === 'state' && m.master === v);
    a.send({ t: 'master', v }); await p; times.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 7));
  }
  times.sort((x, y) => x - y);
  assert.ok(times[20] < 20, `Median ${times[20].toFixed(1)} ms`); t.diagnostic(`Median ${times[20].toFixed(2)} ms, Maximum ${times[39].toFixed(2)} ms`);
});

test('Trennung einer Station lässt gehaltenen Strobe los', async (t) => {
  const { app, port } = await start(t); const s = await station(port); const other = await station(port);
  s.send({ t: 'special', id: 'strobe', on: true }); await other.next((m) => m.t === 'state' && m.specials.length === 1);
  const off = other.next((m) => m.t === 'state' && m.specials.length === 0); s.ws.terminate(); await off;
  assert.equal(app.engine.specials.length, 0);
});

test('unsinnige Nachrichten werden abgewiesen, der Server läuft weiter', async (t) => {
  const { app, port } = await start(t); const s = await station(port);
  for (const raw of ['{', 'null', '[]', '{"t":"master","v":"x"}', '{"t":"master","v":null}', '{"t":"program","id":{"a":1}}', '{"t":"special"}', '{"t":"tempo","bpm":1e999}',
    '{"t":"audio","level":{"bass":"x"}}', '{"t":"overlay","id":"__proto__"}', '{"t":"speed","v":77}']) s.ws.send(raw);
  const p = s.next((m) => m.t === 'pong'); s.send({ t: 'ping', at: 1 }); await p;
  const r = app.engine.runtime();
  assert.equal(r.master, 1); assert.equal(r.speed, 1); assert.ok(Number.isFinite(r.bpm));
});

test('fremde Webseiten und Pfade außerhalb von public werden abgewiesen', async (t) => {
  const { port } = await start(t);
  await assert.rejects(station(port, { origin: 'http://evil.example' }));
  const get = (p) => new Promise((r) => http.get({ host: '127.0.0.1', port, path: p }, (res) => { res.resume(); r(res.statusCode); }));
  assert.equal(await get('/'), 200);
  for (const p of ['/../package.json', '/%2e%2e/data/auth.json', '/..%5cpackage.json', '/shared/../server/app.js', '/shared/..%2fserver/app.js', '/data/auth.json']) assert.equal(await get(p), 404, p);
});

test('Taktgeber: bevorzugte Quelle, Ersatz nach 2 s, Rückkehr ohne Flattern', () => {
  const s = new AudioSources(); const dj = {}; const foh = {};
  s.claim(foh, 'FOH', 'local', 0); assert.equal(s.select('slave', 0), true); assert.equal(s.active.name, 'FOH');
  s.claim(dj, 'DJ', 'slave', 100); s.select('slave', 200); assert.equal(s.active.name, 'FOH', 'erst nach 2 s stabil');
  let now = 200; const play = (ms, ...who) => { for (const end = now + ms; now < end;) { now += 80; who.forEach((c) => s.heard(c, now)); s.select('slave', now); } };
  play(2200, dj, foh); assert.equal(s.active.name, 'DJ'); assert.equal(s.heard(foh, now), false, 'nur eine Quelle zählt');
  play(1500, foh); assert.equal(s.active.name, 'DJ'); play(800, foh); assert.equal(s.active.name, 'FOH');
  play(1000, dj, foh); assert.equal(s.active.name, 'FOH'); play(1500, dj, foh); assert.equal(s.active.name, 'DJ');
  s.drop(dj); s.select('slave', now); assert.equal(s.active.name, 'FOH');
  s.claim(dj, 'DJ', 'slave', now); play(2500, dj, foh); s.select('local', now); assert.equal(s.active.name, 'FOH');
  s.drop(dj); s.drop(foh); assert.equal(s.select('slave', now), true); assert.equal(s.active, null);
});

test('zweite Audioquelle am selben PC verdrängt die erste nicht', async (t) => {
  const { app, port } = await start(t); const a = await station(port); const b = await station(port);
  a.send({ t: 'audioStart', name: 'A' }); await a.next((m) => m.t === 'state' && m.audio?.name === 'A');
  b.send({ t: 'audioStart', name: 'B' }); await b.next((m) => m.t === 'state'); assert.equal(app.sources.active.name, 'A');
  const next = b.next((m) => m.t === 'state' && m.audio?.name === 'B'); a.send({ t: 'audioStop' }); await next;
});

test('Neustart stellt Show und Zustand wieder her', async (t) => {
  const { app, dir } = await start(t);
  app.engine.setProgram('welle'); app.engine.setMaster(0.6); app.replaceShow({ ...app.show, name: 'Mein Club' });
  await app.close();
  const again = await start(t, dir);
  assert.equal(again.app.show.name, 'Mein Club'); assert.equal(again.app.engine.programId, 'welle'); assert.equal(again.app.engine.master, 0.6);
});

test('beschädigte JSON-Datei: Sicherung wird geladen', async () => {
  const dir = tmp(); const store = new Store(dir);
  await store.save('x', { n: 1 }); await store.save('x', { n: 2 });
  fs.writeFileSync(path.join(dir, 'x.json'), '{"n":');
  assert.deepEqual(store.load('x', (v) => v, () => null), { n: 1 });
  assert.ok(fs.existsSync(path.join(dir, 'x.json.broken')));
});

test('PIN-Raten wird pro Gerät gebremst, Geheimnisse werden geprüft', async () => {
  let now = 0; const g = new Gatekeeper(defaultAuth(), () => now);
  const tries = await Promise.all(Array.from({ length: 8 }, () => g.check('0000', 'gast'))); assert.equal(tries.filter((x) => x.wait === 0).length, 5);
  assert.equal((await g.check('1234', 'gast')).ok, false); assert.equal((await g.check('1234', 'technik')).ok, true); now = 31_000; assert.equal((await g.check('1234', 'gast')).ok, true);
  assert.throws(() => assertSecret('pin', '12')); assert.throws(() => assertSecret('pattern', '1123')); assertSecret('pattern', '14789');
});

test('Validierung: Patch, Limits, Adressen', () => {
  const s = preset(); assert.equal(patchConflicts(parseShow(s)).length, 0);
  s.fixtures[1].address = 2; assert.deepEqual(patchConflicts(parseShow(s)), [['Washer A1', 'Washer A2']]);
  s.fixtures[1].address = 511; assert.throws(() => parseShow(s), /512/);
  const l = preset(); l.limits.minPan = 200; assert.throws(() => parseShow(l), /Minimum/);
  assert.throws(() => parseSettings({ artnet: { targets: ['node.local'] } }), /IPv4/);
});

test('Zeitplan: Show gesperrt, Verlängern nur mit PIN, öffnet auch nach Neustart', async (t) => {
  let now = new Date(2027, 0, 5, 22, 0).getTime(); const dir = tmp();
  fs.writeFileSync(path.join(dir, 'system.json'), JSON.stringify({ schedule: { enabled: true, startProgram: 'welle' } }));
  const { app, port } = await start(t, dir, undefined, { wallClock: () => now }); const s = await station(port);
  assert.equal(app.engine.closed.mode, 'cleaning');
  const no = s.next((m) => m.t === 'ack' && !m.ok); s.send({ t: 'program', id: 'kreise' }); await no;
  now = new Date(2027, 0, 5, 23, 0).getTime(); app.updateSchedule();
  assert.equal(app.engine.closed, null); assert.equal(app.engine.programId, 'welle');
  now = new Date(2027, 0, 6, 4, 57).getTime(); app.updateSchedule();
  const extend = async (secret) => { const p = s.next((m) => m.t === 'extend'); s.send({ t: 'extend', secret }); return p; };
  assert.equal((await extend(undefined)).ok, false); assert.equal((await extend('0000')).ok, false); assert.equal(app.plan.warning, true);
  assert.deepEqual([(await extend('1234')).done, app.plan.warning], [true, false]);
  assert.equal((await s.edit({ op: 'touch' })).ok, false, 'Verlängern entsperrt nicht den Edit-Modus');
  now = new Date(2027, 0, 6, 5, 10).getTime(); app.updateSchedule(); assert.equal(app.engine.closed, null);
  now = new Date(2027, 0, 6, 5, 31).getTime(); app.updateSchedule(); assert.equal(app.engine.closed.mode, 'cleaning');
  app.engine.programId = 'kreise'; await app.close();
  now = new Date(2027, 0, 6, 23, 40).getTime();
  const again = await start(t, dir, undefined, { wallClock: () => now });
  assert.equal(again.app.engine.closed, null); assert.equal(again.app.engine.programId, 'welle');
});

test('Lineup wird synchronisiert und als Textdatei gespeichert', async (t) => {
  const { app, dir, port } = await start(t); const a = await station(port); const b = await station(port);
  assert.equal((await a.edit({ op: 'lineup', text: 'x' })).ok, false);
  await a.login(); const p = b.next((m) => m.t === 'lineup'); await a.edit({ op: 'lineup', text: '23:00 – 01:00 DJ Ä' });
  assert.equal((await p).text, '23:00 – 01:00 DJ Ä'); await app.store.flush();
  assert.equal(fs.readFileSync(path.join(dir, 'lineup.txt'), 'utf8'), '23:00 – 01:00 DJ Ä');
});

test('MIDI: Learn, Tasten, Halten, Fader mit Abholen, Abziehen', async (t) => {
  const { app, dir, port } = await start(t); const s = await station(port); await s.login(); const e = app.engine; const midi = app.midi;
  const learn = async (action, target, bytes) => { await s.edit({ op: 'midiLearn', action, target }); midi.receive(bytes); assert.equal(midi.learning, null); };
  await learn('special', 'strobe', [0x90, 36, 100]); assert.equal(e.specials.length, 0, 'Lernen löst nichts aus');
  await learn('cueNext', undefined, [0xb0, 20, 127]); await learn('master', undefined, [0xb0, 7, 10]); await learn('program', 'welle', [0x91, 1, 1]);
  midi.receive([0x80, 36, 0]); midi.receive([0xb0, 20, 0]);
  midi.receive([0x90, 36, 100]); assert.equal(e.specials.length, 1); midi.receive([0x90, 36, 0]); assert.equal(e.specials.length, 0);
  midi.receive([0x90, 36, 100]); midi.releaseAll(); assert.equal(e.specials.length, 0, 'Abziehen lässt los');
  midi.receive([0xb0, 20, 127]); midi.receive([0xb0, 20, 127]); assert.equal(e.cue, 'einzug');
  midi.receive([0xb0, 7, 20]); assert.equal(e.master, 1, 'springt nicht'); midi.receive([0xb0, 7, 127]); midi.receive([0xb0, 7, 64]); assert.ok(Math.abs(e.master - 0.5) < 0.01);
  midi.receive([0x91, 1, 1]); assert.equal(e.programId, 'welle');
  midi.receive([0xf8]); midi.receive([0xe0, 0, 64]);
  await app.store.flush(); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'midi-map.json'), 'utf8')).map.length, 4);
});

test('MIDI-Prozess startet ohne Gerät still', async (t) => {
  const { app } = await start(t, tmp(), undefined, { midi: true });
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(typeof app.midi.available, 'boolean'); assert.ok(Array.isArray(app.midi.ports));
});

test('Mobil: gesperrt, nur freigegebene Bereiche, kein Edit', async (t) => {
  const { app, port } = await start(t); const desk = await station(port); await desk.login();
  const set = (mobile) => desk.edit({ op: 'settings', value: { ...app.settings, mobile } });
  const refused = async (s, m) => { const p = s.next((x) => x.t === 'ack' && !x.ok); s.send(m); return (await p).error; };
  const phone = await station(port, {}, '?role=mobile'); await refused(phone, { t: 'program', id: 'welle' });
  assert.ok(!phone.log.some((m) => ['config', 'state', 'live', 'beat'].includes(m.t)), 'erfährt nichts über die Show');
  const open = phone.next((m) => m.t === 'state'); await set({ enabled: true, dj: false, cues: true }); await open;
  phone.send({ t: 'cue', dir: 1 }); await phone.next((m) => m.t === 'state' && m.cue === 'einzug');
  assert.match(await refused(phone, { t: 'program', id: 'welle' }), /nicht freigegeben/);
  for (const m of [{ t: 'login', secret: '1234' }, { t: 'audioStart' }, { t: 'edit', id: 1, op: 'touch' }]) await refused(phone, m);
  await set({ enabled: true, dj: true, cues: false }); phone.send({ t: 'program', id: 'welle' }); await phone.next((m) => m.t === 'state' && m.program === 'welle');
  await refused(phone, { t: 'cue', dir: 1 });
  const out = phone.next((m) => m.t === 'access' && m.status === 'disabled'); await set({ enabled: false }); await out; await refused(phone, { t: 'program', id: 'kreise' });
});

test('Zugangscode und feste Stationen gelten für jede Seite', async () => {
  const dir = tmp(); const app = new App({ dataDir: dir, presetDir: path.join(root, 'presets'), artnet: false, midi: false });
  const fake = (address, role) => { const log = []; const handlers = {}; app.connect({ readyState: 1, send: (d) => log.push(JSON.parse(d)), on: (k, f) => { handlers[k] = f; }, ping() {}, terminate() {} }, address, role);
    return { log, last: (k) => log.findLast((m) => m.t === k), send: (m) => handlers.message(JSON.stringify(m)) }; };
  await app.setAccessKey('4711');
  assert.equal(fake('127.0.0.1').last('access').status, 'ok');
  const g = fake('::ffff:192.168.1.50'); assert.equal(g.last('access').status, 'key'); assert.equal(g.last('config'), undefined);
  g.send({ t: 'access', secret: '4711' }); await new Promise((r) => setTimeout(r, 300)); const { token } = g.last('access'); assert.ok(token && g.last('config'));
  const again = fake('192.168.1.50'); again.send({ t: 'access', token }); assert.equal(again.last('access').status, 'ok');
  await app.setAccessKey('9999'); assert.equal(again.last('access').status, 'key', 'neuer Code meldet alte Geräte ab');
  await app.setAccessKey(null);
  app.settings = parseSettings({ mobile: { deskIps: ['192.168.1.20'] } });
  assert.equal(fake('192.168.1.20').last('access').mobile, false);
  assert.equal(fake('192.168.1.50', 'desk').last('access').status, 'disabled', 'Handy kann sich nicht als Pult ausgeben');
  await app.close();
});

test('Showfiles: speichern, laden, Sicherungen, Import, Namen', async (t) => {
  const { app, dir, port } = await start(t); await app.store.flush(); app.checkDirty();
  const s = await station(port); await s.login();
  const ls = (d) => fs.readdirSync(path.join(dir, d)); const ok = async (m) => assert.equal((await s.edit(m)).ok, true); const no = async (m) => assert.equal((await s.edit(m)).ok, false);
  assert.deepEqual(ls('shows'), ['Club_Standard.ldshow.json']);
  await ok({ op: 'section', section: 'overlays', value: [], rev: app.rev }); assert.equal(app.dirty, true);
  assert.ok(app.files.load('Club_Standard').overlays.length, 'Datei bleibt bis zum Speichern unverändert');
  await no({ op: 'saveShow', name: 'Club_Standard' }); await ok({ op: 'saveShow', name: 'Fasching_Bühne' });
  assert.deepEqual([app.activeShow, app.dirty, app.files.load('Fasching_Bühne').overlays.length], ['Fasching_Bühne', false, 0]);
  await ok({ op: 'loadShow', name: 'Club_Standard' }); assert.ok(app.show.overlays.length);
  for (let i = 0; i < 8; i++) await ok({ op: 'saveShow' });
  assert.equal(ls('backups').filter((f) => f.startsWith('Club_Standard.')).length, 5);
  await ok({ op: 'section', section: 'statics', value: [], rev: app.rev }); await ok({ op: 'loadShow', name: 'Fasching_Bühne' });
  const unsaved = app.files.backups().find((b) => b.name.startsWith('Club_Standard')); assert.equal(app.files.loadBackup(unsaved.file).statics.length, 0, 'ungespeicherte Arbeit ist gesichert');
  await ok({ op: 'restore', file: unsaved.file }); assert.deepEqual([app.activeShow, app.dirty, app.show.statics.length], ['Club_Standard', true, 0]);
  await ok({ op: 'import', name: 'Fasching_Bühne', value: preset() }); assert.equal(app.activeShow, 'Fasching_Bühne 2');
  await no({ op: 'deleteShow', name: 'Fasching_Bühne 2' }); await ok({ op: 'deleteShow', name: 'Fasching_Bühne' });
  for (const name of ['../x', 'a/b', 'a\\b', 'CON', '', '.x', 'x.', 'a:b']) await no({ op: 'saveShow', name });
  for (const m of [{ op: 'loadShow', name: '../system' }, { op: 'restore', file: '../system.json' }, { op: 'deleteShow', name: '../show' }, { op: 'import', name: 'x', value: {} }]) await no(m);
});

test('alles liegt unter data/, ein kopierter Ordner läuft weiter', async (t) => {
  const { app, dir, port } = await start(t); const s = await station(port); await s.login();
  await s.edit({ op: 'secret', type: 'pattern', secret: '14789' }); await s.edit({ op: 'lineup', text: 'DJ X' }); await s.edit({ op: 'saveShow', name: 'Privatparty' });
  await app.close();
  assert.deepEqual(fs.readdirSync(dir).filter((f) => !f.endsWith('.bak')).sort(), ['backups', 'lineup.txt', 'show.json', 'shows', 'state.json', 'system.json']);
  const copy = tmp(); fs.cpSync(dir, copy, { recursive: true });
  const b = await start(t, copy); const s2 = await station(b.port);
  assert.equal((await s2.login('14789')).ok, true); assert.equal(b.app.activeShow, 'Privatparty'); assert.equal(b.app.dirty, false); assert.equal(b.app.lineup, 'DJ X');
});

test('Netzwerkkarte: Broadcast aus der Subnetzmaske, fehlende Karte legt die Ausgabe nicht lahm', () => {
  assert.equal(broadcastOf('192.168.200.10', '255.255.255.0'), '192.168.200.255'); assert.equal(broadcastOf('2.0.0.10', '255.0.0.0'), '2.255.255.255'); assert.equal(broadcastOf('10.1.5.9', '255.255.252.0'), '10.1.7.255');
  const nets = networks({ lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0' }], Licht: [{ family: 'IPv4', internal: false, address: '192.168.200.10', netmask: '255.255.255.0' }, { family: 'IPv6', internal: false, address: 'fe80::1', netmask: '' }] });
  assert.equal(nets.length, 1);
  assert.deepEqual(resolveOutput({ targets: ['auto'], bindIp: '192.168.200.10' }, nets), { bindIp: '192.168.200.10', targets: ['192.168.200.255'], warning: null });
  assert.equal(resolveOutput({ targets: ['auto'], bindIp: '' }, nets).targets[0], '255.255.255.255');
  const moved = resolveOutput({ targets: ['192.168.200.20'], bindIp: '10.0.0.5' }, nets); assert.equal(moved.bindIp, ''); assert.deepEqual(moved.targets, ['192.168.200.20']); assert.match(moved.warning, /10\.0\.0\.5/);
  assert.deepEqual(parseSettings().artnet.targets, ['auto']);
});

test('BPM-Verlauf: begrenzt, gemittelt, kommt bei jeder Station an', async (t) => {
  const { app, port } = await start(t);
  for (let i = 0; i < POINTS + 5; i++) { app.history.addEnergy(0.2); app.history.addEnergy(0.6); app.history.close({ bpm: 120.04 + i, calm: i % 2 === 0, heard: true }); }
  assert.equal(app.history.points.length, POINTS); assert.deepEqual(app.history.points[0], [125, 0.4, 0, 1]);
  const s = await station(port); const first = s.log.find((m) => m.t === 'history') ?? await s.next((m) => m.t === 'history');
  assert.equal(first.points.length, POINTS);
  const next = s.next((m) => m.t === 'hist'); app.recordHistory(); assert.equal((await next).p[3], 0);
  s.ws.close();
});

test('PIN bestätigen (Vollbild beenden) schaltet das Bearbeiten nicht frei', async (t) => {
  const { port } = await start(t); const s = await station(port);
  const ask = async (secret) => { const p = s.next((m) => m.t === 'verify'); s.send({ t: 'verify', secret }); return (await p).ok; };
  assert.equal(await ask('0000'), false); assert.equal(await ask('1234'), true);
  assert.equal((await s.edit({ op: 'touch' })).ok, false);
  s.ws.close();
});
