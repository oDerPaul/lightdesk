/** Puts Node.js for Windows and Linux into runtime/, so the folder runs from a USB stick on any PC. */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = 'https://nodejs.org/dist/latest-v24.x';
const get = async (file) => {
  const res = await fetch(`${base}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
const sums = new Map((await get('SHASUMS256.txt')).toString().trim().split('\n').map((l) => l.trim().split(/\s+/).reverse()));
const checked = async (file) => {
  console.log(`Lade ${file} ...`);
  const data = await get(file);
  if (crypto.createHash('sha256').update(data).digest('hex') !== sums.get(file)) throw new Error(`${file}: Prüfsumme stimmt nicht`);
  return data;
};

const win = path.join(root, 'runtime', 'win-x64');
fs.mkdirSync(win, { recursive: true });
fs.writeFileSync(path.join(win, 'node.exe'), await checked('win-x64/node.exe'));

for (const arch of ['x64', 'arm64']) {
  const file = [...sums.keys()].find((f) => new RegExp(`^node-v[\\d.]+-linux-${arch}\\.tar\\.gz$`).test(f));
  const dir = path.join(root, 'runtime', `linux-${arch}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'node.tar.gz'), await checked(file));
  // Relative names: GNU tar would read "C:\..." as a remote host.
  execFileSync('tar', ['-xzf', 'node.tar.gz', '--strip-components=2', `${file.slice(0, -7)}/bin/node`], { cwd: dir, stdio: 'inherit' });
  fs.unlinkSync(path.join(dir, 'node.tar.gz'));
}
console.log('Fertig. Der ganze Ordner kann jetzt kopiert werden.');
