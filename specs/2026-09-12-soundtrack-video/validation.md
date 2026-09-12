# Verification — 2026-09-12

Paper contrast follow-up: the dashboard's global heading color overrode the preview title, producing light text when the dashboard was dark. The composition now explicitly colors its title, uses darker Paper bars/accent, and gives the intro an opaque background. TypeScript, lint, build, formatting, eight soundtrack server tests and four UI tests passed. The timeout cleanup assertion now waits for asynchronous artifact removal rather than racing the published failure status.

- Full regression run: 158 server tests, 98 UI tests and 10 Python script tests passed. An additional expired-job/reload UI regression then passed with all four soundtrack UI tests; the UI suite now contains 99 tests.
- TypeScript, ESLint and Prettier passed. Production Vite/Remotion builds passed.
- All 35 deployment-harness guard tests passed. The actual production container persistence harness built from a source-only context, imported a synthetic archive, replaced the container on the same volume, verified exact archive equality and idempotent reimport, and cleaned all five owned resources.
- The Debian production image rendered a full synthetic video as its unprivileged user with Docker networking disabled, proving the browser and fonts are packaged. Two initial bind-mounted synthetic-input attempts hit host/container file permissions; passing the same fixture through stdin succeeded.
- A local worker export and a real browser-downloaded export each passed ffprobe: H.264, 1080×1920, 30/1 fps, 450 frames, exactly 15 seconds, no audio. The downloaded file was 1,271,864 bytes. Rendered Japanese labels were inspected visually.
- Chromium walkthrough on a temporary synthetic archive: desktop/mobile/light/dark artist rankings; lookup by UEDA MARIE finds the merged 植田真梨恵 row; Spotify attribution is below the name and readable. Verified custom dates, yearly ranking, ten artists, theme/duration controls, preview, export, reload recovery, cancellation and actual MP4 download without browser errors.
- One pre-existing theme test exceeded its short UI wait while the full suite competed with the container build. It passed unchanged in isolation and in the subsequent complete regression run. No global test timeout was raised.

## Data and scope

Personal SQLite inspection was read-only and found no artist configuration tables in this local archive. Grouped counts, measured/unknown durations, revision invalidation, chosen names and canonical drilldowns were instead checked with temporary fixtures. The verified screenshot defects were layout/attribution and the absence of original-name search after merging; no evidence justified changing totals or the owner's merge choices.

The implementation remains on `feat/soundtrack-video`. No production deploy, Instagram publication, personal metadata edit or listening-data migration was performed. Export jobs are operational files, not archive data; they expire and are removed on restart/shutdown.
