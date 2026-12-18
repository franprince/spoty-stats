#!/bin/sh
# Fingerprint the same application inputs in CI and in the Dokploy build.
set -eu
export LC_ALL=C
find src public package.json bun.lock Dockerfile build-id.sh vite.config.ts tsconfig*.json index.html share.html -type f -print0 |
  sort -z | xargs -0 sha256sum | sha256sum | cut -d ' ' -f1
