import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { foldTempo } from '../server/genre.js';
import { lightLevel } from '../server/effects.js';
import { parseSettings, parseShow } from '../server/schema.js';
import { Schedule } from '../server/schedule.js';
import { parseSchedule, parseStageLook } from '../server/schema.js';
import { BeatDetector } from '../shared/beat-detector.js';
import { traits } from '../server/mix.js';
import { club, preset, rig } from './helpers.js';

const HEADS = preset().fixtures.filter((f) => f.id.startsWith('h-')).map((f) => f.id);
const WASHERS = preset().fixtures.filter((f) => f.id.startsWith('w-')).map((f) => f.id);
const lit = (r, id) => r.dmx(id, 0) + r.dmx(id, 1) + r.dmx(id, 2);
const show = (p) => preset()[p].map((x) => x.id);
/** Without the breathing on the beat, for tests that look for jumps. */
const still = (s) => { for (const g of s.genres) g.groove = 0; };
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

test('Overlay ohne Heads färbt Washer, lässt Heads unberührt und läuft ab', () => {
  const r = rig({ change: (x) => { x.overlays.find((o) => o.id === 'warmweiss').includeHeads = false; } });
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
  const r = rig({ change: still });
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
  assert.ok(calm > 5 && calm < busy * 0.45, `ruhig ${calm.toFixed(1)}, normal ${busy.toFixed(1)}`);
  assert.equal(dark, 0);
  music(r, 1.1, true); assert.equal(r.engine.state().calm, false);
});

test('Audio-Gain: Automatik an, Regler übernimmt, Knopf schaltet zurück', () => {
  const r = rig(); assert.equal(r.engine.state().audioAuto, true);
  r.engine.audioLevel({ bass: 0.6, energy: 0.6, silent: false, gain: -8.4 });
  r.engine.setAudioAuto(false); assert.equal(r.engine.state().audioGain, -8, 'der gefundene Wert bleibt stehen');
  r.engine.setAudioAuto(true); r.engine.setAudioGain(99); assert.deepEqual([r.engine.state().audioAuto, r.engine.state().audioGain], [false, 24]);
  assert.equal(r.engine.runtime().audioGain, 24, 'wird gespeichert');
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
  const r = rig({ change: (s) => { still(s); s.statics[0].active = true; } });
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

const washRgb = (r, id) => [0, 1, 2].map((i) => r.dmx(id, i));

test('Farb-Pool: Pool-Programme nutzen nur aktive Farben, feste Programme bleiben unberührt', () => {
  const r = rig({ runtime: { pool: ['rot'] } });
  const only = (check, seconds = 12) => r.run(seconds, () => { for (const id of WASHERS) { const [R, G, B] = washRgb(r, id); if (R + G + B > 40) check(R, G, B); } });
  r.engine.setProgram('w-schachbrett'); r.run(6);
  only((R, G, B) => assert.ok(R > 5 * Math.max(G, B, 1), 'nur Rot erlaubt'));
  r.engine.setPool('blau', true); r.engine.setPool('rot', false); r.run(2);
  only((R, G, B) => assert.ok(B > 5 * Math.max(R, 1), 'nur Blau erlaubt'));
  r.engine.setPool('blau', false); assert.deepEqual(r.engine.state().pool, ['blau'], 'die letzte Farbe bleibt an');
  r.engine.setPool('unbekannt', true); assert.deepEqual(r.engine.state().pool, ['blau']);
  r.engine.setPool('weiss', true); r.run(2);
  const seen = new Set(); only((R, G, B) => seen.add(R > 200 ? 'weiss' : R < 30 ? 'blau' : 'mix')); assert.ok(seen.has('weiss') && seen.has('blau'));
  r.engine.setProgram('feuer'); r.run(6);
  only((R, G, B) => assert.ok(R > B, 'Feuer bleibt rot'));
});

test('Farb-Override färbt alles inklusive Heads und springt nach der Zeit zurück', () => {
  const r = rig({ runtime: { pool: ['blau'] } });
  r.engine.setProgram('kreise'); r.run(8);
  const wheel = r.dmx('h-a1', COLOR);
  r.engine.setOverlay('rot'); r.run(2);
  assert.notEqual(r.dmx('h-a1', COLOR), wheel);
  r.run(5, () => { for (const id of WASHERS) { const [R, , B] = washRgb(r, id); assert.ok(R >= B); } });
  r.run(15);
  assert.equal(r.engine.state().overlay, null); assert.equal(r.dmx('h-a1', COLOR), wheel);
});

test('Bereiche: nur Washer, nur Heads und Weiß halten, was sie versprechen', () => {
  const r = rig();
  for (const p of r.engine.show.programs) {
    if (p.category === 'combo') continue;
    r.engine.setProgram(p.id); r.run(6);
    let washers = 0; let heads = 0;
    r.run(20, () => {
      for (const id of WASHERS) { const c = washRgb(r, id); washers = Math.max(washers, ...c); if (p.category === 'white') assert.ok(Math.max(...c) - Math.min(...c) < 50, `${p.name} ist nicht weiß`); }
      for (const id of HEADS) heads = Math.max(heads, r.dmx(id, DIM));
    });
    if (p.category === 'wash') { assert.ok(washers > 200, p.name); assert.equal(heads, 0, p.name); }
    if (p.category === 'heads') { assert.equal(washers, 0, p.name); assert.ok(heads > 150, p.name); }
  }
});

test('Einzelblitze treffen je Beat genau eine Lampe, nie zweimal dieselbe', () => {
  const l = { type: 'accent', direction: 'front-back', beats: 1, tail: 0.5, min: 0 };
  let last = -1;
  for (let beat = 0; beat < 300; beat++) {
    const on = Array.from({ length: 16 }, (_, i) => i).filter((i) => lightLevel(l, { i, n: 16, row: 0, rows: 4, rail: 0, rails: 4 }, beat + 0.01) > 0.5);
    assert.equal(on.length, 1); assert.notEqual(on[0], last); last = on[0];
  }
});

test('Diagonal-Sweep läuft von Ecke zu Ecke', () => {
  const l = { type: 'chase', direction: 'diagonal', beats: 1, tail: 0, min: 0 };
  for (let step = 0; step < 7; step++) for (let row = 0; row < 4; row++) for (let rail = 0; rail < 4; rail++) assert.equal(lightLevel(l, { row, rail, rows: 4, rails: 4 }, step + 0.5), row + rail === step ? 1 : 0);
});

test('Programme: alte Shows ohne Bereich bleiben gültig, Bereiche sind begrenzt', () => {
  const s = preset(); s.programs = s.programs.slice(0, 3).map(({ category: _c, ...p }) => { delete p.wash.colorSource; return p; });
  const p = parseShow(s).programs[0]; assert.equal(p.category, 'combo'); assert.equal(p.wash.colorSource, 'fixed');
  s.programs = Array.from({ length: 17 }, (_, i) => ({ id: `p${i}`, name: 'x' })); assert.throws(() => parseShow(s), /höchstens 16/);
});

const bright = (r, ids, off, min) => ids.filter((id) => (off === null ? lit(r, id) : r.dmx(id, off)) >= min).length;

test('Ruhephase dünnt aus: rotes Grundlicht, wenige weiße Beams, lange Pause fast dunkel, Drop auf voller Fläche', () => {
  const r = rig({ settings: { calm: { breakSeconds: 12 } } });
  r.engine.setProgram('sommer'); music(r, 8, true);
  music(r, 11, false);
  assert.equal(r.engine.state().calm, true);
  assert.equal(bright(r, HEADS, DIM, 30), 3, 'drei Beams'); assert.equal(bright(r, HEADS, DIM, 1), 3);
  for (const id of WASHERS) { const [R, G, B] = washRgb(r, id); assert.ok(R > 20 && R < 70 && G < 12 && B < 12, `${id} schwach rot: ${R},${G},${B}`); }
  music(r, 16, false);
  assert.equal(bright(r, HEADS, DIM, 30), 2, 'zwei Beams beim DJ'); assert.ok(HEADS.filter((id) => r.dmx(id, DIM) > 30).every((id) => id.endsWith('3')));
  assert.ok(WASHERS.every((id) => lit(r, id) < 15));
  music(r, 2, true);
  assert.equal(r.engine.state().calm, false);
  assert.equal(bright(r, HEADS, DIM, 150), HEADS.length); assert.equal(bright(r, WASHERS, null, 150), WASHERS.length);
});

test('Ruhephase schaltet nichts ein, was das Programm auslässt', () => {
  const r = rig(); r.engine.setProgram('w-diagonal'); music(r, 8, true); music(r, 14, false);
  assert.equal(r.engine.state().calm, true); assert.equal(bright(r, HEADS, DIM, 1), 0);
});

test('Washer und Heads getrennt: eigenes Programm, eigener Override, eigener Dimmer', () => {
  const r = rig();
  r.engine.setProgram('feuer'); r.run(6);
  r.engine.setProgram('x-beams', 'heads'); r.run(6);
  assert.deepEqual([r.engine.state().program, r.engine.state().headProgram], ['feuer', 'x-beams']);
  assert.ok(bright(r, WASHERS, null, 30) > 0); assert.ok(bright(r, HEADS, DIM, 50) > 0);
  r.engine.setAutoMix(true); r.run(70);
  assert.equal(r.engine.state().headProgram, 'x-beams', 'gehaltene Heads bleiben'); assert.notEqual(r.engine.state().program, 'feuer');
  r.engine.setAutoMix(false); r.engine.setProgram('deep-blue'); r.run(6);
  assert.equal(r.engine.state().headProgram, 'deep-blue'); assert.deepEqual(r.engine.state().held, { wash: false, heads: false });
  r.engine.setOverlay('rot', 'wash'); r.run(2); assert.deepEqual(r.engine.state().overlays, { wash: 'rot', heads: null });
  r.engine.setOverlay('weiss', 'heads'); r.run(2); assert.deepEqual(r.engine.state().overlays, { wash: 'rot', heads: 'weiss' });
  r.run(20); assert.deepEqual(r.engine.state().overlays, { wash: null, heads: null });
  r.engine.setLayerMaster('heads', 0); r.run(1); assert.equal(bright(r, HEADS, DIM, 1), 0); assert.ok(bright(r, WASHERS, null, 20) > 0);
  r.engine.setLayerMaster('heads', 1); r.engine.setLayerMaster('wash', 0); r.run(1); assert.equal(bright(r, WASHERS, null, 1), 0); assert.ok(bright(r, HEADS, DIM, 50) > 0);
});

test('Pause friert eine Ebene ein, die andere läuft weiter', () => {
  const r = rig(); r.engine.setProgram('beat-punkte'); r.run(8);
  r.engine.setPause('heads', true); r.run(3);
  const still = HEADS.map((id) => [r.dmx(id, PAN), r.dmx(id, TILT), r.dmx(id, DIM)].join());
  const seen = new Set();
  r.run(10, () => { seen.add(WASHERS.map((id) => lit(r, id) > 100).join()); assert.deepEqual(HEADS.map((id) => [r.dmx(id, PAN), r.dmx(id, TILT), r.dmx(id, DIM)].join()), still); });
  assert.ok(seen.size > 1, 'Washer laufen');
  r.engine.setPause('heads', false); r.run(6); assert.notDeepEqual(HEADS.map((id) => [r.dmx(id, PAN), r.dmx(id, TILT), r.dmx(id, DIM)].join()), still);
});

test('Farben wechseln in Phrasen, nicht auf jeden Schlag', () => {
  const r = rig(); r.engine.setProgram('red-blue'); r.run(6);
  let last = null; const changes = []; let i = 0;
  r.run(60, () => { i++; const [R, , B] = washRgb(r, 'w-a1'); const now = R > 2 * B ? 'rot' : B > 2 * R ? 'blau' : last; if (last && now !== last) changes.push(i / 40); last = now; });
  assert.ok(changes.length >= 3 && changes.length <= 4, `${changes.length} Wechsel`);
  for (let k = 1; k < changes.length; k++) assert.ok(Math.abs(changes[k] - changes[k - 1] - 16) < 0.6, 'alle 32 Beats');
});

/** Music with a given tempo, kicks per beat and bass amount. */
function style(r, seconds, { bpm, kicks, bass }) {
  let next = 0; let beat = 0; let t = 0;
  r.run(seconds, (u, i) => {
    t += 0.025;
    if (i % 3 === 0) r.engine.audioLevel({ bass, energy: 0.8, silent: false });
    if (t >= next) { next += 60 / bpm / kicks; r.engine.audioKick(); }
    if (t >= beat) { beat += 60 / bpm; r.engine.audioBeat(bpm); }
  });
}

test('Auto-Genre erkennt den Stil, auch bei halbem Tempo, und schaltet nicht hektisch', () => {
  for (const [want, s] of [['house', { bpm: 126, kicks: 1, bass: 0.7 }], ['hardtekk', { bpm: 170, kicks: 1, bass: 0.8 }], ['dnb-neuro', { bpm: 174, kicks: 0.6, bass: 0.8 }], ['dnb-chill', { bpm: 172, kicks: 0.6, bass: 0.4 }], ['dnb-neuro', { bpm: 87, kicks: 1.2, bass: 0.8 }], ['disco', { bpm: 110, kicks: 1, bass: 0.7 }], ['mix', { bpm: 105, kicks: 0.5, bass: 0.7 }]]) {
    const r = rig(); r.engine.setGenreAuto(true); if (want === 'mix') { r.engine.genreId = 'house'; }
    style(r, 60, s); assert.equal(r.engine.state().genre, want, JSON.stringify([s, r.engine.music()]));
  }
  const r = rig(); r.engine.setGenreAuto(true); let changes = 0; let last = r.engine.genreId;
  for (let i = 0; i < 20; i++) { style(r, 8, i % 2 ? { bpm: 126, kicks: 1, bass: 0.7 } : { bpm: 172, kicks: 1, bass: 0.8 }); if (r.engine.genreId !== last) { changes++; last = r.engine.genreId; } }
  assert.ok(changes <= 3, `${changes} Wechsel in 160 s`);
  r.engine.setGenre('dnb-chill'); assert.equal(r.engine.state().genreAuto, false, 'Handwahl schaltet die Automatik ab');
  style(r, 60, { bpm: 126, kicks: 1, bass: 0.7 }); assert.equal(r.engine.state().genre, 'dnb-chill');
});

test('Halbes und doppeltes Tempo werden auf den Bereich des Genres gefaltet', () => {
  const a = { minBpm: 145, maxBpm: 200 };
  assert.deepEqual([170, 85, 126, 340].map((b) => foldTempo(b, a)), [1, 2, 1, 0.5]); assert.equal(foldTempo(85, null), 1);
});

test('Genre wählt passende Programme und eigene Ruhephasen; Auto-Mix bleibt darin', () => {
  const r = rig(); r.engine.setGenre('dnb-neuro');
  assert.equal(r.engine.state().program, 'dnb-neuro'); assert.equal(r.engine.calm.motionSpeed, 0.1); assert.equal(r.engine.calm.beams, 2);
  r.engine.setAutoMix(true); const allowed = r.engine.genre.programs;
  for (let i = 0; i < 5; i++) { r.run(66); assert.ok(allowed.includes(r.engine.state().program)); }
  r.engine.setProgram('feuer'); assert.equal(r.engine.state().program, 'feuer', 'der DJ darf trotzdem alles wählen');
  r.engine.setGenre('mix'); assert.equal(r.engine.calm.motionSpeed, r.engine.settings.calm.motionSpeed);
});

test('Peak hebt das Licht an und endet von selbst', () => {
  const r = rig(); r.engine.setGenre('house'); r.engine.setProgram('deep-red'); r.run(10);
  const sum = () => { let s = 0; r.run(4, () => { for (const id of WASHERS) s += lit(r, id); }); return s; };
  const before = sum(); r.engine.setPeak(true); r.run(3); assert.ok(sum() > before * 1.3); r.run(20);
  assert.equal(r.engine.state().peak, null);
});

test('Automatische Akzente: nur kurz, mit Abstand, nie in Ruhephasen und abschaltbar', () => {
  const count = (settings) => {
    const r = rig({ settings }); r.engine.setGenre('hardtekk'); let on = 0; let bursts = 0; let was = false; let longest = 0; let len = 0;
    const watch = () => { const a = Boolean(r.engine.accent); if (a) { on++; len++; assert.equal(r.engine.calmActive, false); } else len = 0; longest = Math.max(longest, len); if (a && !was) bursts++; was = a; };
    music(r, 60, true, watch); music(r, 10, false, watch); music(r, 5, true, watch);
    return { bursts, longest: longest * 25 };
  };
  const a = count({}); assert.ok(a.bursts >= 3 && a.bursts <= 6, JSON.stringify(a)); assert.ok(a.longest <= 1025);
  assert.equal(count({ accents: false }).bursts, 0);
});

/** Real sound through the detector into the engine, both on the same clock. */
function play(r, opts) {
  const pcm = club(opts); const d = new BeatDetector(44100); const log = []; let from = 0;
  r.run(opts.seconds, (u, i) => {
    const to = Math.round((i + 1) * 1102.5);
    for (const e of d.process(pcm.subarray(from, to))) { if (e.type === 'level') r.engine.audioLevel(e); else if (e.type === 'kick') r.engine.audioKick(); else r.engine.audioBeat(e.bpm); }
    from = to; log.push(r.engine.calmActive);
  });
  return log;
}

test('Vom Ton bis zur Ruhephase: laut, übersteuert, leise und mit Pegelsprung bleibt der Beat, nur der Breakdown wird ruhig', () => {
  const calm = { bassThreshold: 0.93 }; // from the club test, when only the end of the scale was left
  for (const o of [{}, { level: () => 3, clip: true }, { level: () => 0.01 }, { bpm: 170, drive: 5 }, { level: (t) => (t < 20 ? 0.6 : 0.17) }, { level: (t) => (t < 20 ? 0.17 : 0.6) }]) {
    const log = play(rig({ settings: { calm } }), { bpm: 128, seconds: 36, ...o });
    assert.equal(log.slice(5 * 40).filter(Boolean).length, 0, `Ruhephase trotz Beat: ${JSON.stringify(o)}`);
  }
  for (const parts of [{ kick: 0, bass: 0 }, { kick: 0 }]) {
    const log = play(rig({ settings: { calm } }), { bpm: 128, seconds: 36, parts: (t) => (t > 14 && t < 28 ? parts : {}) });
    assert.ok(log.slice(20 * 40, 28 * 40).every(Boolean), 'Breakdown'); assert.ok(log.slice(30 * 40).every((x) => !x), 'Drop');
  }
});

test('Ruhephase: die wenigen Beams wandern langsam und fließend und behalten ihre Farbe', () => {
  const r = rig(); r.engine.setProgram('red-blue'); music(r, 8, true); music(r, 14, false);
  const on = HEADS.filter((id) => r.dmx(id, DIM) > 30); assert.ok(on.length >= 2 && on.length <= 4);
  const at = () => on.map((id) => r.engine.heads.get(id).pan.pos); const first = at(); let last = first; let fastest = 0; let way = 0;
  music(r, 9, false, () => { const p = at(); p.forEach((x, i) => { fastest = Math.max(fastest, Math.abs(x - last[i])); way += Math.abs(x - last[i]); }); last = p; });
  assert.ok(way / on.length > 6, `Weg ${way / on.length}`); assert.ok(fastest < 0.6, `Tempo ${fastest}`);
  assert.ok(on.every((id) => r.dmx(id, COLOR) > 0), 'nicht weiß');
});

test('House und Mix laufen sichtbar im Takt, mit jedem Programm des Auto-Mix', () => {
  for (const genre of ['house', 'mix']) {
    const r = rig(); r.engine.setGenre(genre);
    const list = r.engine.genre.programs.length ? r.engine.genre.programs : r.engine.show.programs.filter((p) => p.auto).map((p) => p.id);
    for (const id of list) {
      r.engine.setProgram(id); music(r, 8, true);
      const w = r.engine.programOf('wash').wash.level > 0; const ids = w ? WASHERS : HEADS; const level = (x) => (w ? lit(r, x) : r.dmx(x, DIM));
      const seen = ids.map(() => ({ lo: Infinity, hi: 0 }));
      music(r, 4, true, () => ids.forEach((x, i) => { const v = level(x); seen[i].lo = Math.min(seen[i].lo, v); seen[i].hi = Math.max(seen[i].hi, v); }));
      const swing = seen.reduce((sum, x) => sum + (x.hi ? 1 - x.lo / x.hi : 0), 0) / ids.length;
      assert.ok(swing > 0.25, `${genre} / ${id}: Hub nur ${swing.toFixed(2)}`);
    }
  }
});

test('Auto-Mix wechselt Art, Muster und Farbe, wiederholt nichts schnell und klebt nicht auf weißen Heads', () => {
  for (const genre of ['mix', 'house']) {
    const r = rig({ settings: { autoMix: { beats: 16 } } }); r.engine.setGenre(genre); r.engine.setAutoMix(true);
    const run = []; let last = r.engine.programId;
    r.run(8 * 30 + 1, () => { if (r.engine.programId !== last) { last = r.engine.programId; run.push(r.engine.programOf('wash')); } });
    assert.ok(run.length >= 28, `${run.length}`); const t = run.map(traits); const kinds = new Set(t.map((x) => x.kind));
    assert.deepEqual([...kinds].sort(), ['both', 'heads', 'wash']); assert.ok(new Set(run.map((p) => p.id)).size >= (genre === 'mix' ? 22 : 13));
    run.forEach((p, i) => assert.ok(!run.slice(Math.max(0, i - 6), i).includes(p), `${p.name} zu früh wieder`));
    assert.ok(t.filter((x, i) => i && x.kind === t[i - 1].kind).length <= 14); assert.ok(t.filter((x, i) => i && x.pattern === t[i - 1].pattern).length <= 3);
    assert.ok(t.filter((x) => x.whiteHeads).length <= 1);
  }
});

test('Headlight: alle Floor-Heads offen und weiß, Washer gedimmt, danach sanft zurück', () => {
  const r = rig(); r.engine.setProgram('cyber'); r.run(8);
  r.engine.setSpecial('headlight', true, 1); r.run(2);
  for (const id of HEADS) { assert.equal(r.dmx(id, DIM), 255); assert.equal(r.dmx(id, COLOR), 0); }
  assert.ok(WASHERS.every((id) => Math.max(r.dmx(id, 0), r.dmx(id, 1), r.dmx(id, 2)) <= 92));
  r.engine.setSpecial('discokugel', true, 1); assert.deepEqual(r.engine.state().specials.map((x) => x.id), ['discokugel']);
});

test('Shows der Version 1: neue Programme und Werte kommen dazu, eigene Änderungen bleiben', () => {
  const old = () => JSON.parse(fs.readFileSync(new URL('./show-v1.json', import.meta.url), 'utf8'));
  assert.deepEqual(parseShow(old()), parseShow(preset()), 'die mitgelieferte Show ist das Ergebnis der Umstellung');
  const s = old(); const by = (l, id) => l.find((x) => x.id === id);
  by(s.genres, 'house').speed = 0.4; by(s.genres, 'house').programs = ['feuer']; by(s.programs, 'faecher').heads.colors = ['#00ff00']; s.programs = s.programs.filter((p) => p.id !== 'welle');
  const n = parseShow(s); const g = by(n.genres, 'house');
  assert.deepEqual([g.speed, g.programs, g.fade], [0.4, ['feuer'], 3]); assert.deepEqual(by(n.programs, 'faecher').heads.colors, ['#00ff00']); assert.equal(by(n.programs, 'welle'), undefined);
  const again = parseShow({ ...n, programs: n.programs.filter((p) => p.id !== 'w-puls') }); assert.equal(by(again.programs, 'w-puls'), undefined, 'Gelöschtes kommt nicht wieder');
  const settings = parseSettings({ calm: { beams: 2, breakBeams: 1, bassThreshold: 0.93 }, editLockMinutes: 10 });
  assert.deepEqual([settings.calm.beams, settings.calm.breakBeams, settings.calm.bassThreshold, settings.editLockMinutes], [3, 2, 0.3, 60]);
  assert.equal(parseSettings({ ...settings, editLockMinutes: 10 }).editLockMinutes, 10, 'nur einmal');
});

const CLUB = { density: 0.5, wash: 0.45, heads: 0.6 };
const glow = (r, head) => r.engine.rig.filter((x) => x.head === head && !x.stage && x.p.type !== 'fogger').filter((x) => r.engine.scene.get(x.f.id).l > 0.02);

test('Normalbetrieb: kein Programm nutzt mehr als die erlaubten Lampen und das erlaubte Licht', () => {
  assert.deepEqual(parseSettings({}).look, CLUB);
  assert.deepEqual(preset().programs.filter((p) => p.wash.formation === 'all' || p.heads.formation === 'all').map((p) => p.id), ['disco-fever', 'disco-boden', 'disco-neon'], 'nur Disco darf den ganzen Raum');
  for (const p of preset().programs.filter((x) => x.wash.formation !== 'all')) {
    const r = rig({ settings: { look: CLUB } }); r.engine.setProgram(p.id); r.run(7);
    let wash = 0; let heads = 0; let dark = 0; let level = [0, 0];
    r.run(16, (_, i) => {
      if (r.engine.layerFade.wash.from || r.engine.layerFade.heads.from) return; // while a phrase changes both pictures overlap
      const a = glow(r, false).length; const b = glow(r, true).length; wash = Math.max(wash, a); heads = Math.max(heads, b); dark = a + b ? 0 : dark + 1; assert.ok(dark < 30, `${p.id} bleibt dunkel`);
      for (const x of r.engine.rig.filter((q) => !q.stage && q.p.type !== 'fogger')) level[+x.head] = Math.max(level[+x.head], r.engine.scene.get(x.f.id).l);
    });
    assert.ok(wash <= 8, `${p.id}: ${wash} Washer`); assert.ok(heads <= 6, `${p.id}: ${heads} Heads`); assert.ok(level[0] <= 0.451 && level[1] <= 0.601, `${p.id}: ${level}`);
  }
});

test('Dichte: Regler wirkt, Genre geht vor, 100 % hebt die Begrenzung auf, Drop und Peak nutzen alles', () => {
  const max = (r, head, s = 8) => { let m = 0; r.run(s, () => { m = Math.max(m, glow(r, head).length); }); return m; };
  const at = (density, change) => { const r = rig({ change, settings: { look: { density, wash: 1, heads: 1 } } }); r.engine.setProgram('faecher'); r.run(6); return r; };
  assert.equal(max(at(1), true), 12); assert.ok(max(at(0.2), true) <= 4, 'auch beim Wechsel höchstens zwei Bilder'); assert.ok(max(at(0.5), true, 1) <= 6);
  assert.equal(max(at(0.2, (s) => { s.genres[0].look = { density: 1 }; }), true), 12);
  const r = rig({ settings: { look: CLUB } }); r.engine.setProgram('faecher'); r.run(6);
  r.engine.setPeak(true); r.run(2); assert.equal(glow(r, true).length, 12); assert.equal(glow(r, false).length, 16);
  r.engine.setPeak(false); r.run(4); assert.ok(glow(r, true).length <= 6);
  music(r, 8, true); music(r, 8, false); let full = 0; music(r, 3, true, () => { full = Math.max(full, glow(r, true).length + glow(r, false).length); }); assert.equal(full, 28, 'Drop');
});

test('Heads: Farbrad wechselt auch bei kurzen Phrasen, Weiß bleibt auf ein bis zwei Beams beschränkt', () => {
  const r = rig({ settings: { look: CLUB } }); r.engine.setGenre('house'); r.engine.setProgram('house-lauf'); const seen = new Set(); let last = null; let since = 0; let gap = Infinity;
  r.run(60, (_, i) => { const c = r.dmx('h-a1', COLOR); seen.add(c); if (last !== null && c !== last) { gap = Math.min(gap, i - since); since = i; } last = c; });
  assert.equal(seen.size, 2); assert.ok(gap >= 32 * 20 - 25, `${gap / 40} s`);
  const w = rig({ settings: { look: CLUB } }); w.engine.setProgram('beams-red'); w.run(8);
  w.run(20, () => { if (!w.engine.layerFade.heads.from) assert.ok(glow(w, true).length <= 2); });
});

test('Auto-Mix im Normalbetrieb: Weiß ist die Ausnahme, die Aufteilung wechselt', () => {
  for (const g of preset().genres) {
    const r = rig({ settings: { look: CLUB, autoMix: { beats: 64 } } }); r.engine.setGenre(g.id); r.engine.setAutoMix(true); r.run(5);
    let lit = 0; let white = 0; const forms = new Set();
    r.run(240, () => { forms.add(r.engine.form.heads?.kind); for (const x of glow(r, true)) { lit++; if (r.dmx(x.f.id, COLOR) < 16) white++; } });
    assert.ok(white / lit < 0.15, `${g.id}: ${Math.round((white / lit) * 100)} % weiß`); assert.ok(forms.size >= (g.id === 'disco' ? 2 : 4), `${g.id}: ${[...forms]}`);
  }
});

test('Disco: hell und bunt, volle Looks im Wechsel mit Einzeleffekten, höchstens drei Farben je Look', () => {
  const s = preset(); const g = s.genres.find((x) => x.id === 'disco'); const hue = (r, x) => (x.head ? r.dmx(x.f.id, COLOR) >> 4 : null); const near = { 1: 'rot', 2: 'orange', 3: 'gelb', 4: 'grün', 5: 'blau', 6: 'cyan', 7: 'magenta' };
  const mix = rig({ settings: { look: CLUB, autoMix: { beats: 32 } } }); mix.engine.setGenre('disco'); mix.engine.setAutoMix(true); const parts = [];
  mix.run(260, (_, i) => { if (i % 640 === 600) parts.push(glow(mix, false).length + glow(mix, true).length); });
  assert.ok(parts.some((n) => n >= 20) && parts.some((n) => n > 0 && n <= 8), `${parts}`);
  for (const id of g.programs.filter((x) => x.startsWith('disco'))) {
    const full = s.programs.find((x) => x.id === id).wash.formation === 'all';
    const p = s.programs.find((x) => x.id === id); assert.ok(p.wash.colors.length <= 3 && p.heads.colors.length <= p.wash.colors.length, id);
    const r = rig({ settings: { look: CLUB } }); r.engine.setGenre('disco'); r.engine.setProgram(id); r.run(6);
    const colors = new Set(); let most = 0; let sum = 0; let top = 0;
    r.run(7, () => { const now = glow(r, false).length + glow(r, true).length; most = Math.max(most, now); sum += now / 280; for (const x of glow(r, true)) colors.add(near[hue(r, x)] ?? 'weiß'); for (const x of r.engine.scene.values()) top = Math.max(top, x.l); });
    assert.ok(full ? most === 28 && sum > 18 : sum < 15, `${id}: ${most}, im Mittel ${sum}`); assert.ok(top > 0.75, id); assert.ok(!colors.has('weiß') && colors.size >= 2 && colors.size <= 3, `${id}: ${[...colors]}`);
  }
});
