import { categoryTabs, colorArea, cueControls, gainControl, genreBar, layerControl, moodTiles, programTiles, targetPicker, specialTiles, tapTile } from './dj.js';
import { fader, h } from './dom.js';
import { S, on, send } from './store.js';

/** One-handed phone layout: big tiles, tabs within thumb reach, nothing scrolls sideways. */
export function mobileView() {
  let tiles = []; let tab = sessionStorage.getItem('lightdesk.mtab');
  const { dj, cues } = S.access;
  const TABS = [dj && ['club', 'Programme'], dj && ['colors', 'Farben'], dj && ['specials', 'Specials'], cues && ['show', 'Szenen']].filter(Boolean);
  if (!TABS.some(([k]) => k === tab)) tab = TABS[0]?.[0];
  const body = h('div', { class: 'm-body' });
  const nav = h('nav', { class: 'm-tabs', role: 'tablist' }, TABS.map(([k, l]) => { const b = h('button', { role: 'tab', onclick: () => { tab = k; sessionStorage.setItem('lightdesk.mtab', k); build(); } }, l); b.k = k; return b; }));
  const closed = h('div', { class: 'shut', hidden: true }, h('div', {}, h('strong', {}, 'Geschlossen'), h('p', {}, 'Außerhalb der Betriebszeit ist die Show gesperrt.')));
  const el = h('div', { class: 'mobile' }, body, TABS.length > 1 ? nav : null, closed);
  const grid = (list) => h('div', { class: 'm-grid' }, list);

  const pages = {
    club() {
      const cat = categoryTabs(build); const p = programTiles(cat.current); const tap = tapTile();
      const f = fader({ label: 'Floor', get: () => S.state.master, set: (v) => send({ t: 'master', v }) }); f.refresh = f.update;
      const g = genreBar(); const a = gainControl(); tiles = [...p, cat.el, g, f, a];
      return [g, cat.el, targetPicker(), grid(p), h('div', { class: 'm-row' }, tap, f), a];
    },
    colors() { const c = colorArea(build); tiles = c.all; const w = layerControl('wash', 'Washer'); const hd = layerControl('heads', 'Heads'); tiles = [...tiles, w, hd];
      return [c.el, targetPicker(), c.note, grid(c.tiles), h('div', { class: 'm-layers' }, w, hd)]; },
    specials() {
      const s = specialTiles(); const m = moodTiles(); tiles = [...s, ...m];
      return [grid(s), m.length ? h('h2', {}, 'Grundlicht Floor') : null, m.length ? h('div', { class: 'm-grid short' }, m) : null];
    },
    show() {
      const c = cueControls(); const m = dj ? [] : moodTiles();
      const f = fader({ label: 'Bühne', get: () => S.state.stageMaster, set: (v) => send({ t: 'stageMaster', v }) }); f.refresh = f.update;
      tiles = [c, f, ...m];
      return [h('div', { class: 'now' }, h('small', {}, 'Jetzt'), c.now), h('div', { class: 'next' }, h('small', {}, 'Danach'), c.next), h('div', { class: 'm-steps' }, c.fwd, c.back), h('div', { class: 'm-row' }, f, c.end), m.length ? h('div', { class: 'm-grid short' }, m) : null];
    },
  };

  function build() {
    tiles.forEach((t) => t.dispose?.());
    body.className = `m-body m-${tab ?? 'none'}`;
    body.replaceChildren(...(tab ? pages[tab]() : [h('p', { class: 'lead' }, 'Für Mobilgeräte ist kein Bereich freigegeben.')]).filter(Boolean));
    nav.querySelectorAll('button').forEach((b) => { b.classList.toggle('sel', b.k === tab); b.setAttribute('aria-selected', b.k === tab); });
    refresh();
  }
  const refresh = () => { tiles.forEach((t) => t.refresh?.()); closed.hidden = !S.state.plan.closed; };
  const off = [on('state', refresh), on('config', build), on('second', refresh), on('live', () => tiles.forEach((t) => t.live?.()))];
  build();
  return { el, dispose: () => { off.forEach((f) => f()); tiles.forEach((t) => t.dispose?.()); } };
}
