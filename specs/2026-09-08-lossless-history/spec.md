# Lossless personal listening history

Status: Done

## Authorization and scope

The user approved the proposed five-part strategy and explicitly authorized a full refactor on September 8, 2026. Preserve their source exports, legacy database, and backup. Use a new database for the new application. Retain the previous implementation under `legacy/` as reference, outside active build/test paths. Keep React, Bun, SQLite and charts; retire playlist harvesting, fuzzy destructive enrichment, and popularity as core dependencies. No publishing or live Spotify account calls are required.

## Spec refinement

Skipped: the implementation plan was already proposed and approved in conversation by “continue. You have permission for a full refactor”. No additional approval checkpoint is needed for that scope.

## Problem

The old import pipeline filters out partial plays and records with missing metadata; it conflates track length with time listened. Browser-triggered polling loses coverage, enrichment dominates maintenance, and a test reset appears to have replaced the local working database with fixtures.

## Acceptance criteria

1. Import original extended and standard Spotify JSON without network access. Preserve original records, zero/partial listens, unknown fields, content types, and rejected-record diagnostics. Reimports and reordered JSON are idempotent, including identical repeated records.
2. Preserve source provenance, timestamp precision/meaning, measured listening duration separately from track length, and nullable skip information. Metadata never changes a listening fact.
3. Reconcile standard/extended overlap one-to-one using matching name, end minute and measured duration. Retain ambiguous observations for review rather than silently counting both. Live records remain provisional and are superseded by export coverage, with that policy visible.
4. Rankings, activity, measured listening time, observed streaks, first-observed discoveries and time patterns work without Spotify or artwork. Filters and IANA timezones apply consistently. Unknown values are never represented as zero measurements. Reports expose source counts, overlap/review counts and date coverage.
5. Local API authentication is independent of Spotify. Default bind is loopback; network binding requires an app password. Browser mutations are same-origin. No Spotify secrets are included in JSON backups or browser state.
6. Optional server-side OAuth and polling use one bounded client, persistent cooldowns, single-flight sync, refresh tokens, overlap windows and pagination guards. No catalog harvesting. 429 quota exhaustion is distinguishable from transient rate limiting.
7. Tests use in-memory or temporary databases and mocked external requests. The application refuses to open the legacy `spoty.db` and refuses persistent test databases outside temporary directories. Verify real exports in the new database and prove reimport stability.
8. Build, lint, application tests and HTTP/UI smoke checks pass. README/specs describe final behavior and limitations, source archives remain unchanged.

## Inputs and outputs

### Activity duration display clarification

On September 12 the user explicitly clarified that recent songs with no measured time listened must fall back to song duration in Activity's time column. Prefer `ms_played`, including zero and partial measurements. Only for recent music with null `ms_played`, use `track_duration_ms`, then saved catalog `duration_ms`; show **Unknown** if neither is available. Label a fallback **Track duration** so it remains distinct from measured listening. This overrides the display-only restriction introduced in PR #16, not the archive's data semantics: never write fallback values into observations, detail measurements, reports or exports. Do not extend this fallback to export sources or nonmusic content.

### Follow-up: artist and album presentation

The user identified missing artist/album images and data after the refactor. Restore the saved catalog display layer within the already authorized refactor: read legacy track/artist tables without modifying the source, keep catalog records independent of observations, show artwork and artist/album details, and include the catalog in portable backups. Exact IDs and unambiguous normalized names may attach display metadata; ambiguous matches must remain unknown. Artist/album detail statistics must use the current filters and full matching history, not a truncated global ranking. Existing cache dates are unknown and must not be presented as current. No live Spotify calls or automatic enrichment queues are needed. Verify unchanged listening totals, safe images, idempotent recovery, backup compatibility, missing-artwork fallback and filtered details.

Inputs: Spotify extended/standard history JSON; v2 application JSON backup; optional recently-played API observations. Output: new SQLite archive with raw observations, reconciliation decisions and import manifests; local filtered reports; JSON backup excluding credentials.

## Assumptions and limits

Single owner, self-hosted. Export filenames supply no guarantee of complete listening coverage. Standard timestamps have minute precision. Artist grouping uses the credited name supplied by the source, not inferred collaborators. Unknown or ambiguous catalog identities remain local. Source export records are the authority for measured time; polling cannot guarantee full capture or infer exact time listened. A fresh extended export remains the preferred reconciliation mechanism. The Spotify developer-policy restriction identified in the analysis remains a deployment consideration for optional API collection.

## Local export updater continuation

Authorization: on September 10, 2026, the user requested a local script to keep history updated after importing refreshed exports. Extend the existing approved CLI import workflow with a Python wrapper. The default source is `data/all-data`; optional Spotify collection remains the application's existing connected-account workflow.

- Run the application importer once, or watch the folder at a configurable interval (15 minutes by default). Preserve raw files, existing observations and source reconciliation.
- Resolve the default source and application entry point relative to the repository, so the command also works from another directory. Support an explicit database path and Bun executable; otherwise retain Bun's existing database/environment configuration.
- Only consider streaming-history JSON filenames. Watch mode skips unchanged folders, runs imports sequentially, retries failed imports on later checks, and stops cleanly on Ctrl+C. It does not download exports.
- A periodic one-shot Spotify sync service is also available for Linux via `spoty-stats-spotify-sync.service` when the web server is running and API collection is configured and connected. It authenticates to the app's sync API instead of independently opening its database, preserving the same worker's single-flight and disconnect guarantees.
- Render installed service paths from the current checkout and resolved Bun executable. Preserve normal `DB_PATH`/dotenv configuration unless `SPOTY_STATS_DB_PATH` is explicitly selected for local imports.
- A one-off import failure must exit unsuccessfully. Validate arguments and missing prerequisites without touching the archive. Verify with temporary archives and the existing repository gates.
