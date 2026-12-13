#!/bin/bash
# DGTLize in the browser, without the native window. Double-click, or run ./start.command.
# Creates the Python environment on first run, starts the server and opens the panel.
# Ctrl-C (or closing this Terminal window) stops it.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -x .venv/bin/python ]; then
  PY="$(command -v python3.12 || command -v python3.13 || command -v python3.11 || command -v python3 || true)"
  [ -n "$PY" ] && "$PY" -c 'import sys; sys.exit(sys.version_info < (3, 11))' \
    || { echo "Python 3.11 or newer not found. Install it with:  brew install python@3.12"; exit 1; }
  "$PY" -m venv .venv
fi
.venv/bin/python -c 'import numpy, cv2' 2>/dev/null || .venv/bin/python -m pip install --quiet -r requirements.txt

PORT="${DGTLIZE_PORT:-8793}"
( for _ in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -q dgtlize; then open "http://127.0.0.1:$PORT/"; exit 0; fi
    sleep 0.25
  done ) &
exec .venv/bin/python -m dgtlize serve
