/** Tiny DOM helper. Text always goes through text nodes, never through innerHTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const pct = (v) => `${Math.round(v * 100)} %`;

export function notice(text, level = 'info', ms = 5000) {
  const box = document.getElementById('notices');
  if ([...box.children].some((c) => c.textContent === text)) return;
  const el = h('div', { class: `notice ${level}`, onclick: () => el.remove() }, text);
  box.append(el);
  setTimeout(() => el.remove(), ms);
}

/** Full-size touch fader. Relative drag, so touching it never makes the light jump. */
export function fader({ label, get, set, id, vertical = false, format = pct, step = 0.05 }) {
  const fill = h('div', { class: 'fader-fill' });
  const value = h('span', { class: 'fader-value' });
  const el = h('div', { class: `fader${vertical ? ' vertical' : ''}`, id, role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 },
    fill, h('span', { class: 'fader-label' }, label), value);
  let drag = null; let last = 0; let queued = null;
  const show = (v) => { el.style.setProperty('--v', v); value.textContent = format(v); el.setAttribute('aria-valuenow', Math.round(v * 100)); el.setAttribute('aria-valuetext', format(v)); };
  const push = (v) => { // at most 40 updates per second, the final value always arrives
    clearTimeout(queued);
    const wait = 25 - (performance.now() - last);
    if (wait <= 0) { last = performance.now(); set(v); } else queued = setTimeout(() => { last = performance.now(); set(v); }, wait);
  };
  const change = (v) => { v = Math.min(1, Math.max(0, v)); show(v); push(v); return v; };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, from: get(), v: get() }; el.classList.add('drag'); });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const d = vertical ? (drag.y - e.clientY) / el.clientHeight : (e.clientX - drag.x) / el.clientWidth;
    drag.v = change(drag.from + d);
  });
  const end = () => { drag = null; el.classList.remove('drag'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step }[e.key];
    if (d) { e.preventDefault(); change(get() + d); }
  });
  el.update = () => { if (!drag) show(get()); };
  return el;
}

/** Colours for text on a coloured tile. */
export const gradient = (colors) => (colors.length === 1 ? colors[0]
  : `linear-gradient(90deg, ${colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(', ')})`);
