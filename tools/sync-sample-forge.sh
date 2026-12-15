#!/bin/bash
# Refresh dgtl's apps/sample-forge mirror from Sample Forge's own repository.
#
#   tools/sync-sample-forge.sh [path to a stfphen/sample-forge clone]   (default ~/Code/sample-forge)
#
# Since 2026-12-14 stfphen/sample-forge is authoritative and this folder is a mirror. The sync goes
# one way, from upstream into dgtl: change the code there, then run this on a dgtl branch and open a
# PR. The clone's HEAD must already be on upstream main. It copies that commit's tree, so
# node_modules, ui/dist, the built Sample Forge.app and .sample-forge never come across. Files
# deleted upstream are deleted here too. Untracked files in the mirror (node_modules, a built app)
# are left alone.
#
# Same mechanism as tools/sync-culture-engine.sh and tools/sync-dgtlize.sh.
set -euo pipefail

SRC="${1:-$HOME/Code/sample-forge}"
ROOT="$(git rev-parse --show-toplevel)"
PREFIX="apps/sample-forge"

[ -f "$SRC/native/SampleForgeApp.swift" ] && [ -f "$SRC/server/server.mjs" ] && [ -d "$SRC/lib/engine" ] \
  || { echo "$SRC is not a Sample Forge clone (no native/SampleForgeApp.swift, server/server.mjs and lib/engine/)."; exit 1; }
[ -z "$(git -C "$SRC" status --porcelain)" ] \
  || { echo "$SRC has uncommitted changes. Commit them there first: the mirror only takes committed work."; exit 1; }
git -C "$SRC" fetch -q origin main
git -C "$SRC" merge-base --is-ancestor HEAD origin/main \
  || { echo "$SRC is at a commit that is not on stfphen/sample-forge main. Push and merge it upstream first: the mirror only takes upstream work."; exit 1; }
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
echo "Staged $PREFIX from $UPSTREAM at ${SHA:0:7}. Check it, run its tests, then commit."
echo "In the mirror, the token-drift test runs against this checkout's platform/app/dgtl-tokens.css:"
echo "  (cd $PREFIX && npm ci --no-audit --no-fund && npm test)"
echo "  git commit -m \"sync(sample-forge): mirror stfphen/sample-forge@${SHA:0:7}\""
