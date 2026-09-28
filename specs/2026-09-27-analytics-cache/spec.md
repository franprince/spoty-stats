# Analytics cache

Status: Implemented locally on 2026-09-28; full CI passed and live VPS deployment is pending. See [verification](validation.md), [implementation plan](implementation_plan.md), [tasks](tasks.md), and [Redis deployment design](redis-design.md).

## Problem and evidence before implementation

Repeated calculations slow navigation and filtering as the archive grows.
The current application is a single-owner Bun server with SQLite, separate
import/export processes, and React Query in the browser.

- src/server/analytics/engine.ts retains one observation snapshot and six report
  entries, evicted by insertion order rather than recent use. Its select()
  builds the dashboard and insights even when Activity, details or Explore
  only need selected observations.
- src/server/explore.ts has no result cache. Context rereads extended raw records;
  journeys rebuild artist groupings for each search.
- src/server/listening-stories.ts retains only the last result. Its date key uses
  UTC while report filtering uses the requested timezone.
- src/main.tsx sets a 30-second client stale time. src/App.tsx polls the report
  every minute. Import completion invalidation currently omits Explore and Stories.

One sequential timing sample on 2026-09-27 used Bun 1.3.5 and a temporary SQLite
backup of the local archive: 186,445 effective events, music, all time, latest
anchor, America/Argentina/Buenos_Aires. The source was opened read-only; missing
current-schema tables were initialized only in the disposable copy. Existing
calculators were called directly, without network or browser rendering.

| Calculation | First calculation | Immediate repeat |
| --- | ---: | ---: |
| Dashboard report | 3,230 ms | 0.31 ms |
| Stories, after dashboard | 2,719 ms | 0.09 ms |
| Explore rediscovery | 182 ms | 176 ms |
| Explore journeys | 70 ms | 75 ms |
| Explore context | 657 ms | 611 ms |

Returning to all-time Stories after another filter took 2,505 ms. Stories JSON
was 8,074,930 bytes; serialization alone took 41–51 ms even on a computation hit.
The report was 472,124 bytes. End-of-run RSS was about 1,582 MiB, including
temporary allocations; this does not measure retained cache size. These are
exploratory observations, not production latency, percentiles or a CPU profile.

## Goals and scope

Reuse work across navigation, filter revisits and concurrent requests. Keep HTTP
responsive during cold calculations. Preserve counting, skip, grouping,
reconciliation, timezone, unknown-duration and privacy rules exactly.

Initial scope: report, entity details, Activity pages, all five Explore analytical
endpoints, and Stories. Existing video previews/jobs retain their frozen-snapshot
semantics. Chapter CRUD, auth, archive diagnostics, progress and external metadata
requests retain their separate behavior.

Assumptions: one HTTP server per archive; server restart may clear caches; local
mutations refresh affected views immediately; background/other-browser changes
may take up to 30 seconds to be detected while the page is visible. These are
design defaults, not confirmed user preferences.

The original design used application memory for the initial release. On
2026-09-28, the user requested Redis implementation planning. The
[Redis design amendment](redis-design.md) implements optional private Redis result
storage with a bounded memory fallback and records unconfirmed VPS assumptions.
Cross-restart result reuse and incremental historical rollups remain deferred.

## Architecture

~~~mermaid
flowchart TD
  UI[React Query: previously fetched views] --> HTTP[Authenticated read request]
  HTTP --> LRU[Bounded Redis or memory result cache]
  LRU -->|valid hit| Response[Response with source revision]
  LRU -->|miss: join or enqueue| Worker[One analytics worker]
  Worker --> Snapshot[Shared snapshot and bounded selections]
  Snapshot --> DB[(SQLite archive)]
  Worker -->|version-checked result| LRU
  UI --> Version[Lightweight revision check]
  Version --> DB
~~~

The HTTP process owns cache coordination and the in-flight request map. Optional
Redis owns serialized results; a bounded memory store serves disabled/outage mode.
One worker owns analytical reads, snapshots and derived indexes. Send calculation
descriptors into it and transfer encoded result bytes out; never copy the archive
between processes. Cache instances belong to one app/database instance, including
tests. Authorization must run before lookup.

### Separate selection from aggregation

Separate snapshot loading, filtered row selection and endpoint aggregation.
Explore, history and details must select rows without building a full report.
Dashboard consumers retain their existing full report output.

Reuse one current observation snapshot per worker. Cache selections as row
references/indices, not cloned observations. Share bounded timezone calendars and
full-history artist indexes for journey searches. Context may retain only its six
allowlisted fields per event within the index budget, never raw JSON or IP data.
Evict/reconstruct indexes as needed. Coverage still uses all effective records;
reports still use statistical records.

### Keys and dependencies

Use a stable typed tuple:

    [algorithmVersion, calculation, dependencyStamp, canonicalArguments, clockKey]

The cache instance provides archive isolation. An explicit algorithm/output
version changes when relevant logic changes. Read the existing state counters
in one query: revision (R) and catalog_revision (C). Preserve their public meaning
and optimistic-edit checks; introduce narrower revision domains only if later
measurements justify the extra mutation contracts.

| Product | Dependencies | Meaningful arguments |
| --- | --- | --- |
| Snapshot, selection, numeric report | R | Normalized filters for selection/report |
| Decorated report, entity, Activity | R + C | Filters; kind/key; search, offset, limit |
| Stories | R + C | Filters; mapping/algorithm version |
| Explore comparison | R | Timezone, content, minimum duration, both explicit periods |
| Explore rediscovery | R | Timezone; full statistical music history |
| Explore journeys | R | Timezone, content, artist key, normalized search |
| Explore coverage | R | Timezone, year; all effective records |
| Explore context | R | Selected filters; allowlisted extended context |

Validate before lookup; normalize defaults and search using existing semantics.
Rediscovery and journeys currently ignore dashboard date/minimum-duration filters
and use full statistical history. Preserve this behavior. Do not merge distinct
entity identities. Full-response keys must retain any echoed request fields, even
when internal computation keys can omit them, so cached reports echo the correct
filters.

Capture time once per request. Include the requested timezone's local day only
when output depends on today, including latest-anchored relative ranges with no
eligible events. All-time, explicit-date and nonempty latest-anchored results
remain reusable across midnight. Test both sides of UTC and DST boundaries.

### Invalidation and consistency

Revisions determine freshness; expiry is only retention. Data and its invalidating
counter must commit together:

| Change | Invalidation |
| --- | --- |
| Import, sync insertion, reconciliation, restore | R; C for applicable catalog changes |
| Artist/track grouping, preferred artist profile | R; preserve applicable C changes |
| Catalog enrichment, display association, artwork | C |
| Artist origin or era label save/delete | R for this release |
| Chapter save/delete | Chapters query; chapter reports use explicit dates |
| Auth, job progress, empty polling attempt | None unless source/catalog data changes |

Origin/era edits, artwork overrides, and display-association selection now commit
data and their revision inside one transaction. Imports/restores and existing
group/exclusion helpers retain their transaction contracts. Rollbacks publish no
revisions. Conservative invalidation on supported no-op writes remains acceptable.

The worker reads the stamp and all database-dependent inputs in one explicit
read transaction. Initially keep the calculation inside it to cover lazy catalog
and context reads, bounded by the work deadline. Immutable input extraction can
later shorten that transaction. Publish snapshots only after successful loading;
failed calculations must never leave a partial cache marked current.

After computation, the HTTP process compares current dependencies with the source
stamp. If changed, discard and retry once; continued churn returns a retryable
error. Same-key waiters share the retry. A commit after the final check is the
ordinary next revision, observed by the next request. Never label a mixture of
different snapshots as current. SQLite WAL read transactions provide snapshot
isolation ([SQLite documentation](https://www.sqlite.org/isolation.html)).

Check SQLite counters on every server request, so separate-process imports are
detected without callbacks. Deliberate external database replacement requires a
server restart. Arbitrary external SQL that bypasses revision rules is outside
the supported mutation contract.

### Capacity, concurrency and failure

Proposed initial budgets, subject to retained-heap measurements:

- Redis result storage: 128 MiB dataset with approximate LRU eviction and seven-day
  expiry. Local fallback: 16 MiB encoded bytes, at most 32 entries. Maximum admitted
  response: 16 MiB. Oversized successful results are delivered without admission;
  errors are never cached. Memory hits refresh recency.
- Worker selections/indexes: 32 MiB estimated retained data, at most eight
  selections and two timezone indexes. Release obsolete snapshot references.
  The single source snapshot is additional and grows with archive size; cache
  limits are not a total-process RSS limit.
- One active calculation, eight distinct queued keys, 32 waiters per key.
  Identical misses share one calculation/serialization. Reject excess work with
  503 and a short Retry-After; remove abandoned queued jobs.
- A 30-second deadline includes queueing. Terminate/recreate a worker that exceeds
  its execution deadline, reject its active waiters and clear in-flight state.
  One disconnected waiter must not cancel work needed by others.

Promises or timers do not move synchronous CPU work off the HTTP thread.
Bun's SQLite API is synchronous, so actual worker execution is required
([Bun SQLite documentation](https://bun.sh/docs/runtime/sqlite)).

Cache successful JSON bytes and construct a new Response for each request.
Never retain consumable Response objects. Record bounded aggregate hit/miss, eviction, oversized-bypass, revision-discard,
joined-request and overload metrics. Calculation-kind counters include lookup
duration, combined queue/calculation/serialization duration, and response sizes. Do not
log history, raw keys, searches or credentials.

### Browser reuse and freshness

Add authenticated GET /api/analytics/revision?timezone=... returning R, C,
algorithm version and current local day. It reads state and clock only.
Poll every 30 seconds while visible and check on focus, reconnect and sign-in.
Replace the minute-by-minute report poll; job/status polling stays independent.

Centralize analytical query keys and dependencies. Set staleTime to Infinity
with explicit revision-driven invalidation and five-minute inactive retention.
Infinity still permits invalidation; increasing staleTime alone would not stop
the existing polling ([TanStack Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)).

Mutation completion publishes/checks the new stamp and invalidates every affected
query, including Explore and Stories. Responses expose their actual source stamp
through headers read by the API client, preserving existing body fields.
An older in-flight response cannot become fresh after a newer revision is known.
Replace scattered invalidation lists with this shared mechanism.

Same-filter data may remain visible with an Updating state during revalidation.
Show update failures and retry; never present the previous filter as the new one.
Day changes invalidate only clock-dependent queries. Failed revision checks mark
freshness unverified and retry on reconnect rather than leaving infinite-fresh
data silently outdated.

Retain at most 32 MiB of inactive browser analytical payloads, estimated from
received body sizes, in addition to five-minute expiry. Evict oldest inactive
entries first; visible data stays resident. Cancel and clear private queries on
logout/session loss. Keep HTTP Cache-Control: no-store. Listening data is reused
in authenticated application memory, with no shared CDN/browser-disk cache.

## Acceptance criteria

1. Cached and uncached outputs match for every endpoint, including empty archives,
   grouping, skips, reconciliation, unknown durations, timezone boundaries,
   pagination, search and context privacy.
2. Warm A → B → A filter navigation hits within budget. Explore selection never
   builds report/insights. Journey searches reuse the artist index.
3. Same-key concurrent misses compute/serialize once. Distinct work, waiters and
   queue size remain bounded. Worker crashes, deadlines, cancellation and errors
   leave HTTP responsive and allow successful later retries.
4. Separate-connection imports/sync and every listed mutation invalidate affected
   products. Rollback does not. Writes during calculation cannot publish mixed
   snapshots or stale entries under current stamps. Exercise atomicity and the
   retry limit explicitly.
5. Local midnight invalidates today-based queries correctly. Historical queries
   remain reusable. Equal numeric revisions in different archives never collide.
   Logout and unauthorized requests cannot retrieve private cached data.
6. Memory/entry budgets hold across many filters/entities/searches. Obsolete
   snapshots are released, oversized responses bypass admission, and metrics
   do not grow with distinct-key count.
7. Unchanged revisions cause no full analytical browser refetch. Local and remote
   changes refresh Explore and Stories as well as the dashboard. Update failures
   are visible. Playback/theme controls do not trigger server calculations.
8. Measure cold, warm and filter-return requests separately on the same fixture,
   with at least 30 warm samples, response bytes, heap/RSS and separate browser/
   network timings. Initial targets: warm lookup/response-construction p95 below
   25 ms excluding transport/rendering; no calculation/serialization on a result
   hit; localhost health p95 below 100 ms during cold analytics on the documented
   benchmark host. These targets have not yet been achieved or tested.

## Limits and follow-ups

R currently over-invalidates on origin/era edits; accept this initially and use
metrics before splitting domains. Catalog-only changes can reuse observation/
selection caches even when decorated responses expire.

The first 8 MB Stories response still costs bandwidth, parsing and rendering.
If browser/network profiling shows this remains material, split Stories into
summary and lazily requested timelines under the same stamps. Persistent results
could improve restarts but require archive identity/restore protection, versions,
disk bounds and backup exclusion; they are deferred.

## Spec refinement

Declined (2026-09-28): after the refinement offer, the user requested “implement”.
That authorizes the plan and local implementation without another approval pause.
The target is confirmed as a VPS. Live server access/configuration remains
unverified; deployment instructions and reversible configuration are prepared.

## Implemented UI follow-up

The [loading and refresh behavior](loading-states.md) was implemented on
2026-09-28 using the existing client cache. The Redis implementation preserves
this UI while adding server caching, worker execution and revision polling.
See [verification](validation.md) for implementation evidence.

## End-to-end loading follow-up

The [production loading amendment](load-performance.md) removes unnecessary
report dependencies, splits optional Insights aggregation, compresses responses
and extends revision-checked retention. The full report API remains the default;
`insights=0` requests the same dashboard fields without Insights.
