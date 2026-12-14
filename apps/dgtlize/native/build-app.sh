#!/bin/bash
# Build DGTLize.app — the native macOS window (same recipe as ClipVault and Culture Engine).
#
#   bash native/build-app.sh
#
# Produces DGTLize.app in this folder (gitignored). Double-click it: it starts the local
# server, shows a real macOS window, and stops the server when you quit. The app runs
# this folder's code in place, so pull + rebuild to update. The folder's absolute path is baked
# into Info.plist: if you move or re-clone it, rebuild (or set DGTLIZE_HOME).
#
# Needs: the Xcode Command Line Tools (swiftc), Python 3.11+ and ffmpeg.
#   xcode-select --install
#   brew install python@3.12 ffmpeg
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/DGTLize.app"

command -v swiftc >/dev/null || {
  echo "swiftc not found. Install the Xcode Command Line Tools:  xcode-select --install"
  exit 1
}

# ffmpeg: Finder-launched apps don't see the shell's PATH, so its absolute path is baked in.
FFMPEG="${DGTLIZE_FFMPEG:-$(command -v ffmpeg || true)}"
for c in /opt/homebrew/bin/ffmpeg /usr/local/bin/ffmpeg; do
  [ -n "$FFMPEG" ] || { [ -x "$c" ] && FFMPEG="$c"; } || true
done
[ -n "$FFMPEG" ] && [ -x "$FFMPEG" ] || { echo "ffmpeg not found. Install it with:  brew install ffmpeg"; exit 1; }
[ -x "$(dirname "$FFMPEG")/ffprobe" ] || { echo "ffprobe isn't beside $FFMPEG. Reinstall with:  brew install ffmpeg"; exit 1; }

# The Python environment: numpy 2.5 needs 3.11 or newer.
if [ ! -x .venv/bin/python ] || ! .venv/bin/python -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
  PY=""
  for c in python3.12 python3.13 python3.11 /opt/homebrew/bin/python3.12 /usr/local/bin/python3.12 python3; do
    p="$(command -v "$c" || true)"
    [ -n "$p" ] || continue
    if "$p" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then PY="$p"; break; fi
  done
  [ -n "$PY" ] || { echo "Python 3.11 or newer not found. Install it with:  brew install python@3.12"; exit 1; }
  echo "Creating .venv with $PY…"
  rm -rf .venv
  "$PY" -m venv .venv
fi
if ! .venv/bin/python -c 'import numpy, cv2' 2>/dev/null \
   || [ requirements.txt -nt .venv/.installed ]; then
  echo "Installing numpy and OpenCV…"
  .venv/bin/python -m pip install --quiet --disable-pip-version-check --upgrade pip
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements.txt
  touch .venv/.installed
fi
PYTHON="$ROOT/.venv/bin/python"
"$PYTHON" -c 'import cv2; assert cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml").empty() is False' \
  || { echo "OpenCV is missing its face cascades. Check requirements.txt pins opencv-python-headless below 5."; exit 1; }

echo "Compiling…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O \
  -target "$(uname -m)-apple-macosx12.0" \
  -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
  -o "$APP/Contents/MacOS/DGTLize" \
  native/DGTLizeApp.swift

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
VERSION="$("$PYTHON" -c 'import dgtlize; print(dgtlize.__version__)')"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>DGTLize</string>
  <key>CFBundleDisplayName</key><string>DGTLize</string>
  <key>CFBundleIdentifier</key><string>io.dgtl.dgtlize</string>
  <key>CFBundleExecutable</key><string>DGTLize</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.video</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- Shown by macOS the first time clips are read from these folders. -->
  <key>NSDesktopFolderUsageDescription</key><string>DGTLize reads the clips and songs you add from your Desktop.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>DGTLize reads the clips and songs you add from Documents.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>DGTLize reads the clips and songs you add from Downloads.</string>
  <key>NSRemovableVolumesUsageDescription</key><string>DGTLize reads the clips you add from external drives and cards.</string>
  <!-- Where the code, python and ffmpeg live; read by DGTLizeApp.swift. -->
  <key>DZAppRoot</key><string>$(xml "$ROOT")</string>
  <key>DZPythonPath</key><string>$(xml "$PYTHON")</string>
  <key>DZFFmpegPath</key><string>$(xml "$FFMPEG")</string>
</dict>
</plist>
PLIST

# Icon: rasterise the SVG via QuickLook if it can, otherwise ship without one.
ICON_SRC="$ROOT/assets/brand/app-icon.svg"
if [ -f "$ICON_SRC" ] && command -v qlmanage >/dev/null; then
  TMP="$(mktemp -d)"
  if qlmanage -t -s 1024 -o "$TMP" "$ICON_SRC" >/dev/null 2>&1 && [ -f "$TMP/app-icon.svg.png" ]; then
    ICONSET="$TMP/AppIcon.iconset"; mkdir -p "$ICONSET"
    for size in 16 32 64 128 256 512; do
      sips -z $size $size "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1 || true
      sips -z $((size*2)) $((size*2)) "$TMP/app-icon.svg.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
    done
    iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns" 2>/dev/null \
      && echo "Icon built." || echo "Icon skipped (iconutil declined) — the app still works."
  else
    echo "Icon skipped (QuickLook couldn't render the SVG) — the app still works."
  fi
  rm -rf "$TMP"
fi

# Ad-hoc signature keeps Gatekeeper quiet for a locally built, unnotarised app.
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true

touch "$APP"   # nudge Finder/LaunchServices to notice the new bundle
echo "Built $APP"
echo "Double-click it, or run:  open \"$APP\""
