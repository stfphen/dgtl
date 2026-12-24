#!/bin/bash
# Build a DMG of Culture Engine to give to someone else.
#
#   npm run build:dmg        (or: bash native/build-dmg.sh)
#
# build-app.sh makes an app that runs this checkout in place with this Mac's
# node, so it only works here. This builds a self-contained "Culture Engine.app"
# instead: the server code, the built UI and the fonts live in
# Contents/Resources/app, and a universal node (Intel + Apple Silicon) sits in
# Contents/MacOS. It runs on macOS 12 or later with nothing else installed.
#
# Output: dist/Culture-Engine-<version>.dmg (gitignored), holding the app, an
# Applications shortcut and "Open me first.txt".
#
# Two things are left out on purpose:
#   - The chat. It runs on the owner's own Claude sign-in through the Claude Agent
#     SDK, and Anthropic does not allow offering that in an app given to other
#     people (see lib/chat.js). The SDK is not copied, and CULTURE_PORTABLE=1 makes
#     the server refuse it and the page hide it.
#   - Every desk that is not DGTL's own, with its logos, photos and fonts.
#     profiles/portable.js is the list that ships, in place of profiles/index.js.
#
# Node: $CULTURE_NODE, else the first universal, self-contained node 22.9+
# found on PATH, /usr/local/bin or /opt/homebrew/bin. The nodejs.org installer
# puts one at /usr/local/bin/node. Nothing is downloaded.
#
# Not notarized: that needs a paid Developer ID. The app is signed ad hoc, so
# macOS asks once on the other Mac. "Open me first.txt" says what to click.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
NAME="Culture Engine"
BUNDLE_ID="io.dgtl.culture-engine"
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
if [ -n "${CULTURE_NODE:-}" ]; then
  problem="$(node_problem "$CULTURE_NODE")"
  [ -z "$problem" ] || { echo "CULTURE_NODE ($CULTURE_NODE) $problem."; exit 1; }
  NODE="$CULTURE_NODE"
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
    echo "node at /usr/local/bin/node), or point CULTURE_NODE at one."
    exit 1
  fi
fi
echo "Shipping node $("$NODE" -v) from $NODE ($(lipo -archs "$NODE"))"

VERSION="$("$NODE" -p 'require("./package.json").version')"
DMG="$ROOT/dist/Culture-Engine-$VERSION.dmg"

# --- Interface ----------------------------------------------------------------

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm ci --no-audit --no-fund
fi
echo "Building the interface…"
"$NODE" server/build-ui.mjs

# --- The app bundle -------------------------------------------------------------

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/culture-engine-dmg.XXXXXX")"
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
for file in server.mjs build-ui.mjs; do copy "server/$file" "$CODE/server/$file"; done
copy lib "$CODE/lib"
copy mcp "$CODE/mcp"
copy migrations "$CODE/migrations"
copy extension "$CODE/extension"
copy ui/index.html "$CODE/ui/index.html"
copy ui/dist "$CODE/ui/dist"
# DGTL's own desks only: the profiles portable.js imports, and nothing beside them.
mkdir -p "$CODE/profiles" "$CODE/assets/brand"
copy profiles/portable.js "$CODE/profiles/index.js"
for profile in $(sed -n 's|^import .* from "\./\(.*\)";$|\1|p' profiles/portable.js); do
  copy "profiles/$profile" "$CODE/profiles/$profile"
done
copy assets/brand/dgtl-logo.svg "$CODE/assets/brand/dgtl-logo.svg"
copy assets/brand/app-icon.svg "$CODE/assets/brand/app-icon.svg"
copy assets/textures "$CODE/assets/textures"
copy assets/fonts "$CODE/assets/fonts"
rm -rf "$CODE/assets/fonts/technor"   # only the Oction desks use it, and it is not an open licence

echo "Copying the packages it runs on…"
"$NODE" native/copy-deps.mjs "$CODE/node_modules" @anthropic-ai/sdk @electric-sql/pglite @resvg/resvg-js fast-xml-parser jpeg-js zod

# npm installs the renderer's native half for this Mac's chip only. Fetch the other
# one too, at the locked version and checked against package-lock.json.
for arch in arm64 x64; do
  pkg="@resvg/resvg-js-darwin-$arch"
  read -r version integrity < <("$NODE" -p "const p=require('./package-lock.json').packages['node_modules/$pkg']; p.version+' '+p.integrity")
  (cd "$STAGE" && npm pack --silent "$pkg@$version" >/dev/null)
  tgz="$STAGE/resvg-resvg-js-darwin-$arch-$version.tgz"
  got="sha512-$(openssl dgst -sha512 -binary "$tgz" | openssl base64 -A)"
  [ "$got" = "$integrity" ] || { echo "$pkg@$version does not match package-lock.json."; exit 1; }
  mkdir -p "$CODE/node_modules/$pkg"
  tar -xzf "$tgz" -C "$CODE/node_modules/$pkg" --strip-components 1
done
find "$APP" -name .DS_Store -delete

echo "Copying node…"
copy "$NODE" "$APP/Contents/MacOS/node"

echo "Compiling for Apple Silicon and Intel…"
for arch in arm64 x86_64; do
  swiftc -O \
    -target "$arch-apple-macosx$MIN_MACOS" \
    -framework Cocoa -framework WebKit \
    -o "$STAGE/CultureEngine-$arch" \
    native/CultureEngineApp.swift
done
lipo -create "$STAGE/CultureEngine-arm64" "$STAGE/CultureEngine-x86_64" -output "$APP/Contents/MacOS/CultureEngine"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>CultureEngine</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.news</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- No CEAppRoot or CENodePath: the code and node are inside this bundle. -->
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
Culture Engine $VERSION, by DGTL

Pull culture news from the sources you choose, score it for your desk, and turn
the best of it into on-brand graphics for you to review.


INSTALL

1. Drag Culture Engine onto the Applications folder in this window.
2. Eject this disk image.
3. Open Culture Engine from your Applications folder.


THE FIRST TIME YOU OPEN IT

Culture Engine doesn't come from the App Store and isn't notarized by Apple,
so macOS asks before it runs it the first time. You only do this once.

macOS 15 (Sequoia) or later:
  1. Open Culture Engine. macOS says it can't verify the app. Click Done.
  2. Open System Settings > Privacy & Security and scroll down to Security.
     Next to the line about Culture Engine, click Open Anyway.
  3. Confirm with your password or Touch ID, then click Open Anyway.

macOS 12 to 14:
  Control-click (or right-click) Culture Engine in Applications, choose Open,
  then click Open.

If macOS still won't open it, run this once in Terminal, then open it again:
  xattr -dr com.apple.quarantine "/Applications/Culture Engine.app"


WHAT IT NEEDS

macOS 12 (Monterey) or later, on Intel or Apple Silicon. Nothing else to
install: everything it runs on is inside the app.


WHAT IS NOT IN THIS COPY

The Claude chat. Pulling, scoring, graphics, review and export all work.


AI WRITING IS OPTIONAL

Without an Anthropic API key the app takes its copy straight from the story. To
have Claude write it, put your own key on one line in a text file called api-key.txt
in the .culture-engine folder in your home folder. Anthropic bills that key.


WHERE THINGS GO

Everything:  ~/.culture-engine   (the database, your graphics and your keys)

The app goes online to read the sources you add, and to reach any service you
give it a key for.
TXT

echo "Making the disk image…"
mkdir -p "$ROOT/dist"
rm -f "$DMG"
hdiutil create -quiet -volname "$NAME" -srcfolder "$VOLUME" -fs HFS+ -format ULMO -ov "$DMG"
hdiutil verify -quiet "$DMG"

echo "Built $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' '))"
echo "Send it as is: the other person opens it and drags Culture Engine to Applications."
