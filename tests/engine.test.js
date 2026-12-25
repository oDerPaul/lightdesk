import assert from 'node:assert/strict';
import test from 'node:test';
import { parseShow } from '../server/schema.js';
import { Schedule } from '../server/schedule.js';
import { parseSchedule, parseStageLook } from '../server/schema.js';
import { preset, rig } from './helpers.js';

const HEADS = preset().fixtures.filter((f) => f.id.startsWith('h-')).map((f) => f.id);
const WASHERS = preset().fixtures.filter((f) => f.id.startsWith('w-')).map((f) => f.id);
const lit = (r, id) => r.dmx(id, 0) + r.dmx(id, 1) + r.dmx(id, 2);
const show = (p) => preset()[p].map((x) => x.id);
const PAN = 0; const TILT = 2; const DIM = 5; const COLOR = 7; const GOBO = 8;

test('kein Programm verlässt je die Pan/Tilt-Limits, auch nicht mit individuellen Limits', () => {
  const own = { minPan: 100, maxPan: 110, minTilt: 60, maxTilt: 61 };
  const r = rig({ change: (s) => {
    s.fixtures.find((f) => f.id === 'h-a1').limits = own;
    s.fixtures.find((f) => f.id === 'h-d3').invertPan = true;
    s.specials.find((x) => x.type === 'focus').targets = [{ fixtureId: 'h-b2', pan: 255, tilt: 0 }];
  } });
  const g = r.engine.show.limits;
  const check = () => {
    for (const id of HEADS) {
      const l = id === 'h-a1' ? own : g;
      assert.ok(r.dmx(id, PAN) >= l.minPan && r.dmx(id, PAN) <= l.maxPan, `${id} pan ${r.dmx(id, PAN)}`);
      assert.ok(r.dmx(id, TILT) >= l.minTilt && r.dmx(id, TILT) <= l.maxTilt, `${id} tilt ${r.dmx(id, TILT)}`);
    }
  };
  for (const p of show('programs')) { r.engine.setProgram(p); r.run(20, check); }
  r.engine.setSpecial('discokugel', true, 1); r.run(10, check);
  assert.equal(r.dmx('h-b2', PAN), g.maxPan);
});

test('Köpfe beschleunigen weich und überschreiten nie das Höchsttempo', () => {
  const r = rig({ settings: { motion: { smoothingMs: 350, maxSpeed: 0.6 } } });
  r.engine.setProgram('beat-punkte');
  let prev = null; let prevStep = 0; let maxStep = 0; let maxJerk = 0;
  r.run(60, () => {
    const pos = r.engine.heads.get('h-a1').pan.pos;
    if (prev !== null) {
      const step = pos - prev;
      maxStep = Math.max(maxStep, Math.abs(step)); maxJerk = Math.max(maxJerk, Math.abs(step - prevStep));
      prevStep = step;
    }
    prev = pos;
  });
  assert.ok(maxStep > 0.5, 'bewegt sich');
  assert.ok(maxStep <= 0.6 * 255 * 0.025 + 0.01, `Schritt ${maxStep}`);
  assert.ok(maxJerk < 1.6, `Geschwindigkeitssprung ${maxJerk} DMX-Werte pro Frame`);
});

test('verschärfte Limits: Kopf fährt weich hinein statt zu springen', () => {
  const r = rig();
  r.engine.setProgram('faecher'); r.run(10);
  const s = preset(); s.limits = { minPan: 20, maxPan: 30, minTilt: 20, maxTilt: 30 };
  r.engine.setShow(parseShow(s));
  let last = r.dmx('h-a1', PAN);
  r.run(6, () => { const p = r.dmx('h-a1', PAN); assert.ok(Math.abs(p - last) <= 5); last = p; });
  for (const id of HEADS) assert.ok(r.dmx(id, PAN) >= 20 && r.dmx(id, PAN) <= 30);
});

test('Farb- und Goborad wechseln höchstens einmal pro Phrase', () => {
  const r = rig({ settings: { wheels: { holdBeats: 16 } }, change: (s) => {
    Object.assign(s.programs[0].heads, { colors: ['#ff0000', '#0030ff', '#00ff30'], colorMode: 'cycle', colorBeats: 1 });
  } });
  r.engine.setProgram('floor-chase');
  let changes = 0; let last = null;
  r.run(64, () => { const v = r.dmx('h-a1', COLOR); if (last !== null && v !== last) changes++; last = v; }); // 128 beats
  assert.ok(changes >= 3 && changes <= 8, `${changes} Wechsel`);
});

test('Strobe und Blinder lassen die Räder in Ruhe', () => {
  const r = rig({ change: (s) => { s.specials.find((x) => x.id === 'strobe').mode = 'toggle'; } });
  r.engine.setProgram('kreise'); r.run(6);
  const before = [r.dmx('h-a1', COLOR), r.dmx('h-a1', GOBO)];
  r.engine.setSpecial('strobe', true, 1);
  const seen = new Set();
  r.run(2, () => { assert.deepEqual([r.dmx('h-a1', COLOR), r.dmx('h-a1', GOBO)], before); seen.add(r.dmx('h-a1', DIM)); });
  assert.deepEqual([...seen].sort((a, b) => a - b), [0, 255]);
});

test('Lauflicht wandert von vorne nach hinten im Takt', () => {
  const r = rig({ settings: { fades: { default: 0.5 } } });
  r.engine.setProgram('floor-chase');
  r.run(1);
  const order = [];
  r.run(4, () => {
    const row = [1, 2, 3, 4].findIndex((n) => lit(r, `w-a${n}`) >= 254);
    if (row >= 0 && order.at(-1) !== row) order.push(row);
  });
  const i = order.indexOf(0);
  assert.deepEqual(order.slice(i, i + 5), [0, 1, 2, 3, 0]);
});

test('Overlay färbt Washer, lässt Heads unberührt und läuft ab', () => {
  const r = rig();
  r.engine.setProgram('faecher'); r.run(3);
  const wheel = r.dmx('h-a1', COLOR);
  r.engine.setOverlay('warmweiss'); r.run(2);
  assert.ok(r.dmx('w-a1', 0) > r.dmx('w-a1', 2) && r.dmx('w-a1', 2) > 0);
  assert.equal(r.dmx('h-a1', COLOR), wheel);
  assert.ok(r.engine.state().overlay.remaining < 28500);
  r.run(29);
  assert.equal(r.engine.state().overlay, null);
  assert.equal(r.engine.state().program, 'faecher');
});

test('Special läuft ab und kehrt sanft zum Programm zurück', () => {
  const r = rig();
  r.engine.setProgram('schwenk'); r.run(8);
  r.engine.setSpecial('discokugel', true, 1); r.run(4);
  assert.equal(r.dmx('h-b2', DIM), 255);
  assert.equal(r.dmx('h-b2', COLOR), 0);
  assert.ok(r.dmx('h-a1', DIM) < 20);
  r.run(26.1);
  assert.equal(r.engine.state().specials.length, 0);
  const levels = []; r.run(2, () => levels.push(r.dmx('h-a1', DIM)));
  for (let i = 1; i < levels.length; i++) assert.ok(Math.abs(levels[i] - levels[i - 1]) < 12, 'kein harter Sprung');
  assert.ok(levels.at(-1) > 100);
});

test('Halten endet beim Loslassen, bei Verbindungsabbruch und ohne Lebenszeichen', () => {
  const r = rig(); const active = () => r.engine.state().specials.length;
  r.engine.setSpecial('strobe', true, 1); r.engine.setSpecial('strobe', false, 1); assert.equal(active(), 0);
  r.engine.setSpecial('strobe', true, 1); r.engine.releaseClient(1); assert.equal(active(), 0);
  r.engine.setSpecial('strobe', true, 1); r.run(1.2); assert.equal(active(), 1); r.run(0.5); assert.equal(active(), 0);
  r.engine.setSpecial('strobe', true, 1); r.engine.setSpecial('strobe', true, 2); r.engine.setSpecial('strobe', false, 1); assert.equal(active(), 1);
});

test('Standlicht bleibt bei Programm, Overlay, Strobe, Master 0 und Blackout konstant', () => {
  const r = rig({ change: (s) => {
    s.statics[0].active = true;
    s.statics[0].items = [
      { fixtureId: 'w-a1', level: 0.5, color: '#ff8000', keepOnBlackout: true },
      { fixtureId: 'w-d1', level: 0.5, color: '#ff8000', keepOnBlackout: false },
      { fixtureId: 'h-a1', level: 0.4, color: '#ffffff', pan: 100, tilt: 120, keepOnBlackout: true }];
    s.specials.find((x) => x.id === 'strobe').mode = 'toggle';
  } });
  r.run(4);
  const table = () => [0, 1, 2].map((i) => r.dmx('w-a1', i));
  const head = () => [PAN, TILT, DIM, COLOR, GOBO].map((i) => r.dmx('h-a1', i));
  const want = [128, 64, 0]; const wantHead = head();
  assert.deepEqual(wantHead.slice(0, 3), [100, 120, 102]);
  const check = () => { assert.deepEqual(table(), want); assert.deepEqual(head(), wantHead); };
  for (const p of show('programs')) { r.engine.setProgram(p); r.run(3, check); }
  r.engine.setOverlay('club-bunt'); r.run(3, check);
  r.engine.setSpecial('strobe', true, 1); r.run(2, check);
  r.engine.setMaster(0); r.run(1, check);
  r.engine.setSpecial('blackout', true, 1); r.run(2, check);
  assert.equal(lit(r, 'w-d1'), 0, 'ohne Ausnahme geht es bei Blackout aus');
  for (const id of WASHERS.filter((x) => x !== 'w-a1')) assert.equal(lit(r, id), 0);
});

function music(r, seconds, playing, cb = () => {}) {
  r.run(seconds, (u, i) => {
    if (i % 3 === 0) r.engine.audioLevel({ bass: playing ? 0.8 : 0.05, energy: playing ? 0.9 : 0.3, silent: false });
    if (playing && i % 20 === 0) { r.engine.audioKick(); r.engine.audioBeat(120); }
    cb(u, i);
  });
}
const travel = (r, step) => { let d = 0; let last = null; step(() => { const p = r.engine.heads.get('h-a1').pan.pos; if (last !== null) d += Math.abs(p - last); last = p; }); return d; };

test('Ruhephase: Bewegung verlangsamt sich, Licht bleibt an, der Drop weckt alles auf', () => {
  const r = rig();
  r.engine.setProgram('faecher');
  music(r, 12, true);
  assert.equal(r.engine.state().calm, false);
  const busy = travel(r, (cb) => music(r, 8, true, cb));
  music(r, 3, false); assert.equal(r.engine.state().calm, false, 'noch im Zeitfenster');
  music(r, 5, false); assert.equal(r.engine.state().calm, true);
  let dark = 0;
  const calm = travel(r, (cb) => music(r, 8, false, () => { cb(); if (WASHERS.every((id) => lit(r, id) < 20)) dark++; }));
  assert.ok(calm < busy * 0.3, `ruhig ${calm.toFixed(1)}, normal ${busy.toFixed(1)}`);
  assert.equal(dark, 0);
  music(r, 1.1, true); assert.equal(r.engine.state().calm, false);
});

test('ausgefallenes Audiosignal friert die Show nicht ein', () => {
  const r = rig({ settings: { audio: { signalLossSeconds: 10 } } });
  music(r, 5, true);
  r.run(20, (u, i) => { if (i % 3 === 0) r.engine.audioLevel({ bass: 0, energy: 0, silent: true }); });
  assert.equal(r.engine.state().signal, 'lost'); assert.equal(r.engine.state().calm, false);
  music(r, 5, true); music(r, 6, false); assert.equal(r.engine.state().calm, true);
  r.run(5); // helper died
  assert.equal(r.engine.state().signal, 'off'); assert.equal(r.engine.state().calm, false);
});

test('Auto-Mix wechselt nach der eingestellten Phrase', () => {
  const r = rig({ settings: { autoMix: { beats: 16 } } });
  r.engine.setAutoMix(true); const first = r.engine.programId;
  r.run(7.5); assert.equal(r.engine.programId, first);
  r.run(1); assert.notEqual(r.engine.programId, first);
});

test('Tempo: Tap übersteuert Auto-Sync, Tempofaktor ändert die Phase nicht sprunghaft', () => {
  const r = rig(); r.run(3.3);
  r.engine.setTempo(100, true); assert.equal(r.engine.state().autoSync, false);
  r.engine.audioBeat(150); assert.equal(r.engine.state().bpm, 100);
  r.run(1);
  for (const s of [0.5, 2, 1]) { const a = r.engine.clock.fxPos; r.engine.setSpeed(s); assert.ok(Math.abs(r.engine.clock.fxPos - a) <= 0.5); r.run(2); }
  const frac = (r.engine.clock.fxPos - r.engine.clock.pos) % 1;
  assert.ok(Math.abs(frac - Math.round(frac)) < 1e-6, 'bei 1x wieder auf dem Beat');
});

test('Nebel stoppt beim Beenden und ist zeitlich begrenzt', () => {
  const r = rig({ change: (s) => {
    s.profiles.push({ id: 'fog', name: 'Fog', type: 'fogger', channels: [{ type: 'fog' }] });
    s.fixtures.push({ id: 'fog1', name: 'Fog', profileId: 'fog', universe: 0, address: 500 });
    s.specials.push({ id: 'nebel', name: 'Nebel', type: 'fog', mode: 'toggle', timeout: 0 });
  } });
  r.engine.setSpecial('nebel', true, 1); r.run(1); assert.equal(r.dmx('fog1'), 255);
  r.run(10); assert.equal(r.dmx('fog1'), 0);
  r.engine.setSpecial('nebel', true, 1); r.run(1); r.engine.shutdown(); assert.equal(r.dmx('fog1'), 0);
});

// ---- Bühne & Szenen ----------------------------------------------------------
const STAGE = preset().fixtures.filter((f) => f.zone === 'stage').map((f) => f.id);
const spot = (r, id) => Object.fromEntries(['dim', 'r', 'g', 'b', 'w', 'a', 'uv'].map((k, i) => [k, r.dmx(id, i)]));

test('Bühne läuft mit oder unabhängig, mit eigenem Dimmer', () => {
  const r = rig();
  r.engine.setProgram('floor-chase');
  const range = (s) => { const v = []; r.run(s, () => v.push(r.dmx('s-1', 0))); return Math.max(...v) - Math.min(...v); };
  r.run(3); assert.ok(range(4) > 100, 'folgt dem Floor');
  r.engine.setStageMode('manual'); r.run(2);
  assert.equal(range(4), 0);
  assert.equal(r.dmx('s-1', 0), 255);
  r.engine.setMaster(0); r.run(0.5); assert.equal(r.dmx('s-1', 0), 255); assert.equal(lit(r, 'w-a1'), 0);
  r.engine.setStageMaster(0.5); r.run(0.5); assert.equal(r.dmx('s-1', 0), 128);
  r.engine.setSpecial('strobe', true, 1); assert.equal(range(1), 0, 'Floor-Strobe stört die Bühne nicht'); r.engine.setSpecial('strobe', false, 1);
  r.engine.setSpecial('blackout', true, 1); r.run(1); assert.equal(r.dmx('s-1', 0), 0);
});

test('Szenen: RGBWA+UV, Weiterschalten mit Überblendung, Enden, Rückkehr', () => {
  const r = rig();
  r.engine.setProgram('welle'); r.run(2);
  r.engine.setCue('schwarzlicht'); r.run(3);
  assert.deepEqual(spot(r, 's-1'), { dim: 255, r: 0, g: 0, b: 0, w: 0, a: 0, uv: 255 });
  for (const id of [...WASHERS]) assert.equal(lit(r, id), 0, 'Floor dunkel');
  r.engine.setCue(null); r.run(2); r.engine.stepCue(-1); assert.equal(r.engine.cue, null);
  r.engine.stepCue(1); assert.equal(r.engine.cue, 'einzug');
  r.run(3); r.engine.stepCue(1); assert.equal(r.engine.cue, 'moderation');
  const w = []; r.run(3, () => w.push(r.dmx('s-1', 4)));
  assert.equal(w.at(-1), 255); assert.ok(w[20] > 20 && w[20] < 120, 'sanft');
  for (let i = 1; i < w.length; i++) assert.ok(w[i] >= w[i - 1]);
  for (let i = 0; i < 20; i++) r.engine.stepCue(1);
  assert.equal(r.engine.cue, r.engine.show.scenes.at(-1).id, 'bleibt auf der letzten Szene');
  r.engine.setStageMode('follow'); assert.equal(r.engine.cue, null);
});

test('Szene friert ein weiterlaufendes Floor-Programm beim Überblenden nicht ein', () => {
  const r = rig(); r.engine.setProgram('floor-chase'); r.run(3);
  r.engine.setCue('einzug');
  const v = new Set(); r.run(1, () => v.add(r.dmx('w-a1', 0) + r.dmx('w-a1', 2)));
  assert.ok(v.size > 5);
});

test('Szene mit Weiß/Amber/UV wirkt auch auf reinen RGB-Lampen', () => {
  const r = rig({ change: (s) => { s.scenes[0].items = [{ fixtureId: 'w-a1', color: '#000000', white: 1 }]; } });
  r.engine.setCue('einzug'); r.run(3); assert.equal(lit(r, 'w-a1'), 765);
});

// ---- Zeitplan -----------------------------------------------------------------
const at = (d, h, m = 0) => new Date(2027, 0, d, h, m).getTime(); // 1.1.2027 = Freitag
const plan = (o = {}, s) => new Schedule(parseSchedule({ enabled: true, ...o }), s);

test('Zeitplan über Mitternacht: Vorlauf, offen, Countdown, Nachlauf', () => {
  const s = plan({ after: 'standby' });
  assert.deepEqual([22, 23].map((h) => s.status(at(5, h)).phase), ['before', 'open']);
  assert.equal(s.status(at(5, 22, 59)).closed, 'cleaning');
  assert.equal(s.status(at(6, 4, 54)).warning, false); assert.equal(s.status(at(6, 4, 55)).warning, true);
  assert.equal(s.status(at(6, 5)).closed, 'standby'); assert.equal(s.status(at(6, 5)).phase, 'after');
});

test('Zeitplan: Öffnungstage, Verlängern, früher schließen, manuell öffnen', () => {
  const s = plan({ days: [5, 6] });
  assert.equal(s.status(at(2, 2)).phase, 'open', 'Samstag 2 Uhr gehört zur Freitagnacht');
  assert.equal(s.status(at(4, 23, 30)).closed, 'cleaning', 'Montag zu');
  assert.equal(s.extend(at(2, 3)), false, 'nur während des Countdowns');
  assert.equal(s.extend(at(2, 4, 57)), true); assert.equal(s.status(at(2, 5, 20)).phase, 'open');
  assert.equal(s.extend(at(2, 5, 20)), false); assert.equal(s.status(at(2, 5, 30)).phase, 'after');
  s.closeNow(at(3, 1)); assert.equal(s.status(at(3, 1)).phase, 'after'); assert.equal(s.status(at(8, 23)).phase, 'open');
  s.openNow(at(4, 19)); assert.equal(s.status(at(4, 19)).phase, 'open'); assert.equal(s.status(at(4, 21)).phase !== 'open', true);
  const n = plan(); n.openNow(at(5, 22)); assert.equal(n.status(at(5, 22)).end, at(6, 5), 'geht nahtlos in die Nacht über');
});

test('Putzlicht: sanfter Wechsel, Köpfe geparkt, Programm gesperrt, Öffnung startet Show', () => {
  const r = rig(); r.engine.setProgram('faecher'); r.run(3); r.engine.setMaster(0);
  r.engine.setClosed({ mode: 'cleaning', items: [] }, { fadeMs: 4000 });
  let last = r.dmx('w-a1', 0); r.run(6, () => { const v = r.dmx('w-a1', 0); assert.ok(Math.abs(v - last) < 25); last = v; });
  assert.deepEqual([0, 1, 2].map((i) => r.dmx('w-a1', i)), [153, 144, 132]);
  for (const id of HEADS) { assert.equal(r.dmx(id, DIM), 0); assert.equal(r.dmx(id, PAN), 128, id); }
  r.engine.setClosed(null, { fadeMs: 4000, start: { program: 'welle', autoMix: true } }); r.run(5);
  assert.equal(r.engine.programId, 'welle'); assert.equal(r.engine.master, 1);
  assert.ok(WASHERS.some((id) => lit(r, id) > 100));
  r.engine.setClosed({ mode: 'standby', items: [] }); r.run(1);
  for (const id of WASHERS) assert.equal(lit(r, id), 0); for (const id of STAGE) assert.equal(r.dmx(id, 0), 0);
});

test('Farbwerte der Bühne werden bereinigt', () => {
  assert.deepEqual(parseStageLook({ color: 'x', uv: 5 }), { color: '#ffc890', white: null, amber: null, uv: 1 });
});

// ---- Grundlicht, Floor-Blackout, lange Fades -----------------------------------
const maxStep = (v) => Math.max(...v.slice(1).map((x, i) => Math.abs(x - v[i])));

test('Grundlicht: fünf Sekunden Fahrt und Fade, Bühne frei, sanft zurück', () => {
  const r = rig(); r.engine.setProgram('faecher'); r.run(8);
  const pan = () => r.engine.heads.get('h-a1').pan.pos;
  while (Math.abs(pan() - 128) < 25) r.run(0.1);
  const from = pan(); r.engine.setMood('buehnenprogramm');
  const pos = []; const light = []; r.run(6.5, () => { pos.push(pan()); light.push(r.dmx('w-a1', 0)); });
  assert.ok(Math.abs(pos[80] - 128) > 5 && Math.abs(pos[80] - from) > 2, 'nach 2 s mitten in der Fahrt');
  assert.ok(Math.abs(pos.at(-1) - 128) < 0.2); assert.ok(maxStep(pos) < 1.2, 'langsam, war ' + maxStep(pos)); assert.ok(maxStep(light) < 8);
  assert.deepEqual([0, 1, 2].map((i) => r.dmx('w-a1', i)), [51, 35, 19]);
  r.engine.setCue('schwarzlicht'); r.run(3);
  assert.equal(r.dmx('s-1', 6), 255); assert.equal(r.dmx('w-a1', 0), 51, 'Szene verdunkelt den geparkten Floor nicht');
  r.engine.stepCue(1); r.run(3); assert.equal(r.engine.mood, 'buehnenprogramm');
  r.engine.setMood(null); r.engine.setCue('finale'); const back = []; r.run(7, () => back.push(pan())); assert.ok(maxStep(back) < 1.6);
  r.engine.setMood('ambientelicht'); r.run(1); r.engine.setProgram('welle'); assert.equal(r.engine.mood, null); assert.equal(r.engine.programId, 'welle');
});

test('Floor-Blackout: sanft, Motoren stehen, Bühne und Standlicht leuchten weiter', () => {
  const r = rig({ change: (s) => { s.statics[0].active = true; } });
  r.engine.setProgram('faecher'); r.engine.setCue('gardetanz'); r.engine.show.scenes.find((x) => x.id === 'gardetanz');
  r.engine.setCue('einzug'); r.run(8);
  const stage = JSON.stringify(spot(r, 's-1')); const table = r.dmx('w-a1', 0); assert.ok(table > 0);
  r.engine.setSpecial('floor-blackout', true, 1);
  const v = []; r.run(1.5, () => { v.push(r.dmx('h-a1', DIM)); assert.equal(JSON.stringify(spot(r, 's-1')), stage); });
  assert.ok(v.at(-1) > 40, 'nach der halben Zeit noch nicht dunkel'); assert.ok(maxStep(v) < 12);
  r.run(4); for (const id of HEADS) assert.equal(r.dmx(id, DIM), 0);
  for (const id of WASHERS.filter((x) => !['w-a1', 'w-d1'].includes(x))) assert.equal(lit(r, id), 0);
  assert.equal(r.dmx('w-a1', 0), table);
  assert.ok(travel(r, (cb) => r.run(5, cb)) < 0.05, 'Köpfe stehen');
  r.engine.stepCue(1); r.run(3); assert.equal(r.dmx('s-1', 4), 255, 'Cue läuft weiter');
  r.engine.setCue('finale'); r.run(2);
  r.engine.setSpecial('floor-blackout', false, 1); const up = []; r.run(5, () => up.push(r.dmx('h-a1', DIM))); assert.equal(up.at(-1) > 200, true); assert.ok(maxStep(up) < 12);
});

test('Strobe mitten im langen Fade: sofort da, und der Fade läuft danach weiter', () => {
  const r = rig(); r.engine.setProgram('faecher'); r.run(8); r.engine.setMood('buehnenprogramm'); r.run(1);
  r.engine.setSpecial('strobe', true, 1); r.run(0.025); assert.equal(lit(r, 'w-a1'), 765);
  r.run(0.5); r.engine.setSpecial('strobe', false, 1); r.run(0.5);
  assert.ok(Math.abs(r.engine.heads.get('h-a1').pan.pos - 128) > 1 || r.engine.moves.size > 0, 'Fahrt nicht abgebrochen'); assert.ok(r.engine.moodFade.from, 'Fade nicht abgebrochen');
});

test('Zustandswechsel springen nirgends, auch in beliebiger Folge', () => {
  const r = rig(); let last = null; let seed = 5; const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const pick = (k) => preset()[k][rnd(preset()[k].length)].id;
  for (let i = 0; i < 80; i++) {
    [() => r.engine.setProgram(pick('programs')), () => r.engine.setMood(pick('moods')), () => r.engine.setMood(null), () => r.engine.setCue(pick('scenes')),
      () => r.engine.setSpecial('discokugel', rnd(2) === 1, 1), () => r.engine.setSpecial('floor-blackout', rnd(2) === 1, 1),
      () => r.engine.setClosed(rnd(2) ? { mode: 'cleaning', items: [] } : null, { fadeMs: 5000 })][rnd(7)]();
    r.run(0.2 + rnd(30) / 10, () => { const p = HEADS.map((id) => r.engine.heads.get(id).pan.pos); if (last) p.forEach((x, k) => assert.ok(Math.abs(x - last[k]) < 3.9)); last = p; });
  }
});
