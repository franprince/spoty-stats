# Redis analytics cache verification

Status: Implemented and verified locally on 2026-09-28 on
`feat/redis-analytics-cache`. Live VPS deployment is pending.

## Final quality gates

`bun --no-env-file run ci` exited successfully after the final code changes:

| Check | Result |
| --- | --- |
| Bun server tests | 223 passed |
| UI tests | 139 passed across 19 files |
| Python script tests | 10 passed |
| Deployment harness unit tests | 35 passed |
| ESLint | Passed |
| TypeScript, Vite and video production builds | Passed |
| Production image persistence test | Healthy replacement preserved every archive array; reimport was idempotent |
| Real Redis integration tests | 7 passed on Bun 1.3.5 and the pinned Redis 8.6.7 image |

The persistence harness removed its five owned resources and reported zero
remaining. The Redis harness removed its isolated test container and image.

## Behavior covered

- Cold/warm response parity across all nine analytical endpoints; canonical
  defaults, authorization and validation before lookup.
- Committed changes from a separate SQLite connection, transaction rollback,
  catalog-specific invalidation and application namespace isolation.
- Writes racing cache reads, calculation, shared response completion and browser
  delivery; bounded retry, single flight and rejection of superseded responses.
- Worker responsiveness, queue/waiter limits, cancellation, deadlines and
  replacement of a stuck worker.
- Local-day rollover, historical reuse and nonempty latest-anchored reuse.
- Memory LRU limits, TTL, oversized bypass, binary Redis values, an 8 MiB payload,
  Redis eviction, outage fallback, recovery and stalled connection cleanup.
- Redis authentication, namespace-restricted ACLs and denial of administrative
  commands.
- Browser revision polling, mutation races, inactive byte limits, and private
  data removal on both unauthorized responses and expired-session responses.

Both deployment configurations passed Compose rendering checks with synthetic
credentials. Checks confirmed no published Redis port, read-only root filesystems,
configured memory limits and no archive volume attached to Redis. The overlay
retains the application's default network alongside the private cache network.

## Local timing sample

The combined HTTP handler, SQLite worker and real Redis test used 6,000 synthetic
events and a 124,337-byte report. It measured a 135 ms cold request and 0.73 ms
warm p95 over 30 requests, with process RSS of 254 MiB at measurement time.

This sample includes the local Redis round trip and response construction through
`app.handle`; it excludes full HTTP transport and browser rendering. It is not
a production capacity result or evidence of latency on the user's full archive.
The separate 8 MiB Redis test verifies payload round trips, not a response-time
guarantee.

## Deployment limits

The VPS, its available RAM, current Dokploy deployment mode and network have not
been inspected or changed. Measure headroom with the real archive and concurrent
imports/video work before choosing final production limits. The configured
128 MiB Redis dataset and 256 MiB container cap are initial deployment defaults,
not total application memory limits.

Use one application replica with the existing SQLite volume. Cache namespaces
persist across application restarts until server source changes (see the Redis
design); Redis itself has no persistent cache volume or durability requirement. With Redis disabled or unavailable, analytical
reads continue through the worker and bounded memory fallback.

See the [activation and rollback guide](../../deploy/REDIS.md).
