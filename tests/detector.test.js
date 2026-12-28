import assert from 'node:assert/strict';
import test from 'node:test';
import { BeatDetector } from '../shared/beat-detector.js';
import { club, track } from './helpers.js';

function analyse(opts) {
  const rate = opts.rate ?? 44100;
  const pcm = track(opts); const d = new BeatDetector(rate); const events = [];
  for (let i = 0; i < pcm.length; i += 128) for (const e of d.process(pcm.subarray(i, i + 128))) events.push({ ...e, at: i / rate });
  return events;
}

for (const [bpm, rate] of [[90, 44100], [122.5, 48000], [128, 44100], [140, 48000], [174, 44100]]) {
  test(`erkennt ${bpm} BPM und trifft die Beats`, () => {
    const beats = analyse({ bpm, rate, seconds: 24 }).filter((e) => e.type === 'beat' && e.at > 14);
    assert.ok(Math.abs(beats.at(-1).bpm - bpm) < 0.7, `gemessen: ${beats.at(-1).bpm}`);
    assert.ok(Math.abs(beats.length - (10 * bpm) / 60) <= 2, `${beats.length} Beats in 10 s`);
    const period = 60 / bpm;
    const errors = beats.map((b) => { const e = b.at % period; return Math.abs(e > period / 2 ? e - period : e) * 1000; }).sort((a, b) => a - b);
    assert.ok(errors[Math.floor(errors.length * 0.9)] < 35, `90 % der Beats < 35 ms, war ${errors[Math.floor(errors.length * 0.9)].toFixed(1)}`);
  });
}

test('leises Signal wird genauso erkannt', () => {
  const beats = analyse({ bpm: 126, seconds: 16, gain: 0.05 }).filter((e) => e.type === 'beat');
  assert.ok(Math.abs(beats.at(-1).bpm - 126) < 1);
});

test('im Breakdown keine Kicks und wenig Bass', () => {
  const ev = analyse({ bpm: 126, seconds: 30, quiet: [15, 25] });
  assert.equal(ev.filter((e) => e.type === 'kick' && e.at > 15.3 && e.at < 24.9).length, 0);
  assert.ok(ev.filter((e) => e.type === 'level' && e.at > 18 && e.at < 24.9).every((e) => e.bass < 0.1));
  assert.ok(ev.filter((e) => e.type === 'level' && e.at > 8 && e.at < 15).every((e) => e.bass <= 0.95));
  const top = Math.max(...ev.filter((e) => e.type === 'level' && e.at > 8 && e.at < 15).map((e) => e.bass)); assert.ok(top > 0.6, `${top}`);
  assert.ok(ev.filter((e) => e.type === 'kick' && e.at > 25).length >= 9);
});

test('Stille erzeugt keine Beats', () => {
  const d = new BeatDetector(44100);
  const ev = d.process(new Float32Array(44100 * 10));
  assert.equal(ev.filter((e) => e.type !== 'level').length, 0);
  assert.ok(ev.at(-1).silent);
});

function listen(opts, gain) {
  const pcm = club(opts); const d = new BeatDetector(44100); const events = [];
  if (gain) d.setGain(gain);
  for (let i = 0; i < pcm.length; i += 128) for (const e of d.process(pcm.subarray(i, i + 128))) events.push({ ...e, at: i / 44100 });
  const part = (type, from, to) => events.filter((e) => e.type === type && e.at >= from && e.at < to);
  return { part, bpm: d.bpm, bars: (key, from, to) => part('level', from, to).map((e) => e[key]).sort((a, b) => a - b) };
}

for (const [name, opts] of [['normal', {}], ['übersteuert und hart geclippt', { level: () => 3, clip: true }], ['sehr leise', { level: () => 0.01 }], ['dicht gemastert', { bass: 0.8, drive: 3 }], ['Hardtekk', { bpm: 170, drive: 5 }], ['DnB-Tempo mit viel Bass', { bpm: 174, bass: 0.7 }]]) {
  test(`Club-Musik, ${name}: Balken mit Hub, jede Kick, richtiges Tempo`, () => {
    const o = { bpm: 128, seconds: 24, ...opts }; const r = listen(o);
    for (const key of ['bass', 'energy']) {
      const v = r.bars(key, 10, 24); const mid = v[v.length >> 1];
      assert.ok(v.at(-1) < 0.95 && mid > 0.2 && mid < 0.72, `${key}: Mitte ${mid.toFixed(2)}, Spitze ${v.at(-1).toFixed(2)}`);
    }
    const v = r.bars('bass', 10, 24); assert.ok(v[v.length >> 4] < v.at(-1) - 0.12, `Hub ${v[v.length >> 4].toFixed(2)} bis ${v.at(-1).toFixed(2)}`);
    const want = (14 * o.bpm) / 60; const kicks = r.part('kick', 10, 24).length;
    assert.ok(Math.abs(kicks - want) <= 2, `${kicks} von ${want.toFixed(0)} Kicks`); assert.ok(Math.abs(r.bpm - o.bpm) < 1, `${r.bpm} BPM`);
  });
}

test('lauterer und leiserer DJ: Kicks laufen durch, der Pegel findet zurück', () => {
  for (const level of [(t) => (t < 20 ? 0.6 : 0.15), (t) => (t < 20 ? 0.15 : 0.6)]) {
    const r = listen({ bpm: 128, seconds: 36, level });
    assert.ok(r.part('kick', 21, 36).length >= 30); const v = r.bars('bass', 30, 36); assert.ok(v.at(-1) > 0.55 && v.at(-1) < 0.85, `${v.at(-1)}`);
  }
});

test('Breakdown: keine Kicks, auch mit stehendem Subbass, und die Automatik zieht die Pause nicht hoch', () => {
  for (const parts of [{ kick: 0, bass: 0 }, { kick: 0 }]) {
    const r = listen({ bpm: 128, seconds: 34, parts: (t) => (t > 14 && t < 28 ? parts : {}) });
    assert.ok(r.part('kick', 14.5, 27.9).length <= 1); assert.ok(r.part('kick', 28, 34).length >= 11);
    assert.ok(r.part('level', 27, 28)[0].gain - r.part('level', 13, 14)[0].gain < 2.5);
    if (parts.bass === 0) assert.ok(r.bars('bass', 18, 27.9).at(-1) < 0.1);
  }
});

test('Gain von Hand: wirkt auf die Balken, nicht auf die Kick-Erkennung', () => {
  const o = { bpm: 128, seconds: 14 }; const bars = [-12, 0, 24].map((db) => { const r = listen(o, { auto: false, db }); assert.ok(r.part('kick', 6, 14).length >= 16); assert.equal(r.part('level', 6, 14)[0].gain, db); return r.bars('bass', 6, 14).at(-1); });
  assert.ok(bars[0] < bars[1] && bars[1] < bars[2] && bars[2] <= 1, bars.join());
});
