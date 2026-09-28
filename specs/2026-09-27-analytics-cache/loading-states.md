# Loading and refresh behavior

Status: Implemented locally (2026-09-28)

## Authorized scope

The user approved implementation of the discussed UI behavior on 2026-09-27:
retain same-filter results during refresh, skeletons when matching data is absent,
and retained results plus retry after refresh failures. This follow-up implements
that behavior using the existing React Query cache. The broader analytics cache
specification remains Draft.

## Accepted behavior

- Dashboard, Stories, Explore, Activity and details use accessible loading shapes
  when no result exists for the current query.
- Same-query refresh keeps content and controls mounted, with an unobtrusive
  update status. Complete query responses replace their related figures together.
- Failed initial requests show retry; failed updates keep previous results and
  explicitly indicate that they could not be updated.
- A new filter never borrows another filter's results.
- Same-filter Stories updates preserve measures, date selections and valid
  playback positions. Coverage refresh preserves the chosen year/day.
- Completed imports and observed archive revisions refresh dependent analytical
  queries, including Stories and Explore.

## Implementation plan

Use a shared QueryFeedback/AnalyticsSkeleton component and theme-aware static
skeleton styles. Apply the query-state contract at each analytical view. Keep
query keys tied to filters, invalidate coverage rather than replacing its key on
revision changes, and remove revision-driven StoryWorkspace remounts. Centralize
dependent analytical invalidation for imports and report revision changes.
Preserve valid timeline selections while safely bounding changed date ranges.

## Tasks

- [x] Add shared loading, refreshing, offline and error/retry presentation.
- [x] Integrate analytical views and preserve same-query interaction state.
- [x] Refresh all dependent views after new archive data.
- [x] Verify deferred requests, failures/retry, filter isolation and selection retention.
- [x] Run UI tests, lint and build; record validation.

## Spec refinement

The UI behavior was agreed in conversation and directly authorized for
implementation. This document records that bounded follow-up; full cache
implementation planning has not begun.

## Validation

- Full UI suite: 125 tests passed across 17 files.
- Repository lint and production build (including type-check and video bundle) passed.
- Deferred-request tests cover initial skeletons, retained same-filter results,
  refresh failures and retry, late-response filter isolation, revision-driven
  invalidation, coverage selections and Stories playback/range retention.
- Existing Stories test selectors now match the heading introduced by the prior
  visual redesign.
- Visual verification was attempted using synthetic data in an in-memory preview;
  no browser was connected. The temporary preview server was stopped.
