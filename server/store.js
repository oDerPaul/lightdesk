import fs from 'node:fs';
import path from 'node:path';

/**
 * JSON persistence without a database. Every write goes to a temp file which is
 * then renamed, and the previous version is kept as `.bak`, so a power cut in
 * the middle of a write can never leave the club without a show.
 */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.pending = new Map(); // name -> latest JSON waiting to be written
    this.failed = new Set(); // files whose last write went wrong
    this.writing = new Map(); // name -> promise
    fs.mkdirSync(dir, { recursive: true });
  }

  file(name) { return path.join(this.dir, `${name}.json`); }

  /** Loads and validates; falls back to the backup, then to `fallback()`. */
  load(name, parse, fallback) {
    for (const file of [this.file(name), `${this.file(name)}.bak`]) {
      let text;
      try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
        if (e.code !== 'ENOENT') console.error(`[store] ${file}: ${e.message}`);
        continue;
      }
      try { return parse(JSON.parse(text.replace(/^\uFEFF/, ''))); } catch (e) {
        console.error(`[store] ${file} ist ungültig: ${e.message}`);
        // Keep the broken file for inspection instead of overwriting it later.
        try { fs.copyFileSync(file, `${file}.broken`); } catch { /* best effort */ }
      }
    }
    return fallback();
  }

  /** Queues a write; several quick saves collapse into one. */
  save(name, value) { return this.#queue(`${name}.json`, JSON.stringify(value, null, 2) + '\n'); }

  /** Same guarantees for a file in a subfolder; versions are managed by the caller. */
  saveFile(file, value) { return this.#queue(file, JSON.stringify(value, null, 2) + '\n'); }

  saveText(name, text) { return this.#queue(`${name}.txt`, text); }

  loadText(name) {
    try { return fs.readFileSync(path.join(this.dir, `${name}.txt`), 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; }
  }

  #queue(name, text) {
    this.pending.set(name, text);
    if (!this.writing.has(name)) {
      this.writing.set(name, this.#drain(name).finally(() => this.writing.delete(name)));
    }
    return this.writing.get(name);
  }

  async #drain(name) {
    const file = path.join(this.dir, name);
    const tmp = `${file}.tmp`;
    while (this.pending.has(name)) {
      const text = this.pending.get(name);
      this.pending.delete(name);
      try {
        const fh = await fs.promises.open(tmp, 'w');
        try { await fh.writeFile(text); await fh.sync(); } finally { await fh.close(); }
        if (!/[\\/]/.test(name)) await fs.promises.copyFile(file, `${file}.bak`).catch((e) => { if (e.code !== 'ENOENT') throw e; });
        await fs.promises.rename(tmp, file);
      } catch (e) {
        console.error(`[store] ${name} konnte nicht gespeichert werden: ${e.message}`);
        this.failed.add(name);
        this.onError?.(name, e);
        continue;
      }
      this.failed.delete(name);
    }
  }

  async flush() { await Promise.all(this.writing.values()); }
}
