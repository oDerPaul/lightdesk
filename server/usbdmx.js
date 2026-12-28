import { execFile } from 'node:child_process';
import fs from 'node:fs';

/**
 * USB-DMX for interfaces that speak the protocol of the Enttec DMX USB Pro (also DMXking and others).
 * They do the DMX timing themselves and show up as a serial port, so a plain file handle is enough and
 * no native module is needed. Bare "Open DMX" cables have no processor and are not supported.
 */
const SEND_DMX = 6;
const RETRY_MS = 3000;
const STUCK_MS = 1500;

export const isPort = (p) => /^(COM\d{1,3}|\/dev\/tty(USB|ACM)\d{1,3}|\/dev\/serial\/by-id\/[\w.:-]+)$/.test(p);

export function buildUsbPacket(data) {
  const buf = Buffer.alloc(518);
  buf[0] = 0x7e; buf[1] = SEND_DMX;
  buf.writeUInt16LE(513, 2); // start code and 512 channels
  buf.set(data.subarray(0, 512), 5);
  buf[517] = 0xe7;
  return buf;
}

/** Serial ports of this PC. */
export async function listPorts(platform = process.platform) {
  if (platform === 'win32') {
    const out = await new Promise((resolve) => { execFile('reg', ['query', 'HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM'], { windowsHide: true, timeout: 3000 }, (e, text) => resolve(e ? '' : text)); });
    return [...new Set(out.match(/\bCOM\d{1,3}\b/g) ?? [])].sort((a, b) => a.slice(3) - b.slice(3));
  }
  const dir = async (d) => fs.promises.readdir(d).catch(() => []);
  // The name below by-id survives replugging, ttyUSB0 may become ttyUSB1.
  const byId = (await dir('/dev/serial/by-id')).map((f) => `/dev/serial/by-id/${f}`);
  return [...byId, ...(await dir('/dev')).filter((f) => /^tty(USB|ACM)\d+$/.test(f)).map((f) => `/dev/${f}`)].filter(isPort);
}

const system = {
  async open(port) {
    if (process.platform === 'win32') return fs.promises.open(`\\\\.\\${port}`, 'r+');
    await new Promise((resolve, reject) => { execFile('stty', ['-F', port, 'raw', '-echo'], { timeout: 3000 }, (e) => (e ? reject(new Error(`${port} lässt sich nicht öffnen (Rechte? Gruppe „dialout“)`)) : resolve())); });
    return fs.promises.open(port, fs.constants.O_RDWR | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK);
  },
};

/** Sends one universe. Survives unplugging: it keeps trying until the interface is back. */
export class UsbDmxOutput {
  constructor(config, { open = system.open, retryMs = RETRY_MS } = {}) {
    Object.assign(this, { openPort: open, retryMs, frames: 0, handle: null, error: null, turn: 0 });
    this.configure(config);
  }

  configure({ enabled, port, universe }) {
    const same = this.config && this.config.enabled === enabled && this.config.port === port;
    this.config = { enabled, port, universe };
    if (same) return;
    this.#close();
    this.error = null;
    if (enabled && port) this.#open();
  }

  async #open() {
    const turn = ++this.turn;
    try {
      const handle = await this.openPort(this.config.port);
      if (turn !== this.turn) { handle.close().catch(() => {}); return; }
      this.handle = handle; this.busySince = null; this.error = null;
    } catch (e) { if (turn === this.turn) this.#fail(e); }
  }

  #fail(e) {
    const text = { ENOENT: `${this.config.port} ist nicht angeschlossen`, EACCES: `${this.config.port} ist belegt oder gesperrt`, EPERM: `${this.config.port} ist belegt oder gesperrt`, EBUSY: `${this.config.port} ist belegt` }[e.code] ?? e.message;
    if (this.error !== text) console.error(`[usb-dmx] ${text}`);
    this.#close();
    this.error = text;
    this.retry = setTimeout(() => this.#open(), this.retryMs);
    this.retry.unref();
  }

  get problem() {
    if (!this.config.enabled) return null;
    if (!this.config.port) return 'Kein USB-Anschluss gewählt';
    if (this.error) return this.error;
    if (this.busySince && performance.now() - this.busySince > STUCK_MS) return `${this.config.port} nimmt keine Daten an`;
    return this.missing ? `Universum ${this.config.universe} hat keine Geräte` : null;
  }

  /** A frame is dropped while the last one is still on its way; the next one is only 25 ms old. */
  send(universes) {
    const { handle } = this;
    if (!handle || this.busySince) return;
    const data = universes.get(this.config.universe);
    this.missing = !data;
    if (!data) return;
    this.busySince = performance.now();
    const packet = buildUsbPacket(data);
    handle.write(packet, 0, packet.length).then(() => { if (this.handle === handle) { this.busySince = null; this.frames++; } }, (e) => {
      if (this.handle !== handle) return;
      if (e.code === 'EAGAIN') this.busySince = null; else this.#fail(e);
    });
  }

  #close() {
    clearTimeout(this.retry);
    this.turn++;
    this.handle?.close().catch(() => {});
    this.handle = null; this.busySince = null;
  }

  /** The interface keeps repeating its last frame, so that one has to arrive before the port is closed. */
  async finish(universes, timeoutMs = 300) {
    const end = performance.now() + timeoutMs;
    while (this.handle && this.busySince && performance.now() < end) await new Promise((r) => { setTimeout(r, 5); });
    this.send(universes);
    while (this.handle && this.busySince && performance.now() < end) await new Promise((r) => { setTimeout(r, 5); });
  }

  close() { this.#close(); }
}
