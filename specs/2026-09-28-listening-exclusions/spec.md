# Listening exclusions

Status: Implemented
Date: 2026-09-28
Authorization: The user requested implementation of an Exclude control for songs
and artists, plus a section to review and remove exclusions.

## Behavior

Add Exclude to music track and artist detail dialogs. Exclusions are global across
date ranges and affect existing and future matching music listens. Preserve source
records, imports, catalog data and archive integrity/coverage counts. They are
owner preferences, not deletion.

A track rule captures its exact history identity (Spotify URI or normalized
name-only identity) and all currently grouped track IDs. An artist rule captures
its exact normalized recorded name and all currently grouped artist names.
Captured members remain stable after groups are changed or undone; new grouping
members are not silently added. Matching never uses substrings, fuzzy names,
catalog-only artist credits or podcast identities. Independent overlapping rules
continue to apply until each is removed.

Your data gains a searchable Exclusions section showing type, name/artist, captured
members and exclusion date, with Remove exclusion actions, empty/loading/error
states and retry. Exclusion mutations are idempotent, authenticated and protected
by the same origin/import coordination rules as other preferences.

## Calculation coverage

Filter exclusions before dashboard totals, rankings, dates, first-listen baselines,
entity statistics, Activity, Insights/Pattern Lab, Explore, Stories and new video
previews/exports. Keep excluded timeline positions as barriers for adjacency and
repeat patterns; do not inflate inferred listening durations by removing timing
anchors. Raw archive coverage and portable source exports remain lossless.
Video exports reject previews made before exclusions changed. Previously generated video artifacts remain snapshots; newly generated previews
and videos use current exclusions.

Persist rules in SQLite and bump the analytics revision transactionally on actual
changes. Cancel pre-change requests and invalidate client analytical queries after add/remove. Close an excluded
entity detail before refreshing to avoid a misleading missing-entity error.

## Portability

Full backups use version 9 and include all exclusion rules. Selective backups also
use version 9 and include complete rules intersecting selected observations while
preserving all selected raw records. Accept older versions without exclusions.
Restore rules transactionally with validation, deduplicate equal member sets,
preserve existing rules and reject malformed rules without partial import.

## Acceptance criteria

- A track/artist can be excluded from its music detail view and restored from
  Your data; errors retain the current view and allow retry.
- Every analytical surface omits matching music, including after restart and
  future imports, with correct cache invalidation.
- Exact identities, current group membership, overlap, non-music isolation,
  temporal inference and adjacency are covered by regression tests.
- Backups preserve rules and raw records, and old backups remain readable.
- No live Spotify request or change to the user's listening data is needed.

## Spec refinement

Declined: the user selected Continue to implementation. Implementation and the stated defaults are authorized.


## Verification

Implemented the exclusion controls, persistent rules, analytics integration and
version 9 backup support. Server/UI/script tests, lint, TypeScript and production
build pass. Focused regressions cover every analytical surface, captured groups,
overlap, future imports, timing/adjacency, full/selective restore, protected
routes, restart persistence, mutation retries and late pre-change responses.
No browser surface was available for visual verification.
