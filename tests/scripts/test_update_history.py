"""Verify the local updater against temporary archives, never the user's data."""

import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/update_history.py"
SPEC = importlib.util.spec_from_file_location("update_history", SCRIPT)
updater = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(updater)


class HistoryUpdaterTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="spotystats-updater-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.folder = self.root / "history with spaces"
        self.folder.mkdir()
        self.database = self.root / "archive with spaces.db"
        self.history = self.folder / "Streaming_History_Audio_2026.json"
        self.bun = shutil.which("bun") or str(Path.home() / ".bun/bin/bun")

    def run_script(self, *extra):
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--history-dir", str(self.folder),
             "--database", str(self.database), "--bun", self.bun, *extra],
            cwd=self.root,
            env={**os.environ, "NODE_ENV": "test"},
            capture_output=True,
            text=True,
            check=False,
        )

    def test_import_from_another_directory_preserves_repeats_and_source_files(self):
        row = {"ts": "2026-09-01T12:00:00Z", "ms_played": 0,
               "master_metadata_track_name": "Track",
               "master_metadata_album_artist_name": "Artist"}
        original = json.dumps([row, row]).encode()
        self.history.write_bytes(original)
        account = self.folder / "Userdata.json"
        account.write_text('{"unrelated": true}')
        first = self.run_script()
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertIn("2 new observations", first.stdout)
        second = self.run_script()
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertIn("0 new observations", second.stdout)
        standard = {"endTime": "2026-09-01 12:00", "msPlayed": 0,
                    "trackName": "Track", "artistName": "Artist"}
        (self.folder / "StreamingHistory_music_0.json").write_text(json.dumps([standard]))
        third = self.run_script()
        self.assertEqual(third.returncode, 0, third.stderr)
        with contextlib.closing(sqlite3.connect(self.database)) as database:
            self.assertEqual(database.execute("SELECT COUNT(*) FROM effective_events").fetchone()[0], 2)
            self.assertEqual(database.execute("SELECT COUNT(*) FROM source_records").fetchone()[0], 3)
        self.assertEqual(self.history.read_bytes(), original)
        self.assertEqual(account.read_text(), '{"unrelated": true}')

    def test_bad_json_fails_and_a_completed_file_can_be_retried(self):
        self.history.write_text("[")
        failed = self.run_script()
        self.assertNotEqual(failed.returncode, 0)
        self.assertIn("Import failed", failed.stderr)
        self.history.write_text(json.dumps([{"ts": "2026-09-01T12:00:00Z", "ms_played": 1000}]))
        retried = self.run_script()
        self.assertEqual(retried.returncode, 0, retried.stderr)
        self.assertIn("1 new observations", retried.stdout)

    def test_invalid_arguments_and_empty_folder_do_not_create_an_archive(self):
        for extra in [(), ("--interval-minutes", "0"), ("--interval-minutes", "nan"),
                      ("--bun", str(self.root / "missing-bun"))]:
            with self.subTest(extra=extra):
                self.assertNotEqual(self.run_script(*extra).returncode, 0)
                self.assertFalse(self.database.exists())

    def test_watch_retries_failure_skips_unchanged_files_and_imports_changes(self):
        first = (("history.json", 100, 1),)
        changed = (("history.json", 120, 2),)
        with patch.object(updater, "snapshot", side_effect=[first, first, first, changed]), \
             patch.object(updater, "import_history", side_effect=[1, 0, 0]) as imported, \
             patch.object(updater.time, "sleep", side_effect=[None, None, None, KeyboardInterrupt]), \
             contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(KeyboardInterrupt):
                updater.watch(self.folder, self.bun, self.database, 60)
        self.assertEqual(imported.call_count, 3)


if __name__ == "__main__":
    unittest.main()
