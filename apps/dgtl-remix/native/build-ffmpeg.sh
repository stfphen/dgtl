#!/bin/bash
# Build the ffmpeg that goes inside the self-contained app, for one chip.
#
#   bash native/build-ffmpeg.sh <arm64|x86_64>     (native/build-dmg.sh runs it)
#
# DGTL Remix needs rubberband (time-stretch), soxr (resampling) and libmp3lame. No
# standalone macOS ffmpeg we could pin has rubberband, so this builds one from source,
# linked only to macOS's own libraries. It has no network support: nothing here needs it.
#
# Output: build/ffmpeg/<arch>/ffmpeg (gitignored), kept until this script changes.
# Sources are pinned by SHA-256 and kept in build/sources/. build-dmg.sh ships them, with
# this script, on the disk image: the build is GPL, so its source goes where it goes.
#
# Needs the Xcode Command Line Tools, cmake and pkg-config (brew install cmake pkg-config).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
ARCH="${1:-$(uname -m)}"
case "$ARCH" in
  arm64) MIN="11.0" ;;
  x86_64) MIN="12.0" ;;
  *) echo "Use arm64 or x86_64, not \"$ARCH\"."; exit 1 ;;
esac
for tool in clang cmake pkg-config curl shasum make; do
  command -v "$tool" >/dev/null || { echo "$tool not found. Install the Xcode Command Line Tools, and:  brew install cmake pkg-config"; exit 1; }
done

OUT="$ROOT/build/ffmpeg/$ARCH"
SELF="$(shasum -a 256 native/build-ffmpeg.sh | cut -d' ' -f1)"
if [ -x "$OUT/ffmpeg" ] && [ "$(cat "$OUT/built-by" 2>/dev/null || true)" = "$SELF" ]; then
  echo "ffmpeg for $ARCH is already built."
  exit 0
fi

SRC="$ROOT/build/sources"
mkdir -p "$SRC" "$OUT"
# fetch <sha256> <name> <url>
fetch() {
  if [ ! -f "$SRC/$2" ]; then
    echo "Downloading $2…"
    curl -fL --proto '=https' --retry 2 --silent --show-error -o "$SRC/$2.part" "$3"
    mv "$SRC/$2.part" "$SRC/$2"
  fi
  [ "$(shasum -a 256 "$SRC/$2" | cut -d' ' -f1)" = "$1" ] || { rm -f "$SRC/$2"; echo "$2 doesn't match its pinned checksum. Deleted it; nothing was built."; exit 1; }
}
fetch b2751fccb6cc4c77708113cd78b561059b6fa904b24162fa0be2d60273d27b8e ffmpeg-8.0.tar.xz https://ffmpeg.org/releases/ffmpeg-8.0.tar.xz
fetch af050313ee63bc18b35b2e064e5dce05b276aaf6d1aa2b8a82ced1fe2f8028e9 rubberband-4.0.0.tar.bz2 https://breakfastquay.com/files/releases/rubberband-4.0.0.tar.bz2
fetch b111c15fdc8c029989330ff559184198c161100a59312f5dc19ddeb9b5a15889 soxr-0.1.3-Source.tar.xz https://downloads.sourceforge.net/project/soxr/soxr-0.1.3-Source.tar.xz
fetch ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e lame-3.100.tar.gz https://downloads.sourceforge.net/project/lame/lame/3.100/lame-3.100.tar.gz

WORK="$(mktemp -d "${TMPDIR:-/tmp}/dgtl-remix-ffmpeg.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
PREFIX="$WORK/prefix"
mkdir -p "$PREFIX/lib/pkgconfig" "$PREFIX/include"
for f in "$SRC"/ffmpeg-8.0.tar.xz "$SRC"/rubberband-4.0.0.tar.bz2 "$SRC"/soxr-0.1.3-Source.tar.xz "$SRC"/lame-3.100.tar.gz; do tar -xf "$f" -C "$WORK"; done
# -isysroot keeps clang on Apple's SDK; MIN goes on every object, or it needs this Mac's macOS.
SDK="$(xcrun --show-sdk-path)"
FLAGS="-arch $ARCH -mmacosx-version-min=$MIN -isysroot $SDK -O2"
JOBS="${DGTL_REMIX_JOBS:-8}"
LOG="$OUT/build.log"; : > "$LOG"
trap 'code=$?; [ $code = 0 ] || { echo "ffmpeg did not build. The end of $LOG:"; tail -25 "$LOG"; }; rm -rf "$WORK"' EXIT

echo "Building rubberband, soxr and lame for $ARCH…"
( # Its single-file build uses Apple's vDSP and its own resampler: nothing else to fetch.
  cd "$WORK/rubberband-4.0.0"
  clang++ $FLAGS -std=c++14 -DNDEBUG -c single/RubberBandSingle.cpp -o single.o
  libtool -static -o "$PREFIX/lib/librubberband.a" single.o
  cp -R rubberband "$PREFIX/include/"
  cat > "$PREFIX/lib/pkgconfig/rubberband.pc" <<PC
Name: rubberband
Description: Rubber Band Library
Version: 4.0.0
Libs: -L$PREFIX/lib -lrubberband -lc++ -framework Accelerate
Cflags: -I$PREFIX/include
PC
) >>"$LOG" 2>&1
( # SIMD off: this old release's CPU detection reads the build Mac, not the target.
  cmake -S "$WORK/soxr-0.1.3-Source" -B "$WORK/soxr-build" -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
    -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_OSX_ARCHITECTURES="$ARCH" \
    -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN" -DCMAKE_OSX_SYSROOT="$SDK" -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTS=OFF -DBUILD_EXAMPLES=OFF \
    -DWITH_OPENMP=OFF -DWITH_LSR_BINDINGS=OFF -DWITH_CR32S=OFF -DWITH_CR64S=OFF -DWITH_PFFFT=OFF -DWITH_AVFFT=OFF
  cmake --build "$WORK/soxr-build" -j "$JOBS" --target install
) >>"$LOG" 2>&1
(
  cd "$WORK/lame-3.100"
  # An export the library no longer defines, which stops newer linkers.
  sed -i '' '/lame_init_old/d' include/libmp3lame.sym
  ./configure --host="$([ "$ARCH" = arm64 ] && echo aarch64 || echo x86_64)-apple-darwin" --prefix="$PREFIX" \
    --disable-shared --enable-static --disable-frontend --disable-decoder --disable-dependency-tracking CC=clang CFLAGS="$FLAGS" LDFLAGS="$FLAGS"
  make -j "$JOBS" install
) >>"$LOG" 2>&1

echo "Building ffmpeg 8.0 for $ARCH (a few minutes)…"
(
  cd "$WORK/ffmpeg-8.0"
  # --disable-autodetect and the private pkg-config path keep Homebrew's libraries out.
  # No nasm here, so no x86 assembly: this only decodes and mixes audio, and the time goes to Demucs.
  PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig" ./configure --prefix="$PREFIX" \
    --enable-cross-compile --target-os=darwin --arch="$ARCH" --cc=clang --cxx=clang++ \
    --extra-cflags="$FLAGS -I$PREFIX/include" --extra-cxxflags="$FLAGS" --extra-ldflags="$FLAGS -L$PREFIX/lib" --extra-libs="-lc++" --pkg-config-flags=--static \
    --enable-gpl --disable-autodetect --disable-x86asm --disable-network --disable-doc --disable-debug \
    --disable-ffplay --disable-ffprobe --disable-devices --enable-indev=lavfi \
    --enable-librubberband --enable-libsoxr --enable-libmp3lame
  make -j "$JOBS" ffmpeg
) >>"$LOG" 2>&1
strip "$WORK/ffmpeg-8.0/ffmpeg"
cp "$WORK/ffmpeg-8.0/ffmpeg" "$OUT/ffmpeg"
codesign --force --sign - "$OUT/ffmpeg" 2>/dev/null
echo "$SELF" > "$OUT/built-by"
echo "Built $OUT/ffmpeg ($(du -h "$OUT/ffmpeg" | cut -f1 | tr -d ' '))."
