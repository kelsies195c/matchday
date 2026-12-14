#!/usr/bin/env bash
# Records goals landing live on Matchday during a match window, with no model call: starts the production
# build on a spare port, runs scripts/live-watch.mjs for the given minutes, then stops the server it started.
# Usage: scripts/weekend-capture.sh <minutes> [port=3109]
# Needs a production build (npm run build) and a Playwright install (PLAYWRIGHT_MODULE, PLAYWRIGHT_CHROMIUM).
set -euo pipefail
cd "$(dirname "$0")/.."
MINUTES=${1:?minutes}
PORT=${2:-3109}
[ -f .next/BUILD_ID ] || { echo "no production build: run npm run build first" >&2; exit 1; }
# Light warm-up and 4 calls a minute: the hosted demo uses 5 of the same key's 10, so together they stay under it.
# Its own process group, so the stop at the end takes npx and the Next server with it.
PORT=$PORT MATCHDAY_WARM=light FOOTBALL_DATA_PER_MINUTE=4 setsid scripts/start-local.sh start > "/tmp/matchday-capture-$PORT.log" 2>&1 &
SERVER=$!
trap 'kill -- "-$SERVER" 2>/dev/null || true' EXIT
for _ in $(seq 60); do curl -sf "http://127.0.0.1:$PORT/api/status" > /dev/null && break; sleep 1; done
node scripts/live-watch.mjs "$MINUTES" --base "http://127.0.0.1:$PORT" --follow auto
