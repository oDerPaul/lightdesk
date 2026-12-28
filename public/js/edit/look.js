import { h } from '../dom.js';
import { roomView } from '../room.js';
import { S, edit } from '../store.js';
import { btn, check, chip, color, form, hasChannel, limitsOf, pad, range, select } from './form.js';

const selections = new Map(); // editor key -> Set of fixture ids
let preview = true;

/**
 * Assigns fixed looks to lamps: pick lamps in the room, set light and position.
 * Shared by scenes, Standlicht, floor moods and the cleaning light.
 * `save(items)` stores the complete new list.
 */
export function lookEditor({ key, items, save, defaults = {}, keepOnBlackout = false, zone, emptyText }) {
  if (!selections.has(key)) selections.set(key, new Set());
  const sel = selections.get(key);
  const fixtures = S.show.fixtures.filter((f) => (!zone || f.zone === zone) && !['fogger'].includes(S.show.profiles.find((p) => p.id === f.profileId)?.type));
  for (const id of [...sel]) if (!fixtures.some((f) => f.id === id)) sel.delete(id);
  const of = (id) => items.find((t) => t.fixtureId === id);
  const chosen = () => fixtures.filter((f) => sel.has(f.id));
  const base = { level: 1, color: '#ffffff', white: null, amber: null, uv: null, pan: 128, tilt: 128, gobo: '', ...(keepOnBlackout && { keepOnBlackout: true }), ...defaults };
  const test = (list) => { if (preview) edit('test', { items: list }); };
  const patched = (change) => { // applies to every selected lamp, adding it if necessary
    const next = items.map((t) => (sel.has(t.fixtureId) ? { ...t, ...change } : t));
    for (const id of sel) if (!of(id)) next.push({ fixtureId: id, ...base, ...change });
    return next;
  };
  const side = h('div', {});
  const room = roomView({ names: true, selected: () => sel, onSelect: (id) => { if (!id) sel.clear(); else if (sel.has(id)) sel.delete(id); else sel.add(id); draw(); } });
  room.classList.add('edit-room');

  function draw() {
    const list = chosen(); const first = list.map((f) => of(f.id)).find(Boolean) ?? base;
    const any = (t) => list.some((f) => hasChannel(f, t));
    const set = (change) => save(patched(change));
    const live = (change) => test(patched(change));
    const slider = (k, label) => (any(k) ? range(label, first[k] ?? 0, (v) => set({ [k]: v }), { live: (v) => live({ [k]: v }) }) : null);
    const head = list.find((f) => hasChannel(f, 'pan'));
    const gobos = head && S.show.profiles.find((p) => p.id === head.profileId).channels.find((c) => c.type === 'gobo')?.ranges?.filter((r) => r.type !== 'off');
    side.replaceChildren(
      h('div', { class: 'chips' }, chip('Alle', list.length === fixtures.length, (on) => { sel.clear(); if (on) fixtures.forEach((f) => sel.add(f.id)); draw(); }),
        S.show.groups.map((g) => { const ids = fixtures.filter((f) => f.groups.includes(g.id)).map((f) => f.id); if (!ids.length) return null; const all = ids.every((i) => sel.has(i)); return chip(g.name, all, (on) => { ids.forEach((i) => (on ? sel.add(i) : sel.delete(i))); draw(); }); })),
      check('Live auf den Lampen zeigen', preview, (v) => { preview = v; edit('test', { items: v ? items : [] }); }),
      !list.length ? h('p', { class: 'note' }, emptyText ?? 'Lampen im Raum oder über eine Gruppe auswählen.') : h('div', {},
        h('h3', {}, list.length === 1 ? list[0].name : `${list.length} Lampen`),
        form(range('Helligkeit', first.level, (v) => set({ level: v }), { live: (v) => live({ level: v }) }), color('Farbe', first.color, (v) => set({ color: v })),
          slider('white', 'Weiß'), slider('amber', 'Amber'), slider('uv', 'UV'),
          gobos?.length ? select('Gobo', first.gobo, [['', 'Offen'], ...gobos.map((g) => [g.label, g.label])], (v) => set({ gobo: v })) : null,
          keepOnBlackout ? check('Bei Blackout anlassen', first.keepOnBlackout, (v) => set({ keepOnBlackout: v })) : null),
        head ? h('div', { class: 'field' }, h('span', {}, 'Position (Pan ↔, Tilt ↕), gelb = erlaubter Bereich'), pad({ pan: first.pan, tilt: first.tilt, window: limitsOf(head), live: (p) => live(p), set: (p) => set(p) })) : null,
        h('div', { class: 'buttons' }, list.some((f) => !of(f.id)) ? btn('Hinzufügen', () => set({}), 'accent') : null,
          list.some((f) => of(f.id)) ? btn('Auswahl entfernen', () => save(items.filter((t) => !sel.has(t.fixtureId)))) : null)),
      h('p', { class: 'note' }, items.length ? `Enthalten: ${items.map((t) => fixtures.find((f) => f.id === t.fixtureId)?.name).filter(Boolean).join(', ')}` : 'Noch keine Lampen enthalten.'));
    room.draw();
  }
  draw();
  test(items);
  const el = h('div', { class: 'split wide' }, room, side);
  el.live = () => room.draw();
  return el;
}
