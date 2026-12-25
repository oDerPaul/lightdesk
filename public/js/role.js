import { h, notice } from './dom.js';
import { confirmLocal, unlock } from './lock.js';
import { S, on, send } from './store.js';

const TEXT = {
  master: ['Master (FOH-PC)', 'Gibt das Licht über Art-Net aus, führt Zeitplan und Show und nimmt Handys und Tablets an. Genau einen gibt es im Netz.'],
  slave: ['Slave (DJ-PC)', 'Bedient den Master und liefert ihm die Musikanalyse. Gibt selbst nie Licht aus.'],
};

/** Role of this PC and address of the master. The page reloads by itself once the role has changed. */
export function nodeForm(done) {
  const now = S.kind === 'slave' ? { role: 'slave', host: S.link.host, port: S.link.port } : { role: null, host: '', port: 8090, ...S.node };
  let { role } = now;
  const host = h('input', { type: 'text', value: now.host ?? '', inputMode: 'decimal', maxLength: 15, placeholder: 'z. B. 192.168.200.10' });
  const port = h('input', { type: 'number', value: now.port ?? 8090, min: 1, max: 65535 });
  const address = h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, 'IP-Adresse des Masters'), host), h('label', { class: 'field' }, h('span', {}, 'Port des Masters'), port));
  const picks = Object.entries(TEXT).map(([id, [title, text]]) => { const b = h('button', { type: 'button', onclick: () => { role = id; draw(); } }, h('strong', {}, title), h('span', {}, text)); b.role_ = id; return b; });
  const save = h('button', { type: 'button', class: 'btn accent', onclick: () => {
    save.disabled = true;
    const off = on('roleSet', (m) => { off(); save.disabled = false; if (m.ok) { notice('Übernommen, verbinde neu …'); done?.(); } else notice(m.error, 'error'); });
    setTimeout(() => { save.disabled = false; }, 4000);
    send({ t: 'role', value: { role, master: { host: host.value.trim(), port: Number(port.value) } } });
  } }, 'Übernehmen');
  const draw = () => {
    picks.forEach((b) => { b.classList.toggle('sel', b.role_ === role); b.setAttribute('aria-pressed', b.role_ === role); });
    address.hidden = role !== 'slave'; address.style.display = role === 'slave' ? '' : 'none';
    save.disabled = !role;
  };
  draw();
  return h('div', { class: 'role' }, h('div', { class: 'role-pick' }, picks), address, h('div', { class: 'buttons' }, save));
}

/** First start: without a role nothing is sent to the lamps. */
export function roleView() {
  const box = h('div', { class: 'role' }, h('h1', {}, 'Was ist dieser PC?'), h('p', { class: 'note' }, 'Das lässt sich später unter Bearbeiten → Rolle ändern. Bei nur einem PC: Master.'));
  if (S.local) box.append(nodeForm());
  else {
    const b = h('button', { class: 'btn accent', onclick: async () => { if (await unlock()) b.replaceWith(nodeForm()); } }, 'Mit PIN aus der Ferne wählen');
    box.append(h('p', {}, 'Bitte am PC selbst wählen.'), b);
  }
  return { el: h('div', { class: 'gate' }, box), dispose() {} };
}

/** Slave that has not reached its master yet. */
export function linkView() {
  return { el: h('div', { class: 'gate link-view' }, h('div', { class: 'lock' }, h('h1', {}, 'LightDesk am DJ-PC'), h('p', {}, 'Sobald der Master erreichbar ist, erscheint hier die Bedienung.'))), dispose() {} };
}

async function changeLink() {
  if (!await confirmLocal()) return;
  const dialog = h('div', { class: 'modal', role: 'dialog', 'aria-modal': true, 'aria-label': 'Verbindung ändern' },
    h('div', { class: 'sheet' }, h('h2', {}, 'Rolle und Verbindung'), nodeForm(() => dialog.remove()), h('button', { class: 'btn', onclick: () => dialog.remove() }, 'Schließen')));
  document.body.append(dialog);
}

export function offlineBanner(el) {
  let key = '';
  const draw = () => {
    el.hidden = S.online || !S.kind;
    document.body.classList.toggle('offline', !el.hidden);
    const slave = S.kind === 'slave' && S.link;
    const k = slave ? `${S.link.host}:${S.link.port}|${S.link.error}` : 'master';
    if (k === key) return;
    key = k;
    el.replaceChildren(...(slave
      ? [h('strong', {}, `Keine Verbindung zum Master ${S.link.host}`), h('span', {}, `${S.link.error ? `${S.link.error}. ` : ''}Verbinde neu …`), h('button', { class: 'btn', onclick: changeLink }, 'Verbindung ändern')]
      : [h('strong', {}, 'Verbindung zum Lichtrechner unterbrochen'), h('span', {}, 'Das Licht läuft weiter. Verbinde neu …')]));
  };
  on('online', draw); on('link', draw);
}
