# Implementation plan: inferred listening time and completion

## Design

Calculate display-only playback facts when serving history. For each effective music event with a positive known track duration, keep measured `ms_played` when present. Otherwise, use the previous older chronological effective event with the same timestamp kind for both end and reported play timestamps. The interval is eligible only when positive and is clamped to the track duration. Compute percentage from the selected listening time. A percentage below 65% is an inferred skip, unless the source supplies an explicit skip value. Expose whether the displayed value is measured, timestamp-estimated, a duration fallback, or unknown.

Build this for the full effective event sequence before applying report filters, search, and pagination so page boundaries and search terms cannot change which event is used as a time boundary. Do not write inferred values to the archive or include them in reports and exports.

## Files

- `src/server/analytics.ts`: derive the per-event display values from the effective event snapshot and return enriched history items after applying query selection.
- `src/components/Activity.tsx`: display the appropriate time, percentage, and measured/estimated/fallback/skip labels while preserving explicit source skip evidence.
- `src/shared/types.ts`: add a typed history row shape for the additional API display fields.
- `specs/2026-09-23-inferred-listens/spec.md`: retain approved requirements and assumptions.
- `tests/server/archive.test.ts`: prevent regression of reported-timestamp interval direction.

## Verification

- Run the production TypeScript/Vite build and lint, which exercise the server/client type boundary and code conventions.
- Do not run tests unless the user asks for tests or verification.
