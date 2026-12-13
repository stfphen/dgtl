#!/bin/bash
# Refresh dgtl's apps/dgtlize mirror from DGTLize's own repository.
#
#   tools/sync-dgtlize.sh [path to a stfphen/dgtlize clone]   (default ~/Code/dgtlize)
#
# Since 2026-12-13 stfphen/dgtlize is authoritative and this folder is a mirror. The sync goes one
# way, from upstream into dgtl: change the code there, then run this on a dgtl branch and open a PR.
# The clone's HEAD must already be on upstream main. It copies that commit's tree, so .venv, the
# built DGTLize.app and .dev-data never come across. Files deleted upstream are deleted here too.
# Untracked files in the mirror (your .venv, a built app) are left alone.
#
# Same mechanism as tools/sync-culture-engine.sh.
set -euo pipefail

SRC="${1:-$HOME/Code/dgtlize}"
ROOT="$(git rev-parse --show-toplevel)"
PREFIX="apps/dgtlize"

[ -f "$SRC/dgtlize/__init__.py" ] && [ -f "$SRC/native/DGTLizeApp.swift" ] \
  || { echo "$SRC is not a DGTLize clone (no dgtlize/__init__.py and native/DGTLizeApp.swift)."; exit 1; }
[ -z "$(git -C "$SRC" status --porcelain)" ] \
  || { echo "$SRC has uncommitted changes. Commit them there first: the mirror only takes committed work."; exit 1; }
git -C "$SRC" fetch -q origin main
git -C "$SRC" merge-base --is-ancestor HEAD origin/main \
  || { echo "$SRC is at a commit that is not on stfphen/dgtlize main. Push and merge it upstream first: the mirror only takes upstream work."; exit 1; }
[ -z "$(git -C "$ROOT" status --porcelain -- "$PREFIX")" ] \
  || { echo "$PREFIX has local changes. The mirror is not edited by hand: move them upstream, then sync."; exit 1; }

SHA="$(git -C "$SRC" rev-parse HEAD)"
UPSTREAM="$(git -C "$SRC" remote get-url origin 2>/dev/null || echo "$SRC")"

git -C "$ROOT" rm -rq --ignore-unmatch -- "$PREFIX"
git -C "$SRC" archive --prefix="$PREFIX/" "$SHA" | tar -x -C "$ROOT"
git -C "$ROOT" add -A -- "$PREFIX"

if git -C "$ROOT" diff --cached --quiet -- "$PREFIX"; then
  echo "$PREFIX already matches ${SHA:0:7}. Nothing to sync."
  exit 0
fi
git -C "$ROOT" diff --cached --stat -- "$PREFIX" | tail -1
echo
echo "Staged $PREFIX from $UPSTREAM at ${SHA:0:7}. Check it, run its tests (they need ffmpeg), then commit."
echo "In the mirror, the token-drift test runs against this checkout's platform/app/dgtl-tokens.css:"
echo "  [ -x $PREFIX/.venv/bin/python ] || (cd $PREFIX && python3.12 -m venv .venv && .venv/bin/pip install -q -r requirements.txt)"
echo "  (cd $PREFIX && .venv/bin/python -m unittest discover -s tests -t tests)"
echo "  git commit -m \"sync(dgtlize): mirror stfphen/dgtlize@${SHA:0:7}\""
