#!/bin/bash
# Build DGTLize's AppIcon.icns from assets/brand/app-icon.svg.
#
#   bash native/make-icon.sh <output.icns>
#
# Used by build-app.sh and build-dmg.sh. Rasterises the SVG through QuickLook; when
# QuickLook or iconutil declines, it says so and the app ships without an icon.
set -uo pipefail
cd "$(dirname "$0")/.."
OUT="${1:?usage: make-icon.sh <output.icns>}"
ICON_SRC="$PWD/assets/brand/app-icon.svg"
[ -f "$ICON_SRC" ] && command -v qlmanage >/dev/null || { echo "Icon skipped (no SVG or QuickLook) — the app still works."; exit 0; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if qlmanage -t -s 1024 -o "$TMP" "$ICON_SRC" >/dev/null 2>&1 && [ -f "$TMP/app-icon.svg.png" ]; then
  ICONSET="$TMP/AppIcon.iconset"; mkdir -p "$ICONSET"
  for size in 16 32 64 128 256 512; do
    sips -z $size $size "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1 || true
    sips -z $((size*2)) $((size*2)) "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
  done
  iconutil -c icns "$ICONSET" -o "$OUT" 2>/dev/null \
    && echo "Icon built." || echo "Icon skipped (iconutil declined) — the app still works."
else
  echo "Icon skipped (QuickLook couldn't render the SVG) — the app still works."
fi
