#!/usr/bin/env python3
"""Render systemd user units for this checkout before enabling their timer.

This installer only configures local services; it never imports history or
connects to Spotify. The shell entry points select the appropriate unit pair.
"""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
UNITS = Path(__file__).resolve().parent


def quoted(value: str) -> str:
    """Quote a systemd argument/assignment and escape literal specifiers."""
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"').replace('%', '%%') + '"'


def install(kind: str) -> None:
    candidate = os.environ.get("SPOTY_STATS_BUN_PATH") or shutil.which("bun") or str(Path.home() / ".bun/bin/bun")
    bun = shutil.which(str(Path(candidate).expanduser()))
    if not bun:
        raise ValueError("Bun was not found. Install Bun or set SPOTY_STATS_BUN_PATH.")
    bun = str(Path(bun).resolve())
    if any(char in str(ROOT) + bun for char in '\n\r\0'):
        raise ValueError("Service paths must not contain newlines or NUL characters.")
    name = {"history": "spoty-stats-history-update", "spotify": "spoty-stats-spotify-sync"}[kind]
    runner = ROOT / "scripts/systemd" / ("run_history_update.sh" if kind == "history" else "run_spotify_sync.sh")
    replacements = {
        "@WORKDIR@": str(ROOT).replace('%', '%%'),
        "@BUN_ENV@": quoted("SPOTY_STATS_BUN_PATH=" + bun),
        "@RUNNER@": quoted(str(runner)),
    }
    config = Path(os.environ.get("XDG_CONFIG_HOME", str(Path.home() / ".config"))).expanduser()
    target = config / "systemd/user"
    rendered = {}
    for suffix in ("service", "timer"):
        text = (UNITS / f"{name}.{suffix}").read_text(encoding="utf-8")
        for placeholder, value in replacements.items():
            text = text.replace(placeholder, value)
        rendered[target / f"{name}.{suffix}"] = text.rstrip() + "\n"
    target.mkdir(parents=True, exist_ok=True)
    for destination, text in rendered.items():
        if destination.exists():
            shutil.copy2(destination, destination.with_name(destination.name + ".bak"))
        destination.write_text(text, encoding="utf-8")
    subprocess.run(["systemctl", "--user", "daemon-reload"], check=True)
    subprocess.run(["systemctl", "--user", "enable", "--now", f"{name}.timer"], check=True)
    print(f"Installed {name} for {ROOT} in {target}")
    subprocess.run(["systemctl", "--user", "status", "--no-pager", f"{name}.timer"], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("history", "spotify"))
    args = parser.parse_args()
    try:
        install(args.kind)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Service installation failed: {error}", file=sys.stderr)
        sys.exit(1)
