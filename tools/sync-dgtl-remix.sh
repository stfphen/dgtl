#!/bin/bash
# Refresh dgtl's apps/dgtl-remix mirror from DGTL Remix's own repository.
#
#   tools/sync-dgtl-remix.sh [path to a stfphen/dgtl-remix clone]   (default ~/Code/dgtl-remix)
#
# Since 2026-12-15 stfphen/dgtl-remix is authoritative and this folder is a mirror. The sync goes
# one way, from upstream into dgtl: change the code there, then run this on a dgtl branch and open a
# PR. The clone's HEAD must already be on upstream main. It copies that commit's tree, so
# node_modules, ui/dist, the built DGTL Remix.app, .venv and .dgtl-remix never come across. Files
# deleted upstream are deleted here too. Untracked files in the mirror (node_modules, a built app)
# are left alone.
#
# Same mechanism as tools/sync-culture-engine.sh, tools/sync-dgtlize.sh and tools/sync-sample-forge.sh.
set -euo pipefail

SRC="${1:-$HOME/Code/dgtl-remix}"
ROOT="$(git rev-parse --show-toplevel)"
PREFIX="apps/dgtl-remix"

[ -f "$SRC/native/DGTLRemixApp.swift" ] && [ -f "$SRC/server/server.mjs" ] && [ -f "$SRC/lib/mixplan.js" ] \
  || { echo "$SRC is not a DGTL Remix clone (no native/DGTLRemixApp.swift, server/server.mjs and lib/mixplan.js)."; exit 1; }
[ -z "$(git -C "$SRC" status --porcelain)" ] \
  || { echo "$SRC has uncommitted changes. Commit them there first: the mirror only takes committed work."; exit 1; }
git -C "$SRC" fetch -q origin main
git -C "$SRC" merge-base --is-ancestor HEAD origin/main \
  || { echo "$SRC is at a commit that is not on stfphen/dgtl-remix main. Push and merge it upstream first: the mirror only takes upstream work."; exit 1; }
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
echo "  git commit -m \"sync(dgtl-remix): mirror stfphen/dgtl-remix@${SHA:0:7}\""
