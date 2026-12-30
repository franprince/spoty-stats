# Archive portability and deployment confidence

Status: Done — implemented and locally verified in [PR #18](https://github.com/franprince/spoty-stats/pull/18); not merged or deployed.

## Authorization

On 2026-09-12 the owner selected improvements 1, 2 and 4 and requested parallel
execution: selective exports, background imports with progress and safe retries,
and isolated deployment persistence tests. The previously authorized PR workflow
applies. Automatic off-VPS backups (improvement 3), production mutations and
importing personal archives are not in scope.

## Problem

The complete local JSON backup is approximately 411 MB, while the 120 new recent
API observations export to 214 KB. The UI currently only offers a whole-archive
download. Large JSON is parsed in the browser and processed synchronously by the
server request, competing with health checks. The production archive recently
lost data because its database was in the container writable layer rather than
the named volume. The production mount has now been corrected; repeatable
isolated regression coverage is missing.

## Goals and acceptance criteria

### A. Selective exports

1. Keep the existing complete, lossless archive backup available.
2. Add recent/activity API-only export, optional explicit date bounds, and new
   observations since the previous confirmed export.
3. Show matching observation count and download size before downloading.
4. Preserve original observation identity, unknown/zero/partial measured time,
   track duration, source provenance and relevant saved metadata in importable
   files. Do not export credentials or unrelated operational state.
5. Distinguish play-time filtering from newly added records, so late-arriving
   history is not silently skipped by incremental export.
6. Preview or failed download must not advance the incremental checkpoint.
   Explain partial-export limits and date-bound semantics in the UI.
7. Cover empty selections, invalid dates, same-time records, repeated downloads,
   restore and idempotent reimport using synthetic temporary archives.

### B. Background imports

1. Upload a history or supported archive JSON file without parsing and
   reserializing its complete contents on the browser main thread.
2. Perform expensive parsing and database import outside the HTTP event loop,
   with a single coordinated import writer. Health requests remain responsive.
3. Expose authenticated progress/status and final import results; UI can recover
   the status after refresh. Serialize multiple selected files.
4. Show failures explicitly. Retry must preserve transactional restore behavior
   and existing importer idempotence rather than double-counting observations.
5. Recover interrupted jobs visibly after process/container replacement; do not
   falsely report completion. Bound upload sizes, retained uploads and jobs.
6. Preserve host/origin/session protection and existing supported JSON formats.
   Keep CLI and server-managed Spotify sync compatible; no live Spotify tests.
7. Verify malformed files, oversized uploads, concurrency, restart recovery,
   progress, safe retry, and health responsiveness during real background work.

### C. Deployment persistence regression tests

1. Build and start the production Docker image with an isolated named volume,
   synthetic password and no real Spotify credentials or external API calls.
2. Import fixture history, replace the container using the same volume, log in
   again, and verify exact archive records and identities are unchanged.
3. Assert the runtime database path resides in the expected read/write mount,
   and check image health plus public-host-aware HTTP routing.
4. Make a missing/wrong persistent mount fail clearly. Never touch production
   containers, volumes, databases, exports or credentials.
5. Provide a repeatable local command and CI gate with scoped cleanup and useful
   failure diagnostics. Document limits: this validates the image/deployment
   contract, not the live Dokploy configuration or protection from VPS loss.

## Inputs and outputs

Inputs: existing SQLite schema, synthetic Spotify standard/extended/recent JSON,
supported v2-v5 backups, production image/Compose definitions.
Outputs: importable selective JSON, authenticated import-job status/results,
regression tests and deployment documentation. No automatic data deletion,
reconciliation-policy change, estimated listening measurements or remote writes.

## Parallel work boundaries

Keep export helpers/UI, import runtime/UI integration, and deployment tests in
disjoint owned files where possible. The primary agent owns shared HTTP/schema
integration and reviews all changes. Cross-track contracts will be fixed before
delegating mechanical implementation.

## Spec refinement

declined — owner selected "Continue to planning" on 2026-09-12. The owner
already authorized planning and implementation of all three selected tracks.

## CI runtime follow-up

Run every persistence, Redis, UI and server check. Verify built assets from a clean checkout. Bound concurrent work and propagate failures from each command.
