#!/bin/bash
# Sample Forge in your browser, without the Mac app. Double-click, or run
# ./start.command. Ctrl-C (or closing the Terminal window) stops it.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${SAMPLE_FORGE_PORT:-8795}"
export SAMPLE_FORGE_PORT="$PORT"

[ -d node_modules ] || npm ci --no-audit --no-fund

# Open the page once the server answers (the first start builds the UI).
(
  for _ in $(seq 1 120); do
    if curl -fs "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
      open "http://127.0.0.1:$PORT/"
      exit 0
    fi
    sleep 0.5
  done
) &

exec npm start
