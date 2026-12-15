#!/bin/bash
# Build a DMG of Sample Forge to give to someone else.
#
#   npm run build:dmg        (or: bash native/build-dmg.sh)
#
# build-app.sh makes an app that runs this checkout in place with this Mac's
# node, so it only works here. This builds a self-contained "Sample Forge.app"
# instead: the server code, the built UI and the fonts live in
# Contents/Resources/app, and a universal node (Intel + Apple Silicon) sits in
# Contents/MacOS. It runs on macOS 12 or later with nothing else installed.
#
# Output: dist/Sample-Forge-<version>.dmg (gitignored), holding the app, an
# Applications shortcut and "Open me first.txt".
#
# Node: $SAMPLE_FORGE_NODE, else the first universal, self-contained node 22.9+
# found on PATH, /usr/local/bin or /opt/homebrew/bin. The nodejs.org installer
# puts one at /usr/local/bin/node. Nothing is downloaded.
#
# Not notarized: that needs a paid Developer ID. The app is signed ad hoc, so
# macOS asks once on the other Mac. "Open me first.txt" says what to click.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
NAME="Sample Forge"
BUNDLE_ID="io.dgtl.sample-forge"
MIN_MACOS="12.0"

for tool in swiftc lipo hdiutil ditto codesign; do
  command -v "$tool" >/dev/null || {
    echo "$tool not found. Install the Xcode Command Line Tools:  xcode-select --install"
    exit 1
  }
done

# --- Node to ship -------------------------------------------------------------

# Prints why a node can't be shipped, or nothing if it can.
node_problem() {
  local n="$1" archs libs
  [ -x "$n" ] || { echo "not an executable file"; return; }
  "$n" -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=9)?0:1)' 2>/dev/null \
    || { echo "is $("$n" -v 2>/dev/null || echo "unknown"): the server needs 22.9 or newer"; return; }
  archs="$(lipo -archs "$n" 2>/dev/null || true)"
  [[ " $archs " == *" x86_64 "* && " $archs " == *" arm64 "* ]] \
    || { echo "is ${archs:-unknown} only: it needs both x86_64 and arm64"; return; }
  # A Homebrew node links Homebrew's libraries, which the other Mac won't have.
  libs="$(otool -L "$n" | grep -E '^[[:space:]]' | awk '{print $1}' | grep -vE '^/(System/Library|usr/lib)/' || true)"
  [ -z "$libs" ] || { echo "links libraries outside macOS: $(echo $libs)"; return; }
}

NODE=""
if [ -n "${SAMPLE_FORGE_NODE:-}" ]; then
  problem="$(node_problem "$SAMPLE_FORGE_NODE")"
  [ -z "$problem" ] || { echo "SAMPLE_FORGE_NODE ($SAMPLE_FORGE_NODE) $problem."; exit 1; }
  NODE="$SAMPLE_FORGE_NODE"
else
  report=""
  while IFS= read -r candidate; do
    [ -x "$candidate" ] || continue
    real="$("$candidate" -p process.execPath 2>/dev/null)" || continue   # past any symlink
    problem="$(node_problem "$real")"
    if [ -z "$problem" ]; then NODE="$real"; break; fi
    report+="  $candidate $problem"$'\n'
  done < <({ which -a node 2>/dev/null; echo /usr/local/bin/node; echo /opt/homebrew/bin/node; } | awk '!seen[$0]++')
  if [ -z "$NODE" ]; then
    echo "No node here can be shipped inside the app:"
    printf '%s' "$report"
    echo "Install Node 22 LTS with the macOS installer from nodejs.org (it puts a universal"
    echo "node at /usr/local/bin/node), or point SAMPLE_FORGE_NODE at one."
    exit 1
  fi
fi
echo "Shipping node $("$NODE" -v) from $NODE ($(lipo -archs "$NODE"))"

VERSION="$("$NODE" -p 'require("./package.json").version')"
DMG="$ROOT/dist/Sample-Forge-$VERSION.dmg"

# --- Interface ----------------------------------------------------------------

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm ci --no-audit --no-fund
fi
echo "Building the interface…"
"$NODE" server/build-ui.mjs

# --- The app bundle -------------------------------------------------------------

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/sample-forge-dmg.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
VOLUME="$STAGE/volume"
APP="$VOLUME/$NAME.app"
CODE="$APP/Contents/Resources/app"
mkdir -p "$APP/Contents/MacOS" "$CODE/server" "$CODE/ui" "$CODE/assets"

echo "Copying the code…"
# Only what the server needs at runtime: no node_modules (the UI bundle already
# holds React), no UI sources, no tests. The server never rebuilds the UI in
# here: the app tells it the UI is prebuilt.
copy() { ditto --norsrc --noextattr --noacl "$@"; }
copy package.json "$CODE/package.json"
copy server/server.mjs "$CODE/server/server.mjs"
copy server/build-ui.mjs "$CODE/server/build-ui.mjs"
copy lib "$CODE/lib"
copy ui/index.html "$CODE/ui/index.html"
copy ui/dist "$CODE/ui/dist"
copy assets/fonts "$CODE/assets/fonts"
find "$APP" -name .DS_Store -delete

echo "Copying node…"
copy "$NODE" "$APP/Contents/MacOS/node"

echo "Compiling for Apple Silicon and Intel…"
for arch in arm64 x86_64; do
  swiftc -O \
    -target "$arch-apple-macosx$MIN_MACOS" \
    -framework Cocoa -framework WebKit \
    -o "$STAGE/SampleForge-$arch" \
    native/SampleForgeApp.swift
done
lipo -create "$STAGE/SampleForge-arm64" "$STAGE/SampleForge-x86_64" -output "$APP/Contents/MacOS/SampleForge"

# The audio files it opens (Open With, `open -b`), shared with the other build.
DOC_TYPES="$(cat native/document-types.xml)"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>SampleForge</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.music</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- No SFAppRoot or SFNodePath: the code and node are inside this bundle. -->
$DOC_TYPES
</dict>
</plist>
PLIST

bash native/make-icon.sh "$APP/Contents/Resources/AppIcon.icns"

# --- Sign -----------------------------------------------------------------------

echo "Signing…"
xattr -cr "$APP"
# Ad hoc, and not --deep: node keeps the Node.js Foundation's own signature,
# which the bundle's signature then seals along with the code in Resources.
codesign --force --sign - --identifier "$BUNDLE_ID" "$APP"
codesign --verify --deep --strict "$APP"

# --- The disk image -------------------------------------------------------------

ln -s /Applications "$VOLUME/Applications"
cat > "$VOLUME/Open me first.txt" <<TXT
Sample Forge $VERSION, by DGTL

Load up to three reference tracks, press Generate, and get a new loopable
sample cut from them. Press it again for another.


INSTALL

1. Drag Sample Forge onto the Applications folder in this window.
2. Eject this disk image.
3. Open Sample Forge from your Applications folder.


THE FIRST TIME YOU OPEN IT

Sample Forge doesn't come from the App Store and isn't notarized by Apple,
so macOS asks before it runs it the first time. You only do this once.

macOS 15 (Sequoia) or later:
  1. Open Sample Forge. macOS says it can't verify the app. Click Done.
  2. Open System Settings > Privacy & Security and scroll down to Security.
     Next to the line about Sample Forge, click Open Anyway.
  3. Confirm with your password or Touch ID, then click Open Anyway.

macOS 12 to 14:
  Control-click (or right-click) Sample Forge in Applications, choose Open,
  then click Open.

If macOS still won't open it, run this once in Terminal, then open it again:
  xattr -dr com.apple.quarantine "/Applications/Sample Forge.app"


WHAT IT NEEDS

macOS 12 (Monterey) or later, on Intel or Apple Silicon. Nothing else to
install: everything it runs on is inside the app.


WHERE THINGS GO

Your library:    ~/.sample-forge      (Sample Forge menu > Show Library Folder)
Exported WAVs:   ~/Music/Sample Forge (Sample Forge menu > Show Exports Folder)

It works offline. Nothing you load or make leaves your Mac.
TXT

echo "Making the disk image…"
mkdir -p "$ROOT/dist"
rm -f "$DMG"
hdiutil create -quiet -volname "$NAME" -srcfolder "$VOLUME" -fs HFS+ -format ULMO -ov "$DMG"
hdiutil verify -quiet "$DMG"

echo "Built $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
echo "Send it as is: the other person opens it and drags Sample Forge to Applications."
