import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSettings } from '../server/schema.js';
import { UsbDmxOutput, buildUsbPacket, isPort } from '../server/usbdmx.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const frame = (v) => new Map([[0, new Uint8Array(512).fill(v)]]);

test('USB-DMX: Paket nach Enttec Pro', () => {
  const data = new Uint8Array(512); data[0] = 7; data[511] = 9; const p = buildUsbPacket(data);
  assert.deepEqual([p.length, p[0], p[1], p[2], p[3], p[4], p[5], p[516], p[517]], [518, 0x7e, 6, 1, 2, 0, 7, 9, 0xe7]);
});

test('USB-DMX: sendet, lässt Bilder aus solange die Leitung belegt ist, verbindet sich nach dem Abziehen neu', async () => {
  const sent = []; let opened = 0; let broken = false; let release;
  const open = async () => { opened++; if (opened === 1) throw Object.assign(new Error('x'), { code: 'ENOENT' });
    return { write: (p) => (broken ? Promise.reject(new Error('weg')) : new Promise((r) => { sent.push(p[5]); release = r; })), close: async () => {} }; };
  const usb = new UsbDmxOutput({ enabled: true, port: 'COM3', universe: 0 }, { open, retryMs: 20 });
  await wait(5); assert.match(usb.problem, /nicht angeschlossen/); await wait(50); assert.equal(usb.problem, null);
  usb.send(frame(1)); usb.send(frame(2)); assert.deepEqual(sent, [1]); release(); await wait(1); usb.send(frame(3)); assert.deepEqual(sent, [1, 3]); release(); await wait(1);
  usb.send(new Map()); assert.match(usb.problem, /keine Geräte/); usb.send(frame(4)); release(); await wait(1);
  usb.send(frame(6)); const end = usb.finish(frame(0)); release(); await wait(20); assert.equal(sent.at(-1), 0, 'das letzte Bild geht nicht verloren'); release(); await end;
  broken = true; usb.send(frame(5)); await wait(5); assert.equal(usb.problem, 'weg'); broken = false; await wait(50); assert.equal(usb.problem, null); assert.equal(opened, 3);
  usb.close();
});

test('USB-DMX: nur echte Anschlüsse, Ausgabeart wird geprüft', () => {
  for (const p of ['COM3', '/dev/ttyUSB0', '/dev/ttyACM1', '/dev/serial/by-id/usb-ENTTEC_DMX_USB_PRO_EN1-if00-port0']) assert.ok(isPort(p), p);
  for (const p of ['C:/x', '/etc/passwd', '/dev/sda', '/dev/serial/by-id/../../sda', 'COM3 ']) assert.ok(!isPort(p), p);
  assert.throws(() => parseSettings({ usb: { port: '/dev/sda' } }), /USB/); assert.equal(parseSettings({ output: 'both', usb: { port: 'COM4', universe: 1 } }).usb.universe, 1); assert.equal(parseSettings({}).output, 'artnet');
});
