/**
 * Runs in its own process: a crashing MIDI driver can never take the lights down
 * and RtMidi's console warnings about missing devices stay out of the way.
 */
const SCAN_MS = 2000;

try {
  const mod = await import('@julusian/midi');
  const { Input } = mod.default ?? mod;
  const probe = new Input();
  const open = new Map(); // port name -> Input
  const scan = () => {
    const names = Array.from({ length: probe.getPortCount() }, (_, i) => probe.getPortName(i));
    let changed = false;
    for (const [name, input] of open) {
      if (names.includes(name)) continue;
      try { input.closePort(); } catch { /* unplugged */ }
      open.delete(name); changed = true;
    }
    names.forEach((name, i) => {
      if (open.has(name) || /midi through/i.test(name)) return;
      const input = new Input();
      try {
        input.on('message', (_dt, bytes) => process.send({ bytes: [...bytes] }));
        input.openPort(i);
        open.set(name, input); changed = true;
      } catch { try { input.closePort(); } catch { /* used by another program, retried on the next scan */ } }
    });
    if (changed) process.send({ ports: [...open.keys()] });
  };
  process.send({ ready: true });
  scan();
  setInterval(scan, SCAN_MS);
} catch {
  process.send({ ready: false }); // module or MIDI system not present: a normal situation
  process.disconnect();
}
process.on('disconnect', () => process.exit(0));
