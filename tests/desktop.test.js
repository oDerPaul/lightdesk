import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { Kiosk } from '../desktop/kiosk.js';
import { dataDir } from '../desktop/paths.js';

const at = (o) => dataDir({ env: {}, packaged: true, execPath: path.resolve('/tmp/unpacked/lightdesk'), root: path.resolve('/src'), ...o });

test('data/ liegt neben .exe bzw. .AppImage, nie im Entpackordner', () => {
  assert.equal(at({ env: { APPIMAGE: path.resolve('/media/stick/LightDesk-x86_64.AppImage') } }), path.resolve('/media/stick/data'));
  assert.equal(at({ env: { PORTABLE_EXECUTABLE_DIR: path.resolve('/stick') } }), path.resolve('/stick/data'));
  assert.equal(at({ packaged: false, env: { APPIMAGE: '/andere/App.AppImage' } }), path.resolve('/src/data'));
  assert.equal(at({ env: { LIGHTDESK_DATA: '/x/daten', APPIMAGE: '/y/a' } }), path.resolve('/x/daten'));
});

test('Vollbild: ohne PIN hinein, aber nicht heraus', () => {
  const log = [];
  const k = new Kiosk({ setKiosk: (v) => log.push(['kiosk', v]), guard: (v) => log.push(['guard', v]), denied: () => log.push(['denied']), changed: () => {} });
  assert.equal(k.on, false); assert.equal(k.mayClose(), true);
  assert.equal(k.set(true), true); assert.equal(k.guarded, true);
  log.length = 0;
  assert.equal(k.set(false), false); assert.equal(k.mayClose(), false); assert.deepEqual(log, [['denied'], ['denied']]);
  assert.equal(k.on, true);
  assert.equal(k.set(false, true), true); assert.equal(k.on, false);
  k.set(true); k.setLocked(false); assert.equal(k.mayClose(), true); assert.equal(k.set(false), true);
});
