import { h } from '../dom.js';

let open = null; // only one at a time

/** An open list must not be pulled away by new data, see edit.js. */
export const dropdownOpen = () => open !== null;
export const closeDropdown = () => open?.();

/**
 * Replaces the browser's own <select>: that one closes whenever the page is redrawn and is cut off or
 * ignored on some touch screens. The list lies on top of everything, always fits on the screen and scrolls by itself.
 */
export function dropdown(value, options, set, { label = '' } = {}) {
  let current = value;
  const name = () => options.find(([v]) => v === current)?.[1] ?? '';
  const text = h('span', {}, name());
  const el = h('button', { type: 'button', class: 'dropdown', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `${label} ${name()}`.trim() }, text);

  function show() {
    closeDropdown();
    const items = options.map(([v, l]) => h('button', { type: 'button', role: 'option', class: v === current ? 'sel' : '', 'aria-selected': `${v === current}`, onclick: () => pick(v) }, l));
    const list = h('div', { class: 'dropdown-list', role: 'listbox', 'aria-label': label }, items);
    const back = h('div', { class: 'dropdown-back', onpointerdown: (e) => { e.preventDefault(); close(); } });
    const close = () => {
      open = null; back.remove(); list.remove(); el.setAttribute('aria-expanded', 'false');
      window.removeEventListener('resize', close); window.removeEventListener('keydown', keys, true);
      window.dispatchEvent(new Event('dropdownclose'));
    };
    const pick = (v) => { const changed = v !== current; current = v; text.textContent = name(); close(); el.focus({ preventScroll: true }); if (changed) set(v); };
    const keys = (e) => {
      const at = items.indexOf(document.activeElement);
      const to = { ArrowDown: Math.min(items.length - 1, at + 1), ArrowUp: Math.max(0, at - 1), Home: 0, End: items.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); items[to].focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); el.focus({ preventScroll: true }); }
    };
    document.body.append(back, list);
    const b = el.getBoundingClientRect(); const gap = 4; const edge = 8;
    const below = window.innerHeight - b.bottom - gap - edge; const above = b.top - gap - edge;
    const up = list.scrollHeight > below && above > below;
    const width = Math.min(Math.max(b.width, 180), window.innerWidth - 2 * edge);
    Object.assign(list.style, { minWidth: `${width}px`, maxWidth: `${window.innerWidth - 2 * edge}px`, maxHeight: `${Math.max(120, up ? above : below)}px`, ...(up ? { bottom: `${window.innerHeight - b.top + gap}px` } : { top: `${b.bottom + gap}px` }) });
    list.style.left = `${Math.max(edge, Math.min(b.left, window.innerWidth - list.offsetWidth - edge))}px`;
    el.setAttribute('aria-expanded', 'true');
    open = close;
    window.addEventListener('resize', close); window.addEventListener('keydown', keys, true);
    const sel = items.find((x) => x.classList.contains('sel')) ?? items[0];
    if (sel) { list.scrollTop = sel.offsetTop - list.clientHeight / 2; sel.focus({ preventScroll: true }); }
  }
  el.addEventListener('click', show);
  el.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } });
  return el;
}
