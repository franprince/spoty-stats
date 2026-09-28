#!/usr/bin/env python3
"""Exercise the production Redis configuration with a dedicated disposable container."""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
IMAGE = "redis:8.6.7-alpine@sha256:ac2da09bc822f325a9f68f533120b86fa39c1b8db46b3aa7c1bbea7fdfd4fcba"
LABEL = "io.spoty-stats.redis-test"
name = "spoty-redis-test-" + uuid.uuid4().hex
env = dict(os.environ, REDIS_PASSWORD=secrets.token_hex(32))
created = False
image_created = False

def docker(*args, check=True):
    return subprocess.run(["docker", *args], cwd=ROOT, env=env, text=True,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=check)

try:
    if docker("image", "inspect", IMAGE, check=False).returncode:
        docker("pull", IMAGE)
    docker("build", "--label", LABEL + "=" + name, "-t", name, str(ROOT / "deploy/redis"))
    image_created = True
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = str(probe.getsockname()[1])
    command = ["run", "-d", "--name", name, "--label", LABEL + "=" + name,
               "--memory", "256m", "--pids-limit", "100", "--read-only",
               "--tmpfs", "/data", "--tmpfs", "/run/redis",
               "-p", "127.0.0.1:" + port + ":6379", "-e", "REDIS_PASSWORD", name]
    docker(*command)
    created = True
    for _ in range(100):
        if docker("exec", name, "/bin/sh", "/usr/local/bin/cache-healthcheck.sh", check=False).returncode == 0:
            break
        time.sleep(0.1)
    else:
        logs = docker("logs", "--tail", "30", name, check=False)
        diagnostic = (logs.stdout + logs.stderr).replace(env["REDIS_PASSWORD"], "[redacted]")
        import hashlib
        diagnostic = diagnostic.replace(hashlib.sha256(env["REDIS_PASSWORD"].encode()).hexdigest(), "[redacted]")
        print(diagnostic[-4000:])
        raise RuntimeError("Redis health check did not become ready.")
    port = docker("port", name, "6379").stdout.strip().rsplit(":", 1)[1]
    env["SPOTY_STATS_TEST_REDIS_URL"] = "redis://spotystats:" + env["REDIS_PASSWORD"] + "@127.0.0.1:" + port
    env["SPOTY_STATS_TEST_REDIS_CONTAINER"] = name
    result = subprocess.run(["bun", "--no-env-file", "test", "./tests/redis/integration.test.ts"],
                            cwd=ROOT, env=env)
    if result.returncode:
        raise RuntimeError("Redis integration tests failed.")
    print("Redis integration tests passed.")
finally:
    if created:
        labels = json.loads(docker("inspect", "--format", "{{json .Config.Labels}}", name).stdout)
        if labels.get(LABEL) == name:
            docker("rm", "-f", name)
            print("Removed the isolated Redis test container.")
        else:
            raise RuntimeError("Container ownership did not match; cleanup refused.")
    if image_created:
        labels = json.loads(docker("image", "inspect", "--format", "{{json .Config.Labels}}", name).stdout)
        if labels.get(LABEL) == name:
            docker("image", "rm", name)
            print("Removed the isolated Redis test image.")
