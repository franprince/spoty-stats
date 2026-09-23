# Implementation plan: inferred listening time and completion

## Design

Calculate display-only playback facts when serving history. For each effective music event with a positive known track duration, keep measured `ms_played` when present. Otherwise, use the previous older chronological effective event with the same timestamp kind for both end and reported play timestamps. The interval is eligible only when positive and is clamped to the track duration. Compute percentage internally from selected listening time. A percentage below 65% is a skip, unless the source supplies an explicit skip value. Exclude skips from Activity pagination and all listening statistics; show no completion percentage or skip labels. Preserve measured, timestamp-estimated, duration-fallback, and unknown time sources for visible events.

Build this for the full effective event sequence before applying report filters, search, and pagination so page boundaries and search terms cannot change which event is used as a time boundary. Do not mutate the archive or exports; apply skip exclusions only to derived history and statistics.

## Files

- `src/server/activity-estimates.ts`: share neighbor interval calculation and skip classification.
- `src/server/analytics.ts` and `src/server/http.ts`: filter skips before report aggregation and Activity pagination, while retaining estimated time for visible rows.
- `src/server/artists.ts`, `src/server/track-groups.ts`, and `src/server/soundtrack.ts`: exclude skips from derived counts and rankings.
- `src/components/Activity.tsx` and `src/components/Overview.tsx`: remove completion percentage, skip labels, and skip-rate metric.
- `src/shared/types.ts`: remove no-longer-used completion and skip presentation fields.
- `tests/server/archive.test.ts` and `tests/ui/activity.test.tsx`: cover interval direction, skip omission, and percentage-free Activity.

## Verification

- Run the production TypeScript/Vite build and lint, which exercise the server/client type boundary and code conventions.
- Run `bun run ci` as required by repository instructions.
