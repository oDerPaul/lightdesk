import os from 'node:os';

/** Broadcast address of a subnet, e.g. 192.168.200.10 / 255.255.255.0 → 192.168.200.255 */
export function broadcastOf(address, netmask) {
  const mask = netmask.split('.').map(Number);
  return address.split('.').map((b, i) => (Number(b) & mask[i]) | (~mask[i] & 255)).join('.');
}

/** IPv4 addresses of this PC, without loopback. */
export function networks(interfaces = os.networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => ({ name, address: a.address, broadcast: broadcastOf(a.address, a.netmask) })));
}

/**
 * Turns the settings into real addresses. `auto` is the broadcast address of the chosen
 * adapter. If that adapter does not exist here (folder copied to another PC, cable not
 * yet up), the system picks a route instead of leaving the rig without a signal.
 */
export function resolveOutput({ targets, bindIp }, nets = networks()) {
  const card = nets.find((n) => n.address === bindIp);
  return {
    bindIp: card ? bindIp : '',
    targets: [...new Set(targets.map((t) => (t === 'auto' ? card?.broadcast ?? '255.255.255.255' : t)))],
    warning: bindIp && !card ? `Netzwerkkarte ${bindIp} gibt es an diesem PC nicht. Bitte unter DMX / Art-Net neu wählen.` : null,
  };
}
