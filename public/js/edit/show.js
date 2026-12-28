import { gradient, h } from '../dom.js';
import { CATEGORIES, PER_CATEGORY } from '/shared/colors.js';
import { S, edit } from '../store.js';
import { check, chip, color, colorList, form, hasChannel, limitsOf, num, pad, range, select, text, timeout } from './form.js';
import { listPage } from './list.js';

const LIGHTS = [['static', 'Dauerlicht'], ['chase', 'Lauflicht'], ['pingpong', 'Ping-Pong'], ['wave', 'Welle'], ['pulse', 'Puls'], ['alternate', 'Wechsel (Schachbrett)'], ['sparkle', 'Funkeln'], ['accent', 'Einzelblitze']];
const FORMS = [['auto', 'wechselt von selbst'], ['pair', 'zwei Lampen links / rechts'], ['rail', 'eine Bahn'], ['rails', 'zwei Bahnen'], ['row', 'eine Reihe'], ['rows', 'zwei Reihen'], ['diagonal', 'Diagonale'], ['corners', 'vier Ecken'], ['all', 'alle Lampen, ohne Begrenzung']];
const DIRS = [['front-back', 'vorne → hinten'], ['back-front', 'hinten → vorne'], ['left-right', 'links → rechts'], ['right-left', 'rechts → links'], ['center-out', 'Mitte → außen'], ['out-center', 'außen → Mitte'], ['diagonal', 'diagonal vorne links → hinten rechts'], ['diagonal-back', 'diagonal hinten links → vorne rechts'], ['rings', 'Ringe innen → außen']];
const MODES = [['static', 'nur erste Farbe'], ['split', 'innen gegen außen'], ['rows', 'je Reihe'], ['rails', 'je Bahn'], ['cycle', 'alle zusammen im Wechsel'], ['gradient', 'fließender Verlauf'], ['checker', 'Schachbrett']];
const MOTIONS = [['hold', 'Stillstand'], ['sweep', 'Schwenk'], ['fan', 'Fächer außen ↔ innen'], ['wave', 'Welle vorne → hinten'], ['circle', 'Kreis'], ['eight', 'Acht'], ['beat-positions', 'Positionen im Beat'], ['cross-fan', 'Kreuz-Fächer'], ['tunnel', 'Tunnel vorne → hinten']];
const TYPES = [['headlight', 'Headlight (alle Heads hell auf den Floor)'], ['strobe', 'Strobe'], ['blinder', 'Blinder'], ['focus', 'Fester Fokus (Discokugel)'], ['blackout', 'Blackout'], ['floor-blackout', 'Floor Blackout'], ['fog', 'Nebel']];
const beats = (label, v, set, max = 128) => num(label, v, set, { min: 0.25, max, step: 0.25 });

function layer(title, l, set, extra) {
  const light = (c) => set({ light: { ...l.light, ...c } }); const t = l.light.type;
  return h('div', {}, h('h3', {}, title), form(
    range('Helligkeit', l.level, (level) => set({ level })), select('Lichteffekt', t, LIGHTS, (type) => light({ type })), select('Welche Lampen', l.formation, FORMS, (formation) => set({ formation })),
    ['chase', 'pingpong', 'wave'].includes(t) ? select('Richtung', l.light.direction, DIRS, (direction) => light({ direction })) : null,
    t !== 'static' ? beats(['chase', 'pingpong'].includes(t) ? 'Beats pro Schritt' : 'Dauer in Beats', l.light.beats, (v) => light({ beats: v }), 64) : null,
    ['chase', 'pingpong', 'sparkle', 'accent'].includes(t) ? num('Nachleuchten', l.light.tail, (tail) => light({ tail }), { min: 0, max: 8, step: 0.25 }) : null,
    t !== 'static' ? range('Grundhelligkeit', l.light.min, (min) => light({ min })) : null,
    select('Farben kommen aus', l.colorSource, [['fixed', 'diesem Programm (fest)'], ['pool', 'dem Farb-Pool des DJs']], (colorSource) => set({ colorSource, ...(colorSource === 'pool' && l.colorMode === 'static' && { colorMode: 'cycle' }) })),
    l.colorSource === 'fixed' ? colorList('Farben', l.colors, (colors) => set({ colors })) : null, select('Farbverteilung', l.colorMode, l.colorSource === 'pool' ? MODES.slice(1) : MODES, (colorMode) => set({ colorMode })),
    l.colorMode !== 'static' ? beats('Farbwechsel alle Beats', l.colorBeats, (colorBeats) => set({ colorBeats })) : null, extra,
    h('div', { class: 'field span' }, h('span', {}, 'Nur diese Gruppen (ohne Auswahl: alle)'), h('div', { class: 'chips' }, S.show.groups.map((g) => chip(g.name, l.groups.includes(g.id), (on) => set({ groups: on ? [...l.groups, g.id] : l.groups.filter((x) => x !== g.id) })))))));
}

const programs = (ctx) => listPage({ section: 'programs', max: CATEGORIES.length * PER_CATEGORY, describe: (p) => CATEGORIES.find(([k]) => k === p.category)[1], keepOne: true, addLabel: 'Programm', create: (id) => ({ id, name: 'Neues Programm', wash: { light: { type: 'chase' }, colors: ['#ff2040'] }, heads: { motion: { type: 'sweep' } } }),
  detail: (p, set) => {
    const wash = (c) => set((x) => ({ ...x, wash: { ...x.wash, ...c } })); const heads = (c) => set((x) => ({ ...x, heads: { ...x.heads, ...c } }));
    const m = p.heads.motion; const mo = (c) => heads({ motion: { ...m, ...c } });
    const gobos = [...new Set(S.show.profiles.flatMap((q) => q.channels.find((c) => c.type === 'gobo')?.ranges?.filter((g) => g.type !== 'off').map((g) => g.label) ?? []))];
    const spin = p.heads.goboSpin; const turns = S.show.profiles.some((q) => q.channels.some((c) => c.type === 'goboRotation' && c.ranges?.some((r) => ['left', 'right'].includes(r.type))));
    return h('div', {}, form(text('Name', p.name, (name) => set({ name }), { maxLength: 24 }), text('Kurzbeschreibung', p.hint, (hint) => set({ hint }), { maxLength: 40 }),
      select('Bereich in der DJ-Ansicht', p.category, CATEGORIES, (category) => set({ category })),
      num('Überblendzeit in s', p.fade, (fade) => set({ fade }), { min: 0.5, max: 15, step: 0.5, empty: `Standard (${S.settings.fades.default})` }), check('Im Auto-Mix verwenden', p.auto, (auto) => set({ auto })),
      num('Phrase: Muster und Farben wechseln alle Beats', p.phrase, (phrase) => set({ phrase }), { min: 0, max: 256, step: 8 })),
    h('p', { class: 'note' }, p.phrase ? 'Farben und Laufrichtung wechseln gemeinsam in diesem Block und bei jedem Drop. „Farbwechsel alle Beats“ gilt dann nur für fließende Verläufe.' : 'Phrase 0: Jede Ebene wechselt die Farben nach ihrer eigenen Einstellung.'),
    layer('Washer', p.wash, wash),
    layer('Moving Heads', p.heads, heads, gobos.length ? [select('Gobo', p.heads.gobo, [['', 'Offen'], ...gobos.map((g) => [g, g])], (gobo) => heads({ gobo })), turns ? select('Gobo-Rotation', Math.sign(spin), [[0, 'keine'], [-1, 'links'], [1, 'rechts']], (d) => heads({ goboSpin: d * (Math.abs(spin) || 0.3) })) : null,
      turns && spin ? range('Tempo der Gobo-Rotation', Math.abs(spin), (v) => heads({ goboSpin: Math.sign(spin) * Math.max(0.01, v) })) : null, num(turns ? 'Rotation als DMX-Wert (Profile ohne Bereiche)' : 'Gobo-Rotation (DMX)', p.heads.goboRotation, (goboRotation) => heads({ goboRotation }), { min: 0, max: 255 })] : null),
    h('h3', {}, 'Bewegung'), form(select('Bewegung', m.type, MOTIONS, (type) => mo({ type })), m.type !== 'hold' ? [num('Dauer in Beats', m.beats, (v) => mo({ beats: v }), { min: 1, max: 128 }), range('Größe im erlaubten Bereich', m.size, (size) => mo({ size }))] : null,
      ['sweep', 'circle', 'eight', 'wave', 'tunnel'].includes(m.type) ? num('Versatz vorne ↔ hinten', m.spread, (spread) => mo({ spread }), { min: 0, max: 2, step: 0.1 }) : null,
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

const specials = (ctx) => listPage({ section: 'specials', max: 12, addLabel: 'Special', create: (id) => ({ id, name: 'Neues Special', type: 'blinder', mode: 'hold', timeout: 15 }),
  detail: (s, set) => { const flash = s.type === 'strobe' || s.type === 'blinder'; return h('div', {}, form(text('Name', s.name, (name) => set({ name }), { maxLength: 24 }), select('Art', s.type, TYPES, (type) => set((x) => ({ id: x.id, name: x.name, mode: x.mode, timeout: x.timeout, type }))),
    select('Bedienung', s.mode, [['toggle', 'an / aus'], ['hold', 'nur solange gehalten']], (mode) => set({ mode })), timeout(s.type === 'fog' ? 'Höchstdauer (max. 30 s)' : 'Zurück nach', s.timeout, (v) => set({ timeout: v })),
    s.type !== 'fog' ? [num('Einblenden in s', s.fadeIn / 1000, (v) => set({ fadeIn: v * 1000 }), { min: 0, max: flash ? 0.1 : 15, step: flash ? 0.01 : 0.1 }), num('Ausblenden in s', s.fadeOut / 1000, (v) => set({ fadeOut: v * 1000 }), { min: 0, max: 15, step: 0.1 })] : null,
    !s.type.includes('blackout') ? range('Stärke', s.level, (level) => set({ level })) : null,
    s.type === 'headlight' ? [color('Farbe', s.color, (c) => set({ color: c })), range('Übriges Licht', s.restLevel, (v) => set({ restLevel: v })), num('Richtung seitlich (−1 bis 1)', s.pan, (pan) => set({ pan }), { min: -1, max: 1, step: 0.05 }), num('Richtung vor / zurück (−1 bis 1)', s.tilt, (tilt) => set({ tilt }), { min: -1, max: 1, step: 0.05 })] : null,
    flash ? [color('Farbe', s.color, (c) => set({ color: c })), check('Auch Moving Heads', s.heads, (v) => set({ heads: v }))] : null, s.type === 'strobe' ? num('Blitze pro Sekunde', s.rate, (rate) => set({ rate }), { min: 1, max: 12 }) : null,
    s.type === 'focus' ? range('Übriges Licht', s.restLevel, (v) => set({ restLevel: v })) : null, s.type === 'blackout' ? check('Auch die Bühne', s.includeStage, (v) => set({ includeStage: v })) : null), s.type === 'focus' ? targets(s, set) : null); } }, ctx);

const YES = (v) => (v === null || v === undefined ? '' : v);
const ACCENTS = [['none', 'keine'], ['drop', 'beim Drop'], ['bass', 'beim Drop und bei viel Bass']];
const genres = (ctx) => {
  const live = h('p', { class: 'note' });
  const page = listPage({ section: 'genres', max: 8, keepOne: true, addLabel: 'Genre', create: (id) => ({ id, name: 'Neu' }), detail: (g, set) => {
    const calm = (k, v) => set((x) => { const c = { ...x.calm, [k]: v }; if (v === null) delete c[k]; return { ...x, calm: c }; });
    const own = (label, k, o) => num(label, YES(g.calm[k]), (v) => calm(k, v), { ...o, empty: `Standard (${S.settings.calm[k]})` });
    const share = (label, k, min) => num(label, g.look[k] === undefined ? '' : Math.round(g.look[k] * 100), (v) => set((x) => { const look = { ...x.look, [k]: v / 100 }; if (v === null) delete look[k]; return { ...x, look }; }), { min, max: 100, step: 5, empty: `Standard (${Math.round(S.settings.look[k] * 100)})` });
    const accent = (c) => set({ accent: { ...g.accent, ...c } }); const auto = (c) => set({ auto: { ...g.auto, ...c } });
    return h('div', {}, form(text('Name auf dem Knopf', g.name, (name) => set({ name }), { maxLength: 16 }), num('Überblendzeit in s', g.fade, (fade) => set({ fade }), { min: 0.5, max: 15, step: 0.5, empty: `Standard (${S.settings.fades.default})` }),
      num('Phrase in Beats', YES(g.phrase), (phrase) => set({ phrase }), { min: 8, max: 256, step: 8, empty: 'je Programm' }), select('Tempo der Lichteffekte', g.tempo, [[0.5, 'halb'], [1, 'normal'], [2, 'doppelt']], (tempo) => set({ tempo })),
      num('Tempo der Heads (1 = normal)', g.speed, (speed) => set({ speed }), { min: 0.1, max: 2, step: 0.1 }), num('Größe der Bewegungen (1 = normal)', g.size, (size) => set({ size }), { min: 0.1, max: 1.5, step: 0.1 }), range('Beat-Puls ruhiger Muster', g.groove, (groove) => set({ groove }))),
    h('h3', {}, 'Dichte und Helligkeit'), form(share('Höchstens so viele Lampen gleichzeitig (%)', 'density', 10), share('Washer höchstens (%)', 'wash', 5), share('Moving Heads höchstens (%)', 'heads', 5)),
    h('h3', {}, 'Programme'), h('p', { class: 'note' }, 'Zwischen diesen wechselt der Auto-Mix. Ohne Auswahl: alle mit „Im Auto-Mix verwenden“.'),
    h('div', { class: 'chips' }, S.show.programs.map((p) => chip(p.name, g.programs.includes(p.id), (on) => set({ programs: on ? [...g.programs, p.id] : g.programs.filter((x) => x !== p.id) })))),
    h('h3', {}, 'Strobe und Blinder'), form(range('Stärke der Strobe- und Blinder-Tasten', g.flash, (flash) => set({ flash })), select('Automatische Akzente', g.accent.on, ACCENTS, (on) => accent({ on })), check('Kurzer Strobe beim Start von Peak', g.peakStrobe, (peakStrobe) => set({ peakStrobe })),
      g.accent.on !== 'none' || g.peakStrobe ? [select('Art', g.accent.type, [['strobe', 'Strobe'], ['blinder', 'Blinder']], (type) => accent({ type })), range('Stärke', g.accent.level, (level) => accent({ level })), num('Blitze pro Sekunde', g.accent.rate, (rate) => accent({ rate }), { min: 1, max: 12 })] : null),
    S.settings.accents ? null : h('p', { class: 'warnbox' }, 'Automatische Akzente sind unter System abgeschaltet.'),
    h('h3', {}, 'Ruhephasen'), form(own('Ruhig nach s ohne Beat', 'holdSeconds', { min: 1, max: 30, step: 0.5 }), own('Bewegungstempo in Ruhe (0 bis 1)', 'motionSpeed', { min: 0, max: 1, step: 0.05 }), own('Grundlicht (0 bis 1)', 'washLevel', { min: 0, max: 1, step: 0.02 }), own('Wandernde Beams', 'beams', { min: 0, max: 12 }),
      own('Lange Pause ab s', 'breakSeconds', { min: 5, max: 600 }), own('Beams in langer Pause', 'breakBeams', { min: 0, max: 12 }), own('Drop: volle Fläche für Beats', 'dropBeats', { min: 0, max: 32 })),
    h('h3', {}, 'Automatische Erkennung'), form(check('Dieses Profil automatisch wählen', Boolean(g.auto), (on) => set({ auto: on ? { minBpm: 100, maxBpm: 130 } : null })),
      g.auto ? [num('BPM von', g.auto.minBpm, (minBpm) => auto({ minBpm }), { min: 40, max: 240 }), num('BPM bis', g.auto.maxBpm, (maxBpm) => auto({ maxBpm }), { min: 40, max: 240 }), num('Kicks je Beat von', g.auto.minKicks, (minKicks) => auto({ minKicks }), { min: 0, max: 4, step: 0.05 }), num('Kicks je Beat bis', g.auto.maxKicks, (maxKicks) => auto({ maxKicks }), { min: 0, max: 4, step: 0.05 }),
        num('Bass von (0 bis 1)', g.auto.minBass, (minBass) => auto({ minBass }), { min: 0, max: 1, step: 0.05 }), num('Bass bis (0 bis 1)', g.auto.maxBass, (maxBass) => auto({ maxBass }), { min: 0, max: 1, step: 0.05 })] : h('p', { class: 'note' }, 'Das erste Profil ohne Erkennung gilt, wenn nichts anderes passt.')));
  } }, ctx);
  const el = h('div', {}, live, page);
  const n = (v) => v.toFixed(2).replace('.', ',');
  el.live = () => { const m = S.sys?.music; if (m) live.textContent = S.state.signal === 'ok' ? `Gerade gemessen: ${Math.round(m.bpm)} BPM, ${n(m.kicks)} Kicks je Beat, Bass ${n(m.bass)}. Passendes Profil: ${S.show.genres.find((g) => g.id === m.guess)?.name}` : 'Keine Musik erkannt. Mit laufender Musik stehen hier die Messwerte zum Einstellen.'; };
  el.live();
  return el;
};

export const PAGES = [
  { id: 'genres', title: 'Genres', lead: 'Ein Profil ändert nicht die Programme, sondern wie sie gespielt werden. Leere Felder übernehmen die allgemeine Einstellung.', render: genres },
  { id: 'programs', title: 'Programme', lead: 'Das gerade laufende Programm ändert sich sofort mit.', render: programs },
  { id: 'overlays', title: 'Farb-Override', lead: 'Färbt mit einem Tipp alles um, egal welches Programm läuft. Der Farb-Pool daneben ist fest eingebaut.', render: overlays },
  { id: 'specials', title: 'Specials', render: specials },
];
