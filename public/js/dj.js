import { fader, gradient, h } from './dom.js';
import { roomView } from './room.js';
import { GAIN_MAX } from '/shared/beat-detector.js';
import { CATEGORIES, POOL } from '/shared/colors.js';
import { S, clockText, masterDate, on, send } from './store.js';

const STAGE_COLORS = [['Warm', { color: '#ffc890' }, '#ffc890'], ['Weiß', { color: '#ffffff' }, '#ffffff'], ['Amber', { color: '#000000', amber: 1, white: 0.2 }, '#ffa030'], ['Rot', { color: '#ff0010' }, '#ff0010'],
  ['Pink', { color: '#ff1090' }, '#ff1090'], ['Blau', { color: '#0a28ff' }, '#0a28ff'], ['Grün', { color: '#00ff40' }, '#00ff40'], ['UV', { color: '#000000', uv: 1 }, '#6a20ff']];
const pref = { get: (k, d) => localStorage.getItem(`lightdesk.${k}`) ?? d, set: (k, v) => localStorage.setItem(`lightdesk.${k}`, v) };

/** Button whose countdown bar runs with the master's timer. */
function tile({ cls = '', label, hint, swatch, press, release, title }) {
  const bar = h('i', { class: 'timer' }); const left = h('span', { class: 'left' });
  const el = h('button', { class: `tile ${cls}`, title }, swatch && h('span', { class: 'swatch', style: { background: swatch } }),
    h('span', { class: 'name' }, label), hint && h('span', { class: 'hint' }, hint), left, bar);
  if (release) {
    let id = null; let keep = null;
    const up = (e) => { if (e && e.pointerId !== id) return; if (id === null) return; id = null; clearInterval(keep); release(); };
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; el.setPointerCapture(id); press();
      keep = setInterval(() => send({ t: 'hold' }), 400);
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, up);
    const blur = () => up(null);
    window.addEventListener('blur', blur);
    el.dispose = () => { window.removeEventListener('blur', blur); up(null); };
  } else el.addEventListener('click', press);
  el.set = (on, timer) => {
    el.classList.toggle('on', on); el.setAttribute('aria-pressed', on);
    const rest = timer?.duration ? Math.max(0, timer.remaining - (performance.now() - S.stateAt)) : null;
    bar.style.transform = `scaleX(${rest === null ? 0 : rest / timer.duration})`;
    left.textContent = rest === null ? '' : `${Math.ceil(rest / 1000)} s`;
  };
  return el;
}

const st = () => S.state;

/** Which lamps the next tap on a program or an override is meant for. Belongs to this station only. */
let target = 'all';
export function targetPicker() {
  const LIST = [['all', 'Alles'], ['wash', 'Nur Washer'], ['heads', 'Nur Heads']];
  const el = h('div', { class: 'seg target', role: 'group', 'aria-label': 'Auswahl gilt für' }, LIST.map(([k, l]) => h('button', { onclick: () => { target = k; draw(); } }, l)));
  const draw = () => [...el.children].forEach((b, i) => { const on = LIST[i][0] === target; b.classList.toggle('sel', on); b.classList.toggle('narrow', on && target !== 'all'); b.setAttribute('aria-pressed', on); });
  draw();
  return el;
}

/** Quick choice of the music style, its automatic mode and the push button. */
export function genreBar() {
  const auto = h('button', { class: 'auto', onclick: () => send({ t: 'genreAuto', on: !st().genreAuto }) }, 'Auto');
  const list = S.show.genres.map((g) => { const b = h('button', { onclick: () => send({ t: 'genre', id: g.id }) }, g.name); b.g = g; return b; });
  const peak = tile({ cls: 'peak', label: 'PEAK', title: 'Kurz mehr Licht und Bewegung', press: () => send({ t: 'peak', on: !st().peak }) });
  const el = h('div', { class: 'genres' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'Musikrichtung' }, auto, list), peak);
  el.refresh = () => {
    auto.classList.toggle('narrow', st().genreAuto); auto.classList.toggle('sel', st().genreAuto); auto.setAttribute('aria-pressed', st().genreAuto);
    list.forEach((b) => { const on = b.g.id === st().genre; b.classList.toggle('sel', on); b.classList.toggle('narrow', on); b.setAttribute('aria-pressed', on); });
    peak.set(Boolean(st().peak), st().peak);
  };
  return el;
}

/**
 * Gain of the music analysis, also while locked. The bars behind it show bass and energy live.
 * In automatic mode the fader shows what the automatic does; moving it takes over from there.
 */
export function gainControl() {
  const now = () => { const g = st().audioAuto ? S.live?.g ?? 0 : st().audioGain; return Math.min(GAIN_MAX, Math.max(-GAIN_MAX, g)); };
  const f = fader({ label: 'Audio-Gain', get: () => (now() + GAIN_MAX) / (2 * GAIN_MAX), step: 1 / (2 * GAIN_MAX), id: 'f-gain',
    format: (v) => { const g = Math.round(v * 2 * GAIN_MAX - GAIN_MAX); return `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g)} dB`; },
    set: (v) => send({ t: 'audioGain', v: Math.round(v * 2 * GAIN_MAX - GAIN_MAX) }) });
  const bass = h('i', {}); const energy = h('i', {});
  f.append(h('div', { class: 'gain-meter', title: 'oben Bass, unten Energie' }, bass, energy));
  const auto = h('button', { class: 'btn big toggle', title: 'Lautstärke der Musik selbst ausgleichen', onclick: () => send({ t: 'audioAuto', on: !st().audioAuto }) }, 'Auto');
  const el = h('div', { class: 'gain-control' }, f, auto);
  el.refresh = () => { auto.classList.toggle('sel', st().audioAuto); auto.setAttribute('aria-pressed', st().audioAuto); f.update(); };
  el.live = () => { bass.style.transform = `scaleX(${S.live?.b ?? 0})`; energy.style.transform = `scaleX(${S.live?.e ?? 0})`; if (st().audioAuto) f.update(); };
  return el;
}

/** Dimmer and pause of one layer. */
export function layerControl(key, label) {
  const f = fader({ label, get: () => st()[key === 'wash' ? 'washMaster' : 'headMaster'], set: (v) => send({ t: key === 'wash' ? 'washMaster' : 'headMaster', v }) });
  const b = h('button', { class: 'btn big toggle', onclick: () => send({ t: 'pause', layer: key, on: !st().paused[key] }) });
  const el = h('div', { class: 'layer-control' }, f, b);
  el.refresh = () => { const p = st().paused[key]; f.update(); b.textContent = p ? '▶' : 'II'; b.classList.toggle('sel', p); b.setAttribute('aria-label', `${label} ${p ? 'weiterlaufen lassen' : 'anhalten'}`); b.title = p ? 'weiterlaufen lassen' : 'anhalten'; };
  return el;
}

/** Colours a program shows right now: its own, or whatever is switched on in the pool. */
function paletteOf(p) {
  const l = p.wash.level > 0 ? p.wash : p.heads;
  return l.colorSource === 'pool' ? POOL.filter((c) => st().pool.includes(c.id)).map((c) => c.css) : l.colors;
}
const usesPool = (p) => (p.wash.level > 0 && p.wash.colorSource === 'pool') || (p.heads.level > 0 && p.heads.colorSource === 'pool');

export function programTiles(category) {
  const list = category === 'all' ? CATEGORIES.flatMap(([k]) => S.show.programs.filter((p) => p.category === k)) : S.show.programs.filter((p) => p.category === category);
  return list.map((p) => {
    const t = tile({ cls: 'program', label: p.name, hint: p.hint, title: p.hint, press: () => send({ t: 'program', id: p.id, target }) });
    const line = h('i', { class: 'palette' }); t.append(line);
    const tag = h('span', { class: 'left' }); t.append(tag);
    t.refresh = () => { line.style.background = gradient(paletteOf(p)); const w = st().program === p.id; const hd = st().headProgram === p.id;
      tag.textContent = w !== hd ? (w ? 'Washer' : 'Heads') : usesPool(p) ? 'Pool' : '';
      t.set((w || hd) && st().mood === null); t.classList.toggle('calm', st().calm); };
    return t;
  });
}

/** Category tabs for the programs; a dot marks where the running program lives. */
export function categoryTabs(rebuild) {
  const used = [['all', 'Alle'], ...CATEGORIES.filter(([k]) => S.show.programs.some((p) => p.category === k))];
  const stored = pref.get('category', '');
  const current = used.some(([k]) => k === stored) ? stored : used[0][0];
  const el = h('div', { class: 'seg', role: 'tablist' }, used.map(([k, l]) => h('button', { role: 'tab', class: k === current ? 'sel' : '', 'aria-selected': `${k === current}`, onclick: () => { pref.set('category', k); rebuild(); } }, l)));
  el.refresh = () => { const run = S.show.programs.filter((p) => p.id === st().program || p.id === st().headProgram).map((p) => p.category); [...el.children].forEach((b, i) => b.classList.toggle('live', run.includes(used[i][0]))); };
  return { el, current };
}

export function poolTiles() {
  return POOL.map((c) => {
    const t = tile({ cls: 'overlay pool', label: c.name, swatch: c.css, press: () => send({ t: 'pool', id: c.id, on: !st().pool.includes(c.id) }) });
    t.refresh = () => { const on = st().pool.includes(c.id); t.set(on); t.title = on && st().pool.length === 1 ? 'Eine Farbe bleibt immer an' : ''; };
    return t;
  });
}

/** Pool (which colours may programs use) or override (everything in one colour now). */
export function colorArea(rebuild) {
  const which = pref.get('colors', 'pool');
  const tiles = which === 'pool' ? poolTiles() : overlayTiles();
  const button = (k, l) => h('button', { role: 'tab', class: k === which ? 'sel' : '', 'aria-selected': `${k === which}`, onclick: () => { pref.set('colors', k); rebuild(); } }, l);
  const over = button('override', 'Override');
  const el = h('div', { class: 'seg', role: 'tablist' }, button('pool', 'Farb-Pool'), over);
  const note = h('p', { class: 'area-note' });
  const head = { refresh() {
    const s = st(); const run = S.show.programs.filter((x) => x.id === s.program || x.id === s.headProgram); const o = S.show.overlays.find((x) => x.id === s.overlay?.id);
    over.classList.toggle('live', Boolean(o));
    note.textContent = o ? `Override aktiv: ${o.name}` : which === 'override' ? 'Färbt sofort alles um' : run.some(usesPool) ? 'Das Programm nutzt diese Farben' : 'Das Programm hat feste Farben';
  } };
  return { el, note, tiles, all: [...tiles, head] };
}

export function overlayTiles() {
  return S.show.overlays.map((o) => {
    const t = tile({ cls: 'overlay', label: o.name, swatch: gradient(o.colors), press: () => send({ t: 'overlay', id: target === 'all' ? (active() ? null : o.id) : st().overlays[target] === o.id ? null : o.id, target }) });
    const active = () => Object.values(st().overlays).includes(o.id);
    t.refresh = () => { const a = st().overlay; t.set(active(), a?.id === o.id ? a : null); };
    return t;
  });
}

export function specialTiles() {
  return S.show.specials.map((d) => {
    const run = (on) => send({ t: 'special', id: d.id, on });
    const t = tile({ cls: `special ${d.type}`, label: d.name, hint: d.mode === 'hold' ? 'halten' : null,
      press: () => run(d.mode === 'hold' ? true : !st().specials.some((s) => s.id === d.id)), release: d.mode === 'hold' ? () => run(false) : null });
    t.refresh = () => { const a = st().specials.find((s) => s.id === d.id); t.set(Boolean(a), a); };
    return t;
  });
}

export function moodTiles() {
  return S.show.moods.map((m) => {
    const t = tile({ cls: 'mood', label: m.name, swatch: m.wash.color, press: () => send({ t: 'mood', id: st().mood === m.id ? null : m.id }) });
    t.refresh = () => t.set(st().mood === m.id);
    return t;
  });
}

export function tapTile() {
  let taps = [];
  const el = h('button', { class: 'tile tap' }, h('span', { class: 'name' }, 'TAP'), h('span', { class: 'hint' }, 'im Takt tippen'));
  el.addEventListener('pointerdown', () => {
    const now = performance.now();
    if (now - (taps.at(-1) ?? 0) > 2000) taps = [];
    taps = [...taps, now].slice(-8);
    const n = taps.length - 1;
    send({ t: 'tempo', align: true, bpm: n >= 2 ? (60000 * n) / (taps[n] - taps[0]) : null });
  });
  return el;
}

/** Current / next scene and the two step buttons, shared by the desk and the phone. */
export function cueControls() {
  const now = h('strong', {}); const next = h('span', {});
  const back = h('button', { class: 'tile step', onclick: () => send({ t: 'cue', dir: -1 }) }, h('span', { class: 'name' }, '◀ Zurück'));
  const fwd = h('button', { class: 'tile step go', onclick: () => send({ t: 'cue', dir: 1 }) }, h('span', { class: 'name' }, 'Weiter ▶'));
  const end = h('button', { class: 'btn', onclick: () => send({ t: 'cue', id: null }) }, 'Szenen beenden');
  return { now, next, back, fwd, end, refresh() {
    const scenes = S.show.scenes; const i = scenes.findIndex((s) => s.id === st().cue);
    now.textContent = scenes[i]?.name ?? 'Keine Szene aktiv';
    next.textContent = scenes[i + 1]?.name ?? (scenes.length ? 'Ende der Liste' : 'Noch keine Szenen angelegt');
    back.disabled = i <= 0; fwd.disabled = i + 1 >= scenes.length; end.disabled = i < 0;
    return i;
  } };
}

const area = (title, cls, extra, ...children) => h('section', { class: `area ${cls}` }, h('header', {}, typeof title === 'string' ? h('h2', {}, title) : title, extra), ...children);
const grid = (tiles, cols) => h('div', { class: 'grid', style: { '--cols': cols } }, tiles);

export function djView() {
  const off = []; let tiles = [];
  const access = { ...S.access };
  let tab = access.cues ? pref.get('tab', 'club') : 'club'; if (!access.dj) tab = 'show'; let corner = pref.get('corner', 'lineup');

  // --- lower strip, identical in both tabs ---
  const tap = tapTile();
  const nudge = (d) => h('button', { class: 'btn big', onclick: () => send({ t: 'tempo', bpm: Math.round(st().bpm) + d }) }, d > 0 ? '+1' : '−1');
  const sync = h('button', { class: 'btn big toggle', onclick: () => send({ t: 'autoSync', on: !st().autoSync }) }, 'Auto-Sync');
  const speeds = [[0.5, '½×'], [1, '1×'], [2, '2×']].map(([v, l]) => { const b = h('button', { class: 'btn big', onclick: () => send({ t: 'speed', v }) }, l); b.v = v; return b; });
  const master = fader({ label: 'Floor', get: () => st().master, set: (v) => send({ t: 'master', v }), id: 'f-floor' });
  const washers = layerControl('wash', 'Washer'); const heads = layerControl('heads', 'Heads');
  const stage = fader({ label: 'Bühne', get: () => st().stageMaster, set: (v) => send({ t: 'stageMaster', v }), id: 'f-stage' });
  const follow = h('button', { class: 'btn big toggle', onclick: () => send({ t: 'stageMode', v: st().stageMode === 'follow' ? 'manual' : 'follow' }) });
  const room = roomView();
  const lineup = h('div', { class: 'lineup' });
  const cornerBody = h('div', { class: 'corner-body' });
  const cornerButtons = [['lineup', 'Lineup'], ['room', 'Raum']].map(([k, l]) => { const b = h('button', { class: 'btn', onclick: () => { corner = k; pref.set('corner', k); showCorner(); } }, l); b.k = k; return b; });
  const showCorner = () => { cornerBody.replaceChildren(corner === 'room' ? room : lineup); cornerButtons.forEach((b) => b.classList.toggle('sel', b.k === corner)); room.draw(); };
  const gain = gainControl();
  const strip = h('div', { class: 'strip' },
    h('div', { class: 'tempo' }, tap, h('div', { class: 'tempo-keys' }, nudge(-1), nudge(1), sync, speeds), gain),
    h('div', { class: 'faders' }, master, h('div', { class: 'layer-row' }, washers, heads), access.cues ? h('div', { class: 'stage-row' }, stage, follow) : null),
    h('div', { class: 'corner' }, h('div', { class: 'corner-tabs' }, cornerButtons), cornerBody));

  const body = h('div', { class: 'dj-body' });
  const tabs = [access.dj && ['club', 'Club'], access.cues && ['show', 'Szenen / Show']].filter(Boolean).map(([k, l]) => { const b = h('button', { class: 'tab', role: 'tab', onclick: () => { tab = k; pref.set('tab', k); build(); } }, l); b.k = k; return b; });
  const closed = h('div', { class: 'shut', hidden: true });
  const picker = h('div', { class: 'target-box' }, h('span', {}, 'Auswahl gilt für'), targetPicker());
  const genreBox = h('div', { class: 'genre-box', hidden: !access.dj }); let genres;
  const el = h('div', { class: 'dj' }, h('nav', { class: 'tabs', role: 'tablist' }, tabs, genreBox, picker), body, strip, closed);

  const pool = () => { // which colours the programs may use, and everything in one colour now: both in reach at once
    const all = colorArea(build); const own = poolTiles(); const over = overlayTiles();
    return { note: all.note, own, over, all: [...own, ...over, ...all.all.slice(-1)] };
  };

  function clubTab() {
    const cat = categoryTabs(build); const programs = programTiles(cat.current); const colors = pool();
    const mix = h('button', { class: 'btn toggle', onclick: () => send({ t: 'autoMix', on: !st().autoMix }) }, 'Auto-Mix');
    mix.refresh = () => { mix.classList.toggle('sel', st().autoMix); mix.setAttribute('aria-pressed', st().autoMix); };
    const sp = specialTiles(); const mo = moodTiles();
    tiles = [...programs, cat.el, ...colors.all, ...sp, ...mo, mix];
    return h('div', { class: 'club' },
      area(cat.el, 'programs', mix, h('div', { class: `grid fit${programs.length > 20 ? ' dense' : ''}` }, programs)),
      h('div', { class: 'stack' }, area('Farb-Pool', 'pool-area', null, grid(colors.own, 4)), area('Override', 'overlays', colors.note, grid(colors.over, colors.over.length > 12 ? 5 : 4))),
      h('div', { class: 'stack' }, area('Specials', 'specials', null, grid(sp, sp.length > 4 ? 3 : 2)), mo.length ? area('Grundlicht Floor', 'moods', null, grid(mo, 2)) : null));
  }

  function showTab() {
    const mo = moodTiles(); const sp = access.dj ? specialTiles() : []; const cue = cueControls();
    const list = h('ol', { class: 'cue-list' }, S.show.scenes.map((s) => h('li', {}, h('button', { class: 'cue', onclick: () => send({ t: 'cue', id: s.id }) }, s.name))));
    const colors = STAGE_COLORS.map(([l, look, css]) => {
      const t = tile({ cls: 'overlay stage-color', label: l, swatch: css, press: () => send({ t: 'stageLook', ...look }) });
      t.refresh = () => { const a = st().stageLook; t.set(st().stageMode === 'manual' && st().cue === null && a.color === look.color && (a.uv ?? 0) === (look.uv ?? 0) && (a.amber ?? 0) === (look.amber ?? 0)); };
      return t;
    });
    const marks = { refresh() {
      const i = S.show.scenes.findIndex((s) => s.id === st().cue);
      [...list.children].forEach((li, k) => {
        if (k === i && !li.classList.contains('on')) li.scrollIntoView({ block: 'nearest' });
        li.classList.toggle('on', k === i); li.classList.toggle('next', k === i + 1);
      });
    } };
    tiles = [...mo, ...sp, ...colors, cue, marks];
    return h('div', { class: 'show' }, area('Szenen', 'cues', cue.end, list),
      h('section', { class: 'player' }, h('div', { class: 'now' }, h('small', {}, 'Jetzt'), cue.now), h('div', { class: 'next' }, h('small', {}, 'Danach'), cue.next), h('div', { class: 'steps' }, cue.back, cue.fwd)),
      h('div', { class: 'stack' }, area('Bühnenfarbe', 'stage-colors', null, grid(colors, 4)), mo.length ? area('Grundlicht Floor', 'moods', null, grid(mo, 2)) : null, sp.length ? area('Specials', 'specials', null, grid(sp, 3)) : null));
  }

  function build() {
    tiles.forEach((t) => t.dispose?.());
    genres = genreBar(); genreBox.replaceChildren(genres);
    body.replaceChildren(tab === 'show' ? showTab() : clubTab());
    tabs.forEach((b) => { b.classList.toggle('sel', b.k === tab); b.setAttribute('aria-selected', b.k === tab); });
    refresh(); drawLineup();
  }

  function refresh() {
    const s = st();
    tiles.forEach((t) => t.refresh?.()); genres.refresh();
    sync.classList.toggle('sel', s.autoSync); sync.setAttribute('aria-pressed', s.autoSync);
    speeds.forEach((b) => b.classList.toggle('sel', b.v === s.speed));
    follow.textContent = s.stageMode === 'follow' ? 'Läuft mit Floor' : 'Unabhängig';
    follow.classList.toggle('sel', s.stageMode === 'follow');
    gain.refresh(); master.update(); stage.update(); washers.refresh(); heads.refresh();
    picker.hidden = tab !== 'club';
    const p = s.plan;
    closed.hidden = !p.closed;
    if (p.closed) closed.replaceChildren(h('div', {}, h('strong', {}, p.closed === 'cleaning' ? 'Putzlicht' : 'Standby'),
      h('p', {}, 'Außerhalb der Betriebszeit ist die Show gesperrt.'), h('p', {}, 'Zum Öffnen: Bearbeiten → Zeitplan → Jetzt öffnen')));
  }

  /** Lines like "23:00 – 01:00 Name" (newline or | separated); the act on stage is highlighted. */
  function drawLineup() {
    const d = masterDate(); const now = d ? d.getUTCHours() * 60 + d.getUTCMinutes() : -1;
    const lines = S.lineup.split(/\n|\|/).map((l) => l.trim()).filter(Boolean);
    lineup.replaceChildren(...(lines.length ? lines.map((l) => {
      const m = l.match(/^(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})/);
      const a = m && m[1] * 60 + +m[2]; const b = m && m[3] * 60 + +m[4];
      const live = m && (a < b ? now >= a && now < b : now >= a || now < b);
      return h('div', { class: live ? 'live' : '' }, l);
    }) : [h('div', { class: 'empty' }, 'Noch kein Lineup. Eintragen unter Bearbeiten → Lineup.')]));
  }

  let minute = '';
  off.push(on('state', refresh), on('config', build), on('lineup', drawLineup), on('live', () => { gain.live(); if (corner === 'room') room.draw(); }),
    on('second', () => { tiles.forEach((t) => t.refresh?.()); const m = clockText(masterDate()); if (m !== minute) { minute = m; drawLineup(); } }));
  const smooth = setInterval(() => { if (st()?.peak) genres.refresh();
    if (st()?.overlay?.duration || st()?.specials.length) tiles.forEach((t) => t.refresh?.()); }, 100);
  build(); showCorner();
  return { el, dispose: () => { off.forEach((f) => f()); clearInterval(smooth); tiles.forEach((t) => t.dispose?.()); } };
}
