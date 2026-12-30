# Implementation plan

Scope approved by owner; optional refinement declined. All work uses an isolated
topic worktree based on main d8ae247. No production or personal data changes.

## Parallel tracks and ownership

- Export track: new exporter helpers/runtime, export controls component and
  dedicated server/UI tests. No edits to shared HTTP, schema or Archive files.
- Deployment track: Python fixture-only persistence harness, dedicated harness
  unit tests, GitHub Actions workflow and deployment guide additions.
- Primary: additive schema, import child process/job lifecycle, HTTP/auth,
  Archive UI integration, import tests, documentation and cross-track review.

Primary reviews all patches and writes commits/PR descriptions. Deliver a
cohesive PR if shared integration makes separate PRs needlessly interdependent.

## A. Export contract

Keep GET /api/export as the existing complete backup. Add authenticated prepared
exports: POST /api/exports with source (all/recent/standard/extended), optional
YYYY-MM-DD from/to inclusive UTC dates and incremental boolean; GET
/api/exports/:id for a frozen artifact; POST /api/exports/:id/confirm only when the
owner confirms saving it. Preview returns id, observation count, exact JSON
bytes and expiry. No preview/download alone advances a checkpoint.

Add append-only observation_arrivals(seq AUTOINCREMENT, observation_id UNIQUE)
and an AFTER INSERT trigger, backfilling existing observations. Checkpoints are
scoped to normalized source/date filters; use arrival sequence, not played_at or
imported_at. A confirmation monotonically advances that scope's watermark to
the captured snapshot. The UI explicitly says new observations, not metadata
changes, and shows partial-export limitations. Selection and JSON serialization
run in a child process with a read-only SQLite snapshot. Temporary artifacts
are private, bounded and expiring; checkpoints stay in SQLite state and are
excluded from backups. Importable selections preserve observation identities,
related manifests/source rows, required catalog dependencies and only whole
track groups whose members are represented. No synthetic measurement or merge.

## B. Import contract

POST /api/import-jobs?name=<filename> streams raw file bytes into a private spool
adjacent to DB_PATH and returns 202 with a job. GET /api/import-jobs and GET
/api/import-jobs/:id expose status. POST /api/import-jobs/:id/retry retries a
retained failed/interrupted upload. Maximum 512 MiB per file; bounded queue,
retention and total spool bytes. The UI sends File directly, polls status,
recovers existing jobs on refresh and uploads multiple selected files serially.

Run one Bun child importer at a time; parse JSON in the child and invoke the
existing importer. Publish coarse honest stages plus row progress from an
optional importer callback. Import remains transactional and retry-idempotent.
Persist job states with atomic filesystem writes independently of the archive
write transaction. Startup marks interrupted jobs explicitly, never as success.
Terminate the child during shutdown and leave recoverable status. Remove only
owned generated files after success/retention, never arbitrary paths.

Block conflicting archive mutations while a writer is active, pause scheduled
Spotify/metadata starts, and drain existing jobs before starting import. Health,
authentication and job status remain independent. Avoid main-thread SQLite lock
waits while the child writes. The old /api/import API remains compatible for
existing clients by waiting asynchronously for an envelope-mode job in production;
in-memory test apps retain their existing synchronous adapter. CLI remains
offline/direct. Production always supplies the job manager.

## C. Deployment contract

Build the production image. Use generated container/volume names with an
ownership label, a loopback-only published port, synthetic password and a
reserved public-host value. Keep Spotify offline with empty credentials, loopback
DNS/provider mappings and cleared proxies; this is not a general outbound IP
firewall. Assert the
image health check and mount/database-path contract, import synthetic fixtures,
export, replace the container with the same volume, then verify exact persisted
archive arrays and idempotent reimport. Negative mount checks must fail. Cleanup
only exact resources created by the harness and verified by label. Run in CI on
PRs/main; give a local command and explain that live Dokploy config is not tested.

## Acceptance coverage

A1-A7: dedicated exporter and controls tests plus authenticated HTTP round trips.
B1-B7: job lifecycle/real subprocess tests, importer regression tests, UI tests,
real HTTP health probes while import is running, interrupted/retry scenarios.
C1-C5: harness unit tests, actual local Docker run where available, CI workflow.
All: bun run test, bun run lint, bun run build; inspect diffs and check PR status.

## Verification outcome

201 application/script tests and 35 harness unit tests passed, along with lint
and production build. The real production-image harness preserved every archive
array exactly after replacement and passed idempotent reimport. It removed all
five owned resources and left zero remaining. Integration also added real HTTP
upload-stream coverage and a concurrent-commit full-backup snapshot regression.

## CI runtime follow-up

Build before the full suite so clean runs test the Vite manifest and public page assets. Keep the Python harness tests and lint as gates. Run the container checks on a second public runner with fail-fast disabled. Preserve the single private verification job and the push-only smoke check.
