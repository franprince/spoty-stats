#!/bin/sh
set -eu
# Hex keeps the same secret safe in both an ACL hash and a connection URL.
case "${REDIS_PASSWORD:-}" in
  *[!0-9a-fA-F]*|'') echo 'REDIS_PASSWORD must contain 64 hexadecimal characters.' >&2; exit 1 ;;
esac
[ "${#REDIS_PASSWORD}" -eq 64 ] || { echo 'REDIS_PASSWORD must contain 64 hexadecimal characters.' >&2; exit 1; }
umask 077
mkdir -p /run/redis
chmod 755 /run/redis
password_hash=$(printf %s "$REDIS_PASSWORD" | sha256sum | cut -d ' ' -f 1)
{
  printf '%s\n' 'user default off'
  printf 'user spotystats on #%s ~spoty-stats:analytics:* +get +set +strlen +ping +hello +client|setinfo +client|setname\n' "$password_hash"
} > /run/redis/users.acl
chown redis:redis /run/redis/users.acl
exec /bin/setpriv --reuid redis --regid redis --clear-groups --nnp /usr/local/bin/redis-server /usr/local/etc/redis/redis.conf
