import { h } from './dom.js';
import { S, on } from './store.js';

const NS = 'http://www.w3.org/2000/svg';
const POINTS = 300; const STEP_S = 4;
const W = POINTS - 1; const LINE = 26; const H = 44; // tempo above, energy below: two scales never share one axis
const node = (tag, cls) => { const e = document.createElementNS(NS, tag); e.setAttribute('class', cls); return e; };
const num = (v) => `${v}`.replace('.', ',');
const ago = (s) => (s < 60 ? `vor ${s} s` : `vor ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`);

/** Tempo of the last 20 minutes with the energy of the music underneath. */
export function sparkline() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  const energy = node('path', 'energy'); const calm = node('path', 'energy calm'); const free = node('path', 'free'); const heard = node('path', 'heard');
  svg.append(energy, calm, free, heard);
  const top = h('span', {}); const bottom = h('span', {});
  const cross = h('i', { class: 'cross', hidden: true }); const tip = h('div', { class: 'spark-tip', hidden: true });
  const plot = h('div', { class: 'spark-plot' }, svg, cross);
  const el = h('div', { class: 'spark', role: 'img' }, h('div', { class: 'spark-scale' }, top, bottom), plot, tip);
  let list = [];

  const draw = () => {
    list = S.history;
    const n = list.length;
    el.hidden = n < 2;
    if (n < 2) return;
    // At least 10 BPM of range, so that small corrections do not look like tempo changes.
    let lo = Math.min(...list.map((p) => p[0])); let hi = Math.max(...list.map((p) => p[0]));
    const pad = Math.max(0, 10 - (hi - lo)) / 2;
    lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad);
    const x = (i) => W - (n - 1 - i); const y = (bpm) => 2 + (1 - (bpm - lo) / (hi - lo)) * (LINE - 4);
    const paths = { heard: '', free: '', energy: '', calm: '' };
    list.forEach(([bpm, e, c, m], i) => {
      if (i) paths[m ? 'heard' : 'free'] += `M${x(i - 1)} ${y(list[i - 1][0]).toFixed(1)}L${x(i)} ${y(bpm).toFixed(1)}`;
      if (e > 0) paths[c ? 'calm' : 'energy'] += `M${x(i) - 0.5} ${H}V${(H - e * (H - LINE - 2)).toFixed(1)}h1V${H}z`;
    });
    heard.setAttribute('d', paths.heard); free.setAttribute('d', paths.free); energy.setAttribute('d', paths.energy); calm.setAttribute('d', paths.calm);
    top.textContent = hi; bottom.textContent = lo;
    el.setAttribute('aria-label', `BPM-Verlauf der letzten ${Math.max(1, Math.round((n * STEP_S) / 60))} Minuten: jetzt ${num(list[n - 1][0])}, niedrigster Wert ${num(Math.min(...list.map((p) => p[0])))}, höchster ${num(Math.max(...list.map((p) => p[0])))}`);
  };

  const hide = () => { cross.hidden = true; tip.hidden = true; };
  const point = (e) => {
    const b = plot.getBoundingClientRect(); const n = list.length;
    const i = Math.min(n - 1, Math.max(0, Math.round(((e.clientX - b.left) / b.width) * W) - (W - (n - 1))));
    const p = list[i];
    if (!p) return;
    cross.hidden = false; tip.hidden = false;
    cross.style.left = `${((W - (n - 1 - i)) / W) * 100}%`;
    tip.replaceChildren(h('b', {}, `${num(p[0])} BPM`), h('span', {}, ago((n - 1 - i) * STEP_S)), h('span', {}, p[3] ? `Energie ${Math.round(p[1] * 100)} %${p[2] ? ', Ruhephase' : ''}` : p[2] ? 'Ruhephase' : 'ohne Musiksignal'));
  };
  plot.addEventListener('pointermove', point); plot.addEventListener('pointerdown', point);
  plot.addEventListener('pointerleave', hide); plot.addEventListener('pointercancel', hide);
  on('history', draw); on('hist', draw);
  draw();
  return el;
}
