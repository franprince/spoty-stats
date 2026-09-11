#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

export SPOTY_STATS_HISTORY_DIR="${SPOTY_STATS_HISTORY_DIR:-$REPO_ROOT/data/all-data}"
export SPOTY_STATS_DB_PATH="${SPOTY_STATS_DB_PATH:-$REPO_ROOT/data/listening.db}"
export SPOTY_STATS_BUN_PATH="${SPOTY_STATS_BUN_PATH:-$HOME/.bun/bin/bun}"

python3 "$REPO_ROOT/scripts/update_history.py" \
  --history-dir "$SPOTY_STATS_HISTORY_DIR" \
  --database "$SPOTY_STATS_DB_PATH" \
  ${SPOTY_STATS_BUN_PATH:+--bun "$SPOTY_STATS_BUN_PATH"}
