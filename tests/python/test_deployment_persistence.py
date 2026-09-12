"""Offline guard tests for the deployment harness; Docker and HTTP are mocked."""

import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, call, patch


SCRIPT = Path(__file__).resolve().parents[1] / "deployment/persistence.py"
SPEC = importlib.util.spec_from_file_location("deployment_persistence", SCRIPT)
harness = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(harness)


def completed(stdout="", stderr="", code=0):
    return subprocess.CompletedProcess([], code, stdout, stderr)


def container_info(volume="fixture-volume"):
    return {
        "Id": "synthetic-container-id",
        "Mounts": [{"Destination": "/app/data", "Type": "volume", "Name": volume, "RW": True}],
        "Config": {
            "Env": ["DB_PATH=/app/data/listening.db", "HOST=0.0.0.0", "PORT=3005",
                    "NODE_ENV=production", "PUBLIC_URL=" + harness.PUBLIC_URL,
                    "SPOTIFY_CLIENT_ID=", "VITE_SPOTIFY_CLIENT_ID="],
            "Healthcheck": {"Test": ["CMD", "bun", "src/server/healthcheck.ts"]},
        },
    }


def archive():
    result = {key: [] for key in harness.ARCHIVE_ARRAYS}
    result.update({"format": "spoty-stats-archive", "version": 6, "exported_at": "first"})
    result["observations"] = [
        {"id": "zero", "source": "extended", "ms_played": 0, "track_duration_ms": None},
        {"id": "partial", "source": "extended", "ms_played": 1500, "track_duration_ms": None},
        {"id": "recent", "source": "recent", "ms_played": None, "track_duration_ms": 210000},
    ]
    result["source_records"] = [{"row_number": i} for i in range(4)]
    result["rejected_records"] = [{"row_number": 2, "raw_json": "null"}]
    return result


class TargetTests(unittest.TestCase):
    def test_accepts_only_local_unix_endpoints(self):
        for endpoint in ("unix:///var/run/docker.sock", "unix:///run/user/1000/docker.sock"):
            self.assertEqual(harness.local_endpoint(endpoint), endpoint)
        for endpoint in ("ssh://production", "tcp://example.com:2376", "tcp://127.0.0.1:2375",
                         "unix://remote/socket", "unix://", "unix:///", "unix:///tmp/socket?remote=1"):
            with self.subTest(endpoint=endpoint), self.assertRaises(harness.Failure):
                harness.local_endpoint(endpoint)

    def test_docker_host_is_rejected_before_any_cli_request(self):
        with patch.dict(os.environ, {"DOCKER_HOST": "ssh://production"}, clear=True), \
                patch.object(harness, "cli") as cli:
            with self.assertRaisesRegex(harness.Failure, "local unix"):
                harness.resolve_endpoint()
            cli.assert_not_called()

    def test_context_override_takes_precedence_and_remote_context_is_rejected(self):
        environment = {"DOCKER_CONTEXT": "remote", "DOCKER_HOST": "unix:///var/run/docker.sock"}
        with patch.dict(os.environ, environment, clear=True), \
                patch.object(harness, "cli", return_value=completed('"ssh://remote"')) as cli:
            with self.assertRaisesRegex(harness.Failure, "local unix"):
                harness.resolve_endpoint()
            self.assertEqual(cli.call_count, 1)
            self.assertEqual(cli.call_args.args[0][-1], "remote")

    def test_current_context_is_resolved_without_daemon_enumeration(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(harness, "cli", side_effect=[
            completed("default\n"), completed('"unix:///var/run/docker.sock"'),
        ]) as cli:
            self.assertEqual(harness.resolve_endpoint(), "unix:///var/run/docker.sock")
            self.assertEqual(cli.call_args_list[0].args[0], ["docker", "context", "show"])
            self.assertEqual(cli.call_args_list[1].args[0][1:3], ["context", "inspect"])

    def test_docker_child_environment_uses_only_synthetic_password(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        with patch.dict(os.environ, {
            "PATH": "/usr/bin", "APP_PASSWORD": "real-password", "SPOTIFY_CLIENT_ID": "real-id",
            "HTTP_PROXY": "http://real:secret@proxy", "BUILDX_BUILDER": "remote-builder",
            "DOCKER_HOST": "ssh://production", "DOCKER_CONTEXT": "production",
        }, clear=True), patch.object(harness, "cli", return_value=completed()) as cli:
            test.docker("version")
        command = cli.call_args.args[0]
        env = cli.call_args.kwargs["env"]
        self.assertEqual(command, ["docker", "--host", "unix:///var/run/docker.sock", "version"])
        self.assertEqual(env, {"PATH": "/usr/bin", "APP_PASSWORD": test.password})
        self.assertNotIn(test.password, command)


class MountTests(unittest.TestCase):
    def test_accepts_expected_read_write_volume(self):
        harness.validate_mount(container_info(), "fixture-volume")

    def test_rejects_missing_wrong_and_read_only_mounts(self):
        variants = []
        info = container_info()
        info["Mounts"] = []
        variants.append(("missing", info))
        for key, value, label in (
            ("Destination", "/app/wrong", "wrong destination"),
            ("Name", "other-volume", "wrong volume"),
            ("Type", "bind", "bind mount"),
            ("RW", False, "read only"),
        ):
            info = container_info()
            info["Mounts"][0][key] = value
            variants.append((label, info))
        info = container_info()
        info["Mounts"].append({"Destination": "/app/data/shadow", "Type": "volume", "RW": True})
        variants.append(("shadow mount", info))
        for label, info in variants:
            with self.subTest(label=label), self.assertRaises(harness.Failure):
                harness.validate_mount(info, "fixture-volume")

    def test_rejects_database_outside_mount_and_wrong_runtime(self):
        for original, replacement in (
            ("DB_PATH=/app/data/listening.db", "DB_PATH=/app/listening.db"),
            ("DB_PATH=/app/data/listening.db", "DB_PATH=/app/data/../listening.db"),
            ("DB_PATH=/app/data/listening.db", "DB_PATH=/app/data-other/listening.db"),
            ("HOST=0.0.0.0", "HOST=127.0.0.1"),
            ("PORT=3005", "PORT=8080"),
            ("SPOTIFY_CLIENT_ID=", "SPOTIFY_CLIENT_ID=unexpected"),
        ):
            info = container_info()
            info["Config"]["Env"] = [replacement if entry == original else entry
                                      for entry in info["Config"]["Env"]]
            with self.subTest(replacement=replacement), self.assertRaises(harness.Failure):
                harness.validate_mount(info, "fixture-volume")

    def test_image_health_check_is_required(self):
        info = container_info()
        info["Config"]["Healthcheck"] = {"Test": ["NONE"]}
        with self.assertRaisesRegex(harness.Failure, "health check"):
            harness.validate_mount(info, "fixture-volume")


class CleanupTests(unittest.TestCase):
    def setUp(self):
        self.test = harness.Harness("unix:///var/run/docker.sock")
        self.name = self.test.prefix + "-first"

    def info(self, kind="container", label=None):
        labels = {harness.LABEL: label if label is not None else self.test.prefix}
        return {"Id": "immutable-test-id", "Config": {"Labels": labels}} if kind in {"container", "image"} else {
            "Id": "immutable-test-id", "Labels": labels,
        }

    def test_untracked_targets_are_rejected_even_with_matching_prefix(self):
        with patch.object(self.test, "docker") as docker:
            for name in ("production", self.name):
                with self.assertRaisesRegex(harness.Failure, "untracked"):
                    self.test.remove("container", name)
            docker.assert_not_called()

    def test_ownership_mismatch_never_stops_or_removes(self):
        self.test.resources.append(("container", self.name))
        with patch.object(self.test, "inspect", return_value=self.info(label="another-run")), \
                patch.object(self.test, "docker") as docker:
            errors = self.test.cleanup()
            self.assertEqual(len(errors), 1)
            self.assertIn("ownership label", errors[0])
            docker.assert_not_called()
        self.assertEqual(self.test.resources, [("container", self.name)])

    def test_owned_container_is_stopped_then_removed_by_immutable_id(self):
        self.test.resources.append(("container", self.name))
        with patch.object(self.test, "inspect", side_effect=[self.info(), self.info(), None]), \
                patch.object(self.test, "docker") as docker:
            self.assertEqual(self.test.cleanup(), [])
            self.assertEqual(docker.call_args_list, [
                call("container", "stop", "--time", "15", "immutable-test-id"),
                call("container", "rm", "immutable-test-id"),
            ])
        self.assertEqual(self.test.resources, [])
        self.assertEqual(self.test.cleaned, [("container", self.name)])

    def test_ownership_is_checked_again_after_stop(self):
        self.test.resources.append(("container", self.name))
        with patch.object(self.test, "inspect", side_effect=[self.info(), self.info(label="changed")]), \
                patch.object(self.test, "docker") as docker:
            self.assertEqual(len(self.test.cleanup()), 1)
            self.assertEqual(docker.call_args_list, [call("container", "stop", "--time", "15", "immutable-test-id")])

    def test_cleanup_continues_without_broad_deletion_after_one_failure(self):
        self.test.resources = [("network", self.test.network), ("volume", self.test.volume)]
        with patch.object(self.test, "inspect", side_effect=[
            self.info("volume", label="wrong"), self.info("network"), None,
        ]), patch.object(self.test, "docker") as docker:
            self.assertEqual(len(self.test.cleanup()), 1)
            docker.assert_called_once_with("network", "rm", "immutable-test-id")
        self.assertEqual(self.test.resources, [("volume", self.test.volume)])

    def test_missing_resource_is_safe_but_daemon_error_is_not_absence(self):
        self.test.resources.append(("container", self.name))
        with patch.object(self.test, "docker", return_value=completed(stderr="No such container: fixture", code=1)) as docker:
            self.assertEqual(self.test.cleanup(), [])
            self.assertEqual(docker.call_count, 1)
        with patch.object(self.test, "docker", return_value=completed(stderr="permission denied", code=1)):
            with self.assertRaises(harness.Failure):
                self.test.inspect("container", self.name, missing_ok=True)

    def test_reservation_refuses_existing_names_and_retains_attempted_create(self):
        with patch.object(self.test, "inspect", return_value=self.info()):
            with self.assertRaisesRegex(harness.Failure, "already exists"):
                self.test.reserve("container", self.name)
        self.assertEqual(self.test.resources, [])
        with patch.object(self.test, "inspect", return_value=None):
            self.test.reserve("container", self.name)
            self.assertEqual(self.test.resources, [("container", self.name)])
            self.assertEqual(self.test.cleanup(), [])

    def test_prebuilt_image_is_never_registered_built_pulled_or_removed(self):
        test = harness.Harness("unix:///var/run/docker.sock", image="user-image:existing")
        with patch.object(test, "docker") as docker, \
                patch.object(test, "inspect", return_value={"Id": "pinned-image-id"}), \
                patch.object(test, "reserve", side_effect=lambda kind, name: test.resources.append((kind, name))), \
                patch.object(test, "owned", return_value={"Driver": "bridge"}):
            test.prepare()
            self.assertEqual(test.image_id, "pinned-image-id")
            self.assertEqual({kind for kind, _ in test.resources}, {"network", "volume"})
            for invocation in docker.call_args_list:
                self.assertNotIn("build", invocation.args)
                self.assertNotIn("pull", invocation.args)
                self.assertNotIn("image", invocation.args)
        with patch.object(test, "docker") as docker:
            with self.assertRaises(harness.Failure):
                test.remove("image", test.image)
            docker.assert_not_called()

    def test_image_declared_volumes_are_rejected_before_creating_any_resources(self):
        test = harness.Harness("unix:///var/run/docker.sock", image="user-image:existing")
        with patch.object(test, "docker"), patch.object(test, "inspect", return_value={
            "Id": "test-image-id", "Config": {"Volumes": {"/unexpected": {}}},
        }):
            with self.assertRaisesRegex(harness.Failure, "anonymous volumes"):
                test.prepare()
        self.assertEqual(test.resources, [])


class NetworkTests(unittest.TestCase):
    def info(self):
        return {
            "HostConfig": {
                "Dns": ["127.0.0.1"],
                "ExtraHosts": [host + ":127.0.0.1" for host in harness.OFFLINE_HOSTS],
            },
            "NetworkSettings": {
                "Networks": {"fixture-network": {}},
                "Ports": {"3005/tcp": [{"HostIp": "127.0.0.1", "HostPort": "43210"}]},
            },
        }

    def test_published_port_uses_loopback_and_provider_names_stay_offline(self):
        self.assertEqual(harness.validate_network(self.info(), "fixture-network"), 43210)

    def test_rejects_missing_or_public_port_mapping(self):
        for bindings in (None, [], [{"HostIp": "0.0.0.0", "HostPort": "43210"}]):
            info = self.info()
            info["NetworkSettings"]["Ports"]["3005/tcp"] = bindings
            with self.subTest(bindings=bindings), self.assertRaisesRegex(harness.Failure, "loopback"):
                harness.validate_network(info, "fixture-network")

    def test_rejects_external_dns_provider_mapping_and_extra_network(self):
        variants = []
        info = self.info()
        info["HostConfig"]["Dns"] = ["8.8.8.8"]
        variants.append(info)
        info = self.info()
        info["HostConfig"]["ExtraHosts"] = []
        variants.append(info)
        info = self.info()
        info["NetworkSettings"]["Networks"]["unrelated"] = {}
        variants.append(info)
        info = self.info()
        info["Config"] = {"Env": ["HTTPS_PROXY=http://unrelated-proxy:8080"]}
        variants.append(info)
        for info in variants:
            with self.subTest(info=info), self.assertRaises(harness.Failure):
                harness.validate_network(info, "fixture-network")

    def test_start_waits_for_actual_health_and_never_overrides_image_health_or_command(self):
        test = harness.Harness("unix:///var/run/docker.sock", image="fixture-image")
        test.image_id = "immutable-fixture-image"
        healthy = container_info(test.volume)
        healthy.update(self.info())
        healthy["NetworkSettings"]["Networks"] = {test.network: {}}
        healthy["State"] = {"Running": True, "Health": {"Status": "healthy"}}
        starting = copy.deepcopy(healthy)
        starting["State"]["Health"]["Status"] = "starting"
        with patch.object(test, "reserve"), patch.object(test, "docker") as docker, \
                patch.object(test, "owned", side_effect=[starting, starting, healthy]), \
                patch.object(harness.time, "sleep") as sleep:
            name = test.start("first")
        self.assertEqual(name, test.prefix + "-first")
        self.assertEqual(test.port, 43210)
        sleep.assert_called_once_with(1)
        create = docker.call_args_list[0].args
        self.assertEqual(create[:2], ("container", "create"))
        self.assertEqual(create[-1], "immutable-fixture-image")
        self.assertNotIn("--health-cmd", create)
        self.assertNotIn("--entrypoint", create)
        self.assertIn("--label", create)
        self.assertIn("APP_PASSWORD", create)
        self.assertNotIn(test.password, create)
        self.assertIn("127.0.0.1::3005", create)
        self.assertIn("SPOTIFY_CLIENT_ID=", create)
        for variable in harness.PROXY_VARIABLES:
            self.assertIn(variable + "=", create)
        self.assertNotIn("--env-file", create)

    def test_health_polling_has_a_deadline_and_rejects_unhealthy_images(self):
        test = harness.Harness("unix:///var/run/docker.sock", image="fixture-image", health_timeout=1)
        test.image_id = "fixture-image-id"
        info = container_info(test.volume)
        info["State"] = {"Running": True, "Health": {"Status": "starting"}}
        with patch.object(test, "reserve"), patch.object(test, "docker"), \
                patch.object(test, "owned", return_value=info), \
                patch.object(harness.time, "monotonic", side_effect=[0, 2]):
            with self.assertRaisesRegex(harness.Failure, "Timed out"):
                test.start("first")
        info["State"]["Health"]["Status"] = "unhealthy"
        with patch.object(test, "reserve"), patch.object(test, "docker"), \
                patch.object(test, "owned", return_value=info):
            with self.assertRaisesRegex(harness.Failure, "unhealthy"):
                test.start("first")

    def test_second_instance_is_refused_before_docker_commands(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        test.resources.append(("container", test.prefix + "-first"))
        with patch.object(test, "docker") as docker:
            with self.assertRaisesRegex(harness.Failure, "Only one"):
                test.start("replacement")
            docker.assert_not_called()


class HttpAndArchiveTests(unittest.TestCase):
    def test_http_only_connects_to_loopback_and_supplies_public_host_and_origin(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        test.port = 43210
        test.cookie = "spoty_session=synthetic"
        with patch.object(harness.http.client, "HTTPConnection") as connection:
            client = connection.return_value
            response = client.getresponse.return_value
            response.status = 200
            response.read.return_value = b'{"ok":true}'
            response.getheader.return_value = None
            result, _ = test.request("/api/health")
            self.assertEqual(result, {"ok": True})
            connection.assert_called_once_with("127.0.0.1", 43210, timeout=30)
            self.assertEqual(client.request.call_args.kwargs["headers"], {
                "Host": harness.PUBLIC_HOST, "Origin": harness.PUBLIC_URL,
                "Cookie": "spoty_session=synthetic",
            })
            client.close.assert_called_once()

    def test_http_failures_never_include_response_payloads_or_follow_redirects(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        test.port = 43210
        with patch.object(harness.http.client, "HTTPConnection") as connection:
            client = connection.return_value
            response = client.getresponse.return_value
            response.status = 302
            response.read.return_value = b'{"credential":"do-not-print"}'
            with self.assertRaisesRegex(harness.Failure, "expected HTTP 200, received 302") as error:
                test.request("/api/export")
            self.assertNotIn("do-not-print", str(error.exception))
            self.assertEqual(client.request.call_count, 1)

    def test_anonymous_requests_do_not_send_an_existing_cookie(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        test.cookie = "spoty_session=old"
        with patch.object(harness.http.client, "HTTPConnection") as connection:
            client = connection.return_value
            client.getresponse.return_value.status = 401
            client.getresponse.return_value.read.return_value = b'{}'
            test.request("/api/archive", expected=401, authenticated=False)
            self.assertNotIn("Cookie", client.request.call_args.kwargs["headers"])

    def test_http_error_summaries_are_bounded_and_scrubbed(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        with patch.object(harness.http.client, "HTTPConnection") as connection:
            response = connection.return_value.getresponse.return_value
            response.status = 400
            response.read.return_value = json.dumps({"error": "Import process stopped (1); retry safely."}).encode()
            with self.assertRaisesRegex(harness.Failure, "Import process stopped"):
                test.request("/api/import", "POST", {})
            response.read.return_value = json.dumps({"error": test.password + "z" * 10000}).encode()
            with self.assertRaises(harness.Failure) as error:
                test.request("/api/import", "POST", {})
            self.assertNotIn(test.password, str(error.exception))
            self.assertLess(len(str(error.exception)), 500)

    def test_comparison_ignores_export_time_but_preserves_all_nested_archive_fields(self):
        before = archive()
        after = copy.deepcopy(before)
        after["exported_at"] = "later"
        after["operational_state"] = {"revision": 20}
        after["observations"].reverse()
        harness.assert_same_archive(harness.canonical_archive(before), harness.canonical_archive(after))
        after["observations"][0]["ms_played"] = 210000
        with self.assertRaisesRegex(harness.Failure, "observations"):
            harness.assert_same_archive(harness.canonical_archive(before), harness.canonical_archive(after))
        before["future_array"] = [{"important": 1}]
        after = copy.deepcopy(before)
        after["future_array"][0]["important"] = 2
        with self.assertRaisesRegex(harness.Failure, "future_array"):
            harness.assert_same_archive(harness.canonical_archive(before), harness.canonical_archive(after))

    def test_archive_must_include_required_arrays(self):
        data = archive()
        del data["source_records"]
        with self.assertRaisesRegex(harness.Failure, "missing"):
            harness.canonical_archive(data)

    def test_only_reimport_allows_catalog_freshness_changes(self):
        before = archive()
        before["catalog"] = [{
            "id": "synthetic-track", "name": "Synthetic track", "image": None,
            "fetched_at": 10, "fields": {"name": {"source": "spotify", "at": 10}},
        }]
        after = copy.deepcopy(before)
        after["catalog"][0]["fetched_at"] = 20
        after["catalog"][0]["fields"] = {
            "name": {"source": "spotify", "at": 20},
            "image": {"source": "spotify", "at": 20},
        }
        harness.assert_idempotent_reimport(before, after)
        with self.assertRaisesRegex(harness.Failure, "catalog"):
            harness.assert_same_archive(harness.canonical_archive(before), harness.canonical_archive(after))
        for key, value in (("id", "different-track"), ("name", "Changed"), ("image", "changed")):
            changed = copy.deepcopy(after)
            changed["catalog"][0][key] = value
            with self.subTest(key=key), self.assertRaisesRegex(harness.Failure, "catalog"):
                harness.assert_idempotent_reimport(before, changed)
        after["observations"][0]["ms_played"] = 210000
        with self.assertRaisesRegex(harness.Failure, "observations"):
            harness.assert_idempotent_reimport(before, after)

    def test_replacement_reauthenticates_and_reimports_only_after_removal(self):
        test = harness.Harness("unix:///var/run/docker.sock")
        events = Mock()
        def start(suffix):
            events.start(suffix)
            return test.prefix + "-" + suffix
        with patch.object(test, "prepare"), \
                patch.object(test, "start", side_effect=start), \
                patch.object(test, "remove", side_effect=events.remove), \
                patch.object(test, "login", side_effect=events.login), \
                patch.object(test, "request", return_value=({}, None)) as request, \
                patch.object(test, "import_fixtures", side_effect=events.import_fixtures), \
                patch.object(test, "export", side_effect=[archive(), archive(), archive()]), \
                patch("builtins.print"):
            test.run()
        names = [invocation[0] for invocation in events.mock_calls]
        self.assertEqual(names, ["start", "login", "import_fixtures", "remove", "start", "login", "import_fixtures"])
        request.assert_any_call("/api/archive", expected=401)
        events.remove.assert_called_once_with("container", test.prefix + "-first")
        self.assertEqual(events.import_fixtures.call_args_list, [call(), call(repeated=True)])

    def test_logs_omit_secrets_and_archive_payloads_and_bound_output(self):
        text = '\n'.join([
            "Spoty Stats listening on 0.0.0.0:3005. Archive: /app/data/listening.db",
            "Error response from daemon: secret password=do-not-print",
            '{"observations":[{"raw_json":"do-not-print"}]}',
            "Spoty Stats health check failed.",
            "unrecognized sensitive application output",
        ])
        output = harness.safe_log(text, ("do-not-print",))
        self.assertIn("Spoty Stats listening", output)
        self.assertIn("health check failed", output)
        self.assertNotIn("do-not-print", output)
        self.assertNotIn("observations", output)
        self.assertNotIn("unrecognized sensitive", output)
        self.assertLessEqual(len(harness.safe_log(("ERROR: " + "a" * 1000 + "\n") * 1000)), 2400)


class BuildContextTests(unittest.TestCase):
    def test_context_copies_build_sources_without_environment_data_or_databases(self):
        with tempfile.TemporaryDirectory(prefix="spotystats-context-unit-") as directory:
            root = Path(directory)
            source, target = root / "source", root / "target"
            source.mkdir()
            target.mkdir()
            for name in harness.BUILD_FILES:
                (source / name).write_text("synthetic build input")
            for name in ("src", "public", "data"):
                (source / name).mkdir()
            (source / ".env").write_text("synthetic forbidden marker")
            (source / ".env.example").write_text("synthetic forbidden marker")
            (source / "data/archive.db").write_text("synthetic forbidden marker")
            (source / "src/.env.local").write_text("synthetic forbidden marker")
            (source / "src/example.db-wal").write_text("synthetic forbidden marker")
            (source / "src/index.ts").write_text("safe source")
            harness.copy_build_context(source, target)
            self.assertEqual((target / "src/index.ts").read_text(), "safe source")
            for path in (".env", ".env.example", "data", "src/.env.local", "src/example.db-wal"):
                self.assertFalse((target / path).exists(), path)

    def test_symlink_build_inputs_are_rejected(self):
        with tempfile.TemporaryDirectory(prefix="spotystats-context-unit-") as directory:
            root = Path(directory)
            source, target = root / "source", root / "target"
            source.mkdir()
            target.mkdir()
            (source / "Dockerfile").symlink_to(root / "outside")
            with self.assertRaisesRegex(harness.Failure, "symlinks"):
                harness.copy_build_context(source, target)


if __name__ == "__main__":
    unittest.main()
