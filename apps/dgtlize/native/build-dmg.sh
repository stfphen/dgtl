#!/bin/bash
# Build a DMG of DGTLize to give to someone else.
#
#   bash native/build-dmg.sh                          Apple Silicon (the default)
#   DGTLIZE_DMG_ARCH=x86_64 bash native/build-dmg.sh  Intel
#
# build-app.sh makes an app that runs this checkout in place with this Mac's Python and
# Homebrew's ffmpeg, so it only works here. This builds a self-contained DGTLize.app for
# one chip instead:
#
#   Contents/Resources/app     dgtlize/, ui/ and assets/ as committed at HEAD (git archive)
#   Contents/Resources/python  a relocatable CPython 3.12 with numpy and OpenCV
#   Contents/Resources/ffmpeg  static ffmpeg and ffprobe
#
# Info.plist points at them with paths relative to Resources and sets DZSelfContained, so
# DGTLizeApp.swift ignores DGTLIZE_HOME and Homebrew and uses only what is inside.
#
# Output: dist/DGTLize-<version>-<apple-silicon|intel>.dmg (gitignored), holding the app,
# an Applications shortcut and "Open me first.txt", plus a .sha256 beside it.
#
# Downloads, pinned by version and SHA-256 below and cached in build/downloads/<arch>/
# (gitignored). A file whose checksum doesn't match is deleted and the build stops.
#   CPython 3.12, install_only    github.com/astral-sh/python-build-standalone
#   numpy, opencv-python-headless the versions requirements.txt pins, from pypi.org
#   ffmpeg and ffprobe 9.1        static builds from ffmpeg.martin-riedl.de (linked
#                                 from ffmpeg.org's download page)
#
# Code for the other chip can't run on this Mac, so the build checks every binary it
# ships: the right architecture, nothing linked from Homebrew or another outside path, a
# valid signature, and the macOS it needs (the highest becomes LSMinimumSystemVersion).
# When the target is this Mac's own chip it also runs the bundled Python and ffmpeg.
#
# Not notarized: that needs a paid Developer ID. Every binary is signed ad hoc, so macOS
# asks on the other Mac. "Open me first.txt" says what to do.
#
# Needs: the Xcode Command Line Tools (swiftc, codesign, lipo, otool) and a Python 3.12
# on this Mac, which precompiles the bundled Python files.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
NAME="DGTLize"
BUNDLE_ID="io.dgtl.dgtlize"
ARCH="${DGTLIZE_DMG_ARCH:-arm64}"

# --- Pins ---------------------------------------------------------------------------

PY_RELEASE="20261215"
PY_VERSION="3.12.16"
NUMPY_VERSION="2.5.5"
OPENCV_VERSION="4.14.0.94"
FF_VERSION="9.1"
PYPI="https://files.pythonhosted.org/packages"
FF_BASE="https://ffmpeg.martin-riedl.de/download/macos"

case "$ARCH" in
  arm64)
    LABEL="apple-silicon"
    CHIP="Apple Silicon (M1 or later)"
    OTHER_CHIP="Intel"
    PY_TRIPLE="aarch64-apple-darwin"
    PY_SHA="8f49cf65aeaf5f9e412ba809c8fd298bdd062e51995dcbe68fc566d70495ead4"
    NUMPY_WHL="numpy-$NUMPY_VERSION-cp312-cp312-macosx_11_0_arm64.whl"
    NUMPY_URL="$PYPI/5c/f4/06db317e93dd6d618786004c1761214b113832bb77294c8513776956702a/$NUMPY_WHL"
    NUMPY_SHA="b96e9ee49ccbdb5676359f852a4497f7a9c5df6c377d8877f5330d6fd3ff42e4"
    OPENCV_WHL="opencv_python_headless-$OPENCV_VERSION-cp37-abi3-macosx_13_0_arm64.whl"
    OPENCV_URL="$PYPI/9a/56/12f9b05628cf4ab6aad54479b9124f7c1f2f92b6a4e47c071beb63d926a2/$OPENCV_WHL"
    OPENCV_SHA="bc7db37dc234f7bb3190a158fd9dd750357246fc7d8adb23698843ef721a993b"
    FF_BUILD="arm64/1795207104_$FF_VERSION"
    FFMPEG_SHA="1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1"
    FFPROBE_SHA="6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd"
    ;;
  x86_64)
    LABEL="intel"
    CHIP="Intel"
    OTHER_CHIP="Apple Silicon"
    PY_TRIPLE="x86_64-apple-darwin"
    PY_SHA="b97d29d167d50b9e266b853edfcf8a2ff7923fb063cdf72c7e8f62e4ea9fc2f6"
    NUMPY_WHL="numpy-$NUMPY_VERSION-cp312-cp312-macosx_14_0_x86_64.whl"
    NUMPY_URL="$PYPI/1e/a1/6563b74cd67e3873f9897afebb3244529b1494d4c0df30f3201329a7e316/$NUMPY_WHL"
    NUMPY_SHA="f5e8603f0892d1b848e12124863b5b29af72383ee9b25ddc6fe4967d4c1ee6ef"
    OPENCV_WHL="opencv_python_headless-$OPENCV_VERSION-cp37-abi3-macosx_14_0_x86_64.whl"
    OPENCV_URL="$PYPI/23/3b/2f9c42466f62aa27e97aaf6c9d914008895ecde28013ba4beed7f541f593/$OPENCV_WHL"
    OPENCV_SHA="1777f43c9fa064f54b916ad70d944b4fde0a644a17e49f04a966bb24a4b5f1e1"
    FF_BUILD="amd64/1795212433_$FF_VERSION"
    FFMPEG_SHA="35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e"
    FFPROBE_SHA="41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad"
    ;;
  *)
    echo "DGTLIZE_DMG_ARCH is \"$ARCH\": use arm64 (Apple Silicon) or x86_64 (Intel)."
    exit 1
    ;;
esac
PY_TGZ="cpython-$PY_VERSION+$PY_RELEASE-$PY_TRIPLE-install_only.tar.gz"
PY_URL="https://github.com/astral-sh/python-build-standalone/releases/download/$PY_RELEASE/$PY_TGZ"

# The wheels must be the versions the app is tested with.
for pin in "numpy==$NUMPY_VERSION" "opencv-python-headless==$OPENCV_VERSION"; do
  grep -qx "$pin" requirements.txt || {
    echo "requirements.txt no longer pins $pin. Update the pins and checksums at the top of native/build-dmg.sh."
    exit 1
  }
done

for tool in swiftc lipo otool codesign hdiutil ditto curl shasum git file; do
  command -v "$tool" >/dev/null || {
    echo "$tool not found. Install the Xcode Command Line Tools:  xcode-select --install"
    exit 1
  }
done

# This Mac's Python 3.12 writes the .pyc files: the format is the same on both chips.
HOST_PY=""
for c in python3.12 /opt/homebrew/bin/python3.12 /usr/local/bin/python3.12 "$ROOT/.venv/bin/python"; do
  p="$(command -v "$c" || true)"
  [ -n "$p" ] || continue
  if "$p" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 12))' 2>/dev/null; then HOST_PY="$p"; break; fi
done
[ -n "$HOST_PY" ] || { echo "Python 3.12 not found on this Mac. Install it with:  brew install python@3.12"; exit 1; }

VERSION="$(sed -n 's/^__version__ = "\(.*\)"$/\1/p' dgtlize/__init__.py)"
[ -n "$VERSION" ] || { echo "Couldn't read __version__ from dgtlize/__init__.py."; exit 1; }
COMMIT="$(git rev-parse --short HEAD)"
if [ -n "$(git status --porcelain -- dgtlize ui assets)" ]; then
  echo "Note: uncommitted changes in dgtlize/, ui/ or assets/ are left out. The DMG ships HEAD ($COMMIT)."
fi

# --- Downloads ----------------------------------------------------------------------

CACHE="$ROOT/build/downloads/$ARCH"
mkdir -p "$CACHE"

sha_of() { shasum -a 256 "$1" | awk '{print $1}'; }

# fetch <url> <sha256> <name in the cache>
fetch() {
  local url="$1" sha="$2" out="$CACHE/$3" got
  if [ ! -f "$out" ] || [ "$(sha_of "$out")" != "$sha" ]; then
    echo "Downloading $3…"
    rm -f "$out" "$out.part"
    curl -fL --proto '=https' --tlsv1.2 --retry 2 --silent --show-error -o "$out.part" "$url"
    mv "$out.part" "$out"
  fi
  got="$(sha_of "$out")"
  if [ "$got" != "$sha" ]; then
    rm -f "$out"
    echo "$3 has checksum $got, not the pinned $sha. Deleted it; nothing was built."
    exit 1
  fi
}

fetch "$PY_URL" "$PY_SHA" "$PY_TGZ"
fetch "$NUMPY_URL" "$NUMPY_SHA" "$NUMPY_WHL"
fetch "$OPENCV_URL" "$OPENCV_SHA" "$OPENCV_WHL"
fetch "$FF_BASE/$FF_BUILD/ffmpeg.zip" "$FFMPEG_SHA" "ffmpeg-$FF_VERSION.zip"
fetch "$FF_BASE/$FF_BUILD/ffprobe.zip" "$FFPROBE_SHA" "ffprobe-$FF_VERSION.zip"
echo "Downloads match their pinned checksums."

# --- Assemble -----------------------------------------------------------------------

STAGE="$ROOT/build/dmg-$ARCH"
VOLUME="$STAGE/volume"
APP="$VOLUME/$NAME.app"
RES="$APP/Contents/Resources"
rm -rf "$STAGE"
mkdir -p "$APP/Contents/MacOS" "$RES/app" "$RES/ffmpeg"

echo "Copying DGTLize $VERSION ($COMMIT)…"
git archive --format=tar HEAD dgtlize ui assets | tar -x -C "$RES/app"
[ -f "$RES/app/dgtlize/__main__.py" ] || { echo "dgtlize/__main__.py is missing from HEAD."; exit 1; }

echo "Unpacking Python $PY_VERSION…"
tar -xzf "$CACHE/$PY_TGZ" -C "$RES"
PYDIR="$RES/python"
PYLIB="$PYDIR/lib/python3.12"
PYBIN="$PYDIR/bin/python3.12"
SITE="$PYLIB/site-packages"
[ -x "$PYBIN" ] && [ -d "$SITE" ] || { echo "$PY_TGZ doesn't have the layout this script expects."; exit 1; }
# What DGTLize never uses: tests, the GUI toolkit, pip, headers and the static library.
rm -rf "$PYLIB/test" "$PYLIB/idlelib" "$PYLIB/tkinter" "$PYLIB/turtledemo" "$PYLIB/ensurepip" \
       "$PYLIB/turtle.py" "$PYLIB"/config-3.12-* "$PYLIB"/lib-dynload/_tkinter.* \
       "$SITE"/pip "$SITE"/pip-* "$PYDIR/include" "$PYDIR/share" "$PYDIR/lib/pkgconfig" \
       "$PYDIR"/lib/tcl* "$PYDIR"/lib/tk* "$PYDIR"/lib/itcl* "$PYDIR"/lib/thread* \
       "$PYDIR"/lib/libtcl* "$PYDIR"/lib/libtk*
find "$PYDIR/bin" -mindepth 1 ! -name 'python3*' -delete
find "$PYDIR/bin" -name 'python3*-config' -delete

echo "Adding numpy $NUMPY_VERSION and OpenCV $OPENCV_VERSION…"
# A wheel is a zip laid out for site-packages. These two have no .data folder to place.
ditto -x -k "$CACHE/$NUMPY_WHL" "$SITE"
ditto -x -k "$CACHE/$OPENCV_WHL" "$SITE"
if ls -d "$SITE"/*.data >/dev/null 2>&1; then echo "A wheel has a .data folder; install it with pip instead."; exit 1; fi
[ -f "$SITE/cv2/data/haarcascade_frontalface_default.xml" ] \
  || { echo "OpenCV is missing its face cascades. Keep opencv-python-headless below 5."; exit 1; }

echo "Adding ffmpeg and ffprobe $FF_VERSION…"
ditto -x -k "$CACHE/ffmpeg-$FF_VERSION.zip" "$RES/ffmpeg"
ditto -x -k "$CACHE/ffprobe-$FF_VERSION.zip" "$RES/ffmpeg"
[ -f "$RES/ffmpeg/ffmpeg" ] && [ -f "$RES/ffmpeg/ffprobe" ] || { echo "The ffmpeg zips don't hold ffmpeg and ffprobe."; exit 1; }
chmod 755 "$RES/ffmpeg/ffmpeg" "$RES/ffmpeg/ffprobe"

# The app runs Python with PYTHONDONTWRITEBYTECODE, so nothing is written into the signed
# bundle. Compile everything here instead; unchecked-hash .pyc files ignore timestamps.
echo "Precompiling…"
find "$PYDIR" "$RES/app" -name __pycache__ -type d -prune -exec rm -rf {} +
"$HOST_PY" -I -m compileall -q -f -j 0 --invalidation-mode unchecked-hash "$PYLIB" "$RES/app/dgtlize" >/dev/null

echo "Compiling the window…"
swiftc -O \
  -target "$ARCH-apple-macos12.0" \
  -framework Cocoa -framework WebKit -framework UniformTypeIdentifiers \
  -o "$APP/Contents/MacOS/$NAME" \
  native/DGTLizeApp.swift

bash native/make-icon.sh "$RES/AppIcon.icns"

# --- Check every binary -------------------------------------------------------------

echo "Checking the binaries…"
MACHOS=()
while IFS= read -r -d '' f; do
  case "$(file -b "$f")" in Mach-O*) MACHOS+=("$f") ;; esac
done < <(find "$APP/Contents" -type f -print0)

problems=""
min_macos="12.0"
for f in "${MACHOS[@]}"; do
  rel="${f#"$APP/"}"
  archs="$(lipo -archs "$f" 2>/dev/null || true)"
  [ "$archs" = "$ARCH" ] || problems+="  $rel is ${archs:-not readable}, not $ARCH only"$'\n'
  # Linked libraries, without the file's own install name.
  self_id="$(otool -D "$f" 2>/dev/null | sed -n 2p)"
  while IFS= read -r lib; do
    [ -n "$lib" ] && [ "$lib" != "$self_id" ] || continue
    case "$lib" in
      /usr/lib/* | /System/Library/* | @rpath/* | @loader_path/* | @executable_path/*) ;;
      *) problems+="  $rel links $lib, which the other Mac won't have"$'\n' ;;
    esac
  done < <(otool -L "$f" | tail -n +2 | awk '{print $1}')
  # The macOS it was built for.
  v="$(otool -l "$f" | awk '/LC_BUILD_VERSION/{b=1} b && $1=="minos"{print $2; exit} /LC_VERSION_MIN_MACOSX/{m=1} m && $1=="version"{print $2; exit}')"
  if [ -n "$v" ] && [ "$(printf '%s\n%s\n' "$min_macos" "$v" | sort -V | tail -1)" = "$v" ]; then min_macos="$v"; fi
done
if [ -n "$problems" ]; then
  printf 'Not building: these binaries would fail on the other Mac:\n%s' "$problems"
  exit 1
fi
MIN_MACOS="$min_macos"
echo "${#MACHOS[@]} binaries, all $ARCH, nothing linked from outside macOS or the app. Needs macOS $MIN_MACOS."

# What DGTLize asks of ffmpeg (dgtlize/media.py, sound.py, transition.py, pipeline.py, footage/grab.py).
FF="$RES/ffmpeg/ffmpeg"
ENCODERS="libx264 aac mjpeg pcm_s24le"
FILTERS="adelay aeval afade afir aformat alimiter amix anullsrc aresample asetpts asetrate asplit atrim blend crop curves fps highpass highshelf lowpass lowshelf overlay pan scale setsar thumbnail tile volume yadif"
HOST_ARCH="$(uname -m)"
if [ "$ARCH" = "$HOST_ARCH" ]; then
  have_enc="$("$FF" -hide_banner -encoders 2>/dev/null | awk '{print $2}')"
  have_flt="$("$FF" -hide_banner -filters 2>/dev/null | awk '{print $2}')"
else
  # Can't run it here: look for the names in the binary instead.
  have_enc="$(strings -a -n 3 "$FF")"
  have_flt="$have_enc"
fi
# Found footage is read straight from the libraries, so this ffmpeg has to speak https.
if [ "$ARCH" = "$HOST_ARCH" ]; then
  "$FF" -hide_banner -protocols 2>/dev/null | awk '{print $1}' | grep -qx https || problems+="  ffmpeg can't read https"$'\n'
fi
for e in $ENCODERS; do grep -qx "$e" <<<"$have_enc" || problems+="  ffmpeg has no $e encoder"$'\n'; done
for x in $FILTERS; do grep -qx "$x" <<<"$have_flt" || problems+="  ffmpeg has no $x filter"$'\n'; done
if [ -n "$problems" ]; then printf 'Not building:\n%s' "$problems"; exit 1; fi
echo "ffmpeg has every encoder and filter DGTLize uses."

if [ "$ARCH" = "$HOST_ARCH" ]; then
  PYTHONDONTWRITEBYTECODE=1 "$PYBIN" -I -c '
import cv2, numpy
c = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
assert not c.empty(), "face cascade did not load"
print("Bundled Python runs: numpy", numpy.__version__, "and OpenCV", cv2.__version__)'
else
  echo "Bundled Python not run: it's $ARCH and this Mac is $HOST_ARCH."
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
  <key>CFBundleExecutable</key><string>$NAME</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSMinimumSystemVersion</key><string>$MIN_MACOS</string>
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
  <!-- Everything runs from inside this bundle: paths are relative to Contents/Resources. -->
  <key>DZSelfContained</key><true/>
  <key>DZAppRoot</key><string>app</string>
  <key>DZPythonPath</key><string>python/bin/python3.12</string>
  <key>DZFFmpegPath</key><string>ffmpeg/ffmpeg</string>
  <key>DZSourceCommit</key><string>$COMMIT</string>
</dict>
</plist>
PLIST
plutil -lint -s "$APP/Contents/Info.plist"

echo "Signing…"
xattr -cr "$APP"
# Ad hoc, inside out: each binary, then the bundle, which seals the rest of Resources.
# No hardened runtime: its library validation would refuse ad hoc libraries.
for f in "${MACHOS[@]}"; do
  [ "$f" = "$APP/Contents/MacOS/$NAME" ] && continue
  codesign --force --sign - "$f" 2>/dev/null || { echo "Couldn't sign ${f#"$APP/"}"; exit 1; }
done
codesign --force --sign - --identifier "$BUNDLE_ID" "$APP"
codesign --verify --strict "$APP"
for f in "${MACHOS[@]}"; do
  codesign --verify "$f" 2>/dev/null || { echo "Signature check failed: ${f#"$APP/"}"; exit 1; }
done
echo "Signed and verified: the bundle and its ${#MACHOS[@]} binaries."

# --- The disk image -----------------------------------------------------------------

ln -s /Applications "$VOLUME/Applications"
cat > "$VOLUME/Open me first.txt" <<TXT
DGTLize $VERSION, by DGTL, for $CHIP Macs

Add up to 50 clips and a song, pick a pace, and DGTLize cuts them to the beat
into a few Reels and TikToks to choose from. Edit opens any of them on a
timeline, to trim, move, split or replace shots. The Transition tab makes one
designed move between two clips. The Motion tab turns a script, or a recording
and its words, into a motion graphic in DGTL's look.


INSTALL

1. Drag DGTLize onto the Applications folder in this window.
2. Eject this disk image.
3. Open Terminal (in Applications > Utilities), paste this line and press Return:

     xattr -dr com.apple.quarantine /Applications/DGTLize.app

   DGTLize isn't from the App Store and isn't notarized by Apple. It carries
   its own Python and ffmpeg, and without this line macOS can stop each of
   them on its own, after the app itself has opened.
4. Open DGTLize from your Applications folder.


IF YOU'D RATHER NOT USE TERMINAL

macOS 15 (Sequoia) or later:
  1. Open DGTLize. macOS says it can't verify the app. Click Done.
  2. Open System Settings > Privacy & Security and scroll down to Security.
     Next to the line about DGTLize, click Open Anyway.
  3. Confirm with your password or Touch ID, then click Open Anyway.

macOS 13 or 14:
  Control-click (or right-click) DGTLize in Applications, choose Open,
  then click Open.

If macOS then says python3.12, ffmpeg, ffprobe or a file ending in .so or
.dylib "can't be opened", quit DGTLize and use step 3 above. That is the fix.


WHAT IT NEEDS

A Mac with $CHIP and macOS $MIN_MACOS or later. This copy does not run on
$OTHER_CHIP Macs. Montages, edits and transitions need nothing else: Python,
numpy, OpenCV and ffmpeg are inside the app.

Exporting from the Motion tab also needs Google Chrome, which draws the
frames. Without it you can still build and play a motion graphic.

The first time you add clips from Desktop, Documents, Downloads or an
external drive, macOS asks whether DGTLize may read that folder. Allow it.


WHERE THINGS GO

Working files:  ~/.dgtlize (your edits and motion projects live here too,
                so don't delete it)
Exports:        ~/Movies/DGTLize (MP4s, plus .otio and FCP7 XML timelines)

It works offline. Nothing you load or make leaves your Mac.

A recording in the Motion tab needs its words pasted in. This copy spaces them
evenly, so drag a scene's edge to fit the voice.

"Send this song to Sample Forge" needs DGTL's Sample Forge app. Without it
the button says Sample Forge isn't installed. The ClipVault library likewise
needs ClipVault; DGTLize works without either.


IF SOMETHING GOES WRONG

Choose DGTLize > Show Server Log, and send that file (server.log, in
~/.dgtlize) back to DGTL with a line on what you were doing.


INSIDE

DGTLize $VERSION ($COMMIT). Python $PY_VERSION (PSF License), numpy $NUMPY_VERSION
(BSD), OpenCV $OPENCV_VERSION (Apache 2.0), and FFmpeg $FF_VERSION built by Martin
Riedl with libx264 (GPL; source at ffmpeg.org and ffmpeg.martin-riedl.de).
TXT

echo "Making the disk image…"
mkdir -p "$ROOT/dist"
DMG="$ROOT/dist/$NAME-$VERSION-$LABEL.dmg"
rm -f "$DMG" "$DMG.sha256"
hdiutil create -quiet -volname "$NAME" -srcfolder "$VOLUME" -fs HFS+ -format ULMO -ov "$DMG"
hdiutil verify -quiet "$DMG"
(cd "$ROOT/dist" && shasum -a 256 "$(basename "$DMG")" > "$(basename "$DMG").sha256")
# The staged app carries the real bundle ID. Keep LaunchServices from offering it in place of
# the DGTLize installed on this Mac (open -b io.dgtl.dgtlize).
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
[ -x "$LSREGISTER" ] && "$LSREGISTER" -u "$APP" >/dev/null 2>&1 || true

echo "Built $DMG ($(du -h "$DMG" | cut -f1 | tr -d ' ')), for $CHIP on macOS $MIN_MACOS or later."
echo "SHA-256: $(cut -d' ' -f1 < "$DMG.sha256")"
echo "Send it with \"Open me first.txt\" in mind: the other person drags DGTLize to Applications."
