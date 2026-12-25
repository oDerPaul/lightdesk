import { h, uid } from '../dom.js';
import { S, editSection } from '../store.js';
import { btn, confirmBtn } from './form.js';

const picked = new Map(); // section -> id

/** Master/detail page for one list of the show: select, add, duplicate, reorder, delete. */
export function listPage({ section, max = Infinity, create, detail, describe, addLabel = 'Neu', keepOne = false }, { refresh }) {
  const list = S.show[section];
  const cur = list.find((x) => x.id === picked.get(section)) ?? list[0];
  if (cur) picked.set(section, cur.id);
  const pick = (id) => { picked.set(section, id); refresh(); };
  const add = (item) => { picked.set(section, item.id); editSection(section, (l) => { l.push(item); }); };
  /** Changes the current entry; `fn` may mutate or return a new object. */
  const set = (fn) => editSection(section, (l) => { const i = l.findIndex((x) => x.id === cur.id); if (i >= 0) l[i] = (typeof fn === 'function' ? fn(l[i]) : { ...l[i], ...fn }) ?? l[i]; });
  const move = (d) => editSection(section, (l) => { const i = l.findIndex((x) => x.id === cur.id); if (l[i + d]) [l[i], l[i + d]] = [l[i + d], l[i]]; });
  const full = list.length >= max;
  return h('div', { class: 'split' },
    h('div', {}, h('div', { class: 'list' }, list.map((x) => h('button', { class: `row${x === cur ? ' sel' : ''}`, onclick: () => pick(x.id) }, x.name, describe ? h('div', { class: 'quiet', style: { 'font-size': '0.85em' } }, describe(x)) : null))),
      h('div', { class: 'buttons' }, btn(`+ ${addLabel}`, () => add(create(uid(section))), 'accent', { disabled: full }), full ? h('span', { class: 'quiet' }, `höchstens ${max}`) : null)),
    cur ? h('div', {}, detail(cur, set), h('div', { class: 'buttons' },
      btn('↑ Nach oben', () => move(-1), '', { disabled: cur === list[0] }), btn('↓ Nach unten', () => move(1), '', { disabled: cur === list.at(-1) }),
      btn('Duplizieren', () => add({ ...structuredClone(cur), id: uid(section), name: `${cur.name} 2` }), '', { disabled: full }),
      keepOne && list.length === 1 ? null : confirmBtn('Löschen', () => editSection(section, (l) => l.filter((x) => x.id !== cur.id))))) : h('p', { class: 'note' }, 'Noch nichts angelegt.'));
}
