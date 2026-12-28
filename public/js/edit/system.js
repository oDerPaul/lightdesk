import { DESKTOP, audio, audioPossible, desktopPossible, devices, startAudio, stopAudio } from '../audio.js';
import { h, notice } from '../dom.js';
import { patternPad } from '../lock.js';
import { nodeForm } from '../role.js';
import { POOL } from '/shared/colors.js';
import { S, edit, editWhole, on } from '../store.js';
import { gainControl } from '../dj.js';
import { btn, check, color, confirmBtn, form, num, range, select, text } from './form.js';

const set = (group, v) => editWhole('settings', (now) => ({ ...now, [group]: typeof v === 'object' ? { ...now[group], ...v } : v }));
let found = [];

function music({ refresh }) {
  const c = S.settings.calm; const a = S.settings.audio;
  const meter = (label) => { const i = h('i', {}); const el = h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'meter' }, i)); el.bar = i; return el; };
  // Local level in dB, straight from the input: shows at once whether the cable or player delivers anything.
  const level = meter('Pegel'); const heard = h('span', { class: 'quiet' }); level.append(heard);
  const db = () => (audio.running && audio.level ? 20 * Math.log10(Math.max(audio.level.rms, 1e-6)) : -Infinity);
  const bass = meter('Bass'); const energy = meter('Energie');
  const gain = gainControl(); gain.refresh();
  const box = h('div', {}, h('div', { class: 'form' }, bass, energy), gain, h('p', { class: 'note' }, 'Auto gleicht laute und leise DJs selbst aus. Wer den Regler bewegt, stellt von Hand nach. Beides geht auch in der gesperrten DJ-Ansicht.'));
  box.live = () => {
    const v = db(); level.bar.style.transform = `scaleX(${Math.min(1, Math.max(0, (v + 60) / 60))})`;
    gain.live();
    heard.textContent = audio.running && audio.level?.clip > 0.001 ? `Übersteuert (${Math.round(v)} dB): am Mischpult oder Interface leiser stellen` : !audio.running ? 'Analyse läuft hier nicht' : v > -60 ? `Signal kommt an (${Math.round(v)} dB)` : 'Kein Signal';
    bass.bar.style.transform = `scaleX(${S.live?.b ?? 0})`; energy.bar.style.transform = `scaleX(${S.live?.e ?? 0})`; };
  if (!found.length && audioPossible()) devices().then((d) => { if (d.length) { found = d; refresh(); } });
  const source = S.state.audio;
  return h('div', {}, h('p', {}, source ? `Der Takt kommt gerade vom ${{ slave: 'DJ-PC', local: 'FOH-PC', station: 'Gerät im Netz' }[source.kind]}: ${source.name}` : 'Zurzeit analysiert kein PC die Musik.'),
    source?.fallback ? h('p', { class: 'warnbox' }, 'Die bevorzugte Quelle liefert nichts. Bis sie wieder da ist, springt die andere ein.') : null,
    form(select('Taktgeber', a.source, [['slave', 'DJ-PC (Slave)'], ['local', 'FOH-PC (Master)']], (v) => set('audio', { source: v }))), h('p', { class: 'note' }, 'Fällt die gewählte Quelle aus, springt die andere ein. Dafür muss die Analyse auf beiden PCs laufen.'),
    h('h3', {}, S.kind === 'slave' ? 'Eingang an diesem DJ-PC' : 'Eingang an diesem PC'),
    audio.error ? h('p', { class: 'warnbox' }, audio.error) : null, !audioPossible() ? h('p', { class: 'warnbox' }, 'Dieser Browser gibt Audio hier nicht frei. Auf dem DJ-PC das LightDesk-Programm als Slave verwenden.') : null,
    form(select('Gerät', audio.deviceId, [['', 'Standardgerät'], ...(desktopPossible() ? [[DESKTOP, 'Desktop-Audio (was dieser PC abspielt)']] : []), ...found.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => [d.deviceId, d.label || `Eingang ${i + 1}`])], async (deviceId) => { await startAudio({ deviceId }); found = await devices(); refresh(); }), level),
    audio.deviceId === DESKTOP && !window.lightdesk ? h('p', { class: 'note' }, 'Im Browser im Auswahlfenster den ganzen Bildschirm wählen und „Audio teilen“ einschalten. Unter Linux geben Browser keinen Desktop-Ton frei, dort das LightDesk-Programm verwenden.') : null,
    h('div', { class: 'buttons' }, audio.running ? btn('Analyse hier beenden', stopAudio) : btn('Musik an diesem PC analysieren', async () => { await startAudio(); found = await devices(); refresh(); }, 'accent', { disabled: !audioPossible() })), box,
    h('h3', {}, 'Ruhephasen'), form(check('Ruhephasen automatisch erkennen', c.enabled, (enabled) => set('calm', { enabled })), num('Ruhig nach s ohne Beat', c.holdSeconds, (v) => set('calm', { holdSeconds: v }), { min: 1, max: 30, step: 0.5 }), range('Bass-Schwelle', c.bassThreshold, (v) => set('calm', { bassThreshold: v }), { max: 50 }), num('Weiter nach Kicks', c.resumeBeats, (v) => set('calm', { resumeBeats: v }), { min: 1, max: 16 }), range('Tempo der Beams in Ruhe', c.motionSpeed, (v) => set('calm', { motionSpeed: v })), range('Helligkeit in Ruhe', c.level, (v) => set('calm', { level: v })),
      select('Lichtbild in Ruhe', c.style, [['spots', 'Grundlicht und einzelne wandernde Beams'], ['breathe', 'alle Lampen atmen langsam']], (style) => set('calm', { style })),
      c.style === 'spots' ? [color('Farbe des Grundlichts', c.color, (v) => set('calm', { color: v })), range('Helligkeit des Grundlichts', c.washLevel, (v) => set('calm', { washLevel: v })), select('Farbe der Beams', c.beamColor, [['program', 'wie im Programm'], ['white', 'weiß']], (beamColor) => set('calm', { beamColor })), num('Wandernde Beams', c.beams, (v) => set('calm', { beams: v }), { min: 0, max: 12 }),
        num('Lange Pause ab s', c.breakSeconds, (v) => set('calm', { breakSeconds: v }), { min: 5, max: 600 }), num('Beams in langer Pause (beim DJ)', c.breakBeams, (v) => set('calm', { breakBeams: v }), { min: 0, max: 12 })] : null,
      num('Drop: volle Fläche für Beats', c.dropBeats, (v) => set('calm', { dropBeats: v }), { min: 0, max: 32 })),
    h('h3', {}, 'Takt'), form(num('Verzögerung ausgleichen in ms', a.latencyMs, (v) => set('audio', { latencyMs: v }), { min: -200, max: 500 }), num('Stille gilt als Signalausfall nach s', a.signalLossSeconds, (v) => set('audio', { signalLossSeconds: v }), { min: 10, max: 600 }), range('Helligkeit folgt der Lautstärke', a.dynamics, (v) => set('audio', { dynamics: v })), num('Auto-Mix wechselt nach Beats', S.settings.autoMix.beats, (v) => set('autoMix', { beats: v }), { min: 16, max: 1024, step: 16 })));
}

function midi() {
  const m = S.midi; const targets = (list) => list.map((x) => [x.id, x.name]);
  const ACTIONS = [['Fader und Drehregler', [['master', 'Floor-Dimmer'], ['washMaster', 'Washer-Dimmer'], ['headMaster', 'Heads-Dimmer'], ['stageMaster', 'Bühnen-Dimmer'], ['speed', 'Tempo ½× / 1× / 2×']]],
    ['Tasten', [['cuePrev', 'Szene zurück'], ['cueNext', 'Szene weiter'], ['tap', 'Tap-Tempo'], ['autoMix', 'Auto-Mix an / aus'], ['peak', 'Peak'], ['genreAuto', 'Genre automatisch an / aus'], ['pauseWash', 'Washer anhalten / weiter'], ['pauseHeads', 'Heads anhalten / weiter'], ['stageMode', 'Bühne mitlaufen / unabhängig']]],
    ['Genres', targets(S.show.genres), 'genre'], ['Programme', targets(S.show.programs), 'program'], ['Farb-Pool', targets(POOL), 'pool'], ['Farb-Override', targets(S.show.overlays), 'overlay'], ['Specials', targets(S.show.specials), 'special'], ['Grundlicht', targets(S.show.moods), 'mood']];
  const name = (k) => { const [t, c, n] = k.split(':'); return `${t === 'cc' ? 'Regler' : 'Taste'} ${n} (Kanal ${+c + 1})`; };
  return h('div', {}, h('p', {}, !m.available ? 'MIDI steht auf diesem Rechner nicht zur Verfügung. LightDesk läuft ohne.' : m.ports.length ? `Angeschlossen: ${m.ports.join(', ')}` : 'Kein MIDI-Gerät angeschlossen. Einfach einstecken, es wird automatisch erkannt.'),
    check('Fader erst übernehmen, wenn sie den aktuellen Wert erreichen (kein Springen)', m.pickup, (pickup) => edit('midi', { value: { pickup, map: m.map } })),
    ACTIONS.filter(([, l]) => l.length).map(([title, list, action]) => [h('h3', {}, title), h('table', {}, list.map(([id, label]) => {
      const a = action ?? id; const target = action ? id : undefined; const cur = m.map.find((x) => x.action === a && x.target === target); const learning = m.learning?.action === a && m.learning?.target === target;
      return h('tr', {}, h('td', {}, label), h('td', { class: 'quiet' }, learning ? 'Jetzt am MIDI-Gerät bedienen …' : cur ? name(cur.key) : 'nicht belegt'), h('td', {}, h('div', { class: 'buttons' }, learning ? btn('Abbrechen', () => edit('midiCancel')) : btn('Learn', () => edit('midiLearn', { action: a, target }), '', { disabled: !m.ports.length }), cur ? btn('Entfernen', () => edit('midi', { value: { pickup: m.pickup, map: m.map.filter((x) => x !== cur) } })) : null)));
    }))]));
}

function mobile() {
  const m = S.settings.mobile; let key = '';
  return h('div', {}, h('p', {}, 'Adresse für Handy und Tablet, je nach Netz:'), h('table', {}, S.networks.map((n) => h('tr', {}, h('td', {}, h('strong', {}, `${S.kind === 'slave' ? 'http:' : location.protocol}//${n.address}:${S.port ?? location.port}/mobile`)), h('td', { class: 'quiet' }, n.name)))),
    m.deskIps.length || S.hasAccessKey ? null : h('p', { class: 'warnbox' }, 'Noch ungeschützt: Jedes Gerät im selben Netz kann die normale DJ-Oberfläche öffnen. Bitte unten feste Stationen eintragen oder einen Zugangscode setzen, bevor Gäste ins WLAN kommen.'),
    form(check('Mobilgeräte freigeben', m.enabled, (enabled) => set('mobile', { enabled })), check('Bereich: Programme, Farben, Specials', m.dj, (dj) => set('mobile', { dj })), check('Bereich: Szenen und Bühne', m.cues, (cues) => set('mobile', { cues })), check('Bearbeiten mit PIN erlauben', m.allowEdit, (allowEdit) => set('mobile', { allowEdit }))),
    h('h3', {}, 'Feste Stationen'), h('p', { class: 'note' }, 'IP-Adressen, die die volle Oberfläche bekommen, etwa der DJ-PC. Ist mindestens eine eingetragen, gilt jedes andere Gerät als Mobilgerät. Der Lichtrechner selbst hat immer Zugriff.'),
    form(text('IP-Adressen, mit Komma getrennt', m.deskIps.join(', '), (v) => set('mobile', { deskIps: v.split(/[\s,;]+/).filter(Boolean) }), { maxLength: 500, placeholder: 'z. B. 192.168.200.11' })),
    h('h3', {}, 'Zugangscode'), h('p', { class: 'note' }, S.hasAccessKey ? 'Ein Code ist gesetzt. Neue Geräte müssen ihn einmal eingeben. Ein neuer Code meldet alle ab.' : 'Kein Code gesetzt.'),
    form(text('Neuer Code (4 bis 8 Ziffern)', '', (v) => { key = v; }, { inputMode: 'numeric', maxLength: 8 })), h('div', { class: 'buttons' }, btn('Code setzen', async () => { if (await edit('accessKey', { secret: key })) notice('Zugangscode gesetzt'); }), S.hasAccessKey ? confirmBtn('Code entfernen', () => edit('accessKey', { secret: null })) : null));
}

/** Adapter as a dropdown, target as a choice with a free field only where one is needed. */
function artnet({ refresh }) {
  const a = S.settings.artnet; const card = S.networks.find((n) => n.address === a.bindIp);
  const mode = ownTarget ? 'own' : a.targets.length === 1 && ['auto', '127.0.0.1'].includes(a.targets[0]) ? a.targets[0] : 'own';
  const cards = [['', 'automatisch (System entscheidet)'], ...S.networks.map((n) => [n.address, `${n.address} (${n.name})`]), ...(a.bindIp && !card ? [[a.bindIp, `${a.bindIp} (hier nicht vorhanden)`]] : [])];
  return form(select('Netzwerkkarte', a.bindIp, cards, (bindIp) => set('artnet', { bindIp })),
    select('Ziel', mode, [['auto', `Broadcast (${card?.broadcast ?? '255.255.255.255'})`], ['127.0.0.1', 'Dongle an diesem PC (127.0.0.1)'], ['own', 'eigene IP-Adresse …']], (v) => { ownTarget = v === 'own'; if (ownTarget) refresh(); else set('artnet', { targets: [v] }); }),
    mode === 'own' ? text('IP des Nodes (mehrere mit Komma)', a.targets.filter((t) => t !== 'auto').join(', '), (v) => { ownTarget = false; set('artnet', { targets: v.split(/[\s,;]+/).filter(Boolean) }); }, { maxLength: 300, placeholder: 'z. B. 192.168.200.20' }) : null,
    num('UDP-Port', a.port, (port) => set('artnet', { port }), { min: 1, max: 65535 }));
}

/** Everything about the way out to the lamps, apart from the patch. */
function output(ctx) {
  const { artnet: a, usb: u, output: mode } = S.settings;
  const used = new Map(); for (const f of S.show.fixtures) used.set(f.universe, (used.get(f.universe) ?? 0) + 1);
  const row = (name, x) => h('tr', {}, h('td', {}, name), h('td', { class: x?.enabled && x.error ? 'bad' : '' }, !x?.enabled ? 'aus' : x.error ?? 'sendet'));
  const status = h('table', { class: 'status' });
  status.live = () => { const key = JSON.stringify([S.state.artnet, S.state.usb]); if (status.key !== key) { status.key = key; status.replaceChildren(row('Art-Net', S.state.artnet), row('USB-DMX', S.state.usb)); } };
  const ports = S.serial ?? [];
  return h('div', {}, status,
    h('h3', {}, 'Ausgang'), form(check('Ausgabe aktiv', a.enabled, (enabled) => set('artnet', { enabled })), select('Ausgabe über', mode, [['artnet', 'Art-Net (Netzwerk)'], ['usb', 'USB-DMX'], ['both', 'beides parallel']], (v) => set('output', v))),
    mode !== 'usb' ? [h('h3', {}, 'Art-Net'), artnet(ctx), h('p', { class: 'note' }, 'Am zuverlässigsten ist die feste IP des Nodes. Sie muss im selben Netz liegen wie die gewählte Karte.')] : null,
    mode !== 'artnet' ? [h('h3', {}, 'USB-DMX'), form(select('Anschluss', u.port, [['', 'bitte wählen'], ...ports.map((p) => [p, p.replace('/dev/serial/by-id/', '')]), ...(u.port && !ports.includes(u.port) ? [[u.port, `${u.port} (gerade nicht da)`]] : [])], (port) => set('usb', { port })), num('Universum', u.universe, (universe) => set('usb', { universe }), { min: 0, max: 32767 })),
      h('div', { class: 'buttons' }, btn('Anschlüsse neu suchen', () => edit('ports'))), h('p', { class: 'note' }, S.kind === 'slave' ? 'Gemeint sind die Anschlüsse des Masters (FOH-PC), nicht dieses PCs.' : 'Ein USB-Interface gibt genau ein Universum aus.'), h('p', { class: 'note' }, 'Unterstützt werden Interfaces nach Enttec DMX USB Pro, auch DMXking. Einfache Kabel ohne eigenen Prozessor (Open DMX) gehen nicht.')] : null,
    h('h3', {}, 'Universen dieser Show'), h('table', {}, [...used].sort(([x], [y]) => x - y).map(([n, count]) => h('tr', {}, h('td', {}, `Universum ${n}`), h('td', {}, `Art-Net: Net ${n >> 8}, Subnetz ${(n >> 4) & 15}, Universum ${n & 15}`), h('td', { class: 'quiet' }, `${count} ${count === 1 ? 'Gerät' : 'Geräte'}`)))),
    h('p', { class: 'note' }, 'Das Universum jeder Lampe steht unter Geräte. LightDesk zählt ab 0, manche Nodes zählen ab 1.'));
}

/** Applies to this PC only; everything else on these pages belongs to the master. */
const role = () => h('div', {}, S.kind === 'slave' ? h('p', {}, `Verbunden mit dem Master ${S.link.host}:${S.link.port}.`) : S.state.hadSlave ? h('p', {}, S.state.slaves ? 'Der DJ-PC ist verbunden.' : 'Der DJ-PC ist getrennt.') : null, nodeForm());

let kind = null; let first = null; let ownTarget = false;
function system({ refresh }) {
  let pin = ''; kind ??= S.secretType;
  const save = async (type, secret) => { if (await edit('secret', { type, secret })) { notice(type === 'pin' ? 'Neue PIN gilt ab sofort' : 'Neues Muster gilt ab sofort'); first = null; refresh(); } };
  return h('div', {}, window.lightdesk ? h('div', { class: 'buttons' }, btn('LightDesk beenden', () => window.lightdesk.quit(), 'danger')) : null, h('h3', {}, 'Übergänge und Mechanik'), form(num('Standard-Überblendzeit in s', S.settings.fades.default, (v) => set('fades', { default: v }), { min: 0.5, max: 15, step: 0.5 }), num('Überblendung bei Farben in s', S.settings.fades.overlay, (v) => set('fades', { overlay: v }), { min: 0, max: 15, step: 0.1 }),
      num('Heads: Dämpfung in ms', S.settings.motion.smoothingMs, (v) => set('motion', { smoothingMs: v }), { min: 100, max: 2000, step: 50 }), num('Heads: Höchsttempo (Vollbereiche pro s)', S.settings.motion.maxSpeed, (v) => set('motion', { maxSpeed: v }), { min: 0.05, max: 2, step: 0.05 }), num('Farb-/Goborad frühestens nach Beats', S.settings.wheels.holdBeats, (v) => set('wheels', { holdBeats: v }), { min: 8, max: 256, step: 8 })),
    h('h3', {}, 'Dichte und Helligkeit im Normalbetrieb'), form(range('Höchstens so viele Lampen gleichzeitig', S.settings.look.density, (density) => set('look', { density }), { min: 10 }), range('Washer höchstens', S.settings.look.wash, (wash) => set('look', { wash }), { min: 5 }), range('Moving Heads höchstens', S.settings.look.heads, (heads) => set('look', { heads }), { min: 5 })),
    h('p', { class: 'note' }, 'Gilt für den Floor und je für Washer und Heads. Peak, Drop, Strobe, Blinder und Headlight nutzen weiterhin alle Lampen mit voller Kraft. 100 % überall schaltet die Begrenzung ab. Jedes Genre kann eigene Werte haben.'),
    h('h3', {}, 'Strobe'), form(check('Automatische Strobe- und Blinder-Akzente erlauben (Genres, Peak)', S.settings.accents, (v) => set('accents', v)), num('Dauer von Peak in s', S.settings.autoMix.peakSeconds, (v) => set('autoMix', { peakSeconds: v }), { min: 5, max: 120 })),
    h('h3', {}, 'Sperre'), form(num('Automatisch sperren nach Minuten ohne Bedienung (0 = nie)', S.settings.editLockMinutes, (v) => set('editLockMinutes', v), { min: 0, max: 600 }), select('Entsperren mit', kind, [['pin', 'PIN'], ['pattern', 'Muster']], (v) => { kind = v; first = null; refresh(); })),
    kind === 'pin' ? [form(text('Neue PIN (4 bis 8 Ziffern)', '', (v) => { pin = v; }, { inputMode: 'numeric', maxLength: 8 })), h('div', { class: 'buttons' }, btn('PIN ändern', () => save('pin', pin)))]
      : h('div', { class: 'lock' }, h('p', {}, first ? 'Zur Bestätigung noch einmal zeichnen' : 'Neues Muster zeichnen (mindestens 4 Punkte)'), patternPad((c) => { if (!first) { if (c.length < 4) notice('Mindestens 4 Punkte verbinden', 'error'); else first = c; } else if (first === c) { save('pattern', c); return; } else { first = null; notice('Die Muster stimmen nicht überein', 'error'); } refresh(); })));
}
on('locked', () => { kind = null; first = null; ownTarget = false; });

export const PAGES = [
  { id: 'music', title: 'Musik & Ruhephasen', render: music },
  { id: 'output', title: 'DMX / Art-Net', lead: 'Wie die DMX-Werte vom Master zu den Lampen kommen.', render: output },
  { id: 'midi', title: 'MIDI', render: midi },
  { id: 'mobile', title: 'Mobilgeräte', render: mobile },
  { id: 'role', title: 'Rolle', lead: 'Gilt nur für diesen PC. Alle anderen Seiten zeigen die Einstellungen des Masters.', render: role },
  { id: 'system', title: 'System', render: system },
];
