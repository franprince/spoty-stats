# Spotify polling history and duplicate review pagination

Status: Implemented; PR pending

## Problem

Successful Spotify polls that return no items update sync state but create no listening import. The Import history table therefore cannot show that the polling job ran. Also, duplicate-song review puts “Select this page” above the cards and page navigation below them, making repeated page selection require scrolling.

## Goals

- Keep listening imports limited to actual returned records, while recording each Spotify sync attempt separately, including successful empty responses and failures.
- Show recent attempt outcome, time, returned and inserted counts, and failure details in the Spotify connection panel.
- Keep the existing incremental `after` cursor request so routine polling does not fetch the newest 50 records on every run.
- Put duplicate-review page navigation beside page selection above the cards.

## Scope and assumptions

- Record manual and scheduled sync invocations after sync eligibility checks. Requests rejected because syncing is disabled or another job is active do not represent Spotify API attempts.
- Keep attempt data operational and separate from listening imports and archive backups. Retain a bounded recent history (100 attempts).
- Successful responses with zero items are labeled “No new activity”. A successful non-empty response remains distinct even if all records were already imported. API or token errors are recorded as failures.
- Preserve the existing background job health status and console reporting.

## Acceptance criteria

1. Every started sync is recorded as running, then completed as empty, successful, or failed with timestamps and returned/inserted counts.
2. An empty successful response creates no listening import, yet appears in the separate recent sync-attempt list.
3. A failed request appears in the attempt list and preserves the existing failure status shown in the UI and console.
4. Attempt records are bounded and excluded from portable archive backups.
5. Normal sync keeps the incremental `after` cursor and does not request the latest 50 plays unconditionally.
6. Duplicate review exposes page navigation above the cards alongside “Select this page”; selection continues to accumulate across pages.
7. Server and UI tests cover attempt outcomes, empty responses, and selecting across pages. Project CI passes.

## Spec refinement

Declined on 2026-09-26. The user chose to continue directly to planning.
