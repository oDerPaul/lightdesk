import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App } from './app.js';
import { createServer } from './http.js';
import { assertOtherPc, nodeFromEnv } from './node.js';
import { networks } from './network.js';
import { parseSystem } from './schema.js';
import { Slave } from './slave.js';
import { Store } from './store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.LIGHTDESK_DATA ?? path.join(root, 'data'));
const port = Number(process.env.LIGHTDESK_PORT ?? 8090);
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

let app = null; let server = null; let closing = false; let swapping = false;

async function stop() {
  const old = server; const gone = old?.listening ? new Promise((r) => { old.close(r); }) : null;
  await app?.close(); // the show ends properly before its connections do
  old?.closeAllConnections();
  await gone;
}

async function shutdown(code) {
  if (closing) return;
  closing = true;
  await Promise.race([stop(), new Promise((r) => { setTimeout(r, 3000); })]);
  process.exit(code);
}

/** Master or slave, as chosen. Called again when the role changes; the windows reconnect by themselves. */
function boot() {
  let node;
  try {
    node = nodeFromEnv(new Store(dataDir).load('system', parseSystem, () => parseSystem(null)).node, process.env);
    assertOtherPc(node, port, networks().map((n) => n.address));
  } catch (e) { fail(e.message); return; }
  const slave = node.role === 'slave';
  const common = { dataDir, node, port, version, onRole: () => { swap().catch((e) => fail(e.message)); } };
  app = slave ? new Slave(common) : new App({ ...common, presetDir: path.join(root, 'presets'), artnet: process.env.LIGHTDESK_ARTNET !== 'off', midi: process.env.LIGHTDESK_MIDI !== 'off' });
  const made = createServer({ app, root, tlsDir: path.join(dataDir, 'tls') });
  server = made.server;
  server.on('error', (e) => fail(e.code === 'EADDRINUSE' ? `Port ${port} ist belegt. Läuft LightDesk schon? Anderer Port: Umgebungsvariable LIGHTDESK_PORT setzen.` : e.message));
  // Phones and tablets belong to the master. A slave is not reachable from the network at all.
  server.listen(port, slave ? '127.0.0.1' : process.env.LIGHTDESK_HOST ?? '0.0.0.0', () => {
    const scheme = made.secure ? 'https' : 'http';
    // "localhost" may mean ::1 first, where a slave does not listen.
    process.send?.({ ready: `${scheme}://${slave ? '127.0.0.1' : 'localhost'}:${port}`, role: node.role });
    console.log(`\n  LightDesk ${version} läuft${slave ? ' als Slave (DJ-PC)' : ''}.\n`);
    console.log(`  Dieser PC:  ${scheme}://localhost:${port}`);
    if (slave) { console.log(`  Master:     ${node.master.host}:${node.master.port}\n  Art-Net:    aus (nur der Master gibt Licht aus)\n`); return; }
    for (const n of app.networks) console.log(`  Im LAN:     ${scheme}://${n.address}:${port}   (${n.name})`);
    console.log(`\n  Art-Net an: ${node.role === null ? 'aus, bis in der Oberfläche eine Rolle gewählt ist' : app.output.config.enabled ? app.output.route.targets.join(', ') : 'aus'}`);
    if (app.gate.auth.isDefault) console.log('  Edit-PIN:   1234  (bitte unter Bearbeiten > System ändern)');
    console.log('');
  });
}

async function swap() {
  if (swapping || closing) return;
  swapping = true;
  await new Promise((r) => { setTimeout(r, 100); }); // let the confirmation reach the window
  await stop();
  swapping = false;
  if (!closing) boot();
}

function fail(text) {
  console.error(text);
  process.send?.({ error: text });
  shutdown(2); // 2 = configuration problem, start scripts do not retry
}

boot();

// Started by the desktop app: stop on request, or when the app is gone.
if (process.send) {
  process.on('message', (m) => { if (m === 'shutdown') shutdown(0); });
  process.on('disconnect', () => shutdown(0));
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('SIGHUP', () => shutdown(0));
// One faulty event must not turn the club dark. The render loop has its own guard.
process.on('uncaughtException', (e) => console.error('[unerwartet]', e));
process.on('unhandledRejection', (e) => console.error('[unerwartet]', e));
