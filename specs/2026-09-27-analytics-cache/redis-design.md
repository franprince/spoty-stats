# Redis analytics cache on the VPS

Status: Implemented locally on 2026-09-28 after VPS confirmation and the user's
explicit “implement” request. Optional refinement was skipped. Full CI passed;
see [verification](validation.md). Live deployment is pending.

## Deployment assumptions

This extends the [analytics cache specification](spec.md), replacing its
memory-only result storage default with optional Redis. The worker, revision
consistency, browser freshness, and bounded execution requirements still apply.

The repo documents one Bun application on a VPS managed by Dokploy, with SQLite
in /app/data/listening.db. Both Application and Docker Compose modes are supported.
The user confirmed the target is a VPS. The live server, deployment mode,
available RAM, and network were not inspected; Dokploy remains the baseline
from the repository's deployment guide.

Place Redis on the same VPS as the app, reachable over a private container
network. Confirm the existing deployment mode and measure resource headroom
before applying production configuration.

## Intended behavior

SQLite remains authoritative. Redis holds disposable, successful analytical
response bodies. Hits avoid calculation and JSON serialization; misses compute
through the same bounded analytics worker with or without Redis.

Candidates are report, Stories, entity details, Activity, and all five Explore
calculations. Authorization precedes lookup. Auth, Spotify credentials, raw import
payloads, exports, videos, jobs, and chapter CRUD do not enter Redis. Chapter
analytical views reuse report calculations with explicit dates.

The earlier local benchmark recorded an approximately 8 MB Stories response
and 1.58 GiB end-of-run RSS. These are not VPS capacity measurements. Redis does
not remove the observation snapshot, cold calculation memory, or response
bandwidth. Avoid retaining duplicate full snapshots in HTTP and worker processes.

~~~mermaid
flowchart LR
  Browser[Authenticated browser] --> App[Bun HTTP server]
  App -->|validated lookup| Redis[(Private Redis)]
  App -->|miss or unavailable| Worker[Bounded analytics worker]
  Worker --> SQLite[(SQLite archive)]
  Worker -->|encoded response and source revision| App
  App -->|best-effort admission| Redis
~~~

## Isolation and freshness

Derive keys from a canonical tuple: algorithm version, calculation kind,
dependency revisions, validated arguments, and relevant local day. Hash argument
material so entity names and searches do not appear in keys. Hashing does not
protect cached values, which contain private listening information.

Prefix keys with spoty-stats:analytics:<code-fingerprint>:, a hash of
ANALYTICS_VERSION and every src/server and src/shared source file, so results
persist across restarts and server-unchanged releases while any server change,
including a rollback, uses its own namespace. Keys include the revision and
catalog lineages: random state tokens created per archive and rotated by a
SQLite trigger on every committed counter change. Different archives, database
replacements and restored backups therefore diverge on their next write, while
an unchanged restore still reuses identical results. Entries hold a format byte,
the uncompressed length and the gzip body (or raw JSON when compression was
skipped). Old namespaces expire without global flushes or key scans.

Read revision and catalog_revision together from SQLite. Imports, sync,
reconciliation, grouping, origin/era edits, and listening exclusions invalidate
through revision. Decorated responses also depend on catalog_revision.
Data writes and counters must commit atomically, including current origin,
era, and artwork helpers. TTL governs retention, never freshness.

The current working tree includes listening exclusions. Preserve exclusion-aware
analytical coverage separately from archive diagnostics. Preserve the full
chronological neighbor sequence used for skip/duration inference; removing
excluded rows before that calculation changes its meaning.

The worker reads dependencies and all calculation inputs in one read transaction,
including lazy catalog/context reads. Open its separate connection read-only
after main-process schema initialization; do not reuse the schema-writing
openDatabase() helper. Worker tests require disposable file-backed databases
because a separate :memory: connection cannot see the app's database.

Redis GET is asynchronous: recheck SQLite dependencies after a hit before serving
it. Recheck after worker computation too. Discard changed-stamp results, share one
retry across waiters, and return a retryable error under continued churn. Never
attach newer revision headers to older bytes. Capture time once per attempt and
pass it into calculations. Clock-dependent keys use the requested timezone,
replacing Stories' current UTC day key.

## Capacity and availability defaults

These budgets are proposals, conditional on measuring the actual VPS.

| Concern | Starting budget |
| --- | --- |
| Redis dataset | maxmemory 128mb; allkeys-lru |
| Redis container memory | 256 MiB; verify buffer/fragmentation headroom |
| Retention | One hour, set atomically with the value |
| Largest admitted result | 16 MiB; larger successful results bypass admission |
| Local fallback | 16 MiB encoded bytes, at most 32 entries |
| Worker | One calculation, eight queued keys, 32 waiters per key |
| Work deadline | 30 seconds including queueing |
| Redis operation deadline | Initially 200 ms on the same host; test large values |

Redis owns the primary serialized cache. The fallback admits results computed
while Redis is unavailable; it does not duplicate every Redis entry. Selection
and index caches retain the base specification's worker-local budgets.

Use an explicit app-owned Bun RedisClient. The repository runtime is Bun 1.3.5;
installed types expose getBuffer, expiring SET, and offline-queue controls.
Verify these against the production runtime in real integration tests because
current online docs may describe newer releases. See
[Bun Redis documentation](https://bun.com/docs/runtime/redis).

Unset Redis configuration uses memory storage. Unavailable Redis must not block
startup or fail liveness. Disable offline command queueing. Deadline handling
must retire stalled connections and release pending operations, not just race a
timer while commands accumulate. Bound pending commands and queued write bytes.
Use a cooldown and one recovery probe; a failed SET cannot fail a successful
calculation. Close client and worker on shutdown.

Record bounded aggregate availability, hits, misses, fallback use, latency,
response sizes, eviction, and queue pressure. Never log connection URLs,
credentials, search terms, raw keys, or response contents.

## Private service configuration

Use a dedicated Spoty Stats Redis service, separate from Dokploy's control-plane
Redis. Select and pin a supported Redis patch image/digest during implementation,
then test it with Bun 1.3.5.

An existing Dokploy Application needs a separately configured Redis database and
its internal URL in runtime-only REDIS_URL; it does not consume compose.yaml.
For Compose, attach Redis and the app to a private cache network while the app
retains proxy and outbound connectivity. Neither route publishes port 6379 or
adds an HTTP domain for Redis. See
[Dokploy internal connections](https://docs.dokploy.com/docs/core/databases/connection).

Require deployment-managed credentials and restrict the app to its namespace
and necessary commands. Preserve protected mode and verify the client handshake
against the ACL. Health checks authenticate without logging secrets or putting
them in command arguments. Redis is intended for trusted application clients;
network isolation and authentication both matter. See
[Redis security](https://redis.io/docs/latest/operate/oss_and_stack/management/security/).

Disable RDB snapshots and AOF using save "" and appendonly no for this disposable
cache. Do not mount the SQLite volume in Redis. Cache loss affects performance,
never archive durability. See
[Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/).

Maxmemory controls eviction, not total host RSS. Measure Redis overhead, worker,
imports, rendering, and Dokploy together before accepting the container limit.
Redis uses approximate LRU; the local fallback uses bounded LRU. See
[Redis eviction](https://redis.io/docs/latest/develop/reference/eviction/).

## Acceptance additions

In addition to the base specification:

- Enabled, disabled, unreachable, restarted, and memory-pressure Redis modes
  produce equivalent successful analytical bodies; liveness remains independent.
- Different archives and app restarts with equal revisions cannot collide.
  Abandoned namespaces expire without FLUSHDB or FLUSHALL.
- Writes during awaited reads/calculation cannot publish stale content as current.
  Include exclusion add/remove and catalog-only mutations.
- Real Redis tests cover authentication, binary responses, atomic TTL admission,
  eviction, slow connections, bounded retries, overload, and recovery.
  Use dedicated disposable services and temporary SQLite fixtures.
- Warm filter revisits skip aggregation/serialization. Measure Redis transfer
  separately for report-sized and Stories-sized payloads and health responsiveness
  during cold work. Performance targets remain unverified.
- Browser revision handling covers every affected query and preserves implemented
  loading/refresh behavior. Logout clears private client data.
- Deployment validation confirms a private Redis listener, original SQLite volume,
  one app replica, and successful app operation after Redis stops.

## Outstanding inputs

- Confirm live deployment mode and measure CPU/RAM headroom before deployment.
- Guidance-level preference was offered; no preference was supplied. Implementation
  proceeds with concise updates. The user explicitly authorized implementation.
