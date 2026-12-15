# Timeline drag period: verification

December 15, 2026, on `feat/timeline-drag-period`.

## Automated

- `bun run ci`: see the result recorded at the end of this file.
- `bun run lint` and `bun run format:check` from a detached copy outside
  `.worktrees/`: clean.
- New tests: `tests/ui/waveform.test.tsx` (span by drag and by keys, Escape,
  release outside the bars, slips and returns, bars outside the span),
  `tests/ui/home.test.tsx` (whole-month dates and clamping, one request on
  release, keyboard path, the way back and focus, no span without a way to
  set the period), `tests/ui/music-stats.test.tsx` (the app: one custom
  request, the period button's name, Back, forgetting on another choice of
  period), `tests/ui/public-home.test.tsx` (a drag on the public page browses
  and makes no request).

## In a browser

An invented archive (`tests/visual/make_fixture.py`, 49 months) in a scratch
database, one Bun process on port 3105, the app's built-in browser pane.

| Check | Result |
| --- | --- |
| Mid-drag, March to August 2023: block, dimmed bars outside, tag "Mar 2023 – Aug 2023 1,578 listens", deck unchanged | as specified |
| Release: period button "2023-03-01 – 2023-08-31 · Music", one `/api/home-timeline` request with `range=custom&from=2023-03-01&to=2023-08-31`, timeline of 6 months, focus on the deck heading, "Back to All history" on the deck | as specified |
| A real mouse drag right to left, July 2024 to August 2023 | period 2023-08-01 – 2024-07-31, 12 months |
| "Back to All history" | All history, 49 months, button gone, focus on the heading |
| Shift + Right three times from August 2023 | status "August 2023 to November 2023, 1,019 listens. Enter to apply, Escape to cancel." |
| Escape | span gone, period unchanged |
| Shift + Left twice, Enter | period 2023-06-01 – 2023-08-31, deck on its summary |
| Light theme at 375px wide, mid-drag | block and tag drawn, no horizontal overflow, `touch-action: pan-y` on the bars |

## Not checked

- A drag with a real finger. The 375px check used synthetic pointer events
  of type touch; the gesture rests on the existing `touch-action: pan-y`.
- `/share/<token>` in a browser. The public page is covered by its tests
  only, which pass unchanged plus one new case.
- The full `tests/visual` capture and comparison (about 40 minutes).
- A screen reader.
