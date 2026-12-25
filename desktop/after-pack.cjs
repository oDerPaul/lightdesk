const fs = require('node:fs');
const path = require('node:path');

/**
 * Chromium needs user namespaces for its sandbox. Ubuntu 24.04 and hardened systems
 * forbid them for unknown programs and the app would die before showing anything.
 * The wrapper drops the sandbox only there; the window shows our own local page only.
 */
exports.default = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== 'linux') return;
  const exe = path.join(appOutDir, packager.executableName);
  fs.renameSync(exe, `${exe}.bin`);
  fs.writeFileSync(exe, `#!/bin/sh
bin="$(dirname "$(readlink -f "$0")")/${packager.executableName}.bin"
if [ "$(id -u)" != 0 ] && unshare -Ur true 2>/dev/null; then exec "$bin" "$@"; fi
exec "$bin" --no-sandbox "$@"
`, { mode: 0o755 });
};
