# Explore your archive

Status: Implemented locally

## Goal

Add six ways to explore the single-owner archive: compare two eras, name life
chapters, rediscover former favorites, inspect daily coverage, follow discovery
journeys, and inspect context supplied by extended exports.

## Decisions

- Reports remain local and use the existing effective-event, skip, artist-group,
  track-group, timezone, content and measured-duration rules.
- Era comparison uses explicit inclusive date ranges. Show event counts and
  measured listening separately; do not infer missing listening time. Rank
  changes use the full selected populations, not the dashboard top-100 cap.
  Show shared, newly appearing and earlier-only artists, with overlap measured
  against the union of artists in the two ranges.
- Life chapters are owner-authored labels, dates and private notes, stored
  separately from listening observations. Include them in full portable backups.
- Rediscovery is anchored to the latest counted music day by default so an
  old archive remains useful. It uses the full counted history so dashboard
  filters cannot create a false absence. Offer read-only Spotify links and a URI download;
  creating a Spotify playlist is outside this release.
- Coverage shows counts by source on local calendar days and marks unrecorded
  days as unknown, never as proof of no listening.
- Journey dates mean first and last counted events. Show monthly counts and
  returns after 30 days without another counted event; use full counted
  history for the selected content type.
- Context uses only documented fields in extended export raw rows. Report how
  many events supplied each field. Never expose IP addresses or raw JSON in
  context responses.
- Show saved cover art and artist portraits throughout Explore, with local
  placeholders for missing images. Metadata lookup requires an explicit owner
  action and a saved Spotify ID. Artist cards in comparison and rediscovery
  open the corresponding journey.

## Verification

- Server tests for identity merging, skip exclusion, unknown durations, chapter
  validation and backup round trips, and context field privacy.
- UI tests for navigation, date inputs and empty states.
- Run `bun run test`, `bun run lint`, and `bun run build`.

## Validation

- Full `bun run test` passed with local socket and child-process access: server,
  UI and Python script suites. Restricted sandbox runs cannot provide those
  capabilities to the existing import-worker and HTTP integration tests.
- `bun run lint` and `bun run build` passed.
- The built empty-archive Explore page and Life chapters editor were visually
  checked in a local browser against a disposable temporary database.

## Visual reimplementation — 2026-09-28

The user authorized reimplementing `codex/explore-visual-stories` (`993cc81`)
on current main. This resumes the existing implemented scope; no new spec
refinement stage is required.

- Preserve Listening Stories entry points, animated journey playback with gap
  months, loading/retry feedback, exclusions, and artwork overrides.
- Serve decorated Explore reports through the shared synchronous route inside
  the analytics snapshot. Comparison, rediscovery and journeys depend on catalog
  revisions in both server and browser caches; coverage and context remain reusable.
  Advance the analytics cache version to prevent reuse of older response shapes.
- Artist links can select beyond the top 100 choices and clear a previous search.
  Rediscovery links retain music scope even when the dashboard selects podcasts.
- Validation: 228 server tests, 140 UI tests and 10 Python tests passed via
  `bun run test`; `bun run lint` and `bun run build` passed, including the video bundle.
  Regression coverage includes inline/worker artwork refresh, artist groups,
  podcast portrait isolation, full-population overlap and explicit metadata lookup.
- Browser visual QA was unavailable: the browser inventory was empty and opening
  Chrome returned `Browser is not available: chrome`. Existing responsive styles
  were retained; browser rendering has not been reverified in this session.
