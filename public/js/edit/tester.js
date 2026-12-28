import { fader, h, notice } from '../dom.js';
import { S } from '../store.js';
import { byte, endTest, restValue, sendTest } from './dmx.js';
import { btn, check, form, num, profileOf, select } from './form.js';
import { channelName } from './profiles.js';

const MAX_FADERS = 64;
/** Survives redrawing the page, but never leaving it. */
const t = { on: false, full: false, universe: 0, start: 1, count: 12, fixture: '', rows: [] };
const block = (start, count) => Array.from({ length: Math.min(count, 513 - start) }, (_, i) => ({ ch: start + i, v: 0 }));
t.rows = block(t.start, t.count);

const push = () => { if (t.on) sendTest(() => ({ universe: t.universe, full: t.full, values: t.rows.map((r) => [r.ch, r.v]) })); };
function stop() {
  if (t.on) endTest();
  t.on = false;
  for (const r of t.rows) r.v = 0;
}

function tester({ refresh }) {
  const names = new Map(); // what the patch says about a channel
  for (const f of S.show.fixtures) if (f.universe === t.universe) profileOf(f).channels.forEach((c, i) => names.set(f.address + i, `${channelName(c)} · ${f.name}`));
  const rebuild = (change) => { Object.assign(t, { fixture: '' }, change); t.rows = block(t.start, t.count); push(); refresh(); };
  const choose = (id) => {
    const f = S.show.fixtures.find((x) => x.id === id);
    if (!f) { t.fixture = ''; refresh(); return; }
    const { channels } = profileOf(f);
    Object.assign(t, { fixture: id, universe: f.universe, start: f.address, count: Math.min(MAX_FADERS, channels.length) });
    t.rows = block(t.start, t.count).map((r, i) => ({ ...r, v: ['pan', 'tilt'].includes(channels[i].type) ? 128 : restValue(channels[i]) }));
    push(); refresh();
  };
  const add = () => {
    const used = new Set(t.rows.map((r) => r.ch)); let ch = (t.rows.at(-1)?.ch ?? 0) + 1;
    while (used.has(ch) || ch > 512) ch = ch > 512 ? 1 : ch + 1;
    t.rows.push({ ch, v: 0 }); push(); refresh();
  };

  const strip = (r) => {
    const value = h('input', { type: 'number', min: 0, max: 255, value: r.v, 'aria-label': `Wert Kanal ${r.ch}`, onchange: (e) => set(byte(e.target.value)) });
    const slide = fader({ label: '', vertical: true, step: 1 / 255, format: (v) => `${byte(v * 255)}`, get: () => r.v / 255, set: (v) => { r.v = byte(v * 255); value.value = r.v; push(); } });
    slide.setAttribute('aria-label', `Kanal ${r.ch}`);
    const set = (v) => { r.v = v; value.value = v; slide.update(); push(); };
    slide.update();
    return h('div', { class: 'strip-ch' },
      h('input', { type: 'number', min: 1, max: 512, value: r.ch, 'aria-label': 'DMX-Kanal', onchange: (e) => {
        const ch = Number(e.target.value);
        if (!Number.isInteger(ch) || ch < 1 || ch > 512 || t.rows.some((x) => x !== r && x.ch === ch)) { notice('Kanal 1 bis 512, jeder nur einmal.', 'error'); e.target.value = r.ch; return; }
        r.ch = ch; r.v = 0; t.fixture = ''; push(); refresh();
      } }),
      h('small', { title: names.get(r.ch) ?? '' }, names.get(r.ch) ?? 'nicht gepatcht'), slide, value,
      h('div', { class: 'pair' }, btn('0', () => set(0)), btn('255', () => set(255))),
      btn('Entfernen', () => { t.rows = t.rows.filter((x) => x !== r); if (!t.rows.length) stop(); else push(); refresh(); }));
  };

  const art = S.state?.artnet;
  return h('div', {},
    h('div', { class: `testbar${t.on ? ' on' : ''}` },
      h('div', {}, h('strong', {}, t.on ? `Test läuft auf ${t.rows.length} Kanälen in Universum ${t.universe}` : 'Test ist aus'),
        h('p', {}, t.on ? 'Diese Kanäle folgen nur noch den Fadern, nicht der Show.' : 'Fader lassen sich vorbereiten, gesendet wird erst nach dem Start.')),
      t.on ? null : btn('Test starten', () => { t.on = true; push(); refresh(); }, 'accent', { disabled: !t.rows.length }),
      btn('Test beenden / Alle Testwerte zurücksetzen', () => { stop(); refresh(); }, 'stop')),
    h('p', { class: 'warnbox' }, 'Testwerte gehen ungefiltert an die Lampen: Dimmer, Blackout und Bewegungsgrenzen wirken darauf nicht. Vorsicht mit Strobe, Nebel, Reset-Kanälen und Heads, die ins Publikum zeigen. Verlassen der Seite, Sperren oder eine getrennte Verbindung beenden den Test.'),
    art && !art.enabled ? h('p', { class: 'warnbox' }, 'Art-Net ist aus, es kommt nichts an den Lampen an. Einschalten unter „System“.') : art?.error ? h('p', { class: 'warnbox' }, `Art-Net-Fehler: ${art.error}`) : null,
    form(select('Lampe aus dem Patch', t.fixture, [['', 'freie Kanalwahl'], ...S.show.fixtures.map((f) => [f.id, `${f.name} (${f.universe}/${f.address})`])], choose),
      num('Universum (ab 0)', t.universe, (universe) => rebuild({ universe: Math.round(universe) }), { min: 0, max: 32767 }),
      num('Startkanal', t.start, (start) => rebuild({ start: Math.round(start) }), { min: 1, max: 512 }),
      num('Anzahl Fader', t.count, (count) => rebuild({ count: Math.round(count) }), { min: 1, max: MAX_FADERS })),
    check('Ganzes Universum übernehmen: alle anderen Kanäle auf 0, solange der Test läuft', t.full, (v) => { t.full = v; push(); refresh(); }),
    h('div', { class: 'strips' }, t.rows.map(strip)),
    h('div', { class: 'buttons' }, btn('+ Kanal', add, '', { disabled: t.rows.length >= MAX_FADERS }), btn('Alle Fader auf 0', () => { for (const r of t.rows) r.v = 0; push(); refresh(); })));
}

export const PAGES = [{ id: 'tester', title: 'DMX-Tester', lead: 'Lampen direkt über ihre DMX-Kanäle prüfen, egal ob und wie sie gepatcht sind.', render: tester, leave: stop }];
