import { h, pct } from '../dom.js';
import { S } from '../store.js';
import { dropdown } from './dropdown.js';

const field = (label, input, span) => h('label', { class: `field${span ? ' span' : ''}` }, h('span', {}, label), input);
export const text = (label, value, set, props = {}) => field(label, h('input', { type: 'text', value, maxLength: 60, ...props, onchange: (e) => set(e.target.value) }));
export function num(label, value, set, { min, max, step = 1, empty } = {}) {
  return field(label, h('input', { type: 'number', inputMode: 'decimal', value: value ?? '', min, max, step, placeholder: empty ?? '',
    onchange: (e) => { const v = e.target.value; if (v === '' && empty) set(null); else if (v !== '' && Number.isFinite(+v)) set(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, +v))); else e.target.value = value ?? ''; } }));
}
export const select = (label, value, options, set) => h('div', { class: 'field' }, h('span', {}, label), dropdown(value, options, set, { label })); // no <label>: it would send its taps on to the button
export const check = (label, value, set) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: value, onchange: (e) => set(e.target.checked) }), h('span', {}, label));
export const color = (label, value, set) => field(label, h('input', { type: 'color', value, onchange: (e) => set(e.target.value) }));
export function range(label, value, set, { live, min = 0, max = 100 } = {}) { // 0..1
  const cap = h('span', {}, `${label}: ${pct(value)}`);
  return h('label', { class: 'field' }, cap, h('input', { type: 'range', min, max, value: Math.round(value * 100), 'aria-label': label,
    oninput: (e) => { cap.textContent = `${label}: ${e.target.value} %`; live?.(e.target.value / 100); }, onchange: (e) => set(e.target.value / 100) }));
}
export const colorList = (label, list, set) => h('div', { class: 'field span' }, h('span', {}, label), h('div', { class: 'colors' },
  list.map((c, i) => h('input', { type: 'color', value: c, 'aria-label': `${label} ${i + 1}`, onchange: (e) => set(list.map((x, k) => (k === i ? e.target.value : x))) })),
  list.length < 8 ? btn('+ Farbe', () => set([...list, '#ffffff'])) : null, list.length > 1 ? btn('− letzte', () => set(list.slice(0, -1))) : null));
export const btn = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, label);
export const chip = (label, on, set) => h('button', { type: 'button', class: `chip${on ? ' sel' : ''}`, 'aria-pressed': on, onclick: () => set(!on) }, label);
export const form = (...c) => h('div', { class: 'form' }, c);
export const SECONDS = [[0, 'unendlich'], [5, '5 s'], [10, '10 s'], [15, '15 s'], [20, '20 s'], [30, '30 s'], [45, '45 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min']];
export const timeout = (label, value, set) => select(label, value, SECONDS.some(([v]) => v === value) ? SECONDS : [...SECONDS, [value, `${value} s`]], set);

/** Two taps instead of a dialog: the second one within three seconds does it. */
export function confirmBtn(label, act) {
  let armed;
  const b = btn(label, () => {
    if (armed) { clearTimeout(armed); armed = null; act(); return; }
    b.textContent = 'Sicher? Noch einmal tippen';
    armed = setTimeout(() => { armed = null; b.textContent = label; }, 3000);
  }, 'danger');
  return b;
}

/** Pan (x) / tilt (y) field, 0-255, with the allowed window drawn in. */
export function pad({ pan, tilt, window: w, live, set }) {
  const dot = h('i', { class: 'dot' });
  const el = h('div', { class: 'pad' }, w && h('i', { class: 'window', style: { left: `${w.minPan / 2.55}%`, top: `${w.minTilt / 2.55}%`, width: `${(w.maxPan - w.minPan) / 2.55}%`, height: `${(w.maxTilt - w.minTilt) / 2.55}%` } }), dot);
  let p = { pan, tilt }; let down = false;
  const show = () => { dot.style.left = `${p.pan / 2.55}%`; dot.style.top = `${p.tilt / 2.55}%`; };
  const move = (e) => {
    const b = el.getBoundingClientRect(); const v = (a, size) => Math.min(255, Math.max(0, Math.round((a / size) * 255)));
    p = { pan: v(e.clientX - b.left, b.width), tilt: v(e.clientY - b.top, b.height) }; show(); live?.(p);
  };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); down = true; move(e); });
  el.addEventListener('pointermove', (e) => { if (down) move(e); });
  el.addEventListener('pointerup', () => { if (down) { down = false; set?.(p); } });
  el.addEventListener('pointercancel', () => { down = false; });
  show();
  return el;
}

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function upload(done, fail) {
  h('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { done(JSON.parse((await f.text()).replace(/^\uFEFF/, '')), f.name.replace(/(\.ldshow)?\.json$/i, '')); } catch { fail('Das ist keine gültige JSON-Datei.'); }
  } }).click();
}

export const profileOf = (f) => S.show.profiles.find((p) => p.id === f.profileId);
export const hasChannel = (f, t) => profileOf(f)?.channels.some((c) => c.type === t) ?? false;
export const limitsOf = (f) => f.limits ?? S.show.limits;
