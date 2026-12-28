import { h } from './dom.js';
import { confirmExtend, unlock } from './lock.js';
import { screenButton } from './screen.js';
import { sparkline } from './sparkline.js';
import { S, clockText, emit, localTime, masterDate, on, send } from './store.js';

const gb = (b) => (b / 2 ** 30).toFixed(1).replace('.', ',');

/** Always visible: BPM, music state, opening hours, load of the lighting PC, clock. */
export function statusBar(el, { isEditing, toggleView }) {
  const bpm = h('strong', { class: 'bpm' }); const source = h('span', { class: 'tag' });
  const dots = Array.from({ length: 4 }, () => h('i', {}));
  const phase = h('span', { class: 'phase' });
  const plan = h('div', { class: 'plan' });
  const cpu = h('span', {}); const ram = h('span', {}); const net = h('span', {});
  const time = h('time', { class: 'clock' });
  const lock = h('button', { class: 'btn', onclick: () => (S.edit ? send({ t: 'lock' }) : unlock()), disabled: true }, 'Bearbeiten');
  const view = h('button', { class: 'btn', onclick: toggleView, hidden: true });
  el.replaceChildren(
    h('div', { class: 'bpm-box' }, bpm, h('div', { class: 'bpm-side' }, h('span', { class: 'dots' }, dots), source)),
    sparkline(), phase, plan, h('div', { class: 'sys' }, cpu, ram, net), time, screenButton(), view, lock);

  const update = () => {
    const s = S.state;
    if (!s) return;
    bpm.textContent = `${Math.round(s.bpm * 10) / 10}`.replace('.', ',');
    const heard = s.autoSync && s.signal === 'ok' && s.tempoSource === 'audio';
    source.textContent = `BPM ${heard ? 'AUDIO' : s.autoSync ? 'AUTO, KEIN SIGNAL' : s.tempoSource === 'tap' ? 'TAP' : 'MANUELL'}`;
    source.classList.toggle('warn', s.autoSync && !heard);
    const from = s.audio && { slave: 'DJ-PC', local: s.hadSlave ? 'FOH-PC' : '' }[s.audio.kind];
    phase.textContent = s.dmxTest ? 'DMX-Test läuft' : s.plan.closed ? '' : s.calm ? 'Ruhephase' : s.signal === 'ok' ? `Beat ${from ? `vom ${from}` : 'läuft'}` : '';
    phase.classList.toggle('calm', s.calm); phase.classList.toggle('warn', Boolean(s.audio?.fallback || s.dmxTest)); phase.title = s.dmxTest ? 'Eine Station gibt im Bearbeiten-Modus Testwerte aus.' : s.audio?.fallback ? 'Die bevorzugte Audio-Quelle fehlt, die andere ist eingesprungen.' : '';
    lock.textContent = S.edit ? 'Sperren' : 'Bearbeiten';
    lock.classList.toggle('accent', S.edit); lock.hidden = !S.access.edit;
    view.hidden = !S.edit; view.textContent = isEditing() ? 'DJ-Ansicht' : 'Einstellungen';
    planUpdate();
  };

  let planKey = '';
  const planUpdate = () => {
    const p = S.state?.plan;
    if (!p) return;
    const left = p.remaining === null ? null : Math.max(0, p.remaining - (performance.now() - S.stateAt));
    const key = `${p.phase}|${p.closed}|${p.nextStart}|${p.warning}|${isEditing()}`;
    if (key !== planKey) {
      planKey = key;
      plan.className = `plan ${p.warning ? 'warning' : p.closed ? 'closed' : ''}`;
      plan.replaceChildren(...(p.warning
        ? [h('span', {}, 'Floor schließt in ', h('b', { class: 'left' })), h('button', { class: 'btn accent', onclick: () => confirmExtend(p.extend) }, `+${p.extend} Min.`)]
        : p.closed
          ? [h('span', {}, `Geschlossen (${p.closed === 'cleaning' ? 'Putzlicht' : 'Standby'})${p.nextStart ? `, öffnet ${localTime(p.nextStart)}` : ''}`)]
          : p.phase === 'open' && left !== null ? [h('span', { class: 'quiet' }, 'bis ', h('b', { class: 'until' }))] : []));
    }
    const l = plan.querySelector('.left');
    if (l) l.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    const u = plan.querySelector('.until');
    if (u && S.sys) u.textContent = localTime(S.sys.now + performance.now() - S.sysAt + left + 500);
  };

  on('state', update); on('login', update); on('view', update); on('locked', update); on('access', update);
  on('online', (v) => {
    lock.disabled = !v; // nothing may be edited on a state that could be out of date
    if (!v) { net.textContent = S.kind === 'slave' ? 'Master getrennt' : 'Keine Verbindung'; net.classList.add('bad'); }
  });
  on('beat', () => dots.forEach((d, i) => d.classList.toggle('on', S.beat % 4 === i)));
  on('sys', (m) => {
    cpu.textContent = `CPU ${m.cpu} %`; cpu.classList.toggle('bad', m.cpu > 90);
    ram.textContent = `RAM ${gb(m.memUsed)} / ${gb(m.memTotal)} GB`; ram.classList.toggle('bad', m.memUsed / m.memTotal > 0.95);
    const a = S.state?.artnet;
    const u = S.state?.usb; const word = (x) => (x.error ? 'Fehler' : 'OK');
    net.textContent = `${[a?.enabled && `Art-Net ${word(a)}`, u?.enabled && `USB-DMX ${word(u)}`].filter(Boolean).join(', ') || 'DMX aus'} · ${S.kind === 'slave' ? 'Master verbunden' : S.state?.hadSlave ? `DJ-PC ${S.state.slaves ? 'verbunden' : 'getrennt'}` : `${m.clients} ${m.clients === 1 ? 'Station' : 'Stationen'}`}`;
    net.classList.toggle('bad', Boolean(a?.error || u?.error) || Boolean(S.state?.hadSlave && !S.state.slaves)); net.title = a?.error ?? u?.error ?? '';
  });
  setInterval(() => { time.textContent = clockText(masterDate()); planUpdate(); emit('second'); }, 500);
  update();
}
