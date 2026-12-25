import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, app, dialog, ipcMain, powerSaveBlocker, session } from 'electron';
import { Kiosk } from './kiosk.js';
import { assertWritable, dataDir } from './paths.js';

/**
 * Desktop shell: starts the lighting server as a process of its own and shows the
 * touch UI in a kiosk window. If the window crashes, the lights keep running.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = dataDir({ env: process.env, packaged: app.isPackaged, execPath: process.execPath, root });
let server = null; let win = null; let url = null; let log = null; let quitting = false; let asking = false; let role = null;

function fatal(title, text) {
  dialog.showErrorBox(title, text);
  app.exit(1);
}

let writable = true;
try { assertWritable(data); } catch (e) { writable = false; app.whenReady().then(() => fatal('LightDesk kann hier nicht speichern', `In diesen Ordner kann nicht geschrieben werden:\n${data}\n\nBitte LightDesk in einen beschreibbaren Ordner oder auf einen USB-Stick kopieren.\n\n${e.message}`)); }

if (writable) {
  app.setPath('userData', path.join(data, 'app')); // browser profile too: nothing in %APPDATA% or ~/.config
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  if (process.platform === 'linux') app.commandLine.appendSwitch('enable-features', 'PulseaudioLoopbackForScreenShare'); // also covers PipeWire
  if (!app.requestSingleInstanceLock()) app.exit(0);
  else {
    app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
    app.whenReady().then(start);
  }
}

function start() {
  log = fs.createWriteStream(path.join(data, 'lightdesk.log'));
  log.on('error', () => {});
  // Audio input only for our own page, everything else is refused.
  const ALLOWED = ['media', 'display-capture', 'fullscreen', 'screen-wake-lock'];
  const own = (u) => { try { return url !== null && new URL(u).origin === url; } catch { return false; } };
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(own(wc.getURL()) && ALLOWED.includes(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => own(origin) && ALLOWED.includes(permission));
  // "Desktop-Audio": the sound of the whole PC. The picture is a formality (our own page) and is dropped at once.
  session.defaultSession.setDisplayMediaRequestHandler((request, done) => done(own(request.securityOrigin) && request.frame ? { video: request.frame, audio: 'loopback' } : null));
  powerSaveBlocker.start('prevent-display-sleep');
  startServer();
}

function startServer() {
  let configError = '';
  server = fork(path.join(root, 'server', 'index.js'), {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', LIGHTDESK_DATA: data }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  server.stdout.on('data', (d) => log.write(d));
  server.stderr.on('data', (d) => log.write(d));
  server.on('message', (m) => {
    if (m.error) configError = m.error;
    if (!m.ready) return;
    role = m.role;
    const moved = url !== null && url !== m.ready; // another role listens on another address
    url = m.ready;
    if (!win) openWindow(); else if (moved) load();
  });
  server.on('error', (e) => log.write(`${e.stack}\n`));
  server.on('exit', (code) => {
    if (quitting) return;
    if (code === 2) { quitting = true; fatal('LightDesk kann nicht starten', configError || `Siehe ${path.join(data, 'lightdesk.log')}`); return; }
    log.write(`Lichtserver beendet (Code ${code}), Neustart\n`);
    setTimeout(startServer, 1000); // the page reconnects by itself
  });
}

function openWindow() {
  win = new BrowserWindow({
    width: 1280, height: 720, autoHideMenuBar: true, backgroundColor: '#0a0b0d', title: 'LightDesk', icon: path.join(root, 'build', 'icon.png'),
    // No throttling: the beat analysis must go on even if another window covers this one.
    webPreferences: { preload: path.join(root, 'desktop', 'preload.cjs'), backgroundThrottling: false },
  });
  win.removeMenu();
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, to) => { if (new URL(to).origin !== url) e.preventDefault(); });
  wc.on('render-process-gone', (_e, d) => { log.write(`Fenster abgestürzt (${d.reason}), lade neu\n`); setTimeout(load, 500); });
  wc.on('did-fail-load', (_e, code) => { if (code !== -3) setTimeout(load, 1000); });
  // HTTPS with a self-made certificate: trusted for our own server only.
  wc.on('certificate-error', (e, to, _err, _cert, done) => { const ok = new URL(to).origin === url; if (ok) e.preventDefault(); done(ok); });
  wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F11') { e.preventDefault(); if (!input.isAutoRepeat) kiosk.set(!kiosk.on); } });
  wc.on('did-finish-load', () => wc.send('kiosk', kiosk.on));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); askQuit(); } });
  win.on('minimize', () => { if (kiosk.guarded) win.restore(); });
  win.on('session-end', quit);
  if (process.env.LIGHTDESK_KIOSK === '1') kiosk.set(true);
  load();
}

const load = () => { if (win && !win.isDestroyed() && !quitting) win.loadURL(url).catch(() => {}); };

const kiosk = new Kiosk({
  setKiosk: (on) => win.setKiosk(on),
  guard: (on) => { win.setMinimizable(!on); win.setAlwaysOnTop(on); }, // keeps the taskbar and other windows behind
  denied: () => win.webContents.send('denied'),
  changed: (on) => win.webContents.send('kiosk', on),
});

/** Closing the window switches off the show for everybody, so it needs a second thought. */
async function askQuit() {
  if (asking || !kiosk.mayClose()) return;
  asking = true;
  const { response } = await dialog.showMessageBox(win, { type: 'warning', title: 'LightDesk', message: 'LightDesk wirklich beenden?', detail: role === 'slave' ? 'Das Licht läuft am FOH-PC weiter. Bedienung und Musikanalyse an diesem PC enden.' : 'Die Lichtsteuerung stoppt dann für alle Stationen.', buttons: ['Weiterlaufen lassen', 'Beenden'], defaultId: 0, cancelId: 0, noLink: true });
  asking = false;
  if (response === 1) quit();
}

/** Lets the server send its last frame (no strobe, no fog) and save before everything ends. */
function quit() {
  if (quitting) return;
  quitting = true;
  const done = () => app.exit(0);
  if (!server || server.exitCode !== null || !server.connected) { done(); return; }
  server.once('exit', done);
  server.send('shutdown');
  setTimeout(() => { server.kill(); done(); }, 4000);
}

ipcMain.on('quit', askQuit);
ipcMain.on('kiosk', (_e, on, verified) => kiosk.set(on, verified));
ipcMain.on('locked', (_e, locked) => kiosk.setLocked(locked));
app.on('before-quit', (e) => { if (!quitting && server) { e.preventDefault(); quit(); } });
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
