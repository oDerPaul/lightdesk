import { h } from '../dom.js';
import { S, edit, on } from '../store.js';
import { closeDropdown, dropdownOpen } from './dropdown.js';
import { PAGES as OPERATE } from './operate.js';
import { PAGES as RIG } from './rig.js';
import { PAGES as SHOW } from './show.js';
import { PAGES as SYSTEM } from './system.js';

const SECTIONS = [OPERATE, SHOW, RIG, SYSTEM];
let current = 'files';

export function editView() {
  const page = h('div', { class: 'page' });
  const nav = h('nav', {}, SECTIONS.flatMap((pages, i) => [i ? h('hr', {}) : null, ...pages.map((p) => { const b = h('button', { onclick: () => { if (current === p.id) return; pageDef().leave?.(); current = p.id; edit('test', { items: [] }); render(true); } }, p.title); b.p = p; return b; })]));
  let live = null; let pending = false; let down = false;
  const pageDef = () => SECTIONS.flat().find((p) => p.id === current);

  function render(top = false) {
    pending = false;
    const scroll = top ? 0 : page.scrollTop;
    const focusable = () => [...page.querySelectorAll('input, select, textarea, button')];
    const at = focusable().indexOf(document.activeElement);
    const def = pageDef();
    const body = def.render({ refresh: () => render() });
    live = [body, ...body.querySelectorAll('*')].filter((e) => e.live);
    page.replaceChildren(h('h1', {}, def.title), def.lead ? h('p', { class: 'lead' }, def.lead) : '', body);
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.p.id === current));
    page.scrollTop = scroll;
    if (at >= 0 && !top) focusable()[at]?.focus({ preventScroll: true });
    live.forEach((e) => e.live());
  }

  // New data must never pull the form away under a finger or in the middle of typing.
  const busy = () => down || dropdownOpen() || document.activeElement?.matches?.('.page input:not([type=checkbox], [type=range], [type=color]), .page textarea');
  const later = () => setTimeout(() => { if (pending && !busy()) render(); }, 60);
  const change = () => { if (busy()) pending = true; else render(); };
  const press = () => { down = true; if (performance.now() - touched > 20000) { touched = performance.now(); edit('touch'); } };
  const lift = () => { down = false; later(); };
  let touched = performance.now();
  window.addEventListener('pointerdown', press, true); window.addEventListener('pointerup', lift, true); window.addEventListener('pointercancel', lift, true);
  page.addEventListener('focusout', later); window.addEventListener('dropdownclose', later);
  const off = [on('config', change), on('live', () => live?.forEach((e) => e.live())), on('audio', change), on('lineup', change)];
  render(true);
  return { el: h('div', { class: 'edit' }, nav, page), dispose: () => {
    off.forEach((f) => f()); window.removeEventListener('dropdownclose', later); closeDropdown();
    pageDef().leave?.();
    window.removeEventListener('pointerdown', press, true); window.removeEventListener('pointerup', lift, true); window.removeEventListener('pointercancel', lift, true);
    if (S.edit) edit('test', { items: [] });
  } };
}
