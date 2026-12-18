#!/usr/bin/env python3
"""Test production-container archive persistence using only synthetic local data.

Standard-library host-side harness: build the repository Dockerfile, import via
HTTP, replace one container on the same named volume, and compare archive arrays.
Every disposable resource has a generated name and ownership label. No repository
environment/data files enter the build context or the container.
"""

import argparse
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
import uuid


ROOT = Path(__file__).resolve().parents[2]
LABEL = "io.spoty-stats.persistence-test"
PUBLIC_URL = "http://persistence.test:3005"
PUBLIC_HOST = "persistence.test:3005"
OFFLINE_HOSTS = ("api.spotify.com", "accounts.spotify.com", "open.spotify.com", "i.scdn.co")
PROXY_VARIABLES = tuple(name for upper in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "FTP_PROXY")
                        for name in (upper, upper.lower()))
ARCHIVE_ARRAYS = {
    "observations", "imports", "import_observations", "source_records",
    "rejected_records", "catalog", "associations", "track_groups",
    "artist_groups", "artist_profiles",
}
BUILD_FILES = (
    "Dockerfile", ".dockerignore", "package.json", "bun.lock", "index.html",
    "share.html", "build-id.sh",
    "vite.config.ts", "tsconfig.json", "tsconfig.app.json", "tsconfig.node.json",
)


class Failure(RuntimeError):
    """A safe diagnostic, never an HTTP body or a Docker inspect dump."""


def require(condition, message):
    if not condition:
        raise Failure(message)


def local_endpoint(endpoint):
    """Only a local Unix socket is supported, including rootless Docker."""
    parsed = urlsplit(endpoint)
    require(
        parsed.scheme == "unix" and not parsed.netloc
        and parsed.path.startswith("/") and parsed.path != "/"
        and not parsed.query and not parsed.fragment
        and not any(c.isspace() for c in endpoint),
        "Refusing Docker endpoint: a local unix:/// socket is required.",
    )
    return endpoint


def safe_log(output, secrets_to_hide=()):
    """Allow only bounded startup/compiler/Docker diagnostics, not data dumps."""
    lines = []
    for line in output.splitlines()[-500:]:
        line = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", line)
        compiler = re.search(r"[\w./-]+\.tsx?\(\d+,\d+\): error TS\d+", line)
        if compiler:
            lines.append(compiler.group(0))
            continue
        for value in secrets_to_hide:
            if value:
                line = line.replace(value, "[redacted]")
        if re.search(r"password|cookie|token|authorization|secret|raw_json", line, re.I):
            continue
        if any(c in line for c in "{}[]"):
            continue
        if re.match(
            r"^(Spoty Stats listening on |Spoty Stats health check failed\.|"
            r"Error response from daemon:|permission denied |Cannot connect |"
            r"failed to |ERROR:|.*error TS\d+:)", line,
        ):
            lines.append(line[:240])
    return "\n".join(lines)[-2400:] or "(unrecognized or sensitive log lines omitted)"


def cli(args, *, env, timeout=30, check=True):
    try:
        result = subprocess.run(
            args, env=env, stdin=subprocess.DEVNULL, capture_output=True,
            text=True, timeout=timeout, check=False,
        )
    except subprocess.TimeoutExpired:
        raise Failure("Docker command exceeded its time limit.") from None
    except OSError:
        raise Failure("Cannot execute Docker; install the Docker CLI and start its local daemon.") from None
    if check and result.returncode:
        raise Failure("Docker command failed: " + safe_log(result.stdout + result.stderr))
    return result


def docker_environment():
    # Do not inherit proxy, application, Spotify, or remote builder variables.
    return {k: os.environ[k] for k in ("PATH", "HOME", "DOCKER_CONFIG", "XDG_RUNTIME_DIR")
            if k in os.environ}


def resolve_endpoint():
    env = docker_environment()
    context = os.environ.get("DOCKER_CONTEXT")
    if not context and os.environ.get("DOCKER_HOST"):
        return local_endpoint(os.environ["DOCKER_HOST"])
    if not context:
        context = cli(["docker", "context", "show"], env=env).stdout.strip()
    require(bool(context) and not context.startswith("-"), "Invalid Docker context name.")
    result = cli([
        "docker", "context", "inspect", "--format",
        "{{json .Endpoints.docker.Host}}", context,
    ], env=env)
    try:
        endpoint = json.loads(result.stdout)
        require(isinstance(endpoint, str), "Docker context has no endpoint.")
        return local_endpoint(endpoint)
    except (ValueError, TypeError):
        raise Failure("Docker context returned an invalid endpoint.") from None


def copy_build_context(source, destination):
    """Copy only build inputs; never traverse data, env files, or symlinks."""
    def copy(path, target):
        require(not path.is_symlink(), "Build inputs must not contain symlinks.")
        if path.is_dir():
            target.mkdir()
            for child in path.iterdir():
                if (child.name.startswith(".env") or child.name in {"data", "node_modules", ".git"}
                        or re.search(r"\.db(?:-(?:wal|shm))?$", child.name)):
                    continue
                copy(child, target / child.name)
        else:
            require(path.is_file(), "A required production build input is missing.")
            shutil.copyfile(path, target)

    for name in (*BUILD_FILES, "src", "public"):
        copy(source / name, destination / name)


def validate_mount(info, volume):
    mounts = info.get("Mounts", [])
    require(len(mounts) == 1, "Expected exactly one persistent mount at /app/data.")
    mount = mounts[0]
    require(mount.get("Destination") == "/app/data", "Missing persistent mount at /app/data.")
    require(mount.get("Type") == "volume" and mount.get("Name") == volume,
            "Persistent mount uses the wrong named volume.")
    require(mount.get("RW") is True, "Persistent mount must be read/write.")
    config = info.get("Config", {})
    env = dict(entry.split("=", 1) for entry in config.get("Env", []) if "=" in entry)
    path = PurePosixPath(env.get("DB_PATH", ""))
    require(path == PurePosixPath("/app/data/listening.db") and ".." not in path.parts,
            "DB_PATH must be /app/data/listening.db inside the persistent mount.")
    require(env.get("HOST") == "0.0.0.0", "Production HOST must be 0.0.0.0.")
    require(env.get("PORT") == "3005" and env.get("NODE_ENV") == "production",
            "Production PORT/NODE_ENV do not match the container contract.")
    require(env.get("PUBLIC_URL") == PUBLIC_URL, "Unexpected test public origin.")
    require(not env.get("SPOTIFY_CLIENT_ID") and not env.get("VITE_SPOTIFY_CLIENT_ID"),
            "Spotify must remain disabled in the fixture container.")
    require(config.get("Healthcheck", {}).get("Test") == ["CMD", "bun", "src/server/healthcheck.ts"],
            "The production image health check is missing or overridden.")


def validate_network(info, network):
    # Docker does not publish ports on an internal-only network. A dedicated
    # bridge preserves the real published-port path; loopback DNS and explicit
    # provider mappings keep all application provider hostnames offline.
    config = info.get("HostConfig", {})
    env = dict(entry.split("=", 1) for entry in info.get("Config", {}).get("Env", []) if "=" in entry)
    require(not any(env.get(name) for name in PROXY_VARIABLES), "Fixture must not inherit proxy settings.")
    require(config.get("Dns") == ["127.0.0.1"], "Fixture DNS must not use external resolvers.")
    require(set(config.get("ExtraHosts") or []) == {host + ":127.0.0.1" for host in OFFLINE_HOSTS},
            "Fixture Spotify hosts must resolve only to container loopback.")
    networks = info.get("NetworkSettings", {}).get("Networks", {})
    require(set(networks) == {network}, "Container has an unexpected network attachment.")
    bindings = info["NetworkSettings"].get("Ports", {}).get("3005/tcp") or []
    require(len(bindings) == 1 and bindings[0].get("HostIp") == "127.0.0.1",
            "Test HTTP port must be published only on loopback.")
    port = int(bindings[0].get("HostPort", "0"))
    require(0 < port <= 65535, "Invalid dynamically assigned HTTP port.")
    return port


def fixtures():
    track_id = "p" * 22
    base = {
        "master_metadata_track_name": "Synthetic persistence track",
        "master_metadata_album_artist_name": "Synthetic artist",
        "master_metadata_album_album_name": "Synthetic album",
        "spotify_track_uri": "spotify:track:" + track_id,
        "fixture_provenance": "offline deployment regression",
    }
    return [
        ("synthetic-extended.json", [
            {**base, "ts": "2026-01-01T12:00:00Z", "ms_played": 0, "skipped": True},
            {**base, "ts": "2026-01-01T12:01:00Z", "ms_played": 1500, "skipped": False},
            None,  # Rejected source-row provenance must persist too.
        ], 2),
        ("synthetic-recent.json", [{
            "played_at": "2026-02-01T12:00:00Z",
            "track": {
                "id": track_id, "uri": "spotify:track:" + track_id,
                "name": "Synthetic persistence track", "duration_ms": 210000,
                "artists": [{"id": "a" * 22, "name": "Synthetic artist"}],
                "album": {"id": "b" * 22, "name": "Synthetic album", "images": []},
            },
        }], 1),
    ]


def canonical_archive(archive):
    require(isinstance(archive, dict) and archive.get("format") == "spoty-stats-archive",
            "Export did not return an archive.")
    require(ARCHIVE_ARRAYS <= archive.keys(), "Export is missing required archive arrays.")
    require(all(isinstance(archive[k], list) for k in ARCHIVE_ARRAYS), "Malformed archive arrays.")
    # Compare every exported array, including future arrays. Operational state and
    # exported_at are deliberately not compared; nested fields remain exact.
    result = {"format": archive["format"], "version": archive.get("version")}
    result.update({k: sorted(json.dumps(row, sort_keys=True, separators=(",", ":")) for row in v)
                   for k, v in archive.items() if isinstance(v, list)})
    return result


def assert_same_archive(before, after):
    changed = sorted(k for k in before.keys() | after.keys() if before.get(k) != after.get(k))
    require(not changed, "Archive changed in fields: " + ", ".join(changed))


def assert_idempotent_reimport(before, after):
    """History/decisions stay exact; passive catalog ingestion refreshes provenance."""
    def comparable(archive):
        value = dict(archive)
        # importHistory deliberately revisits recent API metadata on reimport,
        # updating fetched_at and backfilling field provenance. This exception
        # applies only AFTER reimport, never to the container replacement check.
        value["catalog"] = [{k: v for k, v in item.items() if k not in {"fetched_at", "fields"}}
                            for item in archive["catalog"]]
        return canonical_archive(value)
    assert_same_archive(comparable(before), comparable(after))


class Harness:
    def __init__(self, endpoint, image=None, health_timeout=120):
        self.endpoint = local_endpoint(endpoint)
        self.prefix = "spotystats-persistence-" + uuid.uuid4().hex
        self.password = secrets.token_urlsafe(32)
        self.image = image or self.prefix + "-image:local"
        require(bool(self.image) and not self.image.startswith("-"), "Invalid prebuilt image reference.")
        self.prebuilt = image is not None
        self.health_timeout = health_timeout
        self.resources = []
        self.cleaned = []
        self.volume = self.prefix + "-volume"
        self.network = self.prefix + "-network"
        self.cookie = ""
        self.port = None

    def docker(self, *args, timeout=30, check=True):
        env = docker_environment()
        env["APP_PASSWORD"] = self.password  # Passed by name, never in argv/logs.
        return cli(["docker", "--host", self.endpoint, *args], env=env, timeout=timeout, check=check)

    def inspect(self, kind, name, missing_ok=False):
        result = self.docker(kind, "inspect", name, check=False)
        if result.returncode:
            if missing_ok and re.search(r"no such (?:\w+|object)|not found", result.stderr, re.I):
                return None
            raise Failure("Cannot inspect the exact test resource: " + kind)
        try:
            objects = json.loads(result.stdout)
            require(isinstance(objects, list) and len(objects) == 1, "Unexpected Docker inspect result.")
            return objects[0]
        except (ValueError, TypeError):
            raise Failure("Invalid Docker inspect response.") from None

    def reserve(self, kind, name):
        require(name.startswith(self.prefix + "-"), "Refusing a resource outside this test run.")
        require(self.inspect(kind, name, missing_ok=True) is None, "Generated test name already exists.")
        # Record before creation so finally can recover a timed-out create.
        self.resources.append((kind, name))

    def owned(self, kind, name, missing_ok=False):
        require((kind, name) in self.resources and name.startswith(self.prefix + "-"),
                "Refusing an untracked cleanup target.")
        info = self.inspect(kind, name, missing_ok=missing_ok)
        if info is None:
            return None
        labels = info.get("Config", {}).get("Labels") if kind in {"container", "image"} else info.get("Labels")
        require(isinstance(labels, dict) and labels.get(LABEL) == self.prefix,
                "Refusing cleanup/access: test ownership label does not match.")
        return info

    def remove(self, kind, name):
        info = self.owned(kind, name, missing_ok=True)
        if info is not None:
            target = info["Id"] if kind in {"container", "network"} else name
            if kind == "container":
                self.docker("container", "stop", "--time", "15", target)
                # Re-check ownership after stopping, before deleting.
                self.owned(kind, name)
            self.docker(kind, "rm", target)
            require(self.inspect(kind, name, missing_ok=True) is None, "Resource still exists after removal.")
            self.cleaned.append((kind, name))
        self.resources.remove((kind, name))

    def cleanup(self):
        errors = []
        for kind, name in reversed(self.resources.copy()):
            try:
                self.remove(kind, name)
            except Failure as error:
                errors.append(f"{kind} {name}: {error}")
        return errors

    def prepare(self):
        self.docker("version", "--format", "{{.Server.Version}}")
        if not self.prebuilt:
            self.reserve("image", self.image)
            with tempfile.TemporaryDirectory(prefix=self.prefix + "-build-") as directory:
                copy_build_context(ROOT, Path(directory))
                print("Building production image from a source-only context.", flush=True)
                self.docker(
                    "build", "--builder", "default", "--target", "runtime",
                    "--label", f"{LABEL}={self.prefix}", "--tag", self.image,
                    *(arg for name in PROXY_VARIABLES for arg in ("--build-arg", name + "=")),
                    directory, timeout=600,
                )
        image = self.inspect("image", self.image)
        require(not image.get("Config", {}).get("Volumes"),
                "Image-declared anonymous volumes are unsupported; only the labeled test volume is allowed.")
        self.image_id = image["Id"]  # Replacement uses the exact same image.
        for kind, name, flags in (
            ("network", self.network, ["--driver", "bridge"]),
            ("volume", self.volume, []),
        ):
            self.reserve(kind, name)
            self.docker(kind, "create", *flags, "--label", f"{LABEL}={self.prefix}", name)
            self.owned(kind, name)
        require(self.owned("network", self.network).get("Driver") == "bridge",
                "Fixture network must use the local bridge driver.")

    def start(self, suffix):
        require(not any(kind == "container" for kind, _ in self.resources),
                "Only one fixture container may exist at a time.")
        name = self.prefix + "-" + suffix
        self.reserve("container", name)
        self.docker(
            "container", "create", "--name", name, "--label", f"{LABEL}={self.prefix}",
            "--network", self.network, "--publish", "127.0.0.1::3005", "--pull", "never",
            "--dns", "127.0.0.1",
            *(arg for host in OFFLINE_HOSTS for arg in ("--add-host", host + ":127.0.0.1")),
            "--mount", f"type=volume,source={self.volume},target=/app/data",
            "--env", "APP_PASSWORD", "--env", "PUBLIC_URL=" + PUBLIC_URL,
            "--env", "SPOTIFY_CLIENT_ID=", "--env", "VITE_SPOTIFY_CLIENT_ID=",
            *(arg for name in PROXY_VARIABLES for arg in ("--env", name + "=")),
            self.image_id,
        )
        validate_mount(self.owned("container", name), self.volume)
        self.docker("container", "start", name)
        deadline = time.monotonic() + self.health_timeout
        while time.monotonic() < deadline:
            info = self.owned("container", name)
            state = info.get("State", {})
            health = state.get("Health", {}).get("Status")
            require(state.get("Running") is True, "Fixture container exited before becoming healthy.")
            require(health != "unhealthy", "Production image health check reports unhealthy.")
            if health == "healthy":
                validate_mount(info, self.volume)
                self.port = validate_network(info, self.network)
                return name
            time.sleep(1)
        raise Failure("Timed out waiting for the image's actual Docker health check.")

    def request(self, path, method="GET", body=None, expected=200, authenticated=True, host=PUBLIC_HOST):
        headers = {"Host": host, "Origin": PUBLIC_URL}
        if authenticated and self.cookie:
            headers["Cookie"] = self.cookie
        payload = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(body).encode()
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        try:
            connection.request(method, path, body=payload, headers=headers)
            response = connection.getresponse()
            data = response.read(1024 * 1024 + 1)
            require(len(data) <= 1024 * 1024, "Synthetic HTTP response exceeded its size limit.")
            decoded = json.loads(data)
            detail = ""
            if response.status != expected and isinstance(decoded, dict) and isinstance(decoded.get("error"), str):
                detail = " " + safe_log("ERROR: " + decoded["error"], (self.password, self.cookie))
            require(response.status == expected,
                    f"{method} {path}: expected HTTP {expected}, received {response.status}." + detail)
            return decoded, response.getheader("Set-Cookie")
        except (OSError, ValueError, http.client.HTTPException):
            raise Failure("Local fixture HTTP request failed or returned invalid JSON.") from None
        finally:
            connection.close()

    def login(self):
        self.request("/api/archive", expected=401, authenticated=False)
        result, cookie = self.request("/api/session", "POST", {"password": self.password}, authenticated=False)
        require(result.get("authenticated") is True and bool(cookie), "Synthetic login failed.")
        parsed = SimpleCookie()
        parsed.load(cookie)
        require("spoty_session" in parsed, "Login did not provide an archive session.")
        self.cookie = "spoty_session=" + parsed["spoty_session"].value

    def import_fixtures(self, repeated=False):
        for name, data, count in fixtures():
            result, _ = self.request("/api/import", "POST", {"name": name, "data": data})
            require(result.get("inserted") == (0 if repeated else count), "Unexpected synthetic import count.")
            require(result.get("already_imported") is repeated, "Synthetic reimport is not idempotent.")

    def export(self):
        archive, _ = self.request("/api/export")
        return archive

    def run(self):
        self.prepare()
        first = self.start("first")
        print("First container healthy; checking routing/auth and importing synthetic history.", flush=True)
        self.request("/api/health", authenticated=False)
        self.request("/api/health", expected=403, authenticated=False, host="127.0.0.1:3005")
        self.login()
        self.import_fixtures()
        archive = self.export()
        before = canonical_archive(archive)
        observations = archive["observations"]
        require(len(observations) == 3, "Synthetic observations were lost or duplicated.")
        extended = [row for row in observations if row["source"] == "extended"]
        recent = [row for row in observations if row["source"] == "recent"]
        require(sorted(row["ms_played"] for row in extended) == [0, 1500]
                and all(row["track_duration_ms"] is None for row in extended),
                "Zero/partial listened time was altered or catalog duration fabricated.")
        require(len(recent) == 1 and recent[0]["ms_played"] is None
                and recent[0]["track_duration_ms"] == 210000,
                "Unknown recent listening time was conflated with track duration.")
        require(len(archive["rejected_records"]) == 1 and len(archive["source_records"]) == 4,
                "Synthetic source/rejection provenance is incomplete.")
        self.remove("container", first)
        print("First container removed; replacing it on the same volume and image.", flush=True)
        self.start("replacement")
        self.request("/api/archive", expected=401)  # Old process session must expire.
        self.login()
        assert_same_archive(before, canonical_archive(self.export()))
        print("Replacement preserved every archive array exactly; checking safe reimport.", flush=True)
        self.import_fixtures(repeated=True)
        assert_idempotent_reimport(archive, self.export())
        print("PASS: healthy replacement preserved all archive arrays; reimport is idempotent.", flush=True)

    def diagnostics(self):
        for kind, name in self.resources:
            if kind != "container":
                continue
            try:
                info = self.owned(kind, name, missing_ok=True)
                if info is None:
                    continue
                state = info.get("State", {})
                health = state.get("Health", {}).get("Status", "missing")
                print(f"Fixture status: running={state.get('Running') is True}, health={health}", file=sys.stderr)
                result = self.docker("container", "logs", "--tail", "30", name, check=False)
                print(safe_log(result.stdout + result.stderr, (self.password, self.cookie)), file=sys.stderr)
            except Failure:
                print("Fixture diagnostics unavailable; ownership/access could not be verified.", file=sys.stderr)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", help="Use an existing local production image; never delete it or pull it.")
    parser.add_argument("--health-timeout", type=int, default=120, help="Health deadline per container, in seconds (1-600).")
    args = parser.parse_args(argv)
    if not 1 <= args.health_timeout <= 600:
        parser.error("--health-timeout must be between 1 and 600 seconds")
    harness = None
    failed = False
    def interrupt(_signum, _frame):
        raise KeyboardInterrupt
    previous = signal.signal(signal.SIGTERM, interrupt)
    try:
        harness = Harness(resolve_endpoint(), args.image, args.health_timeout)
        print("Test run: " + harness.prefix, flush=True)
        harness.run()
    except (Failure, KeyboardInterrupt) as error:
        failed = True
        print("FAIL: " + (str(error) or "interrupted"), file=sys.stderr)
        if harness:
            harness.diagnostics()
    finally:
        if harness:
            errors = harness.cleanup()
            for error in errors:
                print("Cleanup refused/failed: " + error, file=sys.stderr)
            failed = failed or bool(errors)
            print(f"Cleaned {len(harness.cleaned)} owned resources; {len(harness.resources)} remaining.", flush=True)
        signal.signal(signal.SIGTERM, previous)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
