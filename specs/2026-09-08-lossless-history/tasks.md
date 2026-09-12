# Tasks

- [x] Restore cached catalog metadata and artwork without changing listening observations.
- [x] Add artist/album details, metadata provenance, missing-artwork states and backup compatibility.
- [x] Verify catalog recovery and filtered details with tests and real data; inspect desktop/mobile presentation.

- [x] Inspect original exports and legacy failure modes; obtain full-refactor authorization.
- [x] Create topic branch and preserve legacy implementation. Remote fetch unavailable in initial sandbox; no publication planned.
- [x] Implement independent database, parsing, reconciliation, backup/restore.
- [x] Implement local analytics with evidence and consistent time/filter semantics.
- [x] Implement protected API and optional server-side Spotify integration.
- [x] Implement offline UI, imports, coverage and filtering.
- [x] Verify meaningful automated tests, lint, production build and local HTTP/UI behavior.
- [x] Import real exports and verify idempotence and source preservation.
- [x] Update README and specifications; record final verification.

## Verification

- 39 server tests and 6 UI tests pass. External Spotify API requests are mocked; no live account was connected.
- ESLint, Prettier, TypeScript and the production Vite build pass.
- HTTP smoke checks verify reports, history pagination, latest-record windows and empty current windows.
- Headless Chromium checks cover all four pages, pagination, responsive navigation, date filters, unknown measurements, idempotent file upload and review diagnostics. No browser exceptions, external requests or mobile page overflow. Desktop and mobile screenshots were visually inspected.
- Fourteen original export files produce 184,733 retained source records, 19,656 superseded overlaps and 165,077 effective events, with no rejected or ambiguous records. Music accounts for 162,306 events and 29,082,943,771 measured milliseconds. Available records span September 6, 2015 through March 10, 2026; this does not establish complete coverage.
- Reimporting every file inserts zero additional observations. A full JSON backup restores all source records and identical effective totals into a fresh temporary database.
- SQLite integrity and foreign-key checks pass. SHA-256 checks confirm all imported source files and both original databases remain unchanged.
- Private validation artifacts and screenshots are in ignored `data/validation/`; the portable backup and preserved legacy database copy are in ignored `data/backups/`.

### Catalog follow-up verification

- Recovered 13,539 catalog records read-only from `data/spoty.db.bak`: 10,438 tracks (5,579 artwork URLs), 3,041 albums (3,032 artwork URLs), and 60 artists (50 artwork URLs). Repeating recovery inserts zero records. Original-file SHA-256 checks still pass.
- Music remains 162,306 events and 29,082,943,771 measured milliseconds; listening revision remains 28. Catalog revision is independently 1.
- New tests verify exact IDs, ambiguous names/editions, non-music isolation, safe artwork URLs, cache refresh, filtered details beyond the global top 100, authentication, backup compatibility/rollback, unknown measurements and broken-image fallbacks.
- Real desktop/mobile browser checks load artist and album artwork successfully, verify dialog keyboard focus and Escape restoration, and show no browser exceptions, no Spotify API calls and no horizontal dialog overflow. Screenshots were visually inspected. The all-history top 100 matches saved artwork for 67 tracks, 37 artists and 35 albums; the cache is intentionally incomplete and ambiguous matches remain unassigned.
- Full backup `data/backups/2026-09-08-listening-with-catalog.json` restores all 184,733 observations, 165,077 effective events and 13,539 catalog records in a fresh temporary database. Validation is in `data/validation/catalog-backup-roundtrip.json` and `catalog-browser.json`.

## Handoff

### September 12 requested recent-song fallback

- [x] Confirm PR #16 removed the requested fallback and reproduce the failure in component tests.
- [x] Restore recent-music duration fallback in the time column while retaining measured zero/partial values and labeling its source.
- [x] Verify recorded/catalog precedence, missing durations and excluded sources/content; pass all repository gates and prepare a corrective PR.

This supersedes the prior Activity correction's presentation requirement. Stored observations, measured totals and the generated archive backup remain unchanged.

Fallback verification: four regression cases failed against PR #16's display before the correction; all 14 Activity cases now pass. The full suite passes 88 Bun server tests, 46 UI tests and 10 Python tests (144 total), along with lint, production build, changed-file formatting and diff checks. A read-only archive check found recorded track duration on all 120 effective recent observations. No source data, credentials, live Spotify calls or Dokploy settings were changed.

### September 12 Activity correction

- [x] Reproduce the track-length substitution with component regression tests.
- [x] Restore unknown/zero/partial listening measurements and label music track length separately.
- [x] Pass the complete test suite, lint, build and diff checks; prepare the follow-up PR.
- [x] Build the production Docker image and smoke-test health, login protection, import, backup/restore and persistence with disposable archives.
- [x] Align the Dokploy guide's timer warning with server-owned sync.
- [ ] Verify the deployed VPS configuration and smoke tests once its URL/session is available.

Activity verification: the original component failed the unknown-listening regression (displayed track length instead); all eight new cases now pass. The full suite passes 88 Bun server tests, 40 UI tests and 10 Python tests, plus lint, production build and diff checks. The production Docker image builds and runs as the non-root `bun` user. Network-disabled smoke containers verified built frontend assets, authentication and host/origin checks, measured zero/partial fixtures, idempotent import, JSON backup, persistence after container replacement, and restoration into a fresh volume with identical statistics. Only synthetic events were used; test containers and volumes were removed. No live Spotify requests or production deployment changes were made. Live VPS validation remains pending the deployment URL and access.

### Local updater continuation

- [x] Add the Python wrapper around the application importer with one-off and watch modes.
- [x] Verify temporary-archive imports, overlap handling, failures, file preservation and watch retries.
- [x] Document usage and pass the repository checks.

### September 12 review fixes

- [x] Route scheduled Spotify sync through the authenticated running server; regress disconnect-during-refresh and concurrent web/CLI sync.
- [x] Render checkout/Bun paths when installing services; preserve existing units as backups and test with a fake service manager.
- [x] Preserve environment and dotenv database selection unless explicitly overridden; test both priorities with temporary archives.
- [x] Complete repository gates and prepare the shared fixes for both existing sync PRs.

Review-fix verification: 88 Bun server tests, 32 UI tests and 10 Python tests pass. Lint, production build, shell syntax and `git diff --check` pass. Actual CLI subprocesses verified disconnect protection and single-flight collection with mocked Spotify requests. `systemd-analyze verify` accepted rendered units, including temporary checkout paths containing spaces, `%` and `$`. No real archives or user services were changed.

September 10 verification: `bun run test` passed 77 server tests, 32 UI tests and four Python updater tests. `bun run lint`, `bun run build` and `git diff --check` passed. The real-folder one-off command checked all 27 history files with zero new observations and zero rejected rows. Watch behavior was checked with simulated changes and failures; no persistent watcher or live Spotify collection was started.

The active database is `data/listening.db`. Original databases and exports are preserved. Previous implementation and scripts are in `legacy/`, excluded from the active build and tests. Optional Spotify collection remains disconnected and requires owner configuration. A fresh extended export is required to improve historical coverage after the available data; polling cannot recover lifetime history or measure exact listening time.
