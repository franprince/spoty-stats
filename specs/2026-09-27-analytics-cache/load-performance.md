# End-to-end loading follow-up

Status: Implemented locally; production rollout pending. The user reported continued production slowness and
authorized investigation and fixes on 2026-09-28. Continue the approved cache
work; the previous refinement choice remains declined.

Production evidence: cold all-time report took 15.4 s; Stories 9.4 s. Warm
responses still transferred 8.22 MB for Stories with no compression. Equivalent
Buenos Aires timezone names caused separate calculations. The browser also
waited for the full report before mounting Stories or Activity, and fetched the
report on the data-management page.

Plan: remove unnecessary report dependencies for independent pages; compress
large analytical responses asynchronously with bounded reuse; cache and compress
versioned static assets; canonicalize the Buenos Aires timezone aliases; profile and reduce
repeated cold calculation work while preserving output. Load Insights aggregation only on its tab. Keep private responses
no-store and preserve authentication, revision checks, bounded queues and caches.
Extend result retention where revision checks already guarantee freshness.
Cross-restart persistence remains outside this bounded fix.

Acceptance: Stories/Activity request their own data without a report round trip;
data management starts no report; gzip and identity decode identically; gzip
negotiation respects refusals; aliases share results; mutations still invalidate;
real-archive cold output matches baseline apart from canonical timezone spelling.
Validate production-like HTTP transfer locally, plus regression tests, lint, build
and deployment checks. Production measurements after rollout require deployment.

- [x] Remove unnecessary browser report requests and waits.
- [x] Compress analytical and static responses with bounded caching.
- [x] Canonicalize timezone aliases and extend unchanged-result retention.
- [x] Profile and optimize cold calculations; compare exact outputs.
- [x] Complete relevant regression tests and quality gates.
- [x] Record benchmark results and deployment limitations.

## Validation (2026-09-28)

Local Bun 1.3.5, disposable SQLite backup of the real archive, no Spotify calls.
The original database was opened read-only to create the backup. A baseline
source snapshot from main and the changed source used the same copy. These are
one-shot calculation samples, not production percentiles or browser-rendering
timings; CPU/memory and network differences will affect the VPS.

| Cold path | Before | After |
| --- | ---: | ---: |
| Overview dashboard | 5,462 ms | 3,215 ms |
| Direct Stories (including old report dependency) | 8,362 ms | 4,900 ms |

Full reports and Stories remained deeply equal to the saved baseline. Dashboard
responses matched every original field except the intentionally omitted Insights.
The full report endpoint remains compatible. CPU profile export failed in this
Bun build, so the investigation used isolated phase timings instead.

A loopback HTTP run with the file-backed worker and 30 sequential warm requests
per view measured:

| View | Raw JSON bytes | Gzip bytes | Warm p50 / p95 |
| --- | ---: | ---: | ---: |
| Dashboard | 513,084 | 86,798 | 0.62 / 1.56 ms |
| Stories | 8,074,930 | 1,449,756 | 1.07 / 1.57 ms |

Health p95 during cold calculations was below 0.6 ms. Cache counters were two
calculations, 62 hits, no revision discards. Observed process RSS was 1,229 MiB
including the analytics worker/snapshot and temporary allocations; the compressed
cache's byte limit is not a total process memory limit. Redis was not used for
this loopback run.

Regression coverage includes dashboard/full-report parity, distinct cache keys,
Buenos Aires alias reuse, gzip/identity parity and refusal, bounded compression,
revision invalidation, static caching/HEAD/path validation, independent Stories/
Activity loading and deferred Insights. The full test suite, lint and production
build passed. The pre-push hook additionally requires Docker persistence and real
Redis integration checks.

Deploy the application build normally with the existing archive volume and Redis
settings. No proxy configuration or data migration is needed. Confirm compressed
responses in production and repeat cold/warm measurements after rollout. Revert
the build to roll back. App/Redis restarts and LRU eviction can still require cold
calculations; this change does not introduce persistence across restarts.
