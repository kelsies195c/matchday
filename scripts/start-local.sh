#!/usr/bin/env bash
# Local run: loads the football-data key and the model settings from files outside the repo, never prints them.
# Usage: scripts/start-local.sh [dev|start]   (start = production build already made with `npm run build`)
set -euo pipefail
cd "$(dirname "$0")/.."
SECRETS=${MATCHDAY_SECRETS:-../secrets/football-data.env}
MODEL_ENV=${MATCHDAY_MODEL_ENV:-../application/.env}
set -a
[ -f "$SECRETS" ] && . "$SECRETS"
[ -f "$MODEL_ENV" ] && . "$MODEL_ENV"
set +a
PORT=${PORT:-3100} exec nice -n 10 npx next "${1:-dev}" --hostname 127.0.0.1 --port "${PORT:-3100}"
