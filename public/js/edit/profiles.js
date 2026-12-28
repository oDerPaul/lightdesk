import { h, notice } from '../dom.js';
import { S, editSection } from '../store.js';
import { SPEED_TYPES } from '/shared/ranges.js';
import { byte, endTest, restValue, sendTest } from './dmx.js';
import { btn, download, form, num, select, text, upload } from './form.js';
import { listPage } from './list.js';

const CHANNELS = [['dimmer', 'Dimmer'], ['red', 'Rot'], ['green', 'Grün'], ['blue', 'Blau'], ['white', 'Weiß'], ['amber', 'Amber'], ['uv', 'UV'], ['pan', 'Pan'], ['panFine', 'Pan fein'], ['tilt', 'Tilt'], ['tiltFine', 'Tilt fein'], ['speed', 'Tempo'], ['strobe', 'Strobe / Shutter'],
  ['colorWheel', 'Farbrad'], ['gobo', 'Gobo'], ['goboRotation', 'Gobo-Rotation'], ['prism', 'Prisma'], ['focus', 'Fokus'], ['zoom', 'Zoom'], ['fog', 'Nebel'], ['fan', 'Lüfter'], ['control', 'Steuerung / fester Wert']];
const TYPES = [['washer', 'Washer'], ['par', 'PAR / Scheinwerfer'], ['bar', 'LED-Bar'], ['moving-head', 'Moving Head'], ['fogger', 'Nebelmaschine'], ['other', 'Sonstiges']];
/** Which kinds of ranges make sense on a channel; the first one is suggested for a new range. */
const KINDS = {
  strobe: [['off', 'Strobe aus / Shutter offen'], ['strobe', 'Strobe'], ['closed', 'Shutter zu']],
  colorWheel: [['color', 'Farbe'], ['off', 'Offen / Weiß'], ['left', 'Farblauf links'], ['right', 'Farblauf rechts']],
  gobo: [['gobo', 'Gobo'], ['off', 'Offen'], ['shake', 'Gobo-Shake'], ['left', 'Goborad dreht links'], ['right', 'Goborad dreht rechts']],
  goboRotation: [['right', 'Rotation rechts'], ['left', 'Rotation links'], ['off', 'Stillstand'], ['shake', 'Shake']],
  prism: [['on', 'Prisma an'], ['off', 'Prisma aus'], ['left', 'Rotation links'], ['right', 'Rotation rechts']],
};
const OTHER = [['other', 'Sonstiges'], ['off', 'Aus / Ruhewert']];
const kindsOf = (type) => (KINDS[type] ? [...KINDS[type], ['other', 'Sonstiges']] : OTHER);
/** The engine drives these itself, ranges would have no effect. */
const DRIVEN = ['dimmer', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'pan', 'panFine', 'tilt', 'tiltFine', 'fog'];
export const channelName = (c) => c.label || CHANNELS.find(([k]) => k === c.type)[1];

/** Live test of the profile being edited: the lamp hangs at `address`, whether patched or not. */
const probe = { id: null, on: false, address: null, universe: 0, values: [] };
/** Heads start in the middle, everything else with its "off" or default value. */
const start = (c) => (['pan', 'tilt'].includes(c.type) ? 128 : restValue(c));
const values = (p) => p.channels.map((c, i) => probe.values[i] ?? start(c));
const push = (p) => { if (probe.on) sendTest(() => ({ universe: probe.universe, values: values(p).map((v, i) => [probe.address + i, v]) })); };
function stop() {
  if (probe.on) endTest();
  Object.assign(probe, { on: false, values: [] });
}

function testBox(p, refresh) {
  const lastStart = 513 - p.channels.length;
  const arm = (change) => { stop(); Object.assign(probe, change); refresh(); };
  const light = () => { // makes any lamp visible: shutter open, dimmer and all colours up
    probe.on = true;
    p.channels.forEach((c, i) => { probe.values[i] = ['dimmer', 'red', 'green', 'blue', 'white'].includes(c.type) ? 255 : ['pan', 'tilt'].includes(c.type) ? probe.values[i] ?? 128 : c.type === 'strobe' ? restValue(c) : probe.values[i]; });
    push(p); refresh();
  };
  const ready = probe.address !== null;
  return h('div', {}, h('h3', {}, 'Live an der Lampe testen'),
    form(num('Test-Startadresse', probe.address, (address) => arm({ address: address === null ? null : Math.round(address) }), { min: 1, max: lastStart, empty: 'z. B. 100' }),
      num('Universum (ab 0)', probe.universe, (universe) => arm({ universe: Math.round(universe) }), { min: 0, max: 32767 })),
    h('div', { class: `testbar${probe.on ? ' on' : ''}` }, h('div', {}, h('strong', {}, probe.on ? `Live-Test auf Kanal ${probe.address} bis ${probe.address + p.channels.length - 1}` : ready ? 'Bereit: Sobald sich ein Testwert ändert, geht er an die Lampe' : 'Startadresse der Lampe eintragen, dann erscheinen Testregler'),
      probe.on ? h('p', {}, 'Bewegungsgrenzen, Dimmer und Blackout wirken hier nicht.') : null),
    ready ? btn('Licht an', light, 'accent') : null, probe.on ? btn('Test beenden', () => { stop(); refresh(); }, 'stop') : null));
}

function detail(p, set, refresh) {
  if (probe.id !== p.id) { stop(); probe.id = p.id; }
  if (probe.address !== null && probe.address + p.channels.length > 513) { stop(); probe.address = null; }
  /** Always changes the newest state, so that quick taps in a row do not undo each other. */
  const channel = (i, fn) => set((x) => ({ ...x, channels: x.channels.map((c, k) => (k === i ? { ...c, ...fn(c) } : c)) }));
  const list = (i, fn) => channel(i, (c) => ({ ranges: fn(c.ranges ?? []) }));

  const row = (c, i) => {
    const now = () => probe.values[i] ?? start(c);
    let show = () => {};
    const send = (v) => { if (probe.address === null) { notice('Bitte zuerst die Test-Startadresse eintragen.', 'warn'); return; } const fresh = !probe.on; probe.on = true; probe.values[i] = byte(v); show(); push(p); if (fresh) refresh(); };
    let control = null;
    if (probe.address !== null) {
      const slider = h('input', { type: 'range', min: 0, max: 255, value: now(), 'aria-label': `Testwert Kanal ${i + 1}`, oninput: (e) => {
        probe.on = true; probe.values[i] = byte(e.target.value); show(); push(p);
      }, onchange: () => refresh() });
      const exact = h('input', { type: 'number', min: 0, max: 255, value: now(), 'aria-label': `Testwert Kanal ${i + 1} als Zahl`, onchange: (e) => send(e.target.value) });
      const hit = h('span', { class: 'quiet' });
      show = () => { slider.value = now(); exact.value = now(); hit.textContent = (c.ranges ?? []).filter((r) => now() >= r.min && now() <= r.max).map((r) => r.label).join(', '); };
      show();
      control = h('div', { class: 'probe' }, h('span', {}, `DMX ${probe.address + i}`), btn('−', () => send(now() - 1), 'icon', { 'aria-label': 'Ein Wert weniger' }), slider, btn('+', () => send(now() + 1), 'icon', { 'aria-label': 'Ein Wert mehr' }), exact,
        DRIVEN.includes(c.type) ? null : [btn('Wert speichern', () => { const v = now(); list(i, (l) => [...l, { min: v, max: v, label: `Wert ${v}`, type: kindsOf(c.type)[0][0], color: '#ffffff' }]); }, 'accent'), btn('Als Grundwert', () => { const v = now(); channel(i, () => ({ default: v })); })], hit);
    }
    const kinds = kindsOf(c.type);
    const range = (r, k) => {
      const change = (o) => list(i, (l) => l.map((x, n) => (n === k ? { ...x, ...(typeof o === 'function' ? o(x) : o) } : x)));
      // The other end follows, so a range can never be upside down.
      const from = (v) => change((x) => ({ min: v, max: Math.max(v, x.max) })); const to = (v) => change((x) => ({ max: v, min: Math.min(v, x.min) }));
      const own = kinds.some(([v]) => v === r.type) ? kinds : [...kinds, [r.type, r.type]];
      return h('div', { class: 'range' },
        h('input', { type: 'number', min: 0, max: 255, value: r.min, 'aria-label': 'von', onchange: (e) => from(byte(e.target.value)) }), '–', h('input', { type: 'number', min: 0, max: 255, value: r.max, 'aria-label': 'bis', onchange: (e) => to(byte(e.target.value)) }),
        h('input', { type: 'text', value: r.label, maxLength: 60, 'aria-label': 'Name', onchange: (e) => change({ label: e.target.value }) }),
        h('select', { 'aria-label': 'Art', onchange: (e) => change({ type: own[e.target.selectedIndex][0] }) }, own.map(([v, l]) => h('option', { selected: v === r.type }, l))),
        r.type === 'color' ? h('input', { type: 'color', value: r.color ?? '#ffffff', 'aria-label': 'Farbe', onchange: (e) => change({ color: e.target.value }) }) : null,
        SPEED_TYPES.includes(r.type) && r.max > r.min ? h('select', { 'aria-label': 'Richtung', onchange: (e) => change({ reverse: e.target.selectedIndex === 1 }) }, h('option', { selected: !r.reverse }, 'langsam → schnell'), h('option', { selected: r.reverse }, 'schnell → langsam')) : null,
        probe.address !== null ? [btn('Zeigen', () => send((r.min + r.max) / 2)), btn('von = Testwert', () => from(now())), btn('bis = Testwert', () => to(now()))] : null,
        btn('✕', () => list(i, (l) => l.filter((_, n) => n !== k)), 'icon', { 'aria-label': `Bereich ${r.label} entfernen`, title: 'Bereich entfernen' }));
    };
    const all = c.ranges ?? [];
    const overlap = all.some((a, x) => all.some((b, y) => y > x && a.min <= b.max && b.min <= a.max));
    const add = () => list(i, (l) => { const min = Math.min(255, Math.max(-1, ...l.map((r) => r.max)) + 1); return [...l, { min, max: Math.min(255, min + 9), label: 'Neu', type: kinds[0][0], color: '#ffffff' }]; });
    const more = control || !DRIVEN.includes(c.type);
    return [h('tr', { class: more ? 'joined' : '' }, h('td', {}, i + 1),
      h('td', {}, h('select', { 'aria-label': `Funktion Kanal ${i + 1}`, onchange: (e) => channel(i, () => ({ type: CHANNELS[e.target.selectedIndex][0] })) }, CHANNELS.map(([v, l]) => h('option', { selected: v === c.type }, l)))),
      h('td', {}, h('input', { type: 'number', min: 0, max: 255, value: c.default, 'aria-label': `Grundwert Kanal ${i + 1}`, onchange: (e) => channel(i, () => ({ default: byte(e.target.value) })) })),
      h('td', {}, h('input', { type: 'text', value: c.label ?? '', 'aria-label': `Notiz Kanal ${i + 1}`, onchange: (e) => channel(i, () => ({ label: e.target.value })) })),
      h('td', {}, p.channels.length > 1 ? btn('Entfernen', () => { stop(); set((x) => ({ ...x, channels: x.channels.filter((_, k) => k !== i) })); }) : null)),
    more ? h('tr', {}, h('td', {}), h('td', { colSpan: 4 }, control, all.map(range), overlap ? h('p', { class: 'warnbox' }, 'Bereiche überschneiden sich.') : null, DRIVEN.includes(c.type) ? null : btn('+ Bereich', add, '', { disabled: all.length >= 64 }))) : null];
  };

  return h('div', {}, form(text('Name', p.name, (name) => set({ name })), text('Hersteller', p.manufacturer ?? '', (manufacturer) => set({ manufacturer })), select('Art', p.type, TYPES, (type) => set({ type }))),
    testBox(p, refresh),
    h('h3', {}, 'Kanäle'),
    h('table', {}, h('tr', {}, ['Kanal', 'Funktion', 'Grundwert', 'Notiz', ''].map((t) => h('th', {}, t))), p.channels.map(row)),
    h('div', { class: 'buttons' }, btn('+ Kanal', () => { stop(); set((x) => ({ ...x, channels: [...x.channels, { type: 'control', default: 0 }] })); }), btn('Dieses Profil exportieren', () => download(`${p.name}.json`, p))),
    h('p', { class: 'note' }, 'Der Grundwert wird gesendet, wenn LightDesk den Kanal nicht selbst steuert. Gibt es einen Bereich für „aus“ oder „offen“, gilt stattdessen dieser. Innerhalb eines Bereichs sendet LightDesk den Grundwert, wenn er darin liegt, sonst die Mitte.'),
    h('p', { class: 'note' }, 'Strobe-Effekte blitzen über den Dimmer, der Strobe-Kanal bleibt dabei auf „aus“. Profile, die noch Lampen verwenden, lassen sich nicht löschen.'));
}

function profiles(ctx) {
  if (probe.id && !S.show.profiles.some((p) => p.id === probe.id)) { stop(); probe.id = null; }
  const save = (list) => editSection('profiles', (l) => { for (const p of list) { const i = l.findIndex((x) => x.id === p.id); if (i >= 0) l[i] = p; else l.push(p); } });
  return h('div', {}, h('div', { class: 'buttons' }, btn('Mitgelieferte Profile laden', async () => { const lib = await (await fetch('/presets/fixtures.json')).json(); if (await save(lib.profiles.filter((p) => !S.show.profiles.some((x) => x.id === p.id)))) notice('Profile geladen'); }),
    btn('Alle exportieren', () => download('fixtures.json', { format: 'lightdesk-profiles', version: 1, profiles: S.show.profiles })), btn('Importieren', () => upload((v) => { const l = v?.profiles ?? (v?.channels ? [v] : null); if (l) save(l); else notice('Keine LightDesk-Profile in dieser Datei.', 'error'); }, (t) => notice(t, 'error')))),
  listPage({ section: 'profiles', addLabel: 'Profil', describe: (p) => `${p.channels.length} Kanäle`, create: (id) => ({ id, name: 'Neues Profil', type: 'washer', channels: ['red', 'green', 'blue'].map((type) => ({ type, default: 0 })) }),
    detail: (p, set) => detail(p, set, ctx.refresh) }, ctx));
}

export const PAGES = [{ id: 'profiles', title: 'Geräteprofile', render: profiles, leave: stop }];
