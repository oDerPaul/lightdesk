import { h } from './dom.js';
import { S, on, send } from './store.js';

/** 3x3 pattern field. Calls `done('14789')` when the finger lifts. */
export function patternPad(done) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 300'); svg.setAttribute('class', 'pattern');
  const line = document.createElementNS(NS, 'polyline'); svg.append(line);
  const dots = Array.from({ length: 9 }, (_, i) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 50 + (i % 3) * 100); c.setAttribute('cy', 50 + Math.floor(i / 3) * 100); c.setAttribute('r', 16);
    svg.append(c); return c;
  });
  let path = null;
  const center = (i) => [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100];
  const move = (e) => {
    if (!path) return;
    const b = svg.getBoundingClientRect(); const x = ((e.clientX - b.left) / b.width) * 300; const y = ((e.clientY - b.top) / b.height) * 300;
    dots.forEach((c, i) => { const [cx, cy] = center(i); if (!path.includes(i) && Math.hypot(cx - x, cy - y) < 38) { path.push(i); c.classList.add('on'); } });
    line.setAttribute('points', [...path.map(center), [x, y]].map((p) => p.join(',')).join(' '));
  };
  svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture(e.pointerId); path = []; dots.forEach((c) => c.classList.remove('on')); move(e); });
  svg.addEventListener('pointermove', move);
  const end = (ok) => () => {
    if (!path) return;
    const code = path.map((i) => i + 1).join(''); path = null;
    line.setAttribute('points', ''); dots.forEach((c) => c.classList.remove('on'));
    if (ok && code) done(code);
  };
  svg.addEventListener('pointerup', end(true)); svg.addEventListener('pointercancel', end(false));
  return svg;
}

export function pinPad(done) {
  let pin = '';
  const show = h('div', { class: 'pin-show', 'aria-live': 'polite' }, '');
  const set = (v) => { pin = v.slice(0, 8); show.textContent = '●'.repeat(pin.length); };
  const key = (label, fn, cls = '') => h('button', { class: `key ${cls}`, onclick: fn }, label);
  const enter = () => { const p = pin; set(''); if (p) done(p); };
  return h('div', { class: 'pinpad' }, show, h('div', { class: 'keys' },
    ...'123456789'.split('').map((d) => key(d, () => set(pin + d))), key('⌫', () => set(pin.slice(0, -1))), key('0', () => set(`${pin}0`)), key('OK', enter, 'accent')));
}

/** Asks for PIN or pattern. `reply` is the message type that carries the verdict. */
function ask({ title, text, message, reply }) {
  return new Promise((resolve) => {
    const info = h('p', { class: 'lock-info', role: 'alert' }, text ?? '');
    const finish = (v) => { off(); offLine(); dialog.remove(); window.removeEventListener('keydown', esc); resolve(v); };
    const submit = (secret) => send({ ...message, secret });
    const off = on(reply, (m) => {
      if (m.ok) { finish(m); return; }
      info.textContent = m.wait ? `Zu viele Versuche. Bitte ${Math.ceil(m.wait / 1000)} Sekunden warten.` : 'Falsch. Bitte noch einmal.';
      info.classList.add('bad');
    });
    const offLine = on('online', (v) => { if (!v) finish(null); });
    const esc = (e) => { if (e.key === 'Escape') finish(null); };
    window.addEventListener('keydown', esc);
    const dialog = h('div', { class: 'modal', role: 'dialog', 'aria-modal': true, 'aria-label': title },
      h('div', { class: 'sheet lock' }, h('h2', {}, title), info, S.secretType === 'pattern' ? patternPad(submit) : pinPad(submit),
        h('button', { class: 'btn', onclick: () => finish(null) }, 'Abbrechen')));
    document.body.append(dialog);
  });
}

export const unlock = () => ask({ title: 'Bearbeiten entsperren', message: { t: 'login' }, reply: 'login' });
export const confirmFullscreen = () => ask({ title: 'Vollbild beenden', text: 'Bitte PIN oder Muster eingeben.', message: { t: 'verify' }, reply: 'verify' });
/** Checked by this PC itself: works while the master is away. */
export const confirmLocal = () => ask({ title: 'Verbindung ändern', text: 'Bitte PIN oder Muster eingeben.', message: { t: 'localLogin' }, reply: 'localLogin' });
export const confirmExtend = (minutes) => ask({ title: `Um ${minutes} Minuten verlängern`, text: 'Zur Bestätigung bitte PIN oder Muster eingeben.', message: { t: 'extend' }, reply: 'extend' });

/** Full-screen gate for devices that need the access key or are not released. */
export function accessGate() {
  const { status } = S.access;
  const info = h('p', { class: 'lock-info', role: 'alert' }, 'Bitte den Zugangscode eingeben.');
  const off = on('access', (m) => {
    if (!m.wrong) return;
    info.textContent = m.wait ? `Zu viele Versuche. Bitte ${Math.ceil(m.wait / 1000)} Sekunden warten.` : 'Falscher Code.';
    info.classList.add('bad');
  });
  const el = h('div', { class: 'gate' }, status === 'unlisted'
    ? h('div', { class: 'lock' }, h('h1', {}, 'LightDesk'), h('p', {}, `Der Master kennt diesen PC (${S.access.address}) noch nicht.`), h('p', { class: 'lock-info' }, 'Am FOH-PC eintragen: Bearbeiten → Mobilgeräte → Feste Stationen'))
    : status === 'disabled'
    ? h('div', { class: 'lock' }, h('h1', {}, 'LightDesk'), h('p', {}, 'Die Steuerung von Mobilgeräten ist nicht freigegeben.'), h('p', { class: 'lock-info' }, 'Freigeben am Lichtrechner: Bearbeiten → Mobilgeräte'))
    : h('div', { class: 'lock' }, h('h1', {}, 'LightDesk'), info, pinPad((secret) => send({ t: 'access', secret }))));
  return { el, dispose: off };
}
