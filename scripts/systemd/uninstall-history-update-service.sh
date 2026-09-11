#!/usr/bin/env bash
set -euo pipefail

SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

systemctl --user disable --now spoty-stats-history-update.timer || true
rm -f "$SYSTEMD_DIR/spoty-stats-history-update.timer" "$SYSTEMD_DIR/spoty-stats-history-update.service"
systemctl --user daemon-reload

echo "Removed spoty-stats-history-update systemd user unit files from $SYSTEMD_DIR"

