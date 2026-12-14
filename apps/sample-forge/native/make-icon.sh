#!/bin/bash
# Rasterise assets/brand/app-icon.svg into an .icns, via QuickLook.
#
#   bash native/make-icon.sh <out.icns>
#
# Used by build-app.sh and build-dmg.sh. Exits 0 without writing anything when
# QuickLook or iconutil can't do it: the app works without an icon.
set -uo pipefail

OUT="$1"
SRC="$(cd "$(dirname "$0")/.." && pwd)/assets/brand/app-icon.svg"

if [ ! -f "$SRC" ] || ! command -v qlmanage >/dev/null; then
  echo "Icon skipped (no SVG or no QuickLook): the app still works."
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if qlmanage -t -s 1024 -o "$TMP" "$SRC" >/dev/null 2>&1 && [ -f "$TMP/app-icon.svg.png" ]; then
  ICONSET="$TMP/AppIcon.iconset"; mkdir -p "$ICONSET"
  for size in 16 32 64 128 256 512; do
    sips -z $size $size "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1 || true
    sips -z $((size*2)) $((size*2)) "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
  done
  iconutil -c icns "$ICONSET" -o "$OUT" 2>/dev/null \
    && echo "Icon built." || echo "Icon skipped (iconutil declined): the app still works."
else
  echo "Icon skipped (QuickLook couldn't render the SVG): the app still works."
fi
exit 0
