#!/usr/bin/env bash
set -euo pipefail

SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

systemctl --user disable --now spoty-stats-spotify-sync.timer || true
rm -f "$SYSTEMD_DIR/spoty-stats-spotify-sync.timer" "$SYSTEMD_DIR/spoty-stats-spotify-sync.service"
systemctl --user daemon-reload

echo "Removed Spotify sync unit files from $SYSTEMD_DIR"

