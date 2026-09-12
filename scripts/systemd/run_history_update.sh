#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

args=(--history-dir "${SPOTY_STATS_HISTORY_DIR:-$REPO_ROOT/data/all-data}")
# Only an explicit service override outranks the app's DB_PATH/.env settings.
if [[ -n "${SPOTY_STATS_DB_PATH:-}" ]]; then
  args+=(--database "$SPOTY_STATS_DB_PATH")
fi
if [[ -n "${SPOTY_STATS_BUN_PATH:-}" ]]; then
  args+=(--bun "$SPOTY_STATS_BUN_PATH")
fi
exec python3 "$REPO_ROOT/scripts/update_history.py" "${args[@]}"
