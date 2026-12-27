#!/usr/bin/env bash
# Redeploy the Influence Journal on the VPS. Runs ON the VPS.
#
# .github/workflows/deploy-journal.yml calls this over SSH with a key that can run nothing else
# (see README.md, "Auto-deploy on merge"). It takes no arguments and reads nothing from the caller.
set -euo pipefail

REPO="${DGTL_REPO:-/opt/dgtl}"
cd "$REPO"
git fetch --quiet origin main
git checkout --quiet main
git merge --ff-only --quiet origin/main
cd deploy/journal
docker compose up -d --build

# Every build leaves its copy of journal/ (about 150 MB) in Docker's build cache, and the next build
# never reuses it. Clear those copies and nothing else: other products build on this server too, so no
# plain prune. The running site keeps its own image. A clean-up that fails must not fail the deploy.
timeout 60 docker buildx prune --force --filter 'description~="COPY journal/|journal/404.html"' | tail -n 1 \
  || echo "old build copies were not cleared"

echo "dgtl-journal deployed at $(git rev-parse --short HEAD)"
