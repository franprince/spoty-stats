#!/usr/bin/env python3
"""Import local Spotify exports using the application's lossless Bun importer.

Run once by default, or use --watch to check for added or changed history files.
This wrapper does not parse listening records, download exports, or access Spotify.
Database selection otherwise follows the application's environment configuration.
"""

from __future__ import annotations

import argparse
from datetime import datetime
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[1]
HISTORY_FILE = re.compile(r"^Streaming(?:_History_|History_).*\.json$", re.IGNORECASE)


def log(message: str, *, error: bool = False) -> None:
    """Print an immediately visible, timestamped status line."""
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    print(f"[{stamp}] {message}", file=sys.stderr if error else sys.stdout, flush=True)


def snapshot(folder: Path) -> tuple[tuple[str, int, int], ...]:
    """Detect filesystem changes without interpreting or modifying export content."""
    files = []
    for path in sorted(folder.iterdir()):
        if path.is_file() and HISTORY_FILE.fullmatch(path.name):
            stat = path.stat()
            files.append((path.name, stat.st_size, stat.st_mtime_ns))
    return tuple(files)


def import_history(folder: Path, bun: str, database: Path | None) -> int:
    """Delegate all parsing, source preservation and deduplication to the app."""
    environment = os.environ.copy()
    if database is not None:
        environment["DB_PATH"] = str(database)
    result = subprocess.run(
        [bun, str(ROOT / "src/server/index.ts"), "--import", str(folder)],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode:
        log("Import failed; successful earlier imports are safe to retry.", error=True)
        if result.stderr:
            print(result.stderr.rstrip(), file=sys.stderr, flush=True)
        return 1
    try:
        results = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
        inserted = sum(row["inserted"] for row in results)
        rejected = sum(row["rejected"] for row in results)
    except (ValueError, KeyError, TypeError):
        log("Could not read the import summary; check the app's CLI output.", error=True)
        print(result.stdout.rstrip(), file=sys.stderr, flush=True)
        return 1
    log(f"Checked {len(results)} files: {inserted:,} new observations; {rejected:,} rejected source rows.")
    return 0


def watch(folder: Path, bun: str, database: Path | None, interval: float) -> None:
    """Import changes sequentially and retry failed attempts on the next check."""
    completed = None
    log(f"Watching {folder} every {interval / 60:g} minutes. Press Ctrl+C to stop.")
    while True:
        try:
            current = snapshot(folder)
            if not current:
                log("Waiting for streaming-history JSON files.")
            elif current != completed and import_history(folder, bun, database) == 0:
                completed = current
        except OSError as error:
            log(f"Update failed; will retry: {error}", error=True)
        time.sleep(interval)


def minutes(value: str) -> float:
    """Reject invalid intervals, including infinity and accidental tight loops."""
    try:
        number = float(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("Use a number of minutes, at least 1.") from error
    if not math.isfinite(number) or number < 1:
        raise argparse.ArgumentTypeError("The interval must be at least 1 minute.")
    return number


def main(argv: list[str] | None = None) -> int:
    """Resolve local prerequisites and run one import or a foreground watcher."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history-dir", type=Path, default=ROOT / "data/all-data")
    parser.add_argument("--database", type=Path, help="Override the app's DB_PATH.")
    parser.add_argument("--bun", help="Bun executable (also checks ~/.bun/bin/bun).")
    parser.add_argument("--watch", action="store_true", help="Keep checking for new or changed exports.")
    parser.add_argument("--interval-minutes", type=minutes, default=15, help="Watch interval, default: 15.")
    args = parser.parse_args(argv)
    folder = args.history_dir.expanduser().resolve()
    database = args.database.expanduser().resolve() if args.database else None
    if not folder.is_dir():
        parser.error(f"History folder does not exist: {folder}")
    candidate = args.bun or shutil.which("bun") or str(Path.home() / ".bun/bin/bun")
    bun = shutil.which(str(Path(candidate).expanduser()))
    if not bun:
        parser.error("Bun was not found. Install Bun or pass --bun /path/to/bun.")
    bun = str(Path(bun).resolve())
    try:
        if args.watch:
            watch(folder, bun, database, args.interval_minutes * 60)
        elif not snapshot(folder):
            log(f"No streaming-history JSON files found in {folder}.", error=True)
            return 1
        else:
            return import_history(folder, bun, database)
    except KeyboardInterrupt:
        log("History updater stopped.")
    except OSError as error:
        log(str(error), error=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
