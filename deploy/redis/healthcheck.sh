#!/bin/sh
set -eu
export REDISCLI_AUTH="$REDIS_PASSWORD"
[ "$(redis-cli --user spotystats --no-auth-warning PING)" = PONG ]
