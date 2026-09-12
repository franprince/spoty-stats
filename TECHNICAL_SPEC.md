# Technical specification — Spoty Stats 2

React 19 and TanStack Query render local reports. Recharts is lazy-loaded for the overview. Vite builds the frontend; Bun serves it and the API. SQLite is the sole data store. No queue service, browser scraper, external metadata service, or client secret is required.

## Modules

- `src/server/database.ts`: independent v2 schema, protected database paths, revision state.
- `src/server/importer.ts`: source parsers, transactional ingestion, source preservation, cross-source reconciliation, folder import, portable backup/restore.
- `scripts/update_history.py`: Python standard-library wrapper around the Bun import CLI; optional sequential folder polling, file size/mtime change detection, explicit paths and failure reporting. Record parsing and database writes remain in the application importer.
- `scripts/systemd/*`: optional host-level user service templates and Python renderer. Installation resolves checkout/Bun paths and preserves previous units as backups. The history wrapper retains `DB_PATH`/dotenv configuration unless explicitly overridden by `SPOTY_STATS_DB_PATH`.
- `scripts/sync_spotify_history.ts`: authenticated HTTP client for the running server's sync endpoint. It signs in, requests sync and logs out; it never opens SQLite or creates another Spotify client. Host/Origin headers use `PUBLIC_URL`; transport defaults to loopback and rejects redirects.
- `src/server/analytics.ts`: common filter validation, IANA calendar conversion, local reports/history, revision/timezone/filter/day cache.
- `src/server/catalog.ts`: read-only legacy metadata recovery, URL validation, exact-ID/unique-name display matching, catalog backups and independent cache revision.
- `src/server/metadata.ts`: exact-ID oEmbed/catalog completion, persistent deduplicated jobs, leases, budgets, backoff, negative caching and explicit quota/access pauses.
- `src/server/spotify.ts`: optional PKCE connection and single-flight collection, refresh, bounded requests/pagination and persistent cooldown.
- `src/server/http.ts`: password sessions, host/origin validation and protected archive API.
- `src/server/index.ts`: configuration, CLI entry point, static serving and scheduler lifecycle.
- `src/shared/types.ts`: evidence-aware data contracts.
- `src/components/`: overview, rankings, searchable activity and data management.

## Storage

`observations` contains normalized facts plus their original JSON. `source_records` preserves every input row and its relationship to the observation or rejection. `imports` and `import_observations` preserve manifests and source membership. `rejected_records` provides diagnostics. `reconciliation` stores derived source-precedence decisions. `effective_events` is the view used by reports. Raw observations are never rewritten to apply reconciliation. `state` stores the revision and private integration state; private state is excluded from JSON backups.

The default path is `data/listening.db`. Legacy databases are never migrated in place. The schema deliberately has no timestamp-only primary key or five-minute deduplication rule. No statistic depends on a successful metadata request.

`catalog` stores selected display metadata by kind and Spotify ID, with field provenance, artist references and separate manual artwork overrides. Its independent `catalog_revision` refreshes display lookups without invalidating or changing listening reports. HTTP responses attach catalog data after analytics. Catalog recovery only selects track/artist fields from the legacy source and never copies authentication or account data. New portable backups use version 4; v2/v3 imports remain supported. `metadata_jobs` and operational state persist queue progress and budgets locally but are excluded from portable backups.

## APIs

GET `/api/session`, POST `/api/session`, DELETE `/api/session`; GET `/api/report`, `/api/history`, `/api/entity`, `/api/archive`, `/api/review`, `/api/export`; POST `/api/import`; POST `/api/spotify/connect`, `/api/spotify/sync`, `/api/spotify/disconnect`; GET `/api/spotify/callback`. `/api/health` is public. All other archive routes require a local session when APP_PASSWORD is configured. `/api/entity` takes the common report filters plus `kind` and `key`, and aggregates full matching history before limiting detail lists. No reset or harvesting routes exist.

## Verification

Metadata routes: GET `/api/metadata`; POST `/api/metadata/resolve`, `/api/metadata/backlog`, `/api/metadata/settings`; POST/DELETE `/api/metadata/artwork`; POST `/api/spotify/polling`. They use the same local-session and mutation-origin protections as archive routes. Provider URLs are constructed from validated kinds and Spotify IDs. The UI constructs the player iframe URL and never injects returned HTML. Field refreshes are isolated from observations; provider ID mismatches become review jobs.

Active tests are under `tests/server` (Bun, SQLite and mocked HTTP) and `tests/ui` (Vitest/jsdom). Legacy source is excluded from lint, build and default test discovery. Database protections reject non-temporary persistent paths in test mode. See the feature's tasks for current verification results.


`catalog_associations` stores owner-selected track IDs by normalized source title and artist, with selection time. `POST/DELETE /api/metadata/association` validates candidates and shares existing HTTP protection. Entity responses expose matching local candidates and the current association only for name-only music. Associations override ambiguous name lookups, never explicit Spotify URIs, and increment only catalog revision. V4 backups retain associations; restoration validates targets transactionally and keeps existing selections on conflict.
