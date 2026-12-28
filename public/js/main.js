import './audio.js';
import { h, notice } from './dom.js';
import { djView } from './dj.js';
import { statusBar } from './bar.js';
import { accessGate } from './lock.js';
import { mobileView } from './mobile.js';
import { linkView, offlineBanner, roleView } from './role.js';
import { S, connect, emit, on } from './store.js';

const main = document.getElementById('main');
let view = null;
let kind = '';
let editing = false;

/** Phones and upright tablets get the compact layout, everything else the full desk. */
const compact = () => {
  const w = window.innerWidth; const ht = window.innerHeight;
  return Math.min(w, ht) < 600 || (ht > w && w < 1100) || !S.access.dj;
};

/**
 * Unlocking and looking at the settings are two things: once unlocked, this station may go back and
 * forth between DJ view and settings until somebody locks it (or nobody touches it for a long time).
 * Views are { el, dispose }. Only the edit view offers controls that change the show. */
async function show() {
  const want = S.kind === 'new' ? 'role' : S.kind === 'slave' && !S.online && !S.state ? 'link' : S.access.status !== 'ok' ? `gate-${S.access.status}` : !S.state || !S.show ? 'wait' : editing ? 'edit' : compact() ? 'mobile' : 'dj';
  const key = `${want}-${S.access.dj}-${S.access.cues}`;
  if (key === kind || want === 'wait') return;
  kind = key;
  const next = want === 'role' ? roleView() : want === 'link' ? linkView() : want.startsWith('gate') ? accessGate() : want === 'edit' ? (await import('./edit/edit.js')).editView() : want === 'mobile' ? mobileView() : djView();
  if (kind !== key) { next.dispose(); return; } // superseded while loading
  view?.dispose();
  view = next;
  main.replaceChildren(view.el);
  document.body.classList.toggle('phone', want === 'mobile');
  document.getElementById('bar').hidden = want.startsWith('gate') || want === 'role';
}

statusBar(document.getElementById('bar'), { isEditing: () => editing, toggleView: () => { editing = !editing; show(); emit('view'); } });
on('state', show);
on('access', show);
on('kind', show); on('link', show);
on('login', (m) => {
  if (!m.ok) return;
  editing = true;
  show(); emit('view');
  if (m.isDefault) notice('Es gilt noch die Standard-PIN 1234. Bitte unter „System“ ändern.', 'warn', 9000);
});
on('locked', () => { editing = false; show(); });
offlineBanner(document.getElementById('offline'));
window.addEventListener('resize', show);

// Kiosk hygiene: no context menu, no pinch zoom, no accidental text selection.
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}); };
document.addEventListener('visibilitychange', awake);
awake();
connect();
