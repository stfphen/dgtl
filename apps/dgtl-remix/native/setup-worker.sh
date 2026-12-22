#!/bin/bash
# Set up DGTL Remix's Python worker: a venv in .venv with Demucs (stem
# separation) and yt-dlp (links). About 1 GB, once. Re-run after a pull that
# changes requirements.txt; it does nothing when the venv is already current.
#
#   npm run setup        (or: bash native/setup-worker.sh)
#
# Python 3.12 or 3.11 only, chosen by exact name: torch 2.2.2 (the last torch
# with Intel-Mac wheels) has no wheels for newer Pythons, so a "3.11 or newer"
# rule would pick an unusable python3.13+ on a Mac that has one.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
VENV="$ROOT/.venv"
MARKER="$VENV/.installed"

PY=""
for name in python3.12 python3.11; do
  for dir in /opt/homebrew/bin /usr/local/bin; do
    if [ -x "$dir/$name" ]; then PY="$dir/$name"; break 2; fi
  done
  if command -v "$name" >/dev/null 2>&1; then PY="$(command -v "$name")"; break; fi
done
if [ -z "$PY" ]; then
  echo "Python 3.12 or 3.11 not found. Install one:  brew install python@3.12"
  exit 1
fi

WANT="$(shasum -a 256 requirements.txt | cut -d' ' -f1) $("$PY" -c 'import sys; print("%d.%d" % sys.version_info[:2])')"
if [ -x "$VENV/bin/python" ] && [ -f "$MARKER" ] && [ "$(cat "$MARKER")" = "$WANT" ]; then
  echo "The worker is set up ($VENV)."
  exit 0
fi

# Demucs, torch and the model need room: refuse early on a nearly full disk.
FREE_KB="$(df -k "$ROOT" | awk 'NR==2 {print $4}')"
if [ "${FREE_KB:-0}" -lt $((3 * 1024 * 1024)) ]; then
  echo "Less than 3 GB free on this disk. Free some space first: the worker needs about 1 GB, and stems need room too."
  exit 1
fi

echo "Setting up the worker with $PY (Demucs, torch, yt-dlp: about 1 GB)…"
rm -rf "$VENV"
"$PY" -m venv "$VENV"
"$VENV/bin/python" -m pip install --quiet --upgrade pip
"$VENV/bin/python" -m pip install --quiet -r requirements.txt
PYTHONPATH="$ROOT/worker" "$VENV/bin/python" -m remix_worker versions
printf '%s' "$WANT" > "$MARKER"
echo "The worker is ready. Demucs downloads its model (80 MB) the first time it separates a track."
