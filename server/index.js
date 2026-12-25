import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App } from './app.js';
import { createServer } from './http.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.LIGHTDESK_DATA ?? path.join(root, 'data'));
const port = Number(process.env.LIGHTDESK_PORT ?? 8090);
const host = process.env.LIGHTDESK_HOST ?? '0.0.0.0';

const app = new App({ dataDir, presetDir: path.join(root, 'presets'), artnet: process.env.LIGHTDESK_ARTNET !== 'off', midi: process.env.LIGHTDESK_MIDI !== 'off' });
const { server, secure } = createServer({ app, root, tlsDir: path.join(dataDir, 'tls') });

let closing = false;
async function shutdown(code) {
  if (closing) return;
  closing = true;
  server.close();
  await app.close();
  process.exit(code);
}

server.on('error', async (e) => {
  const text = e.code === 'EADDRINUSE' ? `Port ${port} ist belegt. Läuft LightDesk schon? Anderer Port: Umgebungsvariable LIGHTDESK_PORT setzen.` : e.message;
  console.error(text);
  process.send?.({ error: text });
  await shutdown(2); // 2 = configuration problem, start scripts do not retry
});
server.listen(port, host, () => {
  const scheme = secure ? 'https' : 'http';
  process.send?.({ ready: `${scheme}://localhost:${port}` });
  console.log('\n  LightDesk läuft.\n');
  console.log(`  Dieser PC:  ${scheme}://localhost:${port}`);
  for (const n of app.networks) console.log(`  Im LAN:     ${scheme}://${n.address}:${port}   (${n.name})`);
  console.log(`\n  Art-Net an: ${app.output.config.enabled ? app.output.route.targets.join(', ') : 'aus'}`);
  if (app.gate.auth.isDefault) console.log('  Edit-PIN:   1234  (bitte unter Bearbeiten > System ändern)');
  console.log('');
});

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
