# Redis analytics cache on a VPS

Spoty Stats can cache successful reports, Stories, Activity, entity details and
Explore results in a dedicated Redis service. SQLite remains the archive. Redis
is optional: without REDIS_URL, or during an outage, results use a bounded local
cache. Cold calculations run in an analytics worker in either mode.

The implementation uses a 128 MiB Redis dataset, approximate LRU eviction,
seven-day retention, a 16 MiB entry limit, and a 16 MiB local fallback. Redis has
a provisional 256 MiB container memory limit. These are cache budgets, not total
application memory guarantees. Check VPS headroom with analytics, imports and
video rendering before deploying. Keep one app replica and the existing SQLite
volume. App restarts intentionally start a new cache namespace. Revisions are
checked on every read, so extended retention cannot serve obsolete calculations.

Large analytical responses use gzip when accepted, with up to 8 MiB of locally
cached compressed representations and two concurrent compression jobs (32 MiB
of input). Private JSON remains `Cache-Control: no-store`. Hashed public assets
are compressed and browser-cacheable; HTML revalidates. No proxy change is needed.
Overview, Rankings and Explore skip Insights aggregation; Stories and Activity
start their own requests without first loading the dashboard.

## Existing Dokploy Application

An Application ignores the root compose.yaml. Keep the existing application and
its /app/data mount.

1. Create a separate **Docker Compose** service from this repository. Select
   deploy/redis/compose.yaml as its file, with Compose mode rather than Stack.
   Use the repository-relative paths resolved by that Compose file.
2. In the new service's environment, set DOKPLOY_NETWORK to the actual existing
   Application network name. Confirm it in the Application/network settings;
   do not guess it. Set REDIS_PASSWORD to a newly generated 64-character hex
   secret (generate with openssl rand -hex 32). Store it in Dokploy's environment,
   never in git or a build argument.
3. Deploy Redis and wait for its image health check to pass. Its internal alias
   is spoty-stats-redis. Do not configure a domain or published port.
4. In the Spoty Stats Application runtime environment, set REDIS_URL to
   redis://spotystats:<the-same-hex-secret>@spoty-stats-redis:6379.
5. Deploy the application build with its existing Dockerfile, persistent volume,
   one replica, and stop-first update order.

The named alias must be unique on that network. Use a different alias and URL if
another installation already uses it. The Redis service must share a network
reachable by the Application; an unrelated Compose network cannot resolve it.
Dokploy documents [internal database connections](https://docs.dokploy.com/docs/core/databases/connection).

## Existing root Docker Compose deployment

Set REDIS_PASSWORD in deployment secrets, then use the optional overlay:

~~~sh
docker compose -f compose.yaml -f compose.redis.yaml up -d --build
~~~

Configure Dokploy's Compose invocation to use both files if deploying there.
The overlay supplies REDIS_URL automatically, gives Redis a private internal
network, and retains the app's default network for proxy and Spotify access.
It does not require Redis to be healthy before starting the app.

For a separately provisioned private Redis, use the base compose.yaml alone and
set REDIS_URL. Use rediss:// with certificate verification for TLS endpoints.
A VPS with both services on one host can use the isolated container network.

## Security and operation

The custom image pins Redis 8.6.7 by digest. It generates an ACL from the runtime
secret in tmpfs and runs Redis as its unprivileged user. The default Redis user is
disabled; the app can read/write only spoty-stats:analytics:* and cannot flush
databases or change configuration. Credentials are absent from command arguments
and logs. The health check authenticates through its process environment.

Redis snapshots and AOF are disabled. Redis has no archive mount or persistent
cache volume. Restarting Redis loses only cached calculations. Do not use
Dokploy's own internal Redis for this application or publish port 6379.
See [Redis security](https://redis.io/docs/latest/operate/oss_and_stack/management/security/).

## Verify and roll back

- Sign in and load a report, Stories, and Explore. Revisit the same filters.
  Analytical responses have X-Analytics-Cache: hit after a stored result is reused.
  X-Analytics-Revision and optional X-Analytics-Catalog-Revision identify their
  dependencies; responses retain Cache-Control: no-store.
- Inspect the authenticated /api/analytics/cache-status endpoint for bounded
  aggregate hit/miss, failure, fallback and worker counters. It contains no keys,
  URLs, search strings or listening records.
- Import a small test export or make an ordinary owner edit; verify the changed
  view appears immediately. Other tabs/browsers detect changes through a small
  revision check every 30 seconds while visible.
- Stop only the dedicated Redis service. The application health check and
  analytical reads should still succeed through the fallback; restart Redis and
  verify new results enter Redis again.
- Confirm Redis has no published host ports and monitor container memory. The
  dataset limit excludes some overhead; increase measured headroom if necessary.

To disable Redis, remove REDIS_URL and redeploy the app. For the overlay, revert
to the base Compose configuration with REDIS_URL unset. Keep the same SQLite
volume. Once the app is healthy in memory mode, the dedicated cache service can
be stopped or removed. Never remove the archive volume.

No live VPS settings were inspected or changed while implementing this feature.

## Local verification

~~~sh
bun run test
bun run lint
bun run build
docker pull redis:8.6.7-alpine@sha256:ac2da09bc822f325a9f68f533120b86fa39c1b8db46b3aa7c1bbea7fdfd4fcba
bun run test:redis
~~~

The Redis harness builds only the four non-secret deployment files, generates
a test password, publishes a loopback-only port, and removes its labeled test
container/image on completion. It tests ACLs, binary data, TTLs, eviction, outages,
recovery, and stalled sockets on the pinned Bun runtime. Server tests use
in-memory or temporary file-backed archives and also verify worker execution,
revision races, cancellation, queue bounds, and authorization.
