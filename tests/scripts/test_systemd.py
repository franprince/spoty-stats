"""Exercise installers and wrappers in temporary checkouts, with fake systemctl."""

import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class SystemdTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="spotystats-systemd-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.checkout = self.root / 'checkout with spaces % ${UNSET}'
        shutil.copytree(ROOT / "scripts", self.checkout / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.config = self.root / "config"
        self.log = self.root / "systemctl.jsonl"
        mock = self.bin / "systemctl"
        mock.write_text(
            '#!/usr/bin/env python3\nimport json, os, sys\n'
            'with open(os.environ["CALL_LOG"], "a") as f:\n'
            '    f.write(json.dumps(sys.argv[1:]) + "\\n")\n'
        )
        mock.chmod(0o755)
        self.bun = shutil.which("bun") or str(Path.home() / ".bun/bin/bun")
        self.env = {**os.environ, "PATH": str(self.bin) + os.pathsep + os.environ["PATH"],
                    "XDG_CONFIG_HOME": str(self.config), "CALL_LOG": str(self.log),
                    "SPOTY_STATS_BUN_PATH": self.bun, "NODE_ENV": "test"}
        for key in ("DB_PATH", "SPOTY_STATS_DB_PATH", "SPOTY_STATS_HISTORY_DIR"):
            self.env.pop(key, None)

    def install(self, kind):
        return subprocess.run(
            ["bash", str(self.checkout / f"scripts/systemd/install-{kind}-service.sh")],
            cwd=self.root, env=self.env, capture_output=True, text=True,
        )

    def test_installers_render_current_checkout_and_bun_before_enabling(self):
        for kind, unit in (("history-update", "spoty-stats-history-update"),
                           ("spotify-sync", "spoty-stats-spotify-sync")):
            with self.subTest(kind=kind):
                result = self.install(kind)
                self.assertEqual(result.returncode, 0, result.stderr)
                service = (self.config / f"systemd/user/{unit}.service").read_text()
                self.assertIn("WorkingDirectory=" + str(self.checkout).replace("%", "%%"), service)
                self.assertIn(str(Path(self.bun).resolve()), service)
                self.assertIn('ExecStart=:/bin/bash "', service)
                self.assertNotIn("@WORKDIR@", service)
                self.assertNotIn("%h/Documentos", service)
                self.assertNotIn("SPOTY_STATS_DB_PATH=", service)
                self.assertNotIn("EnvironmentFile=", service)
        commands = [json.loads(line) for line in self.log.read_text().splitlines()]
        self.assertEqual(commands[0], ["--user", "daemon-reload"])
        self.assertEqual(commands[1], ["--user", "enable", "--now", "spoty-stats-history-update.timer"])
        self.assertEqual(len(commands), 6)

    def test_reinstall_keeps_previous_unit_as_backup(self):
        self.assertEqual(self.install("history-update").returncode, 0)
        service = self.config / "systemd/user/spoty-stats-history-update.service"
        previous = service.read_text() + "# previous customization\n"
        service.write_text(previous)
        self.assertEqual(self.install("history-update").returncode, 0)
        self.assertEqual(service.with_name(service.name + ".bak").read_text(), previous)

    def test_missing_explicit_bun_does_not_install_or_enable_units(self):
        self.env["SPOTY_STATS_BUN_PATH"] = str(self.root / "missing-bun")
        result = self.install("spotify-sync")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Bun was not found", result.stderr)
        self.assertFalse(self.config.exists())
        self.assertFalse(self.log.exists())

    def prepare_import(self):
        shutil.copytree(ROOT / "src", self.checkout / "src")
        exports = self.root / "exports with spaces"
        exports.mkdir()
        (exports / "Streaming_History_Test.json").write_text(json.dumps([
            {"ts": "2026-09-01T12:00:00Z", "ms_played": 1000,
             "master_metadata_track_name": "Test", "master_metadata_album_artist_name": "Test artist"}
        ]))
        self.env["SPOTY_STATS_HISTORY_DIR"] = str(exports)

    def run_import(self):
        return subprocess.run(
            ["bash", str(self.checkout / "scripts/systemd/run_history_update.sh")],
            cwd=self.root, env=self.env, capture_output=True, text=True,
        )

    def assert_imported(self, database):
        self.assertTrue(database.exists())
        connection = sqlite3.connect(database)
        try:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM observations").fetchone()[0], 1)
        finally:
            connection.close()

    def test_history_wrapper_honors_db_path_from_environment(self):
        self.prepare_import()
        selected = self.root / "environment archive.db"
        self.env["DB_PATH"] = str(selected)
        result = self.run_import()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_imported(selected)
        self.assertFalse((self.checkout / "data/listening.db").exists())

    def test_explicit_service_database_overrides_db_path(self):
        self.prepare_import()
        selected = self.root / "explicit archive.db"
        ignored = self.root / "ignored.db"
        self.env.update(DB_PATH=str(ignored), SPOTY_STATS_DB_PATH=str(selected))
        result = self.run_import()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_imported(selected)
        self.assertFalse(ignored.exists())

    def test_history_wrapper_preserves_checkout_dotenv_database(self):
        self.prepare_import()
        selected = self.root / "dotenv archive.db"
        (self.checkout / ".env").write_text(f'DB_PATH="{selected}"\n')
        result = self.run_import()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_imported(selected)
        self.assertFalse((self.checkout / "data/listening.db").exists())
