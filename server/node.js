import net from 'node:net';

export const DEFAULT_PORT = 8090;

/**
 * What this installation is. The master runs the show and is the only one that sends DMX,
 * a slave (DJ PC) mirrors it and contributes the music analysis. `null` = not chosen yet.
 */
export function parseNode(v = {}) {
  const role = ['master', 'slave'].includes(v.role) ? v.role : null;
  const host = String(v.master?.host ?? '').trim(); const port = Number(v.master?.port ?? DEFAULT_PORT);
  if (host && !net.isIPv4(host)) throw new Error(`Master: "${host}" ist keine IPv4-Adresse`);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Master: Port zwischen 1 und 65535 erwartet');
  if (role === 'slave' && !host) throw new Error('Bitte die IP-Adresse des Masters eintragen');
  return { role, master: { host, port }, token: typeof v.token === 'string' && /^[0-9a-f]{64}$/.test(v.token) ? v.token : null };
}

/** A slave that dials itself would open connections without end. */
export function assertOtherPc(node, ownPort, ownAddresses) {
  const { host, port } = node.master;
  if (node.role === 'slave' && port === ownPort && (host.startsWith('127.') || host === '0.0.0.0' || ownAddresses.includes(host))) {
    throw new Error('Das ist die Adresse dieses PCs. Hier gehört die IP des Masters (FOH-PC) hinein.');
  }
}

/** LIGHTDESK_ROLE=master|slave and LIGHTDESK_MASTER=192.168.200.10[:8090] win over system.json. */
export function nodeFromEnv(node, env) {
  if (!env.LIGHTDESK_ROLE && !env.LIGHTDESK_MASTER) return node;
  const [host, port] = (env.LIGHTDESK_MASTER ?? '').split(':');
  return parseNode({ ...node, role: env.LIGHTDESK_ROLE ?? 'slave', master: host ? { host, port: port ?? DEFAULT_PORT } : node.master });
}
