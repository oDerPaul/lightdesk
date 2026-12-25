import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { dataDir } from '../desktop/paths.js';

const at = (o) => dataDir({ env: {}, packaged: true, execPath: path.resolve('/tmp/unpacked/lightdesk'), root: path.resolve('/src'), ...o });

test('data/ liegt neben .exe bzw. .AppImage, nie im Entpackordner', () => {
  assert.equal(at({ env: { APPIMAGE: path.resolve('/media/stick/LightDesk-x86_64.AppImage') } }), path.resolve('/media/stick/data'));
  assert.equal(at({ env: { PORTABLE_EXECUTABLE_DIR: path.resolve('/stick') } }), path.resolve('/stick/data'));
  assert.equal(at({ packaged: false, env: { APPIMAGE: '/andere/App.AppImage' } }), path.resolve('/src/data'));
  assert.equal(at({ env: { LIGHTDESK_DATA: '/x/daten', APPIMAGE: '/y/a' } }), path.resolve('/x/daten'));
});
