import { h, notice } from '../dom.js';
import { S, edit, localTime, editWhole } from '../store.js';
import { btn, check, chip, confirmBtn, download, form, num, range, select, text, upload } from './form.js';
import { listPage } from './list.js';
import { lookEditor } from './look.js';

const DAYS = [[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']];
const when = (ms) => new Date(ms + S.sys.tz * 60000).toISOString().slice(0, 16).replace(/(\d+)-(\d+)-(\d+)T/, '$3.$2.$1 ');
const fade = (v, set) => num('Überblendzeit in s', v, set, { min: 0.5, max: 15, step: 0.5, empty: `Standard (${S.settings.fades.default})` });

function files() {
  let name = '';
  const fail = (t) => notice(t, 'error');
  return h('div', {},
    h('p', {}, 'Geladen: ', h('strong', {}, S.activeShow), S.dirty ? ' (Änderungen noch nicht gespeichert)' : ' (gespeichert)'),
    h('div', { class: 'buttons' }, btn('Speichern', async () => { if (await edit('saveShow')) notice('Gespeichert'); }, 'accent'), btn('Letzte Änderung rückgängig', () => edit('undo'), '', { disabled: !S.canUndo }),
      btn('Show exportieren', () => download(`${S.activeShow}.ldshow.json`, S.show)), btn('Show importieren', () => upload((value, n) => edit('import', { value, name: n }), fail))),
    form(text('Speichern unter …', '', (v) => { name = v; }, { placeholder: 'z. B. Fasching_Buehne' }), h('div', { class: 'field' }, h('span', {}, '\u00a0'), btn('Unter diesem Namen speichern', async () => { if (await edit('saveShow', { name })) notice('Gespeichert'); }))),
    h('h3', {}, 'Showfiles'),
    h('table', {}, S.shows.map((s) => h('tr', {}, h('td', {}, s.name === S.activeShow ? h('strong', {}, s.name) : s.name), h('td', { class: 'quiet' }, when(s.time)),
      h('td', {}, h('div', { class: 'buttons' }, btn(s.name === S.activeShow ? 'Zuletzt gespeicherten Stand laden' : 'Laden', () => edit('loadShow', { name: s.name })), s.name === S.activeShow ? null : confirmBtn('Löschen', () => edit('deleteShow', { name: s.name }))))))),
    h('h3', {}, 'Neue Show aus Vorlage'), h('div', { class: 'buttons' }, S.presets.map((p) => btn(p, () => edit('preset', { name: p })))),
    h('h3', {}, 'Sicherungen'), h('p', { class: 'note' }, 'Beim Speichern, Löschen und Wechseln wird der vorherige Stand gesichert, je Show die letzten fünf.'),
    S.backups.length ? h('table', {}, S.backups.map((b) => h('tr', {}, h('td', {}, b.name.slice(0, -25)), h('td', { class: 'quiet' }, when(b.time)), h('td', {}, btn('Wiederherstellen', () => edit('restore', { file: b.file })))))) : h('p', { class: 'note' }, 'Noch keine.'));
}

const statics = (ctx) => listPage({ section: 'statics', max: 20, addLabel: 'Liste', describe: (x) => `${x.active ? 'aktiv' : 'aus'}, ${x.items.length} Lampen`,
  create: (id) => ({ id, name: 'Standlicht', active: false, items: [] }),
  detail: (x, set) => h('div', {}, form(text('Name', x.name, (name) => set({ name })), check('Aktiv: diese Lampen aus der Show nehmen', x.active, (active) => set({ active }))),
    lookEditor({ key: `static-${x.id}`, items: x.items, keepOnBlackout: true, defaults: { level: 0.5, color: '#ffb060' }, save: (items) => set({ items }) })) }, ctx);

const moods = (ctx) => listPage({ section: 'moods', max: 6, addLabel: 'Grundlicht',
  create: (id) => ({ id, name: 'Grundlicht', fade: null, wash: { level: 0.2, color: '#ffb060' }, heads: { level: 0, color: '#ffffff', pan: 128, tilt: 128 }, items: [] }),
  detail: (x, set) => {
    const part = (k, label) => [range(`${label} Helligkeit`, x[k].level, (level) => set({ [k]: { ...x[k], level } })), h('label', { class: 'field' }, h('span', {}, `${label} Farbe`), h('input', { type: 'color', value: x[k].color, onchange: (e) => set({ [k]: { ...x[k], color: e.target.value } }) }))];
    return h('div', {}, form(text('Name', x.name, (name) => set({ name }), { maxLength: 24 }), fade(x.fade, (v) => set({ fade: v }))),
      h('h3', {}, 'Alle Washer und Heads des Floors'), form(part('wash', 'Washer'), part('heads', 'Heads'),
        num('Parkposition Pan (0–255)', x.heads.pan, (pan) => set({ heads: { ...x.heads, pan } }), { min: 0, max: 255 }), num('Parkposition Tilt (0–255)', x.heads.tilt, (tilt) => set({ heads: { ...x.heads, tilt } }), { min: 0, max: 255 })),
      h('h3', {}, 'Einzelne Lampen abweichend'), lookEditor({ key: `mood-${x.id}`, items: x.items, zone: 'floor', defaults: { level: 0.2, color: '#ffb060' }, save: (items) => set({ items }) }));
  } }, ctx);

const scenes = (ctx) => listPage({ section: 'scenes', max: 100, addLabel: 'Szene', create: (id) => ({ id, name: 'Neue Szene', fade: 1.5, floor: 'program', items: [] }),
  detail: (x, set) => h('div', {}, form(text('Name', x.name, (name) => set({ name }), { maxLength: 40 }), num('Überblendzeit in s', x.fade, (v) => set({ fade: v }), { min: 0, max: 20, step: 0.1 }),
    select('Floor währenddessen', x.floor, [['program', 'läuft weiter'], ['dark', 'dunkel']], (floor) => set({ floor }))),
  lookEditor({ key: `scene-${x.id}`, items: x.items, defaults: { color: '#ffd0a0' }, save: (items) => set({ items }), emptyText: 'Lampen oder Gruppe auswählen, dann Farbe und Helligkeit einstellen. Bühnenlampen, die nicht enthalten sind, bleiben in dieser Szene dunkel.' })) }, ctx);

function lineup() {
  let base = S.lineup; // what this text was written on top of
  const save = async (text) => { const ok = await edit('lineup', { text, base }); if (ok) base = text; return ok; };
  const area = h('textarea', { value: S.lineup, maxLength: 4000, spellcheck: false, placeholder: '23:00 – 01:00 DJ A\n01:00 – 03:00 DJ B', onchange: (e) => save(e.target.value) });
  return h('div', {}, h('label', { class: 'field' }, h('span', {}, 'Ein Eintrag pro Zeile (oder mit | getrennt)'), area), h('div', { class: 'buttons' }, btn('Speichern', async () => { if (await save(area.value)) notice('Gespeichert'); }, 'accent')));
}

function schedule() {
  const c = S.schedule; const set = (v) => editWhole('schedule', (now) => ({ ...now, ...v }));
  const time = (label, k) => h('label', { class: 'field' }, h('span', {}, label), h('input', { type: 'time', value: c[k], onchange: (e) => e.target.value && set({ [k]: e.target.value.slice(0, 5) }) }));
  const mode = (label, k) => select(label, c[k], [['cleaning', 'Putzlicht'], ['standby', 'Standby (dunkel)']], (v) => set({ [k]: v }));
  const p = S.state.plan;
  const status = p.phase === 'off' ? 'Der Zeitplan ist aus. Die Show läuft jederzeit.' : p.phase === 'open' ? 'Gerade geöffnet.' : `Gerade geschlossen${p.nextStart ? `, öffnet um ${localTime(p.nextStart)}` : ''}.`;
  return h('div', {}, h('p', {}, status), check('Zeitplan aktiv', c.enabled, (enabled) => set({ enabled })),
    c.enabled ? h('div', { class: 'buttons' }, p.closed ? btn('Jetzt öffnen (2 Stunden)', () => edit('openNow'), 'accent') : confirmBtn('Jetzt schließen', () => edit('closeNow'))) : null,
    form(time('Floor öffnet', 'start'), time('Floor schließt', 'end'), h('div', { class: 'field span' }, h('span', {}, 'Öffnungstage (Tag, an dem die Nacht beginnt)'), h('div', { class: 'chips' }, DAYS.map(([d, l]) => chip(l, c.days.includes(d), (on) => set({ days: on ? [...c.days, d] : c.days.filter((x) => x !== d) })))))),
    h('h3', {}, 'Beim Öffnen'), form(select('Startprogramm', c.startProgram, [['', 'zuletzt gewähltes'], ...S.show.programs.map((x) => [x.id, x.name])], (v) => set({ startProgram: v })), check('Auto-Mix einschalten', c.startAutoMix, (v) => set({ startAutoMix: v })), num('Überblendung in s', c.fadeSeconds, (v) => set({ fadeSeconds: v }), { min: 0, max: 30, step: 0.5 })),
    h('h3', {}, 'Vor dem Schließen'), form(num('Countdown in Minuten', c.warnMinutes, (v) => set({ warnMinutes: v }), { min: 1, max: 60 }), num('Verlängern um Minuten', c.extendMinutes, (v) => set({ extendMinutes: v }), { min: 5, max: 240 })),
    h('h3', {}, 'Außerhalb der Betriebszeit'), form(mode('Vor dem Öffnen', 'before'), mode('Nach dem Schließen', 'after'), num('Putzlicht höchstens Stunden (0 = unbegrenzt)', c.cleaningHours, (v) => set({ cleaningHours: v }), { min: 0, max: 24 })),
    h('h3', {}, 'Putzlicht'), h('p', { class: 'note' }, 'Ohne Auswahl leuchten alle Floor-Washer neutral weiß. Nicht enthaltene Lampen bleiben aus, Moving Heads parken in der Mitte ihres Bereichs.'),
    lookEditor({ key: 'cleaning', items: c.cleaning, defaults: { level: 0.6, color: '#fff0dc' }, save: (cleaning) => set({ cleaning }) }));
}

export const PAGES = [
  { id: 'files', title: 'Showfiles', lead: 'Änderungen wirken sofort und überstehen einen Neustart. In die Showdatei kommen sie erst mit „Speichern“.', render: files },
  { id: 'scenes', title: 'Szenen', lead: 'Feste Bilder für Bühne und Programm. Durchgeschaltet werden sie im Reiter „Szenen / Show“ in dieser Reihenfolge.', render: scenes },
  { id: 'moods', title: 'Grundlicht', lead: 'Ruhiges Licht für den Floor bei Bühnenprogramm, Pausen oder Einlass. Die Bühne bleibt davon unberührt.', render: moods },
  { id: 'statics', title: 'Standlicht', lead: 'Lampen, die den ganzen Abend konstant leuchten, etwa für Tische. Programme, Farben, Specials und Dimmer lassen sie in Ruhe.', render: statics },
  { id: 'lineup', title: 'Lineup', render: lineup },
  { id: 'schedule', title: 'Zeitplan', render: schedule },
];
