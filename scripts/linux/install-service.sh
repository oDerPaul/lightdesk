#!/usr/bin/env bash
# Optional: LightDesk beim Booten starten. Entfernen: sudo ./install-service.sh --remove
set -euo pipefail
unit=/etc/systemd/system/lightdesk.service
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo ausführen." >&2; exit 1; }
if [ "${1:-}" = --remove ]; then
  systemctl disable --now lightdesk || true
  rm -f "$unit"; systemctl daemon-reload; echo "Entfernt."; exit 0
fi
root="$(cd "$(dirname "$0")/../.." && pwd)"
user="${SUDO_USER:-root}"
cat > "$unit" <<UNIT
[Unit]
Description=LightDesk Lichtsteuerung
After=network-online.target
Wants=network-online.target

[Service]
User=$user
SupplementaryGroups=audio
WorkingDirectory=$root
ExecStart=/usr/bin/env bash "$root/start.sh"
Restart=always
RestartSec=2
RestartPreventExitStatus=2
Nice=-5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now lightdesk
echo "LightDesk läuft als Dienst. Protokoll: journalctl -u lightdesk -f"
