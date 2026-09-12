#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# Bun loads this checkout's .env/.env.local, just like the web server.
cd "$REPO_ROOT"
SYNC_BUN="${SPOTY_STATS_BUN_PATH:-$(command -v bun || true)}"
SYNC_BUN="${SYNC_BUN:-$HOME/.bun/bin/bun}"
exec "$SYNC_BUN" "$REPO_ROOT/scripts/sync_spotify_history.ts"
