#!/bin/bash
# Build "Sample Forge.app" — the native macOS window (same recipe as ClipVault's and the Culture Engine's).
#
#   npm run build:app        (or: bash native/build-app.sh)
#
# Produces "Sample Forge.app" in apps/sample-forge (gitignored). Double-click
# it: it starts the local server, shows a real macOS window, and stops the server
# when you quit. The app runs this folder's code in place, so pull + rebuild to
# update. Needs the Xcode Command Line Tools (swiftc): xcode-select --install
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/Sample Forge.app"

command -v swiftc >/dev/null || {
  echo "swiftc not found. Install the Xcode Command Line Tools:  xcode-select --install"
  exit 1
}

# The node that runs the server. Finder-launched apps don't see nvm's PATH, so
# its absolute path is written into the app.
NODE="$(command -v node || true)"
[ -n "$NODE" ] || { echo "node not found. Install Node 22.9 or newer."; exit 1; }
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22||(a===22&&b<9)) { console.error(`Node ${process.versions.node} is too old: the server needs 22.9 or newer.`); process.exit(1); }'

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm ci --no-audit --no-fund
fi

echo "Building the interface…"
"$NODE" server/build-ui.mjs

echo "Compiling…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O \
  -target "$(uname -m)-apple-macosx12.0" \
  -framework Cocoa -framework WebKit \
  -o "$APP/Contents/MacOS/SampleForge" \
  native/SampleForgeApp.swift

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
VERSION="$("$NODE" -p 'require("./package.json").version')"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Sample Forge</string>
  <key>CFBundleDisplayName</key><string>Sample Forge</string>
  <key>CFBundleIdentifier</key><string>io.dgtl.sample-forge</string>
  <key>CFBundleExecutable</key><string>SampleForge</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- Where the code and node live; read by SampleForgeApp.swift. -->
  <key>SFAppRoot</key><string>$(xml "$ROOT")</string>
  <key>SFNodePath</key><string>$(xml "$NODE")</string>
</dict>
</plist>
PLIST

# Icon: rasterise assets/brand/app-icon.svg via QuickLook if it can, otherwise ship without one.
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
