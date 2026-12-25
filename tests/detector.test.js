import assert from 'node:assert/strict';
import test from 'node:test';
import { BeatDetector } from '../shared/beat-detector.js';
import { track } from './helpers.js';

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
  assert.ok(ev.filter((e) => e.type === 'level' && e.at > 8 && e.at < 15).every((e) => e.bass > 0.4));
  assert.ok(ev.filter((e) => e.type === 'kick' && e.at > 25).length >= 9);
});

test('Stille erzeugt keine Beats', () => {
  const d = new BeatDetector(44100);
  const ev = d.process(new Float32Array(44100 * 10));
  assert.equal(ev.filter((e) => e.type !== 'level').length, 0);
  assert.ok(ev.at(-1).silent);
});
