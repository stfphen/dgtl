#!/bin/bash
# Build "DGTL Remix.app" — the native macOS window (same recipe as Sample
# Forge's, ClipVault's and the Culture Engine's).
#
#   npm run build:app        (or: bash native/build-app.sh)
#
# Produces "DGTL Remix.app" in this folder (gitignored). Double-click it: it
# starts the local server, shows a real macOS window, and stops the server
# when you quit. The app runs this folder's code in place, so pull + rebuild to
# update. Needs the Xcode Command Line Tools (swiftc): xcode-select --install
#
# It also sets up the Python worker (.venv, about 1 GB) if it isn't yet, and
# checks ffmpeg is installed. This app only runs on this Mac, from this folder: the
# worker's venv doesn't travel. native/build-dmg.sh makes a copy to give away.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/DGTL Remix.app"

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

FFMPEG=""
for candidate in /opt/homebrew/bin/ffmpeg /usr/local/bin/ffmpeg "$(command -v ffmpeg || true)"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then FFMPEG="$candidate"; break; fi
done
[ -n "$FFMPEG" ] || { echo "ffmpeg not found. Install it:  brew install ffmpeg"; exit 1; }
# Read the whole list before searching it. Under pipefail, piping ffmpeg straight into grep -q
# fails even when the filter is there: grep stops at the first match and ffmpeg dies of SIGPIPE.
FILTERS="$("$FFMPEG" -hide_banner -filters 2>/dev/null || true)"
grep -q " rubberband " <<<"$FILTERS" || {
  echo "This ffmpeg ($FFMPEG) has no rubberband filter, which the decks need for time-stretching. Install Homebrew's:  brew install ffmpeg"
  exit 1
}

bash native/setup-worker.sh
PYTHON="$ROOT/.venv/bin/python"

echo "Building the interface…"
"$NODE" server/build-ui.mjs

echo "Compiling…"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O \
  -target "$(uname -m)-apple-macosx12.0" \
  -framework Cocoa -framework WebKit \
  -o "$APP/Contents/MacOS/DGTLRemix" \
  native/DGTLRemixApp.swift

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
VERSION="$("$NODE" -p 'require("./package.json").version')"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>DGTL Remix</string>
  <key>CFBundleDisplayName</key><string>DGTL Remix</string>
  <key>CFBundleIdentifier</key><string>io.dgtl.remix</string>
  <key>CFBundleExecutable</key><string>DGTLRemix</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- Where the code, node, the worker's Python and ffmpeg live; read by DGTLRemixApp.swift. -->
  <key>RXAppRoot</key><string>$(xml "$ROOT")</string>
  <key>RXNodePath</key><string>$(xml "$NODE")</string>
  <key>RXPythonPath</key><string>$(xml "$PYTHON")</string>
  <key>RXFfmpegPath</key><string>$(xml "$FFMPEG")</string>
</dict>
</plist>
PLIST

# Icon: rasterise assets/brand/app-icon.svg via QuickLook if it can, otherwise ship without one.
bash native/make-icon.sh "$APP/Contents/Resources/AppIcon.icns"

# Ad-hoc signature keeps Gatekeeper quiet for a locally built, unnotarised app.
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true

touch "$APP"   # nudge Finder/LaunchServices to notice the new bundle
echo "Built $APP"
echo "Double-click it, or run:  open \"$APP\""
