#!/usr/bin/env bash
# Lädt node nach runtime/linux-<arch> und prüft die Prüfsumme. Keine Installation.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
case "$(uname -m)" in x86_64) arch=x64 ;; aarch64 | arm64) arch=arm64 ;; *) echo "Nicht unterstützt: $(uname -m)" >&2; exit 1 ;; esac
base=https://nodejs.org/dist/latest-v24.x
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/sums"
file="$(awk '{print $2}' "$tmp/sums" | grep -E "^node-v[0-9.]+-linux-$arch\.tar\.gz$")"
echo "Lade $file ..."
curl -fL --progress-bar "$base/$file" -o "$tmp/$file"
(cd "$tmp" && grep " $file\$" sums | sha256sum -c -)
mkdir -p "$root/runtime/linux-$arch"
tar -xzf "$tmp/$file" -C "$tmp" "${file%.tar.gz}/bin/node"
mv "$tmp/${file%.tar.gz}/bin/node" "$root/runtime/linux-$arch/node"
chmod +x "$root/runtime/linux-$arch/node"
echo "Fertig."
