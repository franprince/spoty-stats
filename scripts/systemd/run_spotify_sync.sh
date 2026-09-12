#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

export SPOTY_STATS_DB_PATH="${SPOTY_STATS_DB_PATH:-${DB_PATH:-$REPO_ROOT/data/listening.db}}"
export SPOTY_STATS_BUN_PATH="${SPOTY_STATS_BUN_PATH:-$HOME/.bun/bin/bun}"
export SPOTY_STATS_CLIENT_ID="${SPOTY_STATS_CLIENT_ID:-${SPOTIFY_CLIENT_ID:-${VITE_SPOTIFY_CLIENT_ID:-}}}"

"${SPOTY_STATS_BUN_PATH}" "$REPO_ROOT/scripts/sync_spotify_history.ts"
