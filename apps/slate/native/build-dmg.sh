#!/bin/bash
# Build a DMG of Slate to give to someone else.
#
#   npm run build:dmg        (or: bash native/build-dmg.sh)
#
# build-app.sh makes an app that runs this checkout in place with this Mac's
# node, so it only works here. This builds a self-contained "Slate.app"
# instead: the server code, the built UI and the fonts live in
# Contents/Resources/app, and a universal node (Intel + Apple Silicon) sits in
# Contents/MacOS. It runs on macOS 12 or later with nothing else installed.
#
# Output: dist/Slate-<version>.dmg (gitignored), holding the app, an
# Applications shortcut and "Open me first.txt".
#
# The chat is left out. It runs on the owner's own Claude sign-in through the
# Claude Agent SDK, and Anthropic does not allow offering that in an app given to
# other people (see lib/chat.js). The SDK is not copied, and SLATE_PORTABLE=1
# makes the server refuse it and the page hide it.
#
# Node: $SLATE_NODE, else the first universal, self-contained node 22.9+
# found on PATH, /usr/local/bin or /opt/homebrew/bin. The nodejs.org installer
# puts one at /usr/local/bin/node. Nothing is downloaded.
#
# Not notarized: that needs a paid Developer ID. The app is signed ad hoc, so
# macOS asks once on the other Mac. "Open me first.txt" says what to click.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
NAME="Slate"
BUNDLE_ID="io.dgtl.slate"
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
if [ -n "${SLATE_NODE:-}" ]; then
  problem="$(node_problem "$SLATE_NODE")"
  [ -z "$problem" ] || { echo "SLATE_NODE ($SLATE_NODE) $problem."; exit 1; }
  NODE="$SLATE_NODE"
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
    echo "node at /usr/local/bin/node), or point SLATE_NODE at one."
    exit 1
  fi
fi
echo "Shipping node $("$NODE" -v) from $NODE ($(lipo -archs "$NODE"))"

VERSION="$("$NODE" -p 'require("./package.json").version')"
DMG="$ROOT/dist/Slate-$VERSION.dmg"

# --- Interface ----------------------------------------------------------------

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm ci --no-audit --no-fund
fi
echo "Building the interface…"
"$NODE" server/build-ui.mjs

# --- The app bundle -------------------------------------------------------------

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/slate-dmg.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
VOLUME="$STAGE/volume"
APP="$VOLUME/$NAME.app"
CODE="$APP/Contents/Resources/app"
mkdir -p "$APP/Contents/MacOS" "$CODE/server" "$CODE/ui" "$CODE/assets"

echo "Copying the code…"
# Only what the server needs at runtime: no UI sources, no tests. The server never
# rebuilds the UI in here: the app tells it this is the portable copy.
copy() { ditto --norsrc --noextattr --noacl "$@"; }
copy package.json "$CODE/package.json"
for file in server.mjs build-ui.mjs api.mjs http.mjs; do copy "server/$file" "$CODE/server/$file"; done
copy lib "$CODE/lib"
copy ui/index.html "$CODE/ui/index.html"
copy ui/dgtl-tokens.css "$CODE/ui/dgtl-tokens.css"   # exports are styled with it
copy ui/dist "$CODE/ui/dist"
copy assets/fonts "$CODE/assets/fonts"

echo "Copying the packages it runs on…"
"$NODE" native/copy-deps.mjs "$CODE/node_modules" zod
find "$APP" -name .DS_Store -delete

echo "Copying node…"
copy "$NODE" "$APP/Contents/MacOS/node"

echo "Compiling for Apple Silicon and Intel…"
for arch in arm64 x86_64; do
  swiftc -O \
    -target "$arch-apple-macosx$MIN_MACOS" \
    -framework Cocoa -framework WebKit \
    -o "$STAGE/Slate-$arch" \
    native/SlateApp.swift
done
lipo -create "$STAGE/Slate-arm64" "$STAGE/Slate-x86_64" -output "$APP/Contents/MacOS/Slate"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>Slate</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- No SLAppRoot or SLNodePath: the code and node are inside this bundle. -->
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
Slate $VERSION, by DGTL

Take an idea from a brain dump to a strategy, treatment, script, character and
set bible, moodboards and storyboards, on one canvas.


INSTALL

1. Drag Slate onto the Applications folder in this window.
2. Eject this disk image.
3. Open Slate from your Applications folder.


THE FIRST TIME YOU OPEN IT

Slate doesn't come from the App Store and isn't notarized by Apple,
so macOS asks before it runs it the first time. You only do this once.

macOS 15 (Sequoia) or later:
  1. Open Slate. macOS says it can't verify the app. Click Done.
  2. Open System Settings > Privacy & Security and scroll down to Security.
     Next to the line about Slate, click Open Anyway.
  3. Confirm with your password or Touch ID, then click Open Anyway.

macOS 12 to 14:
  Control-click (or right-click) Slate in Applications, choose Open,
  then click Open.

If macOS still won't open it, run this once in Terminal, then open it again:
  xattr -dr com.apple.quarantine "/Applications/Slate.app"


WHAT IT NEEDS

macOS 12 (Monterey) or later, on Intel or Apple Silicon. Nothing else to
install: everything it runs on is inside the app.


WHAT IS NOT IN THIS COPY

The Claude chat. Everything else works: you write and edit each node yourself.
Slate has no image generator. It writes prompt packs you paste into one.


WHERE THINGS GO

Your projects:  ~/.slate            (Slate menu > Show Projects Folder)
Your exports:   ~/Documents/Slate   (Slate menu > Show Exports Folder)

It works offline. Nothing you write or import leaves your Mac.
TXT

echo "Making the disk image…"
mkdir -p "$ROOT/dist"
rm -f "$DMG"
hdiutil create -quiet -volname "$NAME" -srcfolder "$VOLUME" -fs HFS+ -format ULMO -ov "$DMG"
hdiutil verify -quiet "$DMG"

echo "Built $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
echo "Send it as is: the other person opens it and drags Slate to Applications."
