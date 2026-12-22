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
echo "dgtl-journal deployed at $(git rev-parse --short HEAD)"
