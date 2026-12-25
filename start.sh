#!/usr/bin/env bash
# LightDesk starten (Linux). Läuft komplett aus diesem Ordner.
set -u
cd "$(dirname "$(readlink -f "$0")")" || exit 1

case "$(uname -m)" in aarch64 | arm64) arch=arm64 ;; *) arch=x64 ;; esac
node="$PWD/runtime/linux-$arch/node"
if [ -f "$node" ] && [ ! -x "$node" ]; then chmod +x "$node" 2>/dev/null; fi
if [ ! -f "$node" ]; then
  if command -v node >/dev/null; then
    node=node
  else
    echo "Node.js fehlt. LightDesk kann es nur für diesen Ordner laden (keine Installation)."
    [ -t 0 ] || exit 2
    read -r -p "Jetzt von nodejs.org laden? [j/N] " answer
    case "$answer" in [jJyY]*) bash scripts/linux/get-node.sh || exit 2 ;; *) exit 2 ;; esac
  fi
fi

if ! "$node" -e "process.exit(+process.versions.node.split('.')[0] >= 22 ? 0 : 1)"; then
  echo "LightDesk braucht Node.js 22 oder neuer (Datei ausführbar? USB-Stick mit noexec eingehängt?)." >&2
  exit 2
fi
if [ ! -f node_modules/ws/package.json ]; then
  echo "Programmteile werden einmalig geladen ..."
  npm ci --omit=dev --no-audit --no-fund || { echo "Laden fehlgeschlagen. Internet prüfen oder das fertige Release-Paket verwenden." >&2; exit 2; }
fi

# systemd restarts by itself; exec lets it signal the server directly.
[ -n "${INVOCATION_ID:-}" ] && exec "$node" server/index.js

while true; do
  "$node" server/index.js
  code=$?
  # 0 = beendet, 2 = Konfigurationsproblem, 130/143 = Strg+C / kill
  case $code in 0 | 2 | 130 | 143) exit $code ;; esac
  echo "LightDesk wurde unerwartet beendet (Code $code). Neustart in 2 Sekunden ..."
  sleep 2
done
