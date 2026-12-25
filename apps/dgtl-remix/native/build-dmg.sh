#!/bin/bash
# Build a DMG of DGTL Remix to give to someone else.
#
#   npm run build:dmg                                   Apple Silicon (the default)
#   DGTL_REMIX_DMG_ARCH=x86_64 npm run build:dmg        Intel
#
# build-app.sh makes an app that runs this folder's code with this Mac's node, venv and
# ffmpeg, so it only works here. This builds a self-contained DGTL Remix.app for one chip:
#
#   Contents/MacOS/node         this Mac's node, cut down to the one chip
#   Contents/Resources/app      server/, lib/, worker/, the built UI and the fonts
#   Contents/Resources/python   a relocatable CPython 3.12 with Demucs, torch and the rest
#                               of native/worker-lock.txt
#   Contents/Resources/ffmpeg   the ffmpeg native/build-ffmpeg.sh builds, with rubberband
#
# DGTLRemixApp.swift sees server/server.mjs inside the bundle and then uses only what is
# inside it (DGTL_REMIX_PORTABLE=1), never this person's Homebrew or Python.
#
# YouTube links are left out: yt-dlp isn't copied, the server refuses a link and the page
# hides the field. They are for the owner's own use on the owner's Mac (CLAUDE.md), and
# updating yt-dlp would write into the signed bundle.
#
# The Demucs model isn't inside either. The app downloads it once, on the first split.
#
# Every download is pinned by SHA-256. The build checks each binary it ships: the right
# chip, nothing linked from Homebrew, a valid signature, and the macOS it needs. When the
# target is this Mac's own chip it also runs the bundled Python and ffmpeg.
#
# Not notarized: that needs a paid Developer ID. "Open me first.txt" says what to do.
#
# Output: dist/DGTL-Remix-<version>-<apple-silicon|intel>.dmg (gitignored). Needs about
# 4 GB free, the Xcode Command Line Tools, cmake, pkg-config, a universal node (the
# nodejs.org installer's; or set DGTL_REMIX_NODE) and Python 3.12 with pip.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
NAME="DGTL Remix"
BUNDLE_ID="io.dgtl.remix"
ARCH="${DGTL_REMIX_DMG_ARCH:-arm64}"
PY_RELEASE="20261215"
PY_VERSION="3.12.16"
case "$ARCH" in
  arm64)
    LABEL="apple-silicon"; CHIP="Apple Silicon (M1 or later)"; OTHER_CHIP="Intel"; PY_TRIPLE="aarch64-apple-darwin"
    PY_SHA="8f49cf65aeaf5f9e412ba809c8fd298bdd062e51995dcbe68fc566d70495ead4" ;;
  x86_64)
    LABEL="intel"; CHIP="an Intel chip"; OTHER_CHIP="Apple Silicon"; PY_TRIPLE="x86_64-apple-darwin"
    PY_SHA="b97d29d167d50b9e266b853edfcf8a2ff7923fb063cdf72c7e8f62e4ea9fc2f6" ;;
  *) echo "DGTL_REMIX_DMG_ARCH is \"$ARCH\": use arm64 (Apple Silicon) or x86_64 (Intel)."; exit 1 ;;
esac

for tool in swiftc lipo otool codesign hdiutil ditto curl shasum file; do
  command -v "$tool" >/dev/null || { echo "$tool not found. Install the Xcode Command Line Tools:  xcode-select --install"; exit 1; }
done

NODE=""
for c in "${DGTL_REMIX_NODE:-}" /usr/local/bin/node "$(command -v node || true)"; do
  [ -n "$c" ] && [ -x "$c" ] || continue
  if lipo "$c" -verify_arch "$ARCH" 2>/dev/null; then NODE="$c"; break; fi
done
[ -n "$NODE" ] || { echo "No node for $ARCH. Install the macOS package from nodejs.org, which runs on both chips, or set DGTL_REMIX_NODE."; exit 1; }
HOST_NODE="$(command -v node)"

# This Mac's Python 3.12 fetches the wheels and writes the .pyc files, which are the same on both chips.
HOST_PY=""
for c in python3.12 /opt/homebrew/bin/python3.12 /usr/local/bin/python3.12 "$ROOT/.venv/bin/python"; do
  p="$(command -v "$c" || true)"
  [ -n "$p" ] || continue
  if "$p" -c 'import sys, pip; sys.exit(sys.version_info[:2] != (3, 12))' 2>/dev/null; then HOST_PY="$p"; break; fi
done
[ -n "$HOST_PY" ] || { echo "Python 3.12 with pip not found on this Mac. Install it with:  brew install python@3.12"; exit 1; }

# The lock must be the versions the app is tested with.
for name in torch torchaudio numpy demucs soundfile; do
  pin="$(grep -x "$name==[^ ]*" requirements.txt)"
  LOCKED="$(grep "^$pin " native/worker-lock.txt || true)"
  [ -n "$LOCKED" ] || { echo "native/worker-lock.txt doesn't lock $pin, which requirements.txt pins."; exit 1; }
done
VERSION="$("$HOST_NODE" -p 'require("./package.json").version')"
COMMIT="$(git rev-parse --short HEAD)"
[ -d node_modules ] || npm ci --no-audit --no-fund

bash native/build-ffmpeg.sh "$ARCH"

CACHE="$ROOT/build/sources"
mkdir -p "$CACHE"
# fetch <sha256> <name> <url>
fetch() {
  local sum="${1:?}" name="${2:?}" url="${3:?}"
  if [ ! -f "$CACHE/$name" ]; then
    echo "Downloading $name…"
    curl -fL --proto '=https' --retry 2 --silent --show-error -o "$CACHE/$name.part" "$url"
    mv "$CACHE/$name.part" "$CACHE/$name"
  fi
  [ "$(shasum -a 256 "$CACHE/$name" | cut -d' ' -f1)" = "$sum" ] || {
    rm -f "${CACHE:?}/${name:?}"
    echo "$name doesn't match its pinned checksum. Deleted it; nothing was built."
    exit 1
  }
}
PY_TGZ="cpython-$PY_VERSION+$PY_RELEASE-$PY_TRIPLE-install_only.tar.gz"
fetch "$PY_SHA" "$PY_TGZ" "https://github.com/astral-sh/python-build-standalone/releases/download/$PY_RELEASE/$PY_TGZ"
DEMUCS="$(sed -n 's/^demucs==\([^ ]*\) .*/\1/p' native/worker-lock.txt)"
fetch "$(sed -n 's/^demucs==.*sha256:\([0-9a-f]*\)$/\1/p' native/worker-lock.txt)" "demucs-$DEMUCS.tar.gz" \
  "$(curl -fsSL "https://pypi.org/pypi/demucs/$DEMUCS/json" | "$HOST_PY" -c 'import json,sys; print(next(u["url"] for u in json.load(sys.stdin)["urls"] if u["packagetype"]=="sdist"))')"

# --- Assemble -----------------------------------------------------------------------

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/dgtl-remix-dmg.XXXXXX")"
trap 'rm -rf "${STAGE:?}"' EXIT
VOLUME="$STAGE/volume"
APP="$VOLUME/$NAME.app"
RES="$APP/Contents/Resources"
CODE="$RES/app"
mkdir -p "$APP/Contents/MacOS" "$CODE/server" "$CODE/ui" "$RES/ffmpeg"

echo "Building the interface…"
"$HOST_NODE" server/build-ui.mjs

echo "Copying DGTL Remix $VERSION ($COMMIT)…"
copy() { ditto --norsrc --noextattr --noacl "$@"; }
copy package.json "$CODE/package.json"
for f in server.mjs build-ui.mjs; do copy "server/$f" "$CODE/server/$f"; done
copy lib "$CODE/lib"
copy worker "$CODE/worker"
copy ui/index.html "$CODE/ui/index.html"
copy ui/dist "$CODE/ui/dist"
copy assets/fonts "$CODE/assets/fonts"
copy "build/ffmpeg/$ARCH/ffmpeg" "$RES/ffmpeg/ffmpeg"
if [ "$(lipo -archs "$NODE")" = "$ARCH" ]; then cp "$NODE" "$APP/Contents/MacOS/node"
else lipo "$NODE" -thin "$ARCH" -output "$APP/Contents/MacOS/node"; fi
chmod 755 "$APP/Contents/MacOS/node" "$RES/ffmpeg/ffmpeg"

echo "Unpacking Python $PY_VERSION…"
tar -xzf "$CACHE/$PY_TGZ" -C "$RES"
PYDIR="$RES/python"
PYLIB="$PYDIR/lib/python3.12"
PYBIN="$PYDIR/bin/python3.12"
SITE="$PYLIB/site-packages"
[ -x "$PYBIN" ] && [ -d "$SITE" ] || { echo "$PY_TGZ doesn't have the layout this script expects."; exit 1; }
# Tests, Tk, pip and headers. Every path is inside the staged app.
(
  cd "${PYDIR:?}"
  rm -rf include share lib/pkgconfig lib/tcl* lib/tk* lib/itcl* lib/thread* lib/libtcl* lib/libtk* \
    lib/python3.12/{test,idlelib,tkinter,turtledemo,ensurepip,turtle.py} lib/python3.12/config-3.12-* \
    lib/python3.12/lib-dynload/_tkinter.* lib/python3.12/site-packages/pip lib/python3.12/site-packages/pip-*
  find bin -mindepth 1 ! -name 'python3*' -delete
  find bin -name 'python3*-config' -delete
)

echo "Adding torch, Demucs and what they need…"
grep -v '^demucs==' native/worker-lock.txt > "$STAGE/wheels.txt"
"$HOST_PY" -m pip install --quiet --disable-pip-version-check --no-cache-dir --no-deps --no-compile --require-hashes \
  --only-binary=:all: --platform "macosx_12_0_$ARCH" --python-version 3.12 --implementation cp \
  --target "$SITE" -r "$STAGE/wheels.txt"
# Demucs is published as source only. It is plain Python, so its package folder is the install.
mkdir "$STAGE/demucs"
tar -xzf "$CACHE/demucs-$DEMUCS.tar.gz" -C "$STAGE/demucs" --strip-components 1
copy "$STAGE/demucs/demucs" "$SITE/demucs"
copy "$STAGE/demucs/LICENSE" "$SITE/demucs/LICENSE"
# Command-line scripts, C++ headers and static libraries: nothing here runs or builds them.
# torch won't import without torch_shm_manager.
( cd "${SITE:?}" && rm -rf bin share torch/include torch/share torch/test \
    && find torch/bin -type f ! -name torch_shm_manager -delete && find . -name '*.a' -delete )

# The worker runs with PYTHONDONTWRITEBYTECODE, so nothing is written into the signed
# bundle. Compile everything here instead; unchecked-hash .pyc files ignore timestamps.
echo "Precompiling…"
find "$PYDIR" "$CODE" -name '*.pyc' -delete
"$HOST_PY" -I -m compileall -q -f -j 8 -s "$APP/Contents" --invalidation-mode unchecked-hash "$PYLIB" "$CODE/worker" >/dev/null || true
[ -d "$SITE/torch/__pycache__" ] && [ -d "$CODE/worker/remix_worker/__pycache__" ] || { echo "Precompiling failed."; exit 1; }
find "$APP" -name .DS_Store -delete

echo "Compiling the window…"
swiftc -O -target "$ARCH-apple-macosx12.0" -framework Cocoa -framework WebKit \
  -o "$APP/Contents/MacOS/DGTLRemix" native/DGTLRemixApp.swift
bash native/make-icon.sh "$RES/AppIcon.icns"

# --- Check every binary -------------------------------------------------------------

echo "Checking the binaries…"
MACHOS=()
while IFS= read -r -d '' f; do
  case "$(file -b "$f")" in Mach-O*) MACHOS+=("$f") ;; esac
done < <(find "$APP/Contents" -type f \( -perm -u+x -o -name '*.so' -o -name '*.dylib' \) -print0)
problems=""
MIN_MACOS="12.0"
for f in "${MACHOS[@]}"; do
  rel="${f#"$APP/"}"
  archs="$(lipo -archs "$f" 2>/dev/null || true)"
  if [ "$archs" != "$ARCH" ]; then
    if lipo "$f" -verify_arch "$ARCH" 2>/dev/null; then lipo "$f" -thin "$ARCH" -output "$f.thin" && chmod 755 "$f.thin" && mv "$f.thin" "$f"
    else problems+="  $rel is ${archs:-not readable}, not $ARCH"$'\n'; fi
  fi
  self_id="$(otool -D "$f" 2>/dev/null | sed -n 2p)"
  while IFS= read -r lib; do
    [ -n "$lib" ] && [ "$lib" != "$self_id" ] || continue
    case "$lib" in
      /usr/lib/* | /System/Library/* | @rpath/* | @loader_path/* | @executable_path/*) ;;
      *) problems+="  $rel links $lib, which the other Mac won't have"$'\n' ;;
    esac
  done < <(otool -L "$f" | tail -n +2 | awk '{print $1}')
  v="$(otool -l "$f" | awk '/LC_BUILD_VERSION/{b=1} b && $1=="minos" && !d{print $2; d=1} /LC_VERSION_MIN_MACOSX/{m=1} m && $1=="version" && !d{print $2; d=1}')"
  if [ -n "$v" ] && [ "$(printf '%s\n%s\n' "$MIN_MACOS" "$v" | sort -V | tail -1)" = "$v" ]; then MIN_MACOS="$v"; fi
done
[ -z "$problems" ] || { printf 'Not building: these binaries would fail on the other Mac:\n%s' "$problems"; exit 1; }
echo "${#MACHOS[@]} binaries, all $ARCH, nothing linked from outside macOS or the app. Needs macOS $MIN_MACOS."

if [ "$ARCH" = "$(uname -m)" ]; then
  FILTERS="$("$RES/ffmpeg/ffmpeg" -hide_banner -filters 2>/dev/null)"
  for x in rubberband aresample loudnorm alimiter ebur128 amix atrim afade; do
    grep -q " $x " <<<"$FILTERS" || { echo "The bundled ffmpeg has no $x filter."; exit 1; }
  done
  PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$CODE/worker" "$PYBIN" -s -c '
import soundfile, torch, demucs.apply
from demucs.audio import save_audio
from demucs.pretrained import get_model
print("Bundled Python runs: torch", torch.__version__, "and soundfile", soundfile.__version__)'
else
  echo "Bundled Python and ffmpeg not run: they are $ARCH and this Mac is $(uname -m)."
fi

# --- Info.plist and signature ---------------------------------------------------------

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>DGTLRemix</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.music</string>
  <key>NSSupportsAutomaticTermination</key><false/>
  <!-- The UI is served from http://127.0.0.1, which ATS blocks without this. -->
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <!-- No RXAppRoot, RXNodePath, RXPythonPath or RXFfmpegPath: everything is inside. -->
  <key>RXSourceCommit</key><string>$COMMIT</string>
</dict>
</plist>
PLIST
plutil -lint -s "$APP/Contents/Info.plist"

echo "Signing…"
xattr -cr "$APP"
# Ad hoc, inside out: each binary, then the bundle, which seals the rest of Resources.
# No hardened runtime: its library validation would refuse ad hoc libraries.
for f in "${MACHOS[@]}"; do
  [ "$f" = "$APP/Contents/MacOS/DGTLRemix" ] && continue
  codesign --force --sign - "$f" 2>/dev/null || { echo "Couldn't sign ${f#"$APP/"}"; exit 1; }
done
codesign --force --sign - --identifier "$BUNDLE_ID" "$APP"
codesign --verify --strict "$APP"
for f in "${MACHOS[@]}"; do codesign --verify "$f" 2>/dev/null || { echo "Signature check failed: ${f#"$APP/"}"; exit 1; }; done
echo "Signed and verified: the bundle and its ${#MACHOS[@]} binaries."

# --- The disk image -----------------------------------------------------------------

ln -s /Applications "$VOLUME/Applications"
# The bundled ffmpeg is GPL, so its source and how it was built travel with it.
FFSRC="$VOLUME/ffmpeg source"
mkdir "$FFSRC"
for f in ffmpeg-8.0.tar.xz rubberband-4.0.0.tar.bz2 soxr-0.1.3-Source.tar.xz lame-3.100.tar.gz; do cp "$CACHE/$f" "$FFSRC/"; done
cp native/build-ffmpeg.sh "$FFSRC/"
cat > "$VOLUME/Open me first.txt" <<TXT
DGTL Remix $VERSION, by DGTL, for Macs with $CHIP

Load a song on each deck. Each one is split into vocals, beat, bass and melody.
Keep the parts you want, and DGTL Remix matches the tempo and key, mixes them
and masters the mashup.


INSTALL

1. Drag DGTL Remix onto the Applications folder in this window.
2. Eject this disk image.
3. Open Terminal (in Applications > Utilities), paste this line and press Return:

     xattr -dr com.apple.quarantine "/Applications/DGTL Remix.app"

   DGTL Remix isn't from the App Store and isn't notarized by Apple. It carries
   its own Python and ffmpeg, and without this line macOS can stop each of them
   on its own, after the app itself has opened.
4. Open DGTL Remix from your Applications folder.


IF YOU'D RATHER NOT USE TERMINAL

macOS 15 (Sequoia) or later:
  1. Open DGTL Remix. macOS says it can't verify the app. Click Done.
  2. Open System Settings > Privacy & Security and scroll down to Security.
     Next to the line about DGTL Remix, click Open Anyway.
  3. Confirm with your password or Touch ID, then click Open Anyway.

macOS 12 to 14:
  Control-click (or right-click) DGTL Remix in Applications, choose Open,
  then click Open.

If macOS then says python3.12, ffmpeg or a file ending in .so or .dylib "can't
be opened", quit DGTL Remix and use step 3 above. That is the fix.


WHAT IT NEEDS

A Mac with $CHIP and macOS $MIN_MACOS or later. This copy is not for
$OTHER_CHIP Macs. Nothing else to install.

An internet connection the first time you load a song: DGTL Remix downloads
Demucs, the model that splits songs, about 80 MB, once. After that it works
offline. Your songs never leave your Mac.

At least 2 GB of free disk space. Splitting a song takes a few minutes and
most of the processor.


WHAT IS NOT IN THIS COPY

YouTube links. Load audio files: WAV, AIFF, MP3, M4A, FLAC, OGG or CAF.
Use music you have the rights to use.


WHERE THINGS GO

Songs, stems and the model:  ~/.dgtl-remix
Your mashups:                ~/Music/DGTL Remix


INSIDE

DGTL Remix $VERSION ($COMMIT). Python $PY_VERSION (PSF License), PyTorch 2.2.2 (BSD),
Demucs $DEMUCS (MIT) and the packages they need, each with its licence in the app.
FFmpeg 8.0 with Rubber Band 4.0.0 (both GPL), soxr 0.1.3 and LAME 3.100 (LGPL):
their source and the script that built them are in "ffmpeg source".
TXT

echo "Making the disk image (this takes a few minutes)…"
mkdir -p "$ROOT/dist"
DMG="$ROOT/dist/DGTL-Remix-$VERSION-$LABEL.dmg"
# Plain first, then compressed: converting uses every core, creating a ULMO image uses one.
hdiutil create -quiet -volname "$NAME" -srcfolder "$VOLUME" -fs HFS+ -format UDRO "$STAGE/plain.dmg"
hdiutil convert -quiet "$STAGE/plain.dmg" -format ULMO -tasks "$(sysctl -n hw.ncpu)" -ov -o "$DMG"
hdiutil verify -quiet "$DMG"
# The staged app carries the real bundle ID: keep LaunchServices from offering it.
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
[ -x "$LSREGISTER" ] && "$LSREGISTER" -u "$APP" >/dev/null 2>&1 || true
echo "Built $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' ')), for $CHIP on macOS $MIN_MACOS or later."
echo "SHA-256: $(shasum -a 256 "$DMG" | cut -d' ' -f1)"
