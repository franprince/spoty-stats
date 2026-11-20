# Site motion: phase 5b notes (Your data as tape)

What phase 5b built, what it ruled, and where it still differs from mockups 02 and 07. The plan is `phase-5b-plan.md`; its rulings 5b-R1 to 5b-R6 stand unless a line below changes them.

## What changed

### Import as a fast-forwarding tape

`ImportControls.tsx`, `archive/import-tape.ts` and `archive/import-tape.css`

- **The import deck.** Your data › Import now opens on a kit `TapeDeck` beside the panel's words.
  - **The plate** names the file being recorded ("Import deck · file 2 of 5" under it while a selection uploads). Idle, it reads "Import deck".
  - **The counter** shows the share of rows done, but only when the server counts both the rows done and the total; it rounds down. While reconciling it shows the rows done, and otherwise dashes. Upload progress isn't measured, so it isn't faked.
  - **The label** has a stage word in large type ("Sending", "Waiting", "Reading", "Checking", "Recording", "Lining up") over what that stage is doing ("7,000 of 12,937 rows").
  - **The reels** play while a file is sent, queued, read or checked. They fast-forward (`wind`) while it records and reconciles, and the tape packs onto the right reel as rows are done. Idle, the deck holds a blank tape, "Ready".
  - **"Import JSON files"** is the deck's transport key.
- **The rack.** Every import job is a small `TapeSpine`, titled with what it added ("+16,044"), "Already on the tape", "Failed" or the stage word. Its level bar shows progress, and failed or interrupted jobs are blank tapes.
  - The body keeps the server's own status line word for word, with Retry.
  - "Download archive backup" and the file-name advice moved beside the deck.
- **Batches.** A batch is the jobs this browser started or saw running, until none runs. It is kept in `localStorage`, so a reload or leaving the page mid-import keeps it. When it settles with something new, `ImportControls` hands it to the panel through `onFinished`. `ImportControls` itself still makes no request besides `/api/import-jobs…`.

### The certified summary

`archive/ImportSummary.tsx` (lazy), `archive/import-summary.ts` and `archive/import-summary.css`

- **The plaque.** The finished batch is certified in 07's language: a framed `Plaque` in the archive tier.
  - **The art** is the recorded tape (a cassette whose label reads the archive's years, "2021–2026") with an archive `Medal` over its corner. The medal shows the count ("59K"), and its notes burst as it lands.
  - **The heading** reads "58,922 listens added from 5 files".
  - **The lines:**
    - the tape's new range: "The tape now runs from Jan 1, 2021 to Sep 8, 2026."
    - how it moved: "It reaches back 3 years and 9 months further than before."
    - records read, rejected and catalog counts
    - "Milestones unlocked", with each `TierPill` and its line
  - **The actions** are "See them in Milestones" and Done.
- **What came in** (5b-R1):
  - "Listens added" is the change in the archive's counted events between a snapshot taken as the batch starts and the archive read once the batch settles.
  - Without a "before" snapshot, it says "records added", from the server's `inserted`.
- **Milestones** use phase 2's queue and seen set unchanged (5b-R3):
  - A first run shows none and seeds all.
  - Later runs show at most three and seed the rest ("44 more recorded quietly in Milestones").
  - The shown ones are written as seen, so Milestones never celebrates them again, and as this session's new ones, so Milestones marks them New.
  - A failed read writes nothing, and Milestones celebrates them as usual later.
  - `readFresh` and `writeFresh` moved from `Milestones.tsx` into `unlock-seen.ts` so both pages share them.
- **Once:**
  - `useMoment('import-summary:<batch>', …, { scope: 'local' })` plays it once per import on this device.
  - Later visits open it finished with Replay, until Done puts it away. Done moves focus to the panel heading.
  - Reduced motion opens it still.
  - Nothing is certified for these: `already_imported`, 0 inserted, failures only, and jobs that had already finished when the page first saw them.

### Coverage as tape

`explore/CoverageCalendar.tsx`, `explore/coverage-tape.ts` and `explore/coverage-tape.css`

- **The deck** is a kit `TapeDeck`, sticky in the left column from 1000px:
  - **The plate:** "Archive tape" over the archive's first and last day.
  - **The counter** rolls to the loaded year.
  - **The label:** the year over "252 recorded days · 18,874 records", with a 4×3 month grid as its picture. A year with no records is a blank tape.
  - **The meter** reads the recorded share of the year's days on the tape ("252 of 255 days").
  - **The controls:** Earlier, Later, and a "Wind to a year" range with a dot for each year with records and a ring for each blank one. The reels wind or rewind for 600ms on each change, and stay still under reduced motion.
- **Under the deck:**
  - the summary line ("N active days in YEAR", "N records retained")
  - the Fewer–More legend, plus "Blank stretch" and "Not on the tape" keys
  - "Sources on the tape": each source's count and its first and last day, from the report
- **The tower** holds one large `TapeSpine` per archive year, newest first. Each is a button that loads its year:
  - "R of N days"
  - a 12-cell month strip
  - its blank stretches in words ("17 blank stretches, longest 5 days, Dec 15 – Dec 19")
  - the year's record count, with "In the deck" on the loaded year
- **The loaded year, month by month:** each month is a large `TapeSpine` whose body is a strip of today's day buttons. Their `aria-label`, `aria-pressed`, `title` and number are unchanged.
  - A day in a blank stretch is dashed, and a day off the tape (before the first record or after the last) is faint.
  - The strip's columns follow its own width (16, 11, 8 or 7), so a cell is never narrower than 24px.
  - The selected-day line keeps its wording, sources included. It shows under the deck on wide, tall screens, and under the day's month otherwise. CSS keeps exactly one copy.
- **Gaps** follow 5b-R4: only days with no records strictly between the archive's first and last local days, said in words.
- **Data** follows 5b-R5: one `['explore-coverage', …]` query per archive year, from the same endpoint and cache as before.
  - A year still loading reads "Reading this year…", and a failed one "Couldn't read this year", never "No records".
  - Once drawn, the tower stays drawn through a refetch or retry.
  - A polite live line announces the loaded year.
- **The moment** is the tape arriving: the spines slide in and the counter rolls. It uses `useMoment('coverage-tape')` with the standard Replay in the head, and reduced motion opens it finished.
- **Removed:** the `<select>` year picker (5b-R6), and the unused calendar rules in `explore.css` and `poster-ui.css`. `tests/ui/analytics-loading.test.tsx` lost its `<select>` step. The unloaded-year check moved to `coverage-tape.test.tsx`.

## Rulings added while building

- **5b-R7.** The plate names the file and the label carries the stage word. The brief asked for "the plate naming the file", and long export names don't fit the cassette label.
- **5b-R8.** The summary reads `/api/archive` itself once it mounts, which is always after the batch settled, rather than waiting on the page's 30s archive poll. This rules out a stale "after".
- **5b-R9.** Batches are keyed by their last new job and its time, so retrying a failed file is a batch of its own.
- **5b-R10, day strip steps.** The plan's 31, 16 and 11 columns at 560px and 360px gave cells under 24px. The strip now picks 16, 11, 8 or 7 columns from its own width, so a 375px phone gets 8 per row, at least 24px each.
- **5b-R11, Coverage layout.** The deck column is 400px, not the Time Machine's 540px, so months get 16 columns at 1280px. The month list sits under the tower in the right column, so the sticky deck stays in view.
- **5b-R12, Coverage colour.** Every tape stripe is the accent colour: coverage has no artist to colour a year by, and the accent matches the day levels.

## Still different from the mockups, and why

**07 Certified**

- The summary sits inline in the Import panel, not in an app-level dialog: an import is something you are watching on this page.
- The art is a cassette, not 07's turntable: an import is a tape being recorded.
- The plaque is always the archive tier. The milestones it unlocked keep their own tiers on their pills.
- The 4.7s centred stage and the FLIP into the plaque are not built (as in phase 2, P2-R8). The plaque's own moment plays instead: figure roll, medal flip and burst, bars, then frame and lines.

**02 Time Machine**

- Stripes are the accent colour, not an identity colour per year (5b-R12).
- There is no "Rewind from today" key, and the counter rolls straight to the picked year rather than a year at a time.
- The tower's tapes carry a month strip and blank-stretch words where 02 has artist names.

## For the owner and the kit owner

- **Coverage's first load after a data change is slower.** It measured about 3.7s cold for the 12 years in parallel on the archive copy (213,744 observations), about 0.4s for one year as before, and about 5ms per year once cached. The server's analytics cache keeps the answers until the next import or sync, and its warm-up doesn't precompute coverage. Options, none taken here:
  - a `months` field in one request, which needs server work and an `ANALYTICS_VERSION` bump;
  - adding coverage years to the warm-up;
  - drawing the deck as soon as its own year arrives and filling the tower in after.
- **Page CSS that reaches into kit internals.** A kit change to these would break these pages:
  - `.import-rack .kit-spine` and `.import-rack .kit-spine-body` (`archive/import-tape.css`): job words get their own line.
  - `.import-summary-plaque .kit-plaque-lines p` (`archive/import-summary.css`).
  - `[data-moment='play'] .import-summary-art .kit-deck` (`archive/import-summary.css`): the tape's entrance, with both reduced-motion guards.
- **"Listens added" is safe mid-batch.** An import's inserts and its reconciliation commit in one transaction (`importer/history.ts`), so a "before" taken while a file runs never includes part of that file.
- **Follow-up:** Time Machine's Earlier and Later drop focus to the page at the ends, the issue fixed here for Coverage (`moments/TimeMachine.tsx`).

## Review

One whole-phase Opus review of `origin/main..HEAD` found no high-severity issue: 2 medium and 11 low. All are fixed, each with a test where one fits.

- **Medium:**
  - **A batch could lose a job the server stopped listing.** The server keeps 20 jobs and evicts the oldest complete ones, and another tab may hold a list older than the job. The batch now keeps each watched job's result the first time it is seen ended. A job missing from the list counts as gone only once a list at least 5s newer than its watch says so. Tested with an evicted job, and the test was confirmed to fail without the fix.
  - **Coverage's years mixed UTC with local days.** The tower's years came from the report's UTC timestamps, but the tape's bounds are the API's local days. Near New Year that drew a year before the first record as blank, or skipped one. The years now follow the answer's local first and last days.
- **Low:**
  - A selection between files now holds its batch, so another tab can't settle it early. The hold lapses after 10 minutes and is released on unmount.
  - The summary's updates check that they belong to the same batch.
  - "Imported <day>" uses the app's timezone, not UTC.
  - The summary's clip no longer cuts the focus rings of Done and Replay.
  - `shortCount(999_600)` reads "1M", not "1000K".
  - Dead code removed: an unused colour token, and the snapshot's `revision` (unused since 5b-R8).
  - Milestones now has a test proving it never celebrates what a summary already certified.
  - The "fails" and "finished before the page saw them" tests now prove a batch was started and cleared, or never started.
  - Coverage:
    - an unread year gets a neutral scrub dot and isn't counted as blank
    - Earlier and Later keep focus at the ends
    - loading a year from the tower by keyboard doesn't scroll focus off-screen
    - "Wind to a year" isn't announced twice
    - dead CSS removed

**Not changed here:** the same focus issue in Time Machine (see the follow-up above).

## Verification

- `bun run lint`, `npx tsc -b`, `bun run format:check` and `npx vitest run` pass: 772 tests, after merging `origin/main` with phase 5a. `tests/ui/import-controls.test.tsx` passes unedited.
- **Headless Chromium at 1280px and 375px, in dark and light,** on my own Vite (5186) and API (3016) against a copy of the archive:
  - Coverage, beside `reference/02-time-machine.html`.
  - The import deck, with job stages pinned through `page.route`.
  - No sideways scroll on either page at 375px.
- **A real import:** on an empty scratch archive (API 3017, Vite 5187), the owner's export files went in through the page in two steps, 2024–2026 and then 2021–2024.
  - The deck wound through each file with real percentages.
  - The first summary certified "44,580 listens added from 4 files". Five were picked; one had already been imported by a probe.
  - The second certified "58,922 listens added from 5 files" and "It reaches back 3 years and 9 months further than before". It showed 3 milestones unlocked, with "44 more recorded quietly in Milestones".
  - Its moment was caught mid-play (figure rolling, medal flipping), and a new browser context opened it still, with Replay.
  - After the review fixes, checked in the live app:
    - 375px, dark and light: no sideways scroll.
    - Reduced motion: still, with no Replay, and the deck's reels still.
    - Replay plays, then settles.
    - Done's focus ring sits inside the clip (ring at 344px, clip at 347px).
    - "See them in Milestones" opens Milestones with no celebration dialog.
  - New pills are covered by the Milestones unit test: they live in `sessionStorage`, which a fresh browser context doesn't carry.
- **Reduced motion:** Coverage opens finished, with no Replay and still reels. The summary opens still.
- **Seen in passing:** `explore-sessions.test.tsx` failed twice in about five full parallel runs. It passes alone and isn't touched here. The likely cause was `coverage-tape.test.tsx`, then the slowest suite (44s in a parallel run).
- **`coverage-tape.test.tsx` sped up** from 25s to 5.4s alone, and to about 14s in a parallel run. Role queries now look only inside the tower, the deck or a month, and day buttons are found by label. The one real 600ms wait now uses fake timers. No assertion was weakened.

## Bundle (kB gzip, `vite build`, before → after)

| Chunk                                   | Before | After | Change |
| --------------------------------------- | ------ | ----- | ------ |
| Entry `index.js`                        | 84.38  | 84.48 | +0.10  |
| `Archive.js`                            | 11.31  | 14.35 | +3.04  |
| `Archive.css` (new: import deck, rack)  | –      | 0.86  | +0.86  |
| `CoverageCalendar.js`                   | 1.34   | 6.17  | +4.83  |
| `CoverageCalendar.css` (new)            | –      | 2.56  | +2.56  |
| `ImportSummary.js` + `.css` (lazy, new) | –      | 3.54  | +3.54  |
| `YourData.js`                           | 0.80   | 1.04  | +0.24  |

- `Plaque` and `Medal` now share a chunk with phase 2's unlock: `Plaque.js` + `.css` at 3.60, with `Unlock` falling from 6.62 to 3.80.
- Milestone planning loads only with the summary (see `perf(import)`).
- Coverage's old calendar CSS left `explore.css`.
