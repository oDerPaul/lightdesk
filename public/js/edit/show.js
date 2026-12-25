import { gradient, h } from '../dom.js';
import { S, edit } from '../store.js';
import { check, chip, color, colorList, form, hasChannel, limitsOf, num, pad, range, select, text, timeout } from './form.js';
import { listPage } from './list.js';

const LIGHTS = [['static', 'Dauerlicht'], ['chase', 'Lauflicht'], ['pingpong', 'Ping-Pong'], ['wave', 'Welle'], ['pulse', 'Puls'], ['alternate', 'Wechsel (Schachbrett)'], ['sparkle', 'Funkeln']];
const DIRS = [['front-back', 'vorne → hinten'], ['back-front', 'hinten → vorne'], ['left-right', 'links → rechts'], ['right-left', 'rechts → links'], ['center-out', 'Mitte → außen'], ['out-center', 'außen → Mitte']];
const MODES = [['static', 'nur erste Farbe'], ['rows', 'je Reihe'], ['rails', 'je Bahn'], ['cycle', 'alle zusammen im Wechsel'], ['gradient', 'fließender Verlauf']];
const MOTIONS = [['hold', 'Stillstand'], ['sweep', 'Schwenk'], ['fan', 'Fächer außen ↔ innen'], ['wave', 'Welle vorne → hinten'], ['circle', 'Kreis'], ['eight', 'Acht'], ['beat-positions', 'Positionen im Beat']];
const TYPES = [['strobe', 'Strobe'], ['blinder', 'Blinder'], ['focus', 'Fester Fokus (Discokugel)'], ['blackout', 'Blackout'], ['floor-blackout', 'Floor Blackout'], ['fog', 'Nebel']];
const beats = (label, v, set, max = 128) => num(label, v, set, { min: 0.25, max, step: 0.25 });

function layer(title, l, set, extra) {
  const light = (c) => set({ light: { ...l.light, ...c } }); const t = l.light.type;
  return h('div', {}, h('h3', {}, title), form(
    range('Helligkeit', l.level, (level) => set({ level })), select('Lichteffekt', t, LIGHTS, (type) => light({ type })),
    ['chase', 'pingpong', 'wave'].includes(t) ? select('Richtung', l.light.direction, DIRS, (direction) => light({ direction })) : null,
    t !== 'static' ? beats(['chase', 'pingpong'].includes(t) ? 'Beats pro Schritt' : 'Dauer in Beats', l.light.beats, (v) => light({ beats: v }), 64) : null,
    ['chase', 'pingpong', 'sparkle'].includes(t) ? num('Nachleuchten', l.light.tail, (tail) => light({ tail }), { min: 0, max: 8, step: 0.25 }) : null,
    t !== 'static' ? range('Grundhelligkeit', l.light.min, (min) => light({ min })) : null,
    colorList('Farben', l.colors, (colors) => set({ colors })), select('Farbverteilung', l.colorMode, MODES, (colorMode) => set({ colorMode })),
    l.colorMode !== 'static' ? beats('Farbwechsel alle Beats', l.colorBeats, (colorBeats) => set({ colorBeats })) : null, extra,
    h('div', { class: 'field span' }, h('span', {}, 'Nur diese Gruppen (ohne Auswahl: alle)'), h('div', { class: 'chips' }, S.show.groups.map((g) => chip(g.name, l.groups.includes(g.id), (on) => set({ groups: on ? [...l.groups, g.id] : l.groups.filter((x) => x !== g.id) })))))));
}

const programs = (ctx) => listPage({ section: 'programs', max: 12, keepOne: true, addLabel: 'Programm', create: (id) => ({ id, name: 'Neues Programm', wash: { light: { type: 'chase' }, colors: ['#ff2040'] }, heads: { motion: { type: 'sweep' } } }),
  detail: (p, set) => {
    const wash = (c) => set((x) => ({ ...x, wash: { ...x.wash, ...c } })); const heads = (c) => set((x) => ({ ...x, heads: { ...x.heads, ...c } }));
    const m = p.heads.motion; const mo = (c) => heads({ motion: { ...m, ...c } });
    const gobos = [...new Set(S.show.profiles.flatMap((q) => q.channels.find((c) => c.type === 'gobo')?.slots.map((g) => g.name) ?? []))];
    return h('div', {}, form(text('Name', p.name, (name) => set({ name }), { maxLength: 24 }), text('Kurzbeschreibung', p.hint, (hint) => set({ hint }), { maxLength: 40 }),
      num('Überblendzeit in s', p.fade, (fade) => set({ fade }), { min: 0.5, max: 15, step: 0.5, empty: `Standard (${S.settings.fades.default})` }), check('Im Auto-Mix verwenden', p.auto, (auto) => set({ auto }))),
    layer('Washer', p.wash, wash),
    layer('Moving Heads', p.heads, heads, gobos.length ? [select('Gobo', p.heads.gobo, [['', 'Offen'], ...gobos.map((g) => [g, g])], (gobo) => heads({ gobo })), num('Gobo-Rotation (DMX)', p.heads.goboRotation, (goboRotation) => heads({ goboRotation }), { min: 0, max: 255 })] : null),
    h('h3', {}, 'Bewegung'), form(select('Bewegung', m.type, MOTIONS, (type) => mo({ type })), m.type !== 'hold' ? [num('Dauer in Beats', m.beats, (v) => mo({ beats: v }), { min: 1, max: 128 }), range('Größe im erlaubten Bereich', m.size, (size) => mo({ size }))] : null,
      ['sweep', 'circle', 'eight', 'wave'].includes(m.type) ? num('Versatz vorne ↔ hinten', m.spread, (spread) => mo({ spread }), { min: 0, max: 2, step: 0.1 }) : null,
      check('Rechte Raumseite spiegeln', m.mirror, (mirror) => mo({ mirror })), num('Mitte Pan (−1 bis 1)', m.pan, (pan) => mo({ pan }), { min: -1, max: 1, step: 0.05 }), num('Mitte Tilt (−1 bis 1)', m.tilt, (tilt) => mo({ tilt }), { min: -1, max: 1, step: 0.05 })));
  } }, ctx);

const overlays = (ctx) => listPage({ section: 'overlays', max: 12, addLabel: 'Farbe', create: (id) => ({ id, name: 'Neue Farbe', colors: ['#ff2040'] }),
  detail: (o, set) => h('div', {}, h('div', { style: { height: '28px', 'border-radius': '6px', background: gradient(o.colors), 'margin-bottom': '12px' } }), form(text('Name', o.name, (name) => set({ name }), { maxLength: 24 }), timeout('Zurück nach', o.timeout, (v) => set({ timeout: v })),
    colorList('Farben', o.colors, (colors) => set({ colors })), select('Verteilung', o.mode, MODES, (mode) => set({ mode })), o.mode !== 'static' ? beats('Wechsel alle Beats', o.beats, (v) => set({ beats: v })) : null,
    check('Auch Moving Heads färben', o.includeHeads, (v) => set({ includeHeads: v })), check('Volles Licht statt Programm-Muster', o.full, (v) => set({ full: v })))) }, ctx);

function targets(s, set) {
  const heads = S.show.fixtures.filter((f) => hasChannel(f, 'pan'));
  return h('div', {}, h('h3', {}, 'Moving Heads auf das Ziel richten'), h('p', { class: 'note' }, 'Beim Ziehen leuchtet der Head weiß und fährt mit. Weiter als bis zum gelben Rahmen fährt er nicht.'),
    h('div', { class: 'chips' }, heads.map((f) => { const on = s.targets.some((t) => t.fixtureId === f.id); return chip(f.name, on, (v) => set({ targets: v ? [...s.targets, { fixtureId: f.id, pan: 128, tilt: 128 }] : s.targets.filter((t) => t.fixtureId !== f.id) })); })),
    h('div', { class: 'form' }, s.targets.map((t) => { const f = heads.find((x) => x.id === t.fixtureId); if (!f) return null;
      const show = (p) => edit('test', { items: [{ fixtureId: f.id, level: 1, color: '#ffffff', ...p }] });
      return h('div', { class: 'field' }, h('span', {}, `${f.name}: Pan ${Math.round(t.pan)}, Tilt ${Math.round(t.tilt)}`), pad({ pan: t.pan, tilt: t.tilt, window: limitsOf(f), live: show, set: (p) => set({ targets: s.targets.map((x) => (x.fixtureId === f.id ? { ...x, ...p } : x)) }) })); })));
}

const specials = (ctx) => listPage({ section: 'specials', max: 8, addLabel: 'Special', create: (id) => ({ id, name: 'Neues Special', type: 'blinder', mode: 'hold', timeout: 15 }),
  detail: (s, set) => { const flash = s.type === 'strobe' || s.type === 'blinder'; return h('div', {}, form(text('Name', s.name, (name) => set({ name }), { maxLength: 24 }), select('Art', s.type, TYPES, (type) => set((x) => ({ id: x.id, name: x.name, mode: x.mode, timeout: x.timeout, type }))),
    select('Bedienung', s.mode, [['toggle', 'an / aus'], ['hold', 'nur solange gehalten']], (mode) => set({ mode })), timeout(s.type === 'fog' ? 'Höchstdauer (max. 30 s)' : 'Zurück nach', s.timeout, (v) => set({ timeout: v })),
    s.type !== 'fog' ? [num('Einblenden in s', s.fadeIn / 1000, (v) => set({ fadeIn: v * 1000 }), { min: 0, max: flash ? 0.1 : 15, step: flash ? 0.01 : 0.1 }), num('Ausblenden in s', s.fadeOut / 1000, (v) => set({ fadeOut: v * 1000 }), { min: 0, max: 15, step: 0.1 })] : null,
    !s.type.includes('blackout') ? range('Stärke', s.level, (level) => set({ level })) : null,
    flash ? [color('Farbe', s.color, (c) => set({ color: c })), check('Auch Moving Heads', s.heads, (v) => set({ heads: v }))] : null, s.type === 'strobe' ? num('Blitze pro Sekunde', s.rate, (rate) => set({ rate }), { min: 1, max: 12 }) : null,
    s.type === 'focus' ? range('Übriges Licht', s.restLevel, (v) => set({ restLevel: v })) : null, s.type === 'blackout' ? check('Auch die Bühne', s.includeStage, (v) => set({ includeStage: v })) : null), s.type === 'focus' ? targets(s, set) : null); } }, ctx);

export const PAGES = [
  { id: 'programs', title: 'Programme', lead: 'Das gerade laufende Programm ändert sich sofort mit.', render: programs },
  { id: 'overlays', title: 'Farben', render: overlays },
  { id: 'specials', title: 'Specials', render: specials },
];
