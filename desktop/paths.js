import fs from 'node:fs';
import path from 'node:path';

/**
 * data/ always sits next to the file the user started. Both formats unpack
 * themselves into a temporary folder, so the path of the running program is
 * useless; the launchers report the real location in the environment.
 */
export function dataDir({ env, packaged, execPath, root }) {
  if (env.LIGHTDESK_DATA) return path.resolve(env.LIGHTDESK_DATA);
  if (!packaged) return path.join(root, 'data');
  if (env.APPIMAGE) return path.join(path.dirname(env.APPIMAGE), 'data');
  return path.join(env.PORTABLE_EXECUTABLE_DIR || path.dirname(execPath), 'data');
}

/** Throws if the folder cannot be written. Silently using another place would lose the show on the next PC. */
export function assertWritable(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.write-test-${process.pid}`);
  fs.writeFileSync(probe, '');
  fs.unlinkSync(probe);
}
