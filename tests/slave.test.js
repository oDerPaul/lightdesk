import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { App } from '../server/app.js';
import { createServer } from '../server/http.js';
import { assertOtherPc, nodeFromEnv, parseNode } from '../server/node.js';
import { parseSystem } from '../server/schema.js';
import { COPY, Slave } from '../server/slave.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lightdesk-'));
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(fn, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (await fn()) return; throw new Error(`Zeitüberschreitung: ${fn}`); }

async function serve(app, dir, port = 0) {
  const { server } = createServer({ app, root, tlsDir: path.join(dir, 'tls') });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  return { app, port: server.address().port, stop: async () => { server.close(); await app.close(); server.closeAllConnections(); } };
}
const master = (dir, port) => serve(new App({ dataDir: dir, presetDir: path.join(root, 'presets'), artnet: false, midi: false, node: parseNode({ role: 'master' }), version: '1' }), dir, port);
const slave = (dir, to, version = '1') => serve(new Slave({ dataDir: dir, node: parseNode({ role: 'slave', master: { host: '127.0.0.1', port: to } }), version }), dir);

async function page(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); const last = {}; const acks = [];
  ws.on('message', (raw) => { const m = JSON.parse(raw); last[m.t] = m; if (m.t === 'ack') acks.push(m); });
  await new Promise((r, no) => { ws.on('open', r); ws.on('error', no); });
  let id = 0;
  const p = { ws, last, send: (m) => ws.send(JSON.stringify(m)),
    ask: async (m, reply = m.t) => { delete last[reply]; p.send(m); await until(() => last[reply]); return last[reply]; },
    edit: async (m) => { const n = ++id; p.send({ t: 'edit', id: n, ...m }); await until(() => acks.some((a) => a.id === n)); return acks.find((a) => a.id === n); } };
  return p;
}

async function pair(t) {
  const md = tmp(); const sd = tmp();
  const all = { md, sd, m: await master(md) };
  all.s = await slave(sd, all.m.port);
  t.after(async () => { await all.s.stop(); await all.m.stop(); });
  all.foh = await page(all.m.port); all.dj = await page(all.s.port);
  await until(() => all.dj.last.state && all.dj.last.config && all.m.app.slaves() === 1);
  return all;
}

test('Bedienung läuft in beide Richtungen, gehaltener Strobe endet mit dem Fenster', async (t) => {
  const { m, foh, dj } = await pair(t);
  dj.send({ t: 'program', id: 'feuer' }); dj.send({ t: 'pool', id: 'rot', on: true });
  await until(() => foh.last.state.program === 'feuer' && foh.last.state.pool.includes('rot') && dj.last.state.program === 'feuer');
  foh.send({ t: 'master', v: 0.4 }); await until(() => dj.last.state.master === 0.4);
  dj.send({ t: 'special', id: 'strobe', on: true }); await until(() => foh.last.state.specials.length === 1);
  dj.ws.terminate(); await until(() => foh.last.state.specials.length === 0);
  assert.equal(m.app.health().slaves, 1); assert.equal(foh.last.state.slaves, 1);
});

test('Bearbeiten am Slave: nur mit PIN, gespeichert am Master, sofort bei allen', async (t) => {
  const { m, s, md, sd, foh, dj } = await pair(t);
  const rev = () => dj.last.config.rev;
  assert.equal((await dj.edit({ op: 'section', section: 'name', value: 'X', rev: rev() })).ok, false);
  assert.equal((await dj.ask({ t: 'login', secret: '9999' })).ok, false);
  assert.equal((await dj.ask({ t: 'login', secret: '1234' })).ok, true);
  assert.equal((await dj.edit({ op: 'section', section: 'name', value: 'Vom DJ-PC', rev: rev() })).ok, true);
  await until(() => foh.last.config.show.name === 'Vom DJ-PC' && dj.last.config.show.name === 'Vom DJ-PC');
  assert.equal((await dj.edit({ op: 'schedule', value: { ...dj.last.config.schedule, warnMinutes: 9 }, rev: rev() })).ok, true);
  assert.equal((await dj.edit({ op: 'lineup', text: 'DJ A', base: '' })).ok, true);
  await until(() => foh.last.lineup.text === 'DJ A' && foh.last.config.schedule.warnMinutes === 9);
  // Both edit at once: the older state is refused instead of overwriting the newer one.
  await foh.ask({ t: 'login', secret: '1234' }); const old = foh.last.config;
  assert.equal((await dj.edit({ op: 'settings', value: { ...old.settings, editLockMinutes: 33 }, rev: rev() })).ok, true);
  assert.equal((await foh.edit({ op: 'settings', value: old.settings, rev: old.rev })).ok, false);
  assert.equal((await foh.edit({ op: 'lineup', text: 'DJ B', base: '' })).ok, false);
  assert.equal(m.app.settings.editLockMinutes, 33); assert.equal(m.app.lineup, 'DJ A');
  await m.app.store.flush(); await s.app.store.flush();
  assert.equal(JSON.parse(fs.readFileSync(path.join(md, 'show.json'))).name, 'Vom DJ-PC');
  assert.equal(fs.existsSync(path.join(sd, 'show.json')), false, 'der Slave speichert keinen eigenen Stand');
  await until(() => fs.existsSync(path.join(sd, 'shows', `${COPY}.ldshow.json`))); // spare copy, for a dead master only
});

test('Trennung: nichts wird gemerkt, PIN geht lokal, danach gilt der Stand des Masters', async (t) => {
  const { m, s, md, sd, dj, foh } = await pair(t); const { port } = m;
  await foh.ask({ t: 'login', secret: '1234' }); await foh.edit({ op: 'secret', type: 'pin', secret: '5678' });
  await dj.ask({ t: 'login', secret: '5678' }); await until(() => !s.app.gate.auth.isDefault);
  dj.send({ t: 'audioStart', name: 'Line-In' }); await until(() => m.app.sources.active?.kind === 'slave');
  await m.stop();
  await until(() => dj.last.link.online === false); assert.equal(s.app.health().masterOnline, false);
  dj.send({ t: 'edit', id: 99, op: 'lineup', text: 'offline' }); dj.send({ t: 'program', id: 'feuer' });
  assert.equal((await dj.ask({ t: 'verify', secret: '1234' })).ok, false);
  assert.equal((await dj.ask({ t: 'verify', secret: '5678' })).ok, true, 'Vollbild beenden geht auch ohne Master');
  delete dj.last.state;
  const again = await master(md, port); t.after(() => again.stop());
  again.app.engine.setProgram('deep-blue');
  await until(() => dj.last.link.online && dj.last.state?.program === 'deep-blue');
  assert.equal(again.app.lineup, ''); await until(() => again.app.sources.active?.name === 'Line-In');
  assert.equal((await dj.edit({ op: 'touch' })).ok, false, 'nach der Trennung wieder gesperrt');
  assert.ok(sd);
});

test('Musik vom Slave: Takt, Genre und Ersatz durch den Master', async (t) => {
  const { m, s, foh, dj } = await pair(t); const e = m.app.engine;
  foh.send({ t: 'audioStart', name: 'FOH' }); dj.send({ t: 'audioStart', name: 'DJ' });
  const level = { bass: 0.8, energy: 0.7, silent: false }; let djOn = true;
  const timer = setInterval(() => { foh.send({ t: 'audio', level }); foh.send({ t: 'audio', beat: 100 }); if (djOn) { dj.send({ t: 'audio', level }); dj.send({ t: 'audio', kick: true }); dj.send({ t: 'audio', beat: 128 }); } }, 80);
  t.after(() => clearInterval(timer));
  await until(() => m.app.sources.active?.kind === 'slave' && Math.abs(e.clock.bpm - 128) < 1); assert.equal(e.remoteGenre, true);
  assert.equal(foh.last.state.audio.fallback, false);
  foh.send({ t: 'genreAuto', on: true }); await until(() => s.app.state.genreAuto);
  s.app.guesser.update = () => 'dnb-neuro'; await until(() => foh.last.state.genre === 'dnb-neuro');
  s.app.guesser.update = () => null;
  djOn = false; await until(() => m.app.sources.active?.kind === 'local' && Math.abs(e.clock.bpm - 100) < 1);
  await until(() => foh.last.state.audio.fallback); assert.equal(e.remoteGenre, false);
  djOn = true; await until(() => m.app.sources.active?.kind === 'slave');
});

test('Zugangscode und feste Stationen gelten auch für Slaves', async (t) => {
  const { m } = await pair(t); const client = { role: 'signal', address: '192.168.200.11' };
  assert.equal(m.app.accessOf(client).status, 'ok');
  m.app.settings = { ...m.app.settings, mobile: { ...m.app.settings.mobile, deskIps: ['192.168.200.12'] } };
  assert.equal(m.app.accessOf(client).status, 'unlisted');
  m.app.settings.mobile.deskIps.push(client.address); assert.equal(m.app.accessOf(client).status, 'ok');
  m.app.settings.mobile.deskIps.length = 0; await m.app.setAccessKey('4711'); assert.equal(m.app.accessOf(client).status, 'key');
});

test('Rolle: alte Installationen sind Master, neue ungewählt, falsche Adressen fallen auf', () => {
  assert.equal(parseSystem({}).node.role, 'master'); assert.equal(parseSystem(null).node.role, null);
  assert.throws(() => parseNode({ role: 'slave' })); assert.throws(() => parseNode({ role: 'slave', master: { host: 'foh' } }));
  const self = parseNode({ role: 'slave', master: { host: '192.168.200.11' } });
  assert.throws(() => assertOtherPc(self, 8090, ['192.168.200.11'])); assertOtherPc(self, 8090, ['192.168.200.10']);
  assert.deepEqual(nodeFromEnv(parseNode(), { LIGHTDESK_MASTER: '192.168.200.10:9000' }), { role: 'slave', master: { host: '192.168.200.10', port: 9000 }, token: null });
});

test('Echter Prozess: ohne Rolle und als Slave kein Art-Net, Rollenwechsel ohne Neustart', async (t) => {
  const rx = dgram.createSocket('udp4'); await new Promise((r) => { rx.bind(0, '127.0.0.1', r); });
  let packets = 0; rx.on('message', () => { packets++; });
  const port = await new Promise((r) => { const x = net.createServer().listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => r(p)); }); });
  const dir = tmp(); const settings = { artnet: { targets: ['127.0.0.1'], port: rx.address().port } };
  fs.writeFileSync(path.join(dir, 'system.json'), JSON.stringify({ role: null, settings }));
  const env = { ...process.env, LIGHTDESK_DATA: dir, LIGHTDESK_PORT: String(port), LIGHTDESK_MIDI: 'off', LIGHTDESK_HOST: '127.0.0.1' };
  delete env.LIGHTDESK_ARTNET; delete env.NODE_TEST_CONTEXT;
  const child = fork(path.join(root, 'server', 'index.js'), { env, stdio: 'ignore' });
  t.after(async () => { rx.close(); if (child.exitCode === null) { child.kill(); await new Promise((r) => { child.once('exit', r); }); } });
  let ready = null; child.on('message', (m) => { ready = m; });
  await until(() => ready); assert.equal(ready.role, null); await wait(500); assert.equal(packets, 0);
  const choose = async (value, pin) => { ready = null; const p = await page(port); if (pin) await p.ask({ t: pin, secret: '1234' }); const r = await p.ask({ t: 'role', value }, 'roleSet'); if (r.ok) await until(() => ready); return r; };
  assert.equal((await choose({ role: 'slave', master: { host: '127.0.0.1', port } })).ok, false, 'eigene Adresse');
  assert.equal((await choose({ role: 'master' })).ok, true); assert.equal(ready.role, 'master'); await until(() => packets > 20);
  assert.equal((await choose({ role: 'slave', master: { host: '127.0.0.1', port: 1 } })).ok, false, 'später nur mit PIN');
  assert.equal((await choose({ role: 'slave', master: { host: '127.0.0.1', port: 1 } }, 'login')).ok, true); assert.equal(ready.role, 'slave');
  await wait(200); packets = 0; await wait(600); assert.equal(packets, 0, 'Slave sendet nichts');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'system.json'))).settings.artnet.targets, ['127.0.0.1'], 'Einstellungen bleiben');
  assert.equal((await choose({ role: 'master' }, 'localLogin')).ok, true); await until(() => packets > 20);
});
