import { h, notice } from './dom.js';
import { confirmFullscreen } from './lock.js';
import { S, on } from './store.js';

/**
 * Full-screen button. In the desktop app the main process enforces the lock. A plain
 * browser always lets Esc through; there only the button asks for the PIN.
 */
export function screenButton() {
  const app = window.lightdesk;
  let full = false;
  const el = h('button', { class: 'btn', hidden: !app && !document.fullscreenEnabled });
  const guarded = () => full && !S.edit && !S.access.mobile;
  const draw = () => {
    el.textContent = `${guarded() ? '🔒 ' : ''}${window.innerWidth < 600 ? '⛶' : full ? 'Fenster' : 'Vollbild'}`;
    el.setAttribute('aria-label', full ? 'Vollbild beenden' : 'Vollbild einschalten');
    el.title = guarded() ? 'Vollbild ist gesperrt, beenden nur mit PIN oder Muster' : full ? 'Vollbild beenden' : 'Vollbild einschalten';
  };
  const set = (v, verified) => {
    if (app) app.setKiosk(v, verified);
    else if (!v) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().then(() => navigator.keyboard?.lock?.(['Escape', 'F11'])).catch(() => {}); // Esc must then be held
  };
  el.addEventListener('click', async () => {
    if (!full) set(true);
    else if (!guarded()) set(false);
    else if (await confirmFullscreen()) set(false, true);
  });
  if (app) {
    app.onKiosk((v) => { full = v; draw(); });
    app.onDenied(() => notice('Das Vollbild ist gesperrt. Zum Beenden oben auf „Fenster“ tippen und PIN oder Muster eingeben.', 'warn'));
  } else document.addEventListener('fullscreenchange', () => { full = Boolean(document.fullscreenElement); draw(); });
  const sync = () => { app?.setLocked(!S.edit); draw(); };
  on('login', sync); on('locked', sync); on('access', sync);
  sync();
  return el;
}
