# Implementation plan: Spotify polling history and duplicate review pagination

## Design

Add an operational `spotify_sync_attempts` table during database initialization. Insert a row when `sync()` starts, update it on success or failure, and retain only the newest 100 rows. Store outcome, start/finish timestamps, number of records returned, number inserted, and a bounded error message. Empty success updates the attempt row and existing last-success state without creating an `imports` row. Keep attempt data out of archive backup exports.

Return the newest 20 attempt rows from `/api/archive`. Render them in the Spotify connection panel, separate from Import history, with explicit labels for empty, successful, running, and failed attempts. Preserve the existing health status and console signals.

Restore the incremental Spotify request behavior from before the recent backfill change: request `limit=50`, add `after=spotify_latest - 10 minutes` when a watermark exists, and follow the existing bounded `next` pagination. This avoids fetching a fresh 50-item window on every routine sync.

Move the duplicate-review pager above the card list so it remains adjacent to “Select this page”. Keep selection state across page changes.

## Files

- `src/server/database.ts`: create the bounded operational attempts table.
- `src/server/spotify.ts`: restore incremental request and persist attempt lifecycle and outcome counts.
- `src/server/http.ts`: include recent attempts in archive status response.
- `src/components/Archive.tsx`: display attempt history separately from imports.
- `src/components/TrackGrouping.tsx`: place pagination beside page selection.
- `tests/server/http.test.ts`: verify empty, successful, and failed attempt records and that empty responses do not create imports.
- `tests/ui/archive.test.tsx`: verify polling outcomes are shown in the UI.
- `tests/ui/track-groups.test.tsx`: verify top-positioned page navigation keeps cross-page selection working.

## Verification

- Run focused server and UI tests for the changed behavior.
- Run `bun run ci` as required by repository instructions.
- Review diff and PR checks before reporting readiness.
