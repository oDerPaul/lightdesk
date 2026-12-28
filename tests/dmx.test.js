import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { App } from '../server/app.js';
import { createServer } from '../server/http.js';
import { parseNode } from '../server/node.js';
import { parseDmxTest, parseProfile, parseShow } from '../server/schema.js';
import { Slave } from '../server/slave.js';
import { restValue, speedValue, valueIn } from '../shared/ranges.js';
import { preset, rig } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lightdesk-'));
const raw = (universe, values, full = false) => parseDmxTest({ universe, values, full });
const STROBE = 6; const COLOR = 7; const GOBO = 8; const ROT = 9;
const headProfile = (s) => s.profiles.find((p) => p.id === s.fixtures.find((f) => f.id === 'h-a1').profileId);
async function until(fn, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => { setTimeout(r, 20); })) if (await fn()) return; throw new Error(`Zeitüberschreitung: ${fn}`); }

test('Testwerte übersteuern nur die gewählten Kanäle, auch bei Blackout', () => {
  const plain = rig(); const r = rig(); const f = r.engine.show.fixtures.find((x) => x.id === 'w-a1');
  for (const x of [plain, r]) { x.engine.setSpecial('blackout', true, 1); x.run(3); }
  r.engine.setDmxTest(1, raw(f.universe, [[f.address, 77], [512, 200]]));
  plain.run(1); r.run(1);
  const want = [...plain.engine.universes.get(f.universe)]; want[f.address - 1] = 77; want[511] = 200;
  assert.deepEqual([...r.engine.universes.get(f.universe)], want);
  assert.equal(r.engine.state().dmxTest, true);
  r.engine.clearTests(1); r.run(1); plain.run(1);
  assert.deepEqual([...r.engine.universes.get(f.universe)], [...plain.engine.universes.get(f.universe)]);
  assert.equal(r.engine.state().dmxTest, false);
});

test('ganzes Universum: alles andere auf 0, Ende gibt es zurück', () => {
  const r = rig(); const u = r.engine.show.fixtures[0].universe;
  r.run(1); r.engine.setDmxTest(1, raw(u, [[5, 9]], true)); r.run(0.1);
  const out = r.engine.universes.get(u); assert.equal(out[4], 9); assert.equal(out.reduce((a, b) => a + b), 9);
  r.engine.setDmxTest(1, raw(u, [], true)); r.run(1); assert.ok(r.engine.universes.get(u).reduce((a, b) => a + b) > 9);
});

test('ungepatchtes Universum wird nach dem Test genullt und dann nicht mehr gesendet', () => {
  const r = rig(); r.engine.setDmxTest(1, raw(40, [[100, 255]])); r.run(0.1);
  assert.equal(r.engine.universes.get(40)[99], 255);
  r.engine.setShow(parseShow(preset())); r.run(0.1); assert.equal(r.engine.universes.get(40)[99], 255, 'übersteht eine Änderung der Show');
  r.engine.clearTests(1); r.run(0.1); assert.equal(r.engine.universes.get(40)[99], 0);
  r.run(2); assert.equal(r.engine.universes.has(40), false);
  r.engine.setDmxTest(1, raw(40, [[1, 255]])); r.run(0.1); assert.equal(r.engine.shutdown().get(40)[0], 0, 'Beenden lässt nichts stehen');
});

test('Head fährt nach dem Test weich zurück in seinen Bereich', () => {
  const r = rig(); const f = r.engine.show.fixtures.find((x) => x.id === 'h-a1');
  r.run(2); r.engine.setDmxTest(1, raw(f.universe, [[f.address, 250]])); r.run(1); assert.equal(r.dmx('h-a1', 0), 250);
  r.engine.clearTests(1); let last = 250; r.run(4, () => { const v = r.dmx('h-a1', 0); assert.ok(Math.abs(v - last) <= 5, `Sprung von ${last} auf ${v}`); last = v; });
  assert.ok(last <= r.engine.show.limits.maxPan);
});

test('Testwerte werden geprüft', () => {
  for (const values of [[[0, 1]], [[513, 1]], [[1, 256]], [[1, -1]], [[1.5, 1]], [7], [[1]]]) assert.throws(() => raw(0, values), JSON.stringify(values));
  assert.throws(() => raw(-1, [[1, 1]]));
});

test('Bereiche: Prüfung, Umwandlung alter Slots, Wert innerhalb eines Bereichs', () => {
  const p = (c) => parseProfile({ id: 'x', name: 'X', channels: [c] }).channels[0];
  assert.deepEqual(p({ type: 'gobo', slots: [{ name: 'Offen', value: 3 }, { name: 'Ring', value: 20 }] }).ranges, [{ min: 3, max: 3, label: 'Offen', type: 'off' }, { min: 20, max: 20, label: 'Ring', type: 'gobo' }]);
  assert.deepEqual(p({ type: 'colorWheel', slots: [{ name: 'Rot', value: 45, color: '#FF0000' }] }).ranges, [{ min: 45, max: 45, label: 'Rot', type: 'color', color: '#ff0000' }]);
  assert.throws(() => p({ type: 'strobe', ranges: [{ min: 9, max: 3 }] })); assert.throws(() => p({ type: 'strobe', ranges: [{ min: 0, max: 256 }] }));
  const c = p({ type: 'strobe', default: 0, ranges: [{ min: 0, max: 5, type: 'strobe' }, { min: 248, max: 255, type: 'off' }] });
  assert.equal(restValue(c), 252); assert.equal(valueIn({ default: 250 }, c.ranges[1]), 250); assert.equal(restValue({ default: 7 }), 7);
  assert.equal(speedValue({ min: 10, max: 20 }, 0), 10); assert.equal(speedValue({ min: 10, max: 20, reverse: true }, 0), 20);
});

test('Engine trifft Strobe aus, Gobo offen, Farbe und Rotation des Geräts', () => {
  const r = rig({ change: (s) => {
    const { channels } = headProfile(s); const set = (i, ranges, def = 0) => Object.assign(channels[i], { ranges, default: def });
    set(STROBE, [{ min: 0, max: 100, type: 'closed', label: 'Zu' }, { min: 200, max: 210, type: 'off', label: 'Aus' }]);
    set(COLOR, [{ min: 0, max: 9, type: 'left', label: 'Regenbogen' }, { min: 10, max: 19, type: 'color', label: 'Weiß', color: '#ffffff' }, { min: 40, max: 49, type: 'color', label: 'Rot', color: '#ff0000' }], 45);
    set(GOBO, [{ min: 0, max: 9, type: 'shake', label: 'Punkte Shake' }, { min: 60, max: 70, type: 'off', label: 'Offen' }, { min: 20, max: 30, type: 'gobo', label: 'Punkte' }]);
    set(ROT, [{ min: 0, max: 10, type: 'off', label: 'Stopp' }, { min: 101, max: 200, type: 'left', label: 'Links', reverse: true }, { min: 201, max: 250, type: 'right', label: 'Rechts' }], 128);
    const base = s.programs[0]; const heads = (o) => ({ ...base.heads, level: 1, colors: ['#ff0000'], colorMode: 'static', colorSource: 'fixed', ...o });
    s.programs = [{ ...base, id: 'a', heads: heads({ gobo: '' }) }, { ...base, id: 'b', heads: heads({ gobo: 'Punkte', goboSpin: -1 }) }, { ...base, id: 'c', heads: heads({ gobo: 'Punkte Shake', goboSpin: 0 }) }];
    s.genres = undefined; s.specials.find((x) => x.id === 'strobe').mode = 'toggle';
  } });
  const now = () => [STROBE, COLOR, GOBO, ROT].map((i) => r.dmx('h-a1', i));
  r.engine.setProgram('a'); r.run(6); assert.deepEqual(now(), [205, 45, 65, 5]);
  r.engine.setSpecial('strobe', true, 1); r.run(0.5, () => assert.equal(r.dmx('h-a1', STROBE), 205)); r.engine.setSpecial('strobe', false, 1);
  r.engine.setProgram('b'); r.run(6); assert.deepEqual(now(), [205, 45, 25, 101], 'links, voll schnell bei umgekehrtem Bereich');
  r.engine.setProgram('c'); r.run(6); assert.deepEqual(now(), [205, 45, 0, 5], 'Shake als Gobo wählbar, Rotation steht');
});

test('DMX-Test vom Slave aus: nur mit PIN, über den Master auf die Leitung, endet mit Sperren und Trennung', async (t) => {
  const rx = dgram.createSocket('udp4'); await new Promise((r) => { rx.bind(0, '127.0.0.1', r); });
  const seen = new Map(); rx.on('message', (p) => { seen.set(p.readUInt16LE(14), p.subarray(18)); });
  const serve = async (app, dir) => {
    const { server } = createServer({ app, root, tlsDir: path.join(dir, 'tls') }); await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    return { app, port: server.address().port, stop: async () => { server.close(); await app.close(); server.closeAllConnections(); } };
  };
  const md = tmp(); const sd = tmp();
  fs.writeFileSync(path.join(md, 'system.json'), JSON.stringify({ role: 'master', settings: { artnet: { targets: ['127.0.0.1'], port: rx.address().port } } }));
  const m = await serve(new App({ dataDir: md, presetDir: path.join(root, 'presets'), midi: false, version: '1' }), md);
  const s = await serve(new Slave({ dataDir: sd, node: parseNode({ role: 'slave', master: { host: '127.0.0.1', port: m.port } }), version: '1' }), sd);
  t.after(async () => { await s.stop(); await m.stop(); rx.close(); });
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`); const last = {}; const acks = new Map(); let id = 0;
  ws.on('message', (x) => { const n = JSON.parse(x); last[n.t] = n; if (n.t === 'ack') acks.set(n.id, n); });
  await until(() => last.state && last.config);
  const dmx = async (values) => { const n = ++id; ws.send(JSON.stringify({ t: 'edit', id: n, op: 'dmx', universe: 7, values })); await until(() => acks.has(n)); return acks.get(n).ok; };
  assert.equal(await dmx([[300, 123]]), false);
  const login = async () => { delete last.login; ws.send(JSON.stringify({ t: 'login', secret: '1234' })); await until(() => last.login?.ok); };
  await login(); assert.equal(await dmx([[300, 123]]), true);
  await until(() => seen.get(7)?.[299] === 123 && last.state.dmxTest);
  assert.equal(await dmx([[300, 999]]), false); assert.equal(m.app.engine.dmxTests.size, 1);
  ws.send(JSON.stringify({ t: 'lock' })); await until(() => seen.get(7)[299] === 0 && !last.state.dmxTest);
  await login(); await dmx([[300, 50]]); await until(() => seen.get(7)[299] === 50);
  ws.terminate(); await until(() => seen.get(7)[299] === 0);
});
