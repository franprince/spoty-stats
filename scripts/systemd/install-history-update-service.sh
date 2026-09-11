#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

mkdir -p "$SYSTEMD_DIR"
cp "$SCRIPT_DIR/spoty-stats-history-update.service" "$SYSTEMD_DIR/spoty-stats-history-update.service"
cp "$SCRIPT_DIR/spoty-stats-history-update.timer" "$SYSTEMD_DIR/spoty-stats-history-update.timer"

systemctl --user daemon-reload
systemctl --user enable --now spoty-stats-history-update.timer

echo "Installed service files in $SYSTEMD_DIR"
systemctl --user status --full spoty-stats-history-update.timer

