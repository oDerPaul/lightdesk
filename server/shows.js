import fs from 'node:fs';
import path from 'node:path';
import { parseShow } from './schema.js';

const EXT = '.ldshow.json';
const KEEP = 5;

/** Names become file names on Windows, Linux and FAT-formatted sticks alike. */
export function showName(v) {
  const name = typeof v === 'string' ? v.trim() : '';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _().-]{0,59}$/u.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) {
    throw new Error('Name: 1 bis 60 Buchstaben, Ziffern, Leerzeichen, - oder _');
  }
  return name;
}

/** Show files in data/shows, with the last versions of each kept in data/backups. */
export class ShowFiles {
  constructor(store) {
    this.store = store;
    this.dir = path.join(store.dir, 'shows');
    this.backupDir = path.join(store.dir, 'backups');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  #scan(dir) {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((file) => {
      try { return { file, name: file.replace(/(\.ldshow)?\.json$/, ''), time: fs.statSync(path.join(dir, file)).mtimeMs }; } catch { return null; }
    }).filter(Boolean);
  }

  list() { return this.#scan(this.dir).sort((a, b) => a.name.localeCompare(b.name, 'de')); }
  backups() { return this.#scan(this.backupDir).sort((a, b) => b.file.slice(-32).localeCompare(a.file.slice(-32))).slice(0, 60); }

  find(name) { return this.list().find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? null; }

  #read(dir, entry) {
    if (!entry) throw new Error('Diese Datei gibt es nicht mehr');
    return parseShow(JSON.parse(fs.readFileSync(path.join(dir, entry.file), 'utf8').replace(/^\uFEFF/, '')));
  }

  load(name) { return this.#read(this.dir, this.find(name)); }
  loadBackup(file) { return this.#read(this.backupDir, this.backups().find((b) => b.file === file)); }

  async save(name, show, overwrite) {
    const old = this.find(name);
    if (old && !overwrite) throw new Error(`„${old.name}“ gibt es schon`);
    if (old) await this.#backup(old);
    const file = old?.file ?? `${name}${EXT}`;
    await this.store.saveFile(path.join('shows', file), show);
    return old?.name ?? name;
  }

  /** Deleting keeps the file as a backup. */
  async remove(name) {
    const old = this.find(name);
    if (!old) throw new Error('Diese Datei gibt es nicht mehr');
    await this.#backup(old);
    await fs.promises.unlink(path.join(this.dir, old.file));
  }

  freeName(name) {
    let free = name;
    for (let i = 2; this.find(free); i++) free = `${name.slice(0, 55)} ${i}`;
    return free;
  }

  async #backup({ file, name }) { await this.snapshot(name, await fs.promises.readFile(path.join(this.dir, file))); }

  async snapshot(name, data) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.promises.writeFile(path.join(this.backupDir, `${name}.${stamp}${EXT}`), data);
    const own = this.backups().filter((b) => b.name.slice(0, -25) === name);
    for (const old of own.slice(KEEP)) await fs.promises.unlink(path.join(this.backupDir, old.file)).catch(() => {});
  }
}
