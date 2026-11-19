# Moments page, Home selection summary and right-sized milestones Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home opens on a summary of the selected period (lifetime by default), On this day and Milestones move to a new Moments destination that follows the period, and milestones drop the 100-listen song mark and stop capping headline milestones.

**Architecture:** The server stops forcing full history for `/api/on-this-day` and `/api/milestones` and keeps the period in their cache keys. `/api/home-timeline` gains a `summary` counted over the whole selection in the same pass as its months. The client adds a `moments` destination that renders the two panels' opened layouts, and Home renders the summary with the existing month view, hiding month-only parts.

**Tech Stack:** React 19 + TanStack Query (Vite), Bun + SQLite server, `bun test` for server tests, Vitest + Testing Library + user-event for UI tests.

**Spec:** `specs/2026-11-19-moments-page/spec.md` (approved by the owner on 2026-11-19). Read it before your task.

## Global Constraints

- Rule: everything counts lifetime by default; when a period is picked, only data from that period is counted. This applies to Home and to Moments.
- Nothing changes what a counted listen is (skip rules, exclusions, artist groups and track groups stay as they are). No new provider data, Spotify scope or outbound request.
- `MILESTONE_RULES.song` is `[250, 500, 1000]`. `kept` stays 100 and caps song milestones only; every archive-listens, measured-hours and artist milestone is always returned. Thresholds are not scaled for short selections.
- The summary counts every counted listen in the selection, with a month's limits: leaders top 6 plus ties at 6th capped at 10, songs top 5, albums top 6, same sort order and share definition.
- Nav order: Home, Moments, Favorites, Explore, Your data. Moments sections: `on-this-day` ("On this day", default) and `milestones` ("Milestones").
- `ANALYTICS_VERSION` becomes `'analytics-load-v7'`.
- Selection labels in sentences and headings are "All history", "Last 12 months", "Last 6 months", "Last 28 days", a calendar year (for example "2023"), or the custom range "YYYY-MM-DD – YYYY-MM-DD". The Period control's own button keeps its current wording ("6 months", "28 days").
- No heading or note on the Home summary says "month".
- UI tests drive interactions with `@testing-library/user-event`; `fireEvent` only for image errors and range inputs.
- Work in `/home/fran/Documentos/repos/spoty-stats/.worktrees/moments-page` on branch `feat/moments-page`. Every commit message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before each commit: `bun run lint`, `npx tsc -b` and `bun run format:check` pass (run `bun run format` to fix formatting).

## Review Focus

1. An empty selection (a period with no listens): Home shows its existing empty state and both Moments sections show an empty message naming the selection, never a crash or a "0%" leader. Tests: Task 3 (empty summary), Task 6 (empty messages).
2. Changing the period while a month is open returns Home to the summary, and with no month selected the strip is still reachable by keyboard. Test: Task 4.
3. Two selections never share a cached Moments answer, and answers cached under v6 are never served. Test: Task 1.
4. A joint lead and unidentified credits in the summary: the tie shows "Joint leading artist" and unidentified listens stay in the total. Test: Task 3 (server), Task 4 (label).
5. A period that starts after the archive does: the 1,000th listen counts from the period's first listen, and a `next: null` answer never breaks the page. Tests: Task 1 (counting), Task 2 (null `next`).

---

### Task 1: Moments' data follows the selection (server)

**Files:**
- Modify: `src/server/on-this-day.ts` (drop `fullHistory`, keep `identifiedArtist`, `byListens`, `parseDay`)
- Modify: `src/server/milestones.ts` (import and use of `fullHistory`)
- Modify: `src/server/analytics-cache/request.ts:151-166` (the list of paths whose period is stripped)
- Modify: `src/shared/analytics-cache.ts:1`
- Test: `tests/server/on-this-day.test.ts`, `tests/server/milestones.test.ts`

**Interfaces:**
- Produces: `createOnThisDay(db, analytics, clock)(filters, day)` and `createMilestones(db, analytics, clock)(filters)` now read `analytics.exploreData(filters)` unchanged. `fullHistory` is deleted (no other users).

- [ ] **Step 1: Write the failing tests**

In `tests/server/milestones.test.ts`:
- In `the Nth counted listen names its song and day; skips and exclusions shift it`, replace the final "never narrow full history" assertion with: `milestones(filters('&range=custom&from=2020-02-01&to=2020-03-31'))` has `events: 257` and `reached: []` (744 January listens fall outside; 256 February listens plus "Later" remain).
- Add `counting starts at the selection's first counted listen`: import `run('2021-01-01T00:00:00Z', 1500, (i) => ['Song ' + i, 'Artist ' + i])`; with `filters('&range=custom&from=2021-01-11&to=2021-12-31')` expect `reached[0]` to match `{ id: 'listens:1000', day: '2021-02-21', track: { name: 'Song 1239' } }`.
- Rename `the request keeps only timezone and content and always follows the clock` to `the request keeps the whole selection and always follows the clock`. Assert that for `timezone=UTC&range=custom&from=2024-01-01&to=2024-02-01` and for `timezone=UTC&content=all&minimum_ms=30000`, `calculationFor` of `/api/milestones?…` has the same `query` as `calculationFor` of `/api/home-timeline?…`, with `clock: true`. Keep the invalid timezone and content assertions.

In `tests/server/on-this-day.test.ts`:
- Add `only years inside the selection are listed`: records on 18 November of 2019, 2020, 2021 and 2022; clock `at('2026-11-18T12:00:00Z')`; with `filters('&range=custom&from=2020-01-01&to=2021-12-31')` expect `years.map((y) => y.year)` to equal `[2021, 2020]` and `first_day` to be `'2020-11-18'`.
- Rewrite `requests are validated and only the undated form follows the clock`: the undated `range=28d&anchor=today&minimum_ms=30000` request keeps the same `query` as `/api/home-timeline` for that query, with `clock: true`; a dated request with `range=all` has `clock: false`; a dated request with `range=28d` has `clock: true`. Keep the day validation loop.

In `tests/server/analytics-cache.test.ts`, add `the cache version moves with the new answer shapes`: `expect(ANALYTICS_VERSION).toBe('analytics-load-v7')`, and update any existing assertion of the old string.

- [ ] **Step 2: Run them to verify they fail**

Run: `bun test tests/server/milestones.test.ts tests/server/on-this-day.test.ts`
Expected: the new and rewritten tests FAIL (full history is still read; the period is stripped from the query).

- [ ] **Step 3: Implement**

Use `analytics.exploreData(filters)` in both calculations and delete `fullHistory`. In `request.ts`, remove `'/api/on-this-day'` and `'/api/milestones'` from the list that deletes `range`, `anchor`, `from`, `to` and `minimum_ms`; leave the `clock` rule as it is (rolling ranges are now visible to it). Set `ANALYTICS_VERSION = 'analytics-load-v7'`. Update the doc comments that say these answers read full history.

- [ ] **Step 4: Run the server suite**

Run: `bun test tests/server`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/server src/shared/analytics-cache.ts tests/server
git commit -m "feat(moments): On this day and Milestones follow the selected period"
```

### Task 2: Right-sized milestone rules and Next bars

**Files:**
- Modify: `src/shared/milestones.ts`, `src/server/milestones.ts`
- Modify: `src/components/home/Milestones.tsx` (null `next`, meter fill, song-cap note only)
- Modify: `tests/ui/fixtures/home-panels.ts` (`emptyMilestones`)
- Test: `tests/server/milestones.test.ts`, `tests/ui/milestones.test.tsx`

**Interfaces:**
- Consumes: Task 1's selection-following `createMilestones`.
- Produces (in `src/shared/milestones.ts`):

```ts
export interface Milestones {
  // ...existing fields...
  first_day: string | null; // first counted local day in the selection
  total: number; // every song milestone reached, kept or not
  reached: Milestone[]; // every headline milestone + the newest `kept` song milestones, newest first
  next: {
    listens: { from: number; threshold: number; remaining: number };
    hours: { from: number; threshold: number; remaining_ms: number } | null;
  } | null; // null unless the period is All history
  upcoming: Anniversary[]; // empty unless the period is All history
}
```

`from` is the previous threshold in the sequence, 0 before the first.

- [ ] **Step 1: Write the failing server tests**

`total` now counts song milestones only. Update every assertion of it rather than bending the implementation: the first test's `total: 1` becomes `total: 0` (its only milestone is the 1,000th listen); `songs and artist entries…` goes from 4 to 1; `other content keeps archive totals…` stays `total: 0`.

- In `songs and artist entries cross their marks…`, the `song:100` row is gone: expect `total: 1` and `reached` to end at `['song:250:' + uri('AlphaAnthem'), '2022-01-11', 250]`.
- Replace `only the newest hundred milestones are kept, and the total says so` with `only song milestones are capped; headline milestones are all kept`: 105 songs × 250 listens interleaved (`run('2015-01-01T00:00:00Z', 26250, (i) => ['Song ' + (i % 105), 'Artist ' + (i % 105)])`). Expect `total: 105`; exactly 100 `song` rows in `reached`; `reached` also contains `listens:1000`, `listens:5000`, `listens:10000`, `listens:25000` and `hours:100`, `hours:500` (26,250 two-minute listens are 875 hours); days are newest first; `next` equals `{ listens: { from: 25000, threshold: 50000, remaining: 23750 }, hours: { from: 500, threshold: 1000, remaining_ms: 125 * 3600000 } }`.
- Add `Coming up and Next appear only on All history`: on any archive with an anniversary in the window (reuse the setup of `anniversaries of a first recorded listen are found across a year end`), `filters('&range=12m')` gives `upcoming: []` and `next: null`, while `filters()` keeps both.
- Add to the first test: `before.first_day` is `'2019-12-31'` (the first counted day).

- [ ] **Step 2: Run them to verify they fail**

Run: `bun test tests/server/milestones.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the rules**

Set `song: [250, 500, 1000]`. Keep every non-song found item, add the newest `RULES.kept` song items, then sort with the existing order (newest index first, `KIND_ORDER` on ties). `total` counts song items found. When `filters.range !== 'all'`, skip the anniversary pass and return `upcoming: []`, `next: null`. Add `from` to both `next` entries. Leave `shown` in place (Task 6 removes it).

- [ ] **Step 4: Update the client for the new shape**

In `Milestones.tsx`: render the Next group, the collapsed "Next:" note and the meters only when `data.next` is not null. A meter's fill is `(threshold − from − remaining) / (threshold − from)` (hours in ms: `(threshold·H − from·H − remaining_ms) / ((threshold − from)·H)`), clamped to 0–1. The truncation note reads "Showing the latest {kept songs} of {total} song milestones." and shows when kept song rows < `total`; the disclosure button's "Show the latest N" / "Show all N" wording compares kept song rows with `total` the same way (it compares all rows today). Add `first_day: null` to `emptyMilestones`, and in `tests/ui/milestones.test.tsx` set `total` in `panel()` to the number of song rows in `reached` (1).

- [ ] **Step 5: Write the UI tests**

In `tests/ui/milestones.test.tsx` (the panel is still on Home at this point):
- `fills each Next bar from the previous mark`: `next: { listens: { from: 150000, threshold: 200000, remaining: 32639 }, hours: { from: 8000, threshold: 9000, remaining_ms: 154.2 * 3600000 } }`; after opening the details, the listens bar's inner element has `style.width` `'34.7%'` and the hours bar `'84.6%'`.
- `shows no Next group when the answer has none`: `next: null` renders without crashing and without a "Next" heading.
- Update `keeps a long list compact and says when older milestones are not kept` to the new note wording.

- [ ] **Step 6: Run the tests**

Run: `bun test tests/server/milestones.test.ts && npx vitest run tests/ui/milestones.test.tsx`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/shared/milestones.ts src/server/milestones.ts src/components/home/Milestones.tsx tests
git commit -m "feat(milestones): song marks from 250, headline milestones never capped, bars fill from the last mark"
```

### Task 3: Selection summary in the Home timeline (server)

**Files:**
- Modify: `src/shared/home-timeline.ts`, `src/server/home-timeline.ts`
- Modify: `tests/ui/fixtures/home-panels.ts`, `tests/ui/fixtures/home-timeline.ts`, and the inline `HomeTimeline` literals in `tests/ui/*.test.tsx` (add a `summary` so they type-check)
- Test: `tests/server/home-timeline.test.ts`

**Interfaces:**
- Produces: `HomeSummary` exactly as written in the spec, and `HomeTimeline.summary: HomeSummary`.

- [ ] **Step 1: Write the failing tests**

In `tests/server/home-timeline.test.ts` (use the file's `event(day, artist, title)` and `filters(q)` helpers):
- `the summary counts the whole selection with the month rules`: events 2025-01-01 Alpha, 2025-01-02 Beta, 2025-01-03 Beta, 2025-01-04 with `master_metadata_album_artist_name: null`, 2025-03-31 Gamma. Expect `summary` to match `{ events: 5, active_days: 5, months: 2 }`; `summary.leaders[0]` to match `{ name: 'Beta', events: 2, share: 0.4 }`; Alpha and Gamma both at 1 listen and share 0.2; the sum of `summary.leaders[].events` equal to `summary.events` (the unidentified credit is a leader entry or is otherwise kept in the total exactly as months do; assert whichever matches `months[0].leaders` for January).
- `the summary follows the period`: with `filters('&range=custom&from=2025-03-01&to=2025-03-31')`, `summary.events` is 1 and `summary.leaders[0].name` is 'Gamma'.
- `the summary counts listens older than the 240 shown months`: events 2004-01-01 and 2025-01-01; `truncated` is true and `summary.events` is 2.
- `an empty selection has an empty summary`: no imports; `summary` equals `{ events: 0, measured_ms: 0, measured_events: 0, active_days: 0, months: 0, leaders: [], songs: [], albums: [] }`.
- In `songs, albums and artwork keys describe the month`, also expect the summary's songs and albums to carry the same keys and the summary's media keys to be present in `media`.
- `songs and albums played in several months are counted once per listen in the summary`: one song on one album played twice in January and three times in March 2025. Expect the summary song and album `events` to be 5, January's to be 2 and March's to be 3 (the month loop mutates the album object `art.album` returns, so the summary must hold its own objects).

- [ ] **Step 2: Run them to verify they fail**

Run: `bun test tests/server/home-timeline.test.ts`
Expected: FAIL (`summary` undefined).

- [ ] **Step 3: Implement**

Accumulate a whole-selection bucket in the existing row loop **before** the `month < start` skip, so rows outside the 240-month window still count. Build its leaders, songs and albums with the same helpers, limits, sort and hidden-artwork rule as a month, and add their media keys. `months` is the number of distinct local months with a counted listen.

- [ ] **Step 4: Update the UI fixtures**

Give every `HomeTimeline` literal in `tests/ui` a `summary` (an empty one is fine where the test does not look at it) so `npx tsc -b` passes.

- [ ] **Step 5: Run the tests**

Run: `bun test tests/server && npx vitest run`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/shared/home-timeline.ts src/server/home-timeline.ts tests
git commit -m "feat(home): count a summary of the whole selection with the timeline"
```

### Task 4: Home opens on the selection summary (client)

**Files:**
- Create: `src/components/filters/selection-label.ts`
- Modify: `src/components/filters/PeriodControl.tsx` (`periodSummary` uses the new helper)
- Modify: `src/components/home/Home.tsx`, `src/components/home/MonthDetail.tsx`, `src/components/home/MonthStrip.tsx`
- Test: `tests/ui/home.test.tsx`, `tests/ui/filters.test.tsx` (if `periodSummary` is covered there)

**Interfaces:**
- Consumes: `HomeTimeline.summary` (Task 3).
- Produces: `selectionLabel(query: string): string` in `src/components/filters/selection-label.ts`, returning "All history", "Last 12 months", "Last 6 months", "Last 28 days", a calendar year ("2023"), or "YYYY-MM-DD – YYYY-MM-DD" from a filter query string. It shares the year and custom-range logic with `periodSummary`, whose own output does not change. Task 6 uses `selectionLabel`.

- [ ] **Step 1: Write the failing tests**

In `tests/ui/home.test.tsx` (give the file's `timeline` a `summary` led by ALPHA with 40 of 112 listens and a second leader BETA):
- `opens on a summary of the selection with no month selected`: the hero eyebrow reads "All history · Your leading artist"; "ALPHA" and "40 of 112" are shown; there is no "Play as story" button, no "Save card" button and no "months running at the top" text; no heading inside the summary section matches `/month/i`; no strip button has `aria-pressed="true"`.
- `selecting a month opens it and Back returns to the summary`: click a strip month with `userEvent`; "Play as story" appears; click "Back to All history"; the summary is back and no strip month is pressed.
- `names the selection in the summary`: mounting with `query="range=12m&timezone=UTC"` shows "Last 12 months · Your leading artist"; with `range=custom&from=2023-01-01&to=2023-12-31` it shows "2023 · Your leading artist".
- `a joint lead is called joint`: summary leaders ALPHA and BETA both at 40 listens → "Joint leading artist".
- `a new selection returns to the summary`: open a month, then rerender `Home` with `query="range=12m&timezone=UTC"`; the summary shows "Last 12 months · Your leading artist" and no strip month is pressed.
- `the strip is reachable by keyboard with no month selected`: with the summary open, exactly one strip button has `tabIndex` 0, and it is the latest listened month.
- Adapt the existing tests that assumed the latest month opens first (`selects the latest month…`, `shows month detail, moves with arrow keys…`, `labels gaps…`, `reports truncation…`, `names each run…`) by selecting the month first; keep their assertions about the month view.
- Unit test `selectionLabel`: `range=all` → "All history", `12m` → "Last 12 months", `6m` → "Last 6 months", `28d` → "Last 28 days", `range=custom&from=2023-01-01&to=2023-12-31` → "2023", `range=custom&from=2023-01-01&to=2023-03-03` → "2023-01-01 – 2023-03-03".

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/ui/home.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

`picked === null` shows the summary; the accent follows the summary leader while it is shown. Generalize `MonthDetail` however reads best (spec leaves this to the builder) so the summary hides the run, **Play as story**, **Save card**, chapter and era names and month notes, and its headings never say "month" (for example "Also leading" and "The records behind {label}"). Details opened from the summary use `query` unchanged (the selection). The month view gains a "Back to {label}" button that clears `picked`. `MonthStrip` accepts `selected: null`: nothing is pressed and the latest listened month carries `tabIndex={0}`. The footnote says "in the selection" while the summary is shown. The On this day and Milestones panels stay on Home for now (Task 5 moves them).

- [ ] **Step 4: Run the UI suite**

Run: `npx vitest run`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components tests/ui
git commit -m "feat(home): open on a summary of the selected period"
```

### Task 5: The Moments destination (route, page shell, moves)

**Files:**
- Modify: `src/navigation.ts`, `src/App.tsx`, `src/shell.css`, `src/components/home/Home.tsx`
- Create: `src/components/moments/Moments.tsx` and `src/components/moments/moments.css` (from `home-panels.css`)
- Move: `src/components/home/{OnThisDay,Milestones,PanelArt,PanelDetails}.tsx` and `panel-query.ts` to `src/components/moments/` (keep `Frame` in `home/` and import it)
- Delete: `src/components/home/HomePanels.tsx` (its error boundary moves into `Moments.tsx`) and Home's lazy import of it
- Test: `tests/ui/navigation.test.ts`, `tests/ui/on-this-day.test.tsx`, `tests/ui/milestones.test.tsx`, `tests/ui/home.test.tsx`

**Interfaces:**
- Produces: `Destination` includes `'moments'`; `defaultSection.moments === 'on-this-day'`; `Moments({ section, query, timezone, onSection }: { section: string; query: string; timezone: string; onSection: (id: string) => void })` renders the active section's panel. Panels keep their current props for now; Task 6 changes their behaviour.

- [ ] **Step 1: Write the failing tests**

- `tests/ui/navigation.test.ts`: rename `has four destinations` to `has five destinations in order` with ids `['home', 'moments', 'favorites', 'explore', 'data']`; `parseLocation('?tab=moments')` gives section `'on-this-day'`; `parseLocation('?tab=moments&section=milestones')` keeps it; `locationSearch({ tab: 'moments', section: 'milestones' })` is `'?tab=moments&section=milestones'`.
- `tests/ui/on-this-day.test.tsx` and `tests/ui/milestones.test.tsx`: mount `Moments` on the matching section instead of `Home` (drop the timeline stubs the panels no longer need); the existing behaviour tests keep passing there.
- The failure tests (`keeps the timeline when the panel fails…`, `keeps the timeline and the other panel when milestones fail…`) become `a section that fails says so and retries`: the alert reads "{Name} couldn't be shown." with "The rest of the page is unaffected." and **Try again** recovers.
- `tests/ui/home.test.tsx`: Home shows no "On this day" or "Milestones" region and never requests `/api/on-this-day` or `/api/milestones`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/ui/navigation.test.ts tests/ui/on-this-day.test.tsx tests/ui/milestones.test.tsx tests/ui/home.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

Add the `moments` entry second in `navigation` with label "Moments", description "Dates and round numbers from your listening.", the two sections (`on-this-day` "On this day", `milestones` "Milestones") each with a hint and a lucide-react icon not used by another destination, and `defaultSection.moments = 'on-this-day'`. In `App.tsx`, render a lazy `Moments` for `tab === 'moments' && customValid`, wiring `onSection` like Explore. Moments does not need the report, and the Period control shows on it (the existing `showFilters` rule already allows every tab but Your data; keep it that way). `Moments` draws its section tabs the way Favorites and Explore do and wraps the section in the error boundary from `HomePanels`, worded "The rest of the page is unaffected." Home stops rendering the panels. The phone bottom bar in `src/shell.css` becomes `repeat(5, minmax(0, 1fr))`; keep icons and labels, shrinking the label size only if 375px would overflow. Until Task 6, pass the panels `ready` as `true`.

- [ ] **Step 4: Run everything**

Run: `bun test tests/server && npx vitest run && bun run lint && npx tsc -b && bun run format:check`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat(moments): On this day and Milestones get their own page"
```

### Task 6: Moments sections show everything and follow the selection

**Files:**
- Modify: `src/components/moments/{OnThisDay,Milestones}.tsx`, `src/components/moments/panel-query.ts`, `src/components/moments/moments.css`, `src/shared/milestones.ts` (remove `shown`), `tests/ui/fixtures/home-panels.ts`
- Test: `tests/ui/on-this-day.test.tsx`, `tests/ui/milestones.test.tsx`

**Interfaces:**
- Consumes: Task 1 (server follows the period), Task 2 (`next: null`, `first_day`, `total` = song milestones), Task 4 (`selectionLabel`), Task 5 (`Moments`).
- Produces: `historyQuery(base: string, day?: string): string` returns `base` unchanged without a day, and with a day replaces `range`, `from` and `to` by `range=custom&from={day}&to={day}`, keeping the other filters.

- [ ] **Step 1: Write the failing tests**

- The request carries the whole selection: for `range=12m&timezone=UTC&content=music&anchor=latest&from=&to=&minimum_ms=0`, the `/api/milestones` and `/api/on-this-day` URLs include `range=12m` and `minimum_ms=0`.
- Every year and every milestone shows at once, with no "Show details", "Show all" or "Show less" button.
- On this day with `range=12m`, day `2026-11-18` and no years says "No records on November 18 within Last 12 months."
- Milestones with `next: null` shows "Coming up and Next count your whole history. Choose All history to see them." and neither group.
- Milestones with `range=custom&from=2023-01-01&to=2023-12-31` and `first_day: '2023-01-01'` leads with "{n} counted listens in 2023" and shows "Counted within 2023: totals start on Jan 1, 2023."
- Milestones with `range=28d`, no reached milestones and `events > 0` says "No milestones reached within Last 28 days."
- Opening a name requests details scoped to the selection (`range=12m` kept); On this day's per-day detail uses `range=custom&from={day}&to={day}` with the selection's other filters.
- Unit test `historyQuery` for both forms.
- Remove the collapsed-form tests (`shows the most recent earlier year in short…`, `keeps long histories compact…`, `shows the latest four milestones…`, `keeps a long list compact…`) and the "only after the timeline answered" tests; keep the song-cap note test on the opened list.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/ui/on-this-day.test.tsx tests/ui/milestones.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement**

Remove the collapsed forms, the `expanded` state and toggles, `ready`, and `MILESTONE_RULES.shown`, plus CSS used only by them. Both sections send the query as received (delete `panelQuery`). Use `selectionLabel(query)` for the copy above when the period is not All history; with All history, keep today's wording.

- [ ] **Step 4: Run everything**

Run: `bun test tests/server && npx vitest run && bun run lint && npx tsc -b && bun run format:check`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "feat(moments): show every year and milestone, counted within the selection"
```

### Task 7: Documentation

**Files:**
- Modify: `README.md`, `FUNCTIONAL_SPEC.md`, `TECHNICAL_SPEC.md`, `CHANGELOG.md`, `specs/INDEX.md`, `specs/2026-11-19-moments-page/spec.md` (status line)

- [ ] **Step 1: Update the docs**

- `README.md`: five destinations (Home, Moments, Favorites, Explore, Your data; phones show a five-tab bottom bar); Home opens on a summary of the selection, lifetime by default; Moments holds On this day and Milestones and follows the period; song thresholds 250/500/1,000; Coming up and Next only on All history.
- `FUNCTIONAL_SPEC.md` and `TECHNICAL_SPEC.md`: replace "read full counted history and ignore the date range and minimum duration" for these two endpoints, describe `HomeTimeline.summary`, the song-only cap, `next: null` off All history, and `analytics-load-v7`.
- `CHANGELOG.md`: one entry in the file's existing style.
- `specs/INDEX.md` and the spec's status: `Implemented`.

- [ ] **Step 2: Verify formatting**

Run: `bun run format:check`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add README.md FUNCTIONAL_SPEC.md TECHNICAL_SPEC.md CHANGELOG.md specs
git commit -m "docs: Moments page, Home summary and milestone rules"
```

### Task 8: Check it in the running app (controller, no code)

Run by the controller after the final review, not by an implementer. It covers what no test does: the 375px bottom bar and the anti-goal that a period selector never visibly does nothing.

- [ ] **Step 1: Start the app on the archive copy**

Create `.claude/launch.json` in the worktree with two configurations: `api` runs `bun src/server/index.ts` with `DB_PATH=/tmp/claude-1000/-home-fran-Documentos-repos-spoty-stats/4eb0cf6e-4236-41f9-9e85-536162365d08/scratchpad/listening.db` (port 3005, the Vite proxy target; no `APP_PASSWORD`, bound to localhost) and `web` runs `npx vite` (port 5173). Start both with the preview tool.

- [ ] **Step 2: Check Home**

All history opens on the lifetime summary; switching to Last 12 months, Last 28 days and 2023 changes the leader, figures and records each time; opening a month and pressing Back returns to the summary.

- [ ] **Step 3: Check Moments**

Both sections render opened; switching the period changes their answers; with 2023 the Milestones window note shows and Coming up and Next are replaced by the explanatory line; with All history the Next bars fill from the previous mark.

- [ ] **Step 4: Check the phone layout**

At the mobile preset (375×812), the bottom bar shows five destinations with icons and labels, no horizontal scroll and no overlap. Reset the viewport afterwards.
