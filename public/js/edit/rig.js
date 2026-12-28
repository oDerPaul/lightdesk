import { h, notice, uid } from '../dom.js';
import { roomView } from '../room.js';
import { S, edit, editSection } from '../store.js';
import { btn, check, chip, confirmBtn, form, hasChannel, num, pad, select, text } from './form.js';
import { PAGES as PROFILES } from './profiles.js';
import { PAGES as TESTER } from './tester.js';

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
  ...PROFILES,
  ...TESTER,
  { id: 'limits', title: 'Bewegungsgrenzen', lead: 'Alle Bewegungen werden in diesen Bereich eingepasst. Kein Head fährt in der Show darüber hinaus.', render: limits },
];
