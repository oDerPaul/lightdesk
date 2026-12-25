import dgram from 'node:dgram';
import { resolveOutput } from './network.js';

export const ARTNET_PORT = 6454;

/** Builds an ArtDMX packet (Art-Net 4, OpCode 0x5000). `universe` is the 15-bit port address. */
export function buildArtDmx(universe, sequence, data) {
  const length = data.length + (data.length % 2);
  const buf = Buffer.alloc(18 + length);
  buf.write('Art-Net\0', 0, 'latin1');
  buf.writeUInt16LE(0x5000, 8);
  buf.writeUInt16BE(14, 10);
  buf[12] = sequence;
  buf[13] = 0;
  buf[14] = universe & 0xff; // SubUni
  buf[15] = (universe >> 8) & 0x7f; // Net
  buf.writeUInt16BE(length, 16);
  buf.set(data, 18);
  return buf;
}

/** UDP sender that survives unplugged cables and reopens its socket on errors. */
export class ArtNetOutput {
  constructor(config) {
    this.seq = new Map();
    this.error = null;
    this.frames = 0;
    this.configure(config);
  }

  configure(config) {
    this.config = config;
    this.#open();
  }

  #open() {
    clearTimeout(this.retry);
    this.#close();
    this.ready = false;
    this.error = null;
    this.route = resolveOutput(this.config);
    if (!this.config.enabled) return;
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    this.socket = socket;
    socket.on('error', (e) => {
      if (this.socket !== socket) return;
      this.#fail(e);
      this.ready = false;
      this.retry = setTimeout(() => this.#open(), 2000);
      this.retry.unref();
    });
    // Port 0: we only transmit, so other Art-Net software may keep 6454.
    socket.bind({ port: 0, address: this.route.bindIp || undefined }, () => {
      if (this.socket !== socket) return;
      try { socket.setBroadcast(true); } catch (e) { this.#fail(e); }
      this.ready = true;
    });
  }

  /** Reopens the output when network adapters came, went or changed their address. */
  refresh() {
    if (this.config.enabled && JSON.stringify(resolveOutput(this.config)) !== JSON.stringify(this.route)) this.#open();
  }

  get problem() { return this.config.enabled ? this.error ?? this.route.warning : null; }

  #fail(e) {
    if (this.error !== e.message) console.error(`[artnet] ${e.message}`);
    this.error = e.message;
  }

  /** @param {Map<number, Uint8Array>} universes */
  send(universes) {
    if (!this.ready) return;
    for (const [universe, data] of universes) {
      const seq = ((this.seq.get(universe) ?? 0) % 255) + 1; // 1..255, 0 means "disabled"
      this.seq.set(universe, seq);
      const packet = buildArtDmx(universe, seq, data);
      for (const ip of this.route.targets) {
        this.socket.send(packet, this.config.port, ip, (e) => {
          if (e) this.#fail(e);
          else { this.frames++; if (this.route.targets.length === 1) this.error = null; }
        });
      }
    }
  }

  #close() {
    try { this.socket?.close(); } catch { /* already closed */ }
    this.socket = null;
  }

  close() { clearTimeout(this.retry); this.ready = false; this.#close(); }
}
