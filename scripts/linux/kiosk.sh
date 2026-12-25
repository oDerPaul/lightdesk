#!/usr/bin/env bash
# LightDesk im Vollbild öffnen und dem Browser den Audio-Eingang erlauben.
# Aufruf: ./kiosk.sh http://192.168.200.10:8090
set -u
url="${1:-http://localhost:8090}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
for b in chromium chromium-browser google-chrome google-chrome-stable microsoft-edge; do
  command -v "$b" >/dev/null || continue
  # Eigenes Profil im LightDesk-Ordner: der normale Browser bleibt unverändert.
  exec "$b" --kiosk --no-first-run --no-default-browser-check --disable-pinch --overscroll-history-navigation=0 \
    --user-data-dir="$root/data/kiosk-profile" --unsafely-treat-insecure-origin-as-secure="$url" \
    --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required "$url"
done
echo "Weder Chromium noch Chrome gefunden." >&2
exit 1
