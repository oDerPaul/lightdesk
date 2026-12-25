import { h, notice, uid } from '../dom.js';
import { roomView } from '../room.js';
import { S, edit, editSection } from '../store.js';
import { btn, check, chip, confirmBtn, download, form, hasChannel, num, pad, select, text, upload } from './form.js';
import { listPage } from './list.js';

const CHANNELS = [['dimmer', 'Dimmer'], ['red', 'Rot'], ['green', 'Grün'], ['blue', 'Blau'], ['white', 'Weiß'], ['amber', 'Amber'], ['uv', 'UV'], ['pan', 'Pan'], ['panFine', 'Pan fein'], ['tilt', 'Tilt'], ['tiltFine', 'Tilt fein'], ['speed', 'Tempo'], ['strobe', 'Strobe / Shutter'],
  ['colorWheel', 'Farbrad'], ['gobo', 'Gobo'], ['goboRotation', 'Gobo-Rotation'], ['prism', 'Prisma'], ['focus', 'Fokus'], ['zoom', 'Zoom'], ['fog', 'Nebel'], ['fan', 'Lüfter'], ['control', 'Steuerung / fester Wert']];
const TYPES = [['washer', 'Washer'], ['par', 'PAR / Scheinwerfer'], ['bar', 'LED-Bar'], ['moving-head', 'Moving Head'], ['fogger', 'Nebelmaschine'], ['other', 'Sonstiges']];
let picked = null; let add = { count: 1 }; let head = null; let raw = false;

const size = (id) => S.show.profiles.find((p) => p.id === id)?.channels.length ?? 0;
function freeAddress(universe, count, need) {
  const used = new Set(S.show.fixtures.filter((f) => f.universe === universe).flatMap((f) => Array.from({ length: size(f.profileId) }, (_, i) => f.address + i)));
  for (let a = 1; a + count * need <= 513; a++) if (Array.from({ length: count * need }, (_, i) => a + i).every((c) => !used.has(c))) return a;
  return null;
}
const update = (id, change) => editSection('fixtures', (l) => { Object.assign(l.find((f) => f.id === id), change); });

function patch({ refresh }) {
  const f = S.show.fixtures.find((x) => x.id === picked); const profiles = S.show.profiles.map((p) => [p.id, `${p.name}`]);
  const room = roomView({ names: true, selected: () => new Set([picked]), onSelect: (id) => { picked = id; refresh(); }, onMove: (id, x, y) => update(id, { x, y }) });
  room.classList.add('edit-room'); room.live = room.draw;
  add.profileId = S.show.profiles.some((p) => p.id === add.profileId) ? add.profileId : S.show.profiles[0]?.id; add.universe ??= 0; add.zone ??= 'floor'; add.name ??= 'Lampe';
  const start = freeAddress(add.universe, add.count, size(add.profileId));
  const create = () => {
    if (!start) { notice('In diesem Universum ist dafür kein zusammenhängender Platz mehr.', 'error'); return; }
    editSection('fixtures', (l) => { for (let i = 0; i < add.count; i++) l.push({ id: uid('f'), name: add.count > 1 ? `${add.name} ${i + 1}` : add.name, profileId: add.profileId, zone: add.zone, universe: add.universe, address: start + i * size(add.profileId), x: (i + 1) / (add.count + 1), y: add.zone === 'stage' ? 0.9 : 0.4, groups: [] }); });
  };
  return h('div', {}, S.conflicts.length ? h('p', { class: 'warnbox' }, `Überlappende DMX-Adressen: ${S.conflicts.slice(0, 5).map((c) => c.join(' und ')).join('; ')}`) : null,
    h('div', { class: 'split wide' }, room, f ? h('div', {}, h('h3', {}, f.name), form(text('Name', f.name, (name) => update(f.id, { name })), select('Profil', f.profileId, profiles, (profileId) => update(f.id, { profileId })), select('Zone', f.zone, [['floor', 'Floor'], ['stage', 'Bühne']], (zone) => update(f.id, { zone })),
      num('DMX-Startadresse', f.address, (address) => update(f.id, { address }), { min: 1, max: 512 }), num('Art-Net-Universum (ab 0)', f.universe, (universe) => update(f.id, { universe }), { min: 0, max: 32767 })),
      h('p', { class: 'note' }, `Belegt Kanal ${f.address} bis ${f.address + size(f.profileId) - 1}`),
      h('div', { class: 'chips' }, S.show.groups.map((g) => chip(g.name, f.groups.includes(g.id), (on) => update(f.id, { groups: on ? [...f.groups, g.id] : f.groups.filter((x) => x !== g.id) })))),
      h('div', { class: 'buttons' }, btn('Aufleuchten lassen', () => { edit('test', { items: [{ fixtureId: f.id, level: 1, color: '#ffffff' }] }); setTimeout(() => edit('test', { items: [] }), 2000); }), confirmBtn('Löschen', () => { picked = null; editSection('fixtures', (l) => l.filter((x) => x.id !== f.id)); }))) : h('p', { class: 'note' }, 'Lampe antippen zum Bearbeiten, ziehen zum Verschieben. Reihen und Bahnen der Lauflichter ergeben sich aus der Position.')),
    h('h3', {}, 'Lampen hinzufügen'), form(select('Profil', add.profileId, profiles, (v) => { add.profileId = v; refresh(); }), text('Name', add.name, (v) => { add.name = v; }), num('Anzahl', add.count, (v) => { add.count = v; refresh(); }, { min: 1, max: 64 }), num('Universum', add.universe, (v) => { add.universe = v; refresh(); }, { min: 0, max: 32767 }), select('Zone', add.zone, [['floor', 'Floor'], ['stage', 'Bühne']], (v) => { add.zone = v; })),
    h('div', { class: 'buttons' }, btn(start ? `Hinzufügen ab Adresse ${start}` : 'Kein Platz', create, 'accent', { disabled: !start })),
    h('h3', {}, 'Gruppen'), h('div', { class: 'form' }, S.show.groups.map((g) => h('div', { class: 'field' }, h('input', { type: 'text', value: g.name, 'aria-label': 'Gruppenname', onchange: (e) => editSection('groups', (l) => { l.find((x) => x.id === g.id).name = e.target.value; }) }), confirmBtn('Gruppe löschen', () => editSection('groups', (l) => l.filter((x) => x.id !== g.id)))))), btn('+ Gruppe', () => editSection('groups', (l) => { l.push({ id: uid('g'), name: 'Neue Gruppe' }); })),
    h('h3', {}, 'Raum'), form(text('Beschriftung vorne', S.show.room.frontLabel, (v) => editSection('room', (r) => { r.frontLabel = v; }), { maxLength: 20 }), text('Beschriftung hinten', S.show.room.backLabel, (v) => editSection('room', (r) => { r.backLabel = v; }), { maxLength: 20 })));
}

function profiles(ctx) {
  const save = (list) => editSection('profiles', (l) => { for (const p of list) { const i = l.findIndex((x) => x.id === p.id); if (i >= 0) l[i] = p; else l.push(p); } });
  return h('div', {}, h('div', { class: 'buttons' }, btn('Mitgelieferte Profile laden', async () => { const lib = await (await fetch('/presets/fixtures.json')).json(); if (await save(lib.profiles.filter((p) => !S.show.profiles.some((x) => x.id === p.id)))) notice('Profile geladen'); }),
    btn('Alle exportieren', () => download('fixtures.json', { format: 'lightdesk-profiles', version: 1, profiles: S.show.profiles })), btn('Importieren', () => upload((v) => { const l = v?.profiles ?? (v?.channels ? [v] : null); if (l) save(l); else notice('Keine LightDesk-Profile in dieser Datei.', 'error'); }, (t) => notice(t, 'error')))),
  listPage({ section: 'profiles', addLabel: 'Profil', describe: (p) => `${p.channels.length} Kanäle`, create: (id) => ({ id, name: 'Neues Profil', type: 'washer', channels: ['red', 'green', 'blue'].map((type) => ({ type, default: 0 })) }),
    detail: (p, set) => {
      const ch = (i, c) => set({ channels: p.channels.map((x, k) => (k === i ? { ...x, ...c } : x)) });
      const slots = (c, i) => ['colorWheel', 'gobo'].includes(c.type) && h('tr', {}, h('td', {}), h('td', { colSpan: 4 }, (c.slots ?? []).map((s, k) => { const sl = (o) => ch(i, { slots: c.slots.map((x, n) => (n === k ? { ...x, ...o } : x)) });
        return h('div', { class: 'buttons', style: { margin: '4px 0' } }, h('input', { type: 'text', value: s.name, 'aria-label': 'Name', onchange: (e) => sl({ name: e.target.value }) }), h('input', { type: 'number', min: 0, max: 255, value: s.value, 'aria-label': 'DMX-Wert', onchange: (e) => sl({ value: +e.target.value }) }), c.type === 'colorWheel' ? h('input', { type: 'color', value: s.color, 'aria-label': 'Farbe', onchange: (e) => sl({ color: e.target.value }) }) : null, btn('Entfernen', () => ch(i, { slots: c.slots.filter((_, n) => n !== k) }))); }),
        btn(c.type === 'gobo' ? '+ Gobo' : '+ Farbe', () => ch(i, { slots: [...(c.slots ?? []), { name: 'Neu', value: 0, color: '#ffffff' }] }))));
      return h('div', {}, form(text('Name', p.name, (name) => set({ name })), text('Hersteller', p.manufacturer ?? '', (manufacturer) => set({ manufacturer })), select('Art', p.type, TYPES, (type) => set({ type }))),
        h('table', {}, h('tr', {}, ['Kanal', 'Funktion', 'Grundwert', 'Notiz', ''].map((t) => h('th', {}, t))), p.channels.map((c, i) => [h('tr', {}, h('td', {}, i + 1),
          h('td', {}, h('select', { 'aria-label': `Funktion Kanal ${i + 1}`, onchange: (e) => ch(i, { type: CHANNELS[e.target.selectedIndex][0] }) }, CHANNELS.map(([v, l]) => h('option', { selected: v === c.type }, l)))),
          h('td', {}, h('input', { type: 'number', min: 0, max: 255, value: c.default, 'aria-label': `Grundwert Kanal ${i + 1}`, onchange: (e) => ch(i, { default: +e.target.value }) })), h('td', {}, h('input', { type: 'text', value: c.label ?? '', 'aria-label': `Notiz Kanal ${i + 1}`, onchange: (e) => ch(i, { label: e.target.value }) })),
          h('td', {}, p.channels.length > 1 ? btn('Entfernen', () => set({ channels: p.channels.filter((_, k) => k !== i) })) : null)), slots(c, i)])),
        h('div', { class: 'buttons' }, btn('+ Kanal', () => set({ channels: [...p.channels, { type: 'control', default: 0 }] })), btn('Dieses Profil exportieren', () => download(`${p.name}.json`, p))),
        h('p', { class: 'note' }, 'Der Grundwert wird immer gesendet, wenn LightDesk den Kanal nicht selbst steuert, z. B. „Shutter offen“. Profile, die noch Lampen verwenden, lassen sich nicht löschen.'));
    } }, ctx));
}

function limits({ refresh }) {
  const heads = S.show.fixtures.filter((f) => hasChannel(f, 'pan')); const f = heads.find((x) => x.id === head) ?? null;
  const l = f?.limits ?? S.show.limits; const own = Boolean(f?.limits);
  const save = (v) => (own ? update(f.id, { limits: { ...f.limits, ...v } }) : editSection('limits', (x) => { Object.assign(x, v); }));
  let pos = { pan: (l.minPan + l.maxPan) / 2, tilt: (l.minTilt + l.maxTilt) / 2 };
  const read = h('p', { class: 'note' }, 'Im Feld ziehen: Der Head leuchtet und fährt mit.');
  const live = (p) => { pos = p; read.textContent = `Pan ${p.pan}, Tilt ${p.tilt}`; if (f) edit('test', { items: [{ fixtureId: f.id, level: 1, color: '#ffffff', raw, ...p }] }); };
  const cell = (label, k) => num(`${label} (${Math.round(l[k] / 2.55)} %)`, l[k], (v) => save({ [k]: v }), { min: 0, max: 255 });
  return h('div', { class: 'split' }, h('div', { class: 'list' }, h('button', { class: `row${f ? '' : ' sel'}`, onclick: () => { head = null; edit('test', { items: [] }); refresh(); } }, 'Alle (global)'),
    heads.map((x) => h('button', { class: `row${x === f ? ' sel' : ''}`, onclick: () => { head = x.id; edit('test', { items: [] }); refresh(); } }, x.name, x.limits ? h('span', { class: 'quiet' }, ' eigene Grenzen') : null))),
  h('div', {}, f ? form(check('Eigene Grenzen statt der globalen', own, (v) => update(f.id, { limits: v ? { ...S.show.limits } : null })), check('Pan umkehren', f.invertPan, (invertPan) => update(f.id, { invertPan })), check('Tilt umkehren', f.invertTilt, (invertTilt) => update(f.id, { invertTilt }))) : null,
    !f || own ? form(cell('Pan von', 'minPan'), cell('Pan bis', 'maxPan'), cell('Tilt von', 'minTilt'), cell('Tilt bis', 'maxTilt')) : h('p', { class: 'note' }, 'Dieser Head nutzt die globalen Grenzen.'),
    f ? h('div', {}, pad({ ...pos, window: l, live, set: live }), read, check('Grenzen beim Anfahren ignorieren (nur zum Einmessen)', raw, (v) => { raw = v; }), own ? h('div', { class: 'buttons' }, btn('Position = Pan von', () => save({ minPan: pos.pan })), btn('= Pan bis', () => save({ maxPan: pos.pan })), btn('= Tilt von', () => save({ minTilt: pos.tilt })), btn('= Tilt bis', () => save({ maxTilt: pos.tilt }))) : null)
      : h('p', { class: 'note' }, 'Zum Einmessen links einen Head wählen.')));
}

export const PAGES = [
  { id: 'patch', title: 'Raum & Patch', render: patch },
  { id: 'profiles', title: 'Geräteprofile', render: profiles },
  { id: 'limits', title: 'Bewegungsgrenzen', lead: 'Alle Bewegungen werden in diesen Bereich eingepasst. Kein Head fährt in der Show darüber hinaus.', render: limits },
];
