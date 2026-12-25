/** Starts a finished .exe / .AppImage and checks that server, window and data folder come up. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2]);
const data = path.join(path.dirname(file), 'data');
const port = 8099;
const child = spawn(file, [], { cwd: path.parse(file).root, stdio: 'inherit', env: { ...process.env, LIGHTDESK_PORT: String(port), LIGHTDESK_WINDOWED: '1', LIGHTDESK_ARTNET: 'off' } });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
let health = null;
for (let i = 0; i < 90 && !(health?.stations > 0); i++) {
  await wait(1000);
  health = await fetch(`http://localhost:${port}/api/health`).then((r) => r.json()).catch(() => null);
}
const problems = [];
if (!health) problems.push('Server antwortet nicht');
else if (!health.stations) problems.push('Fenster hat sich nicht verbunden');
for (const f of ['system.json', 'show.json', 'shows', 'backups', 'app']) if (!fs.existsSync(path.join(data, f))) problems.push(`${f} fehlt in ${data}`);
console.log(JSON.stringify(health), fs.existsSync(data) ? fs.readdirSync(data).join(' ') : 'kein data/');
if (problems.length && fs.existsSync(path.join(data, 'lightdesk.log'))) console.log(fs.readFileSync(path.join(data, 'lightdesk.log'), 'utf8'));

if (process.platform === 'win32') spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)]); else child.kill('SIGTERM');
await wait(5000);
if (await fetch(`http://localhost:${port}/api/health`).catch(() => null)) problems.push('Server läuft nach dem Beenden weiter');
console.log(problems.length ? `FEHLER: ${problems.join('; ')}` : 'OK');
process.exit(problems.length ? 1 : 0);
