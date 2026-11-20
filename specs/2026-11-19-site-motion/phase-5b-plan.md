# Phase 5b: Your data as tape — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import progress plays on a fast-forwarding `TapeDeck` and ends in a certified summary (Plaque, Medal, TierPill), and Coverage becomes a tape deck and tower with blank stretches where history is missing.

**Architecture:** Import keeps `ImportControls` as the job engine. It gains a deck, a rack of job tapes and a persisted batch tracker. A finished batch is handed up to `ArchiveImportPanel`, which shows a lazily loaded `ImportSummary` that reads milestones and coverage. Coverage keeps its per-year API. It asks for every year of the archive (one cached request each) and draws 02's deck and tower from kit parts.

**Tech Stack:** React 19, TanStack Query 5, plain CSS, Vitest, Testing Library and user-event.

**Spec:** `specs/2026-11-19-site-motion/spec.md` (Phases item 5), with the visual targets `reference/07-celebrations.html` (certified plaque) and `reference/02-time-machine.html` (deck and tower).

## Global Constraints

- Kit files in `src/components/motion/` are read-only. Compose `TapeDeck`, `TapeSpine`, `Plaque`, `Medal`, `TierPill`, `useMoment` and `MomentReplay`; copy none of them.
- No server changes, and no change to `ANALYTICS_VERSION`.
- Use only token colours and radii. Nothing under 13px. Both themes. No sideways scroll at 375px.
- Reduced motion, from both `prefers-reduced-motion` and `:root[data-reduce-motion]`, shows final states: no moment and no reels turning.
- One moment per page per visit. The Import page's moment is the summary; Coverage's is the tape arriving.
- `tests/ui/import-controls.test.tsx` passes unedited. Every existing status, alert and button text is kept.
- `ImportControls` makes no request besides `/api/import-jobs…`.
- Imports never flood unlocks. Use `planUnlocks`, `readSeen` and `writeSeen` unchanged: a first run seeds everything silently, and later runs show at most `QUEUE_MAX` (3) and seed the rest.
- New CSS files join `OWNED` in `tests/ui/style-contract.test.ts`.
- Gate before each commit: `bun run lint`, `npx tsc -b`, `bun run format:check` and `npx vitest run`. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings

- **5b-R1, words.** "Listens added" is the change in `coverage.effective` (events used in reports) between a snapshot taken when the batch starts and the coverage after it. Without a "before" snapshot, the plaque says "records added" from `ImportResult.inserted`.
- **5b-R2, which batches get a summary.**
  - A batch is the set of jobs this browser started or saw running, from the first one until none is active.
  - It gets a summary only if at least one job completed with `inserted > 0`.
  - These get none: `already_imported` or 0 inserted, failures only, and jobs that were already finished when the page first saw them.
  - A watched batch that finished while the page was closed plays its summary on return. It is shown for the first time then.
- **5b-R3, milestones.** The summary owns the celebration. It writes the seen set for both the shown and the seeded milestones, and the session's "fresh" ids for the shown ones. Milestones then marks them "New" and never celebrates them again. If the milestones request fails, nothing is written, and Milestones celebrates them as usual later.
- **5b-R4, coverage gaps.** A gap is a run of days with no records strictly between the API's local `first` and `last` days. Days before `first` or after `last` are "not on the tape", never gaps. Gaps are said in words ("2 blank stretches, longest 34 days, Feb 2 – Mar 7"), never only drawn.
- **5b-R5, coverage requests.** One `['explore-coverage', …]` query per archive year, as today's key. They are invalidated by imports, as today.
- **5b-R6, year picker.** The `<select>` gives way to the deck's Earlier and Later keys, a "Wind to a year" range and the tower's year buttons, as on the Time Machine.

## Review Focus

1. A batch of several files plays one summary for the whole batch, never one per file. Pinned in Task 3: `onFinished` fires once for a two-file selection.
2. Leaving the page mid-import and coming back after it finished still gives the summary, exactly once. Pinned in Task 3 (remount) and Task 4 (a second mount opens still).
3. An archive with gaps at the very start or end must not call the time before the first or after the last record "blank". Pinned in Task 2's model test.
4. A phone at 375px with 31 day buttons in a month tape: the targets stay at least 24px and the page never scrolls sideways. Pinned in Task 2's CSS (11 per row under 360px) and checked in Task 5.
5. Done on the summary must not drop focus to `<body>`. Pinned in Task 4: focus moves to the panel heading.

---

### Task 1: Shared plumbing (controller)

**Files:**

- Modify: `src/components/YourData.tsx` (pass `query` to `<Archive>`)
- Modify: `src/components/Archive.tsx` (accept `query`, and pass `query` and `data?.coverage` to `ArchiveImportPanel`)
- Modify: `src/components/archive/ArchiveImportPanel.tsx` (accept `query: string` and `coverage?: Coverage`, unused for now)
- Create: `src/components/archive/import-tape.css`, `src/components/archive/import-summary.css` and `src/components/explore/coverage-tape.css`, each with a header comment only
- Modify: `tests/ui/style-contract.test.ts` (add the three files to `OWNED`)

- [ ] Make the edits, run the gate and commit as `chore(data): thread the query to Import and own the tape stylesheets`.

### Task 2: Coverage as tape

**Files:**

- Create: `src/components/explore/coverage-tape.ts` (pure model)
- Rewrite: `src/components/explore/CoverageCalendar.tsx`
- Fill: `src/components/explore/coverage-tape.css`
- Modify: `src/components/explore.css` (delete the `.coverage-month(s)`, `.coverage-days` and `.explore-coverage-*` rules that nothing uses any more; keep any still used)
- Test: `tests/ui/coverage-tape.test.tsx`

**Interfaces (produces):**

```ts
export type CoverageDay = { day: string; total: number; sources: Record<string, number> };
export type Gap = { from: string; to: string; days: number };
export type MonthTape = {
  month: number;      // 0–11
  days: number;       // days in the month
  onTape: number;     // days within [first, last]
  recorded: number;   // days with records
  records: number;    // sum of totals
  gaps: Gap[];        // per 5b-R4, clipped to the month
};
export type YearTape = {
  year: number; onTape: number; recorded: number; records: number;
  months: MonthTape[]; gaps: Gap[];   // gaps clipped to the year
};
export function yearTape(year: number, days: CoverageDay[], first: string | null, last: string | null): YearTape;
export function dayLevel(count: number): 0 | 1 | 2 | 3 | 4; // 0; 1; <4 → 2; <8 → 3; else 4 (today's thresholds)
export function gapWords(t: { gaps: Gap[]; recorded: number; onTape: number }): string;
// "No records" when recorded is 0; "No blank stretches" when gaps is empty;
// "1 blank stretch, 34 days, Feb 2 – Mar 7"; "3 blank stretches, longest 34 days, Feb 2 – Mar 7"
// (dates as `Intl` month short + day, UTC; a 1-day gap reads "1 day, Feb 2").
```

**The page (top to bottom), in 02's language:**

- **Root:** `<section className="panel explore-panel explore-coverage">` with `ref` and `data-moment`, from `useMoment('coverage-tape', root, { ready: tower loaded })`.
- **Head:** the kicker "04 / THE RECORDED DAYS", `<h2>A year, day by day.</h2>`, today's honesty sentence verbatim, and a `MomentReplay` at the end.
- **`.cov-machine`:** two columns from 1000px, the deck sticky on the left and the tower on the right. One column below that, deck first.
- **The deck** is a `TapeDeck`:
  - `plate`: "Archive tape" over "<first> – <last>", with `dayName` from `moments/panel-query`.
  - `counter={String(shownYear)}`, `title={String(year)}`.
  - `subtitle`: "252 recorded days · 18,874 records", or "No records this year" with `blank`.
  - `color="var(--accent)"`.
  - `progress`: (year − firstYear) / max(1, lastYear − firstYear).
  - `level`: recorded ÷ onTape.
  - `reels`: `'wind'` toward a later year and `'rewind'` toward an earlier one, for 600ms after each change. They stay `'still'` under reduced motion (`useMotionPreference`).
  - `children`:
    - an `aria-hidden` reading, "**252** of 365 days"
    - a `role="group" aria-label="Transport"` holding the Earlier and Later keys
    - a "Wind to a year" `<input type="range">`, oldest on the left, with `aria-valuetext` "2016: 120 recorded days", dots for years with records and rings for blank years
- **Under the deck,** kept from today:
  - the summary line: "**N active days** in YEAR", "**N records** retained" and the Fewer–More legend
  - the selected-day line (`.coverage-selection`), worded exactly as now
  - a "Sources on the tape" list from `report.coverage.sources`: source, count, and first → last day
- **The tower:** `<ol aria-label="Every year on the tape">`, newest first. Each `<li>` holds a `<button className="cov-year" aria-pressed>` wrapping a `TapeSpine size="large"`:
  - `title` is the year, and `sub` is "R of N days" or "No records".
  - `blank` when nothing is recorded. `current` for the loaded year when not winding. `index` is i.
  - `level` is recorded ÷ onTape.
  - `side`: "**18,874** records".
  - `children`:
    - an `aria-hidden` 12-cell month strip, `.cov-strip`. Each cell has `data-state` set to `off`, `blank` or `1`–`4`, by the share of on-tape days recorded (≤25%, ≤50%, ≤75%, more).
    - then `gapWords(yearTape)`.
  - Clicking loads that year into the deck.
- **The loaded year, month by month:** `<h3>` "In the deck: YEAR, month by month", then `<ol className="cov-months">`. Each of the 12 `<li>` holds a `TapeSpine size="large"`:
  - `title` is the long month name. `sub` is "R of N days", or "Not on the tape" when `onTape` is 0.
  - `blank` when nothing is recorded. `level` is recorded ÷ onTape.
  - `side`: "**N** records".
  - `children`:
    - the day strip, `.cov-days`, holding today's day buttons unchanged: `className`, `aria-pressed`, `aria-label` "YYYY-MM-DD: N records", `title`, and the day number as text. Each also gets `data-gap` (a gap day) or `data-off` (off the tape).
    - then `gapWords(month)` as text.
- **Day strip CSS:**
  - The strip is a size container: 31 columns from 560px, 16 from 360px, and 11 under that.
  - Cells are at least 24px tall.
  - A gap day is dashed. An off-tape day is faint.
  - Recorded days use today's level colours.
- **Data:** `useQueries` over each year from `yearOf(report.coverage.first)` to `yearOf(report.coverage.last)`, keyed `['explore-coverage', params]` with today's params. `first` and `last` come from any loaded answer. `QueryFeedback` follows the loaded year's query.

- [ ] **Step 1: Write failing model tests** in `tests/ui/coverage-tape.test.tsx`, `describe('yearTape')`:
  - With `first='2015-09-06'`, `last='2016-01-10'`, and records on 2015-09-06, 2015-09-07 and 2015-09-10:
    - `yearTape(2015, …)` has `onTape` 117, `recorded` 3, and January to August `onTape` 0 with no gaps.
    - `gaps` is `[{from:'2015-09-08',to:'2015-09-09',days:2},{from:'2015-09-11',to:'2015-12-31',days:112}]`.
  - `yearTape(2016, [{day:'2016-01-10',…}], …)` has `onTape` 10 and the gap 2016-01-01 to 2016-01-09. February onwards has `onTape` 0 and no gaps.
  - `dayLevel(0,1,3,7,8)` is `0,1,2,3,4`.
  - `gapWords` copy, exactly as in Interfaces.
- [ ] **Step 2: Run** `npx vitest run tests/ui/coverage-tape.test.tsx`. Expect FAIL, because the module is missing.
- [ ] **Step 3: Implement `coverage-tape.ts`,** then run. Expect PASS.
- [ ] **Step 4: Write failing UI tests** in the same file. Stub `fetch` with an answer per year: 2024 has records, 2025 has none, and 2026 has records and gaps. The report fixture's coverage spans 2024–2026.
  - The heading "A year, day by day." renders, and the tower lists 2026, 2025 and 2024 in order. 2025's button reads "No records".
  - Clicking the 2024 year button sets `aria-pressed="true"` on it, and the month list heading reads "In the deck: 2024, month by month".
  - Earlier and Later move by a year, and are disabled at the ends.
  - Clicking day button "2026-01-04: 2 records" shows "2026-01-04: 2 records (extended 1, recent 1)".
  - A gap's words show in its month tape.
  - Under the root, `data-moment` is `play` on first mount, and `still` after `MOMENT_MS` and on a second mount.
- [ ] **Step 5: Run.** Expect FAIL.
- [ ] **Step 6: Rewrite `CoverageCalendar.tsx` and fill `coverage-tape.css`.** Use the page's own `cov-*` classes and token colours. Put the keys' look on `.cov-key`, a dark raised key like 02's. Both reduced-motion selectors stop the strip's own transitions. Run `npx vitest run tests/ui/coverage-tape.test.tsx tests/ui/your-data.test.tsx tests/ui/explore.test.tsx`. Expect PASS.
- [ ] **Step 7:** Run the gate and commit as `feat(coverage): the archive as a tape with blank stretches`.

### Task 3: Import on the deck

**Files:**

- Create: `src/components/archive/import-tape.ts`
- Modify: `src/components/ImportControls.tsx`
- Fill: `src/components/archive/import-tape.css`
- Test: `tests/ui/import-tape.test.tsx`

**Interfaces (produces):**

```ts
export type CoverageSnapshot = { first: string | null; last: string | null; effective: number; revision: number };
export const snapshot = (c: Coverage): CoverageSnapshot;
export type FinishedBatch = {
  key: string;            // last job id of the batch
  files: number;          // completed jobs with inserted > 0
  name: string;           // that file's name when files === 1, else ''
  inserted: number; records: number; rejected: number; catalog: number;
  before: CoverageSnapshot | null;
  at: string;             // ISO time the batch settled
};
// localStorage 'spotystats-import-batch' → { ids: string[]; before: CoverageSnapshot | null }
export function watchJobs(ids: string[], coverage?: Coverage): void;   // starts a batch (with `before`) if none
export function settleBatch(jobs: ImportJob[], now: Date): FinishedBatch | null | 'pending';
// 'pending' while any watched id is missing from `jobs` or not terminal; else clears the batch and
// returns the summary per 5b-R2 (null when nothing qualifies). Never throws on blocked storage.
export type DeckReading = { title: string; subtitle: string; counter: string; reels: Reels; progress: number; blank: boolean };
export function deckReading(job: ImportJob | undefined, uploading: { name: string } | null): DeckReading;
```

**Deck words.** These must never repeat a status line: tests match `/rows processed/`, `/Queued on the server/` and `/Parsing JSON on the server/`.

| state          | subtitle                               | counter                | reels   | progress          |
| -------------- | -------------------------------------- | ---------------------- | ------- | ----------------- |
| idle           | "Spotify JSON or a Music Stats backup" | "--"                   | still   | 0, `blank`        |
| client upload  | "Sending to the server"                | "--"                   | play    | 0                 |
| `queued`       | "Waiting its turn"                     | "--"                   | play    | 0                 |
| `parsing`      | "Reading the file"                     | "--"                   | play    | 0                 |
| `validating`   | "Checking records"                     | %, else "--"           | play    | processed ÷ total |
| `importing`    | "Recording"                            | "N%" (rounded down)    | wind    | processed ÷ total |
| `reconciling`  | "Lining up overlaps"                   | `number(processed)`    | wind    | 1                 |

The title is the file name, or "Ready" when idle.

**Layout of `ImportControls`:**

- `.import-tape` is a grid: the deck column at `minmax(0, 420px)` and the words column at `1fr` from 900px, stacked below that.
- **The deck** is a `TapeDeck`:
  - `plate`: "Import deck" over "File i of n" while a selection uploads, else "Fast-forwards as it records".
  - `color="var(--accent)"`.
  - `children`: today's "Import JSON files" button, as `className="primary import-key"`.
- **The words column:** today's note, the status lines, the alerts, the refresh button and the job list.
  - Each job `<li>` holds a small `TapeSpine`:
    - `title`: "+N" (complete with `inserted`), "Already on the tape", "Failed", "Interrupted", or the stage subtitle while running.
    - `level`: progress while running, 1 when complete.
    - `blank` for failed and interrupted jobs.
  - The body is today's message as a `<span>` with the same `role` and exact text, plus Retry.
- **Props:** `ImportControls({ coverage, onFinished }: { coverage?: Coverage; onFinished?: (b: FinishedBatch) => void })`.
  - Call `watchJobs` for every non-terminal job seen, and for every job this client posted.
  - Once `!activity && !active`, call `settleBatch`, and call `onFinished` with a `FinishedBatch`.

- [ ] **Step 1: Write failing tests** in `tests/ui/import-tape.test.tsx`. Reuse the `job`, `complete`, `mockApi`, `tick` and `select` helpers by copying them, and run `localStorage.clear()` in `beforeEach`.
  - `deckReading` follows the table: importing 2/4 is `{counter:'50%', reels:'wind', progress:0.5}`, and reconciling with processed 4 is `{counter:'4', progress:1}`.
  - Idle shows the deck title "Ready", and the deck is `data-blank`.
  - While a job is importing 1/4, `.kit-deck[data-reels="wind"]` is present, and `--deck-right` is 0.25.
  - Two files, both completing with inserted 3 and 5: `onFinished` is called exactly once, with `files: 2`, `inserted: 8` and `name: ''`.
  - These never call `onFinished`: an `already_imported` result, a failed job, and a job listed complete on mount without being watched.
  - A remount after a watched job completed while unmounted calls `onFinished` once.
  - A completed job's rack tape reads "+3".
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement `import-tape.ts` and the `ImportControls` changes. Fill the CSS.**
- [ ] **Step 4: Run** `npx vitest run tests/ui/import-tape.test.tsx tests/ui/import-controls.test.tsx tests/ui/archive.test.tsx`. Expect PASS, with `import-controls` unedited.
- [ ] **Step 5:** Run the gate and commit as `feat(import): progress plays on a fast-forwarding tape deck`.

### Task 4: The certified summary

**Files:**

- Modify: `src/components/moments/unlock-seen.ts` (move `readFresh` and `writeFresh` here from `Milestones.tsx` and export them); `src/components/moments/Milestones.tsx` (import them)
- Create: `src/components/archive/import-summary.ts`, `src/components/archive/ImportSummary.tsx` (default export, lazy)
- Fill: `src/components/archive/import-summary.css`
- Modify: `src/components/archive/ArchiveImportPanel.tsx`
- Test: `tests/ui/import-summary.test.tsx`

**Interfaces (produces):**

```ts
// import-summary.ts — localStorage 'spotystats-import-summary' holds the latest one
export type Unlocked = { id: string; tier: Tier; pill: string; spoken: string; line: string };
export type StoredSummary = FinishedBatch & {
  listens?: number;          // 5b-R1, fixed once fresh coverage arrives
  after?: CoverageSnapshot;  // fixed with `listens`
  unlocked?: Unlocked[];     // fixed once milestones resolve ([] on failure or none)
  quiet?: number;            // seeded silently
  dismissed?: boolean;
};
export function readSummary(): StoredSummary | null;
export function writeSummary(s: StoredSummary): void;
export function planImportUnlocks(reached: Milestone[], content: string): { unlocked: Unlocked[]; quiet: number };
//   readSeen → planUnlocks → writeSeen(queue ∪ seed) and writeFresh(queue).
//   line = [figure + suffix, unit, name, by] of plaqueStory(item, reached), joined with spaces.
export function rangeLines(before: CoverageSnapshot | null, after: CoverageSnapshot): string[];
export const shortCount: (n: number) => string; // 999 → "999", 12_345 → "12K", 1_250_000 → "1.3M"
export const allHistoryQuery: (query: string) => string; // range=all, from='', to=''
```

**`rangeLines` copy** (days via `dayName` on `first.slice(0, 10)`):

- Always: "The tape now runs from Sep 6, 2015 to Sep 12, 2026."
- When the archive was empty before: "Your archive was empty before."
- When it starts earlier: "It reaches back 1 year and 4 months further than before."
- When it ends later: "It runs 12 days later than before."
- When neither: "Everything fell inside the range you already had."
- Spans read "N years and N months", "N months" or "N days". Drop a zero part. "1 year", never "1 years".

**`ImportSummary({ summary, coverage, query, onChange, onDone })`:**

- **Coverage:**
  - Fix `listens` and `after` once `coverage` is present and its revision differs from `summary.before.revision`.
  - With no `before`: use the current coverage, and keep `listens` undefined.
- **Milestones:** while `unlocked` is undefined, call `client.fetchQuery({ queryKey: ['milestones', allHistoryQuery(query)], queryFn, staleTime: 0 })`.
  - Check the shape.
  - On success: `planImportUnlocks` with `content = params.get('content') ?? 'music'`, then `onChange`.
  - On error: `onChange({ ...summary, unlocked: [], quiet: 0 })`, with nothing written.
- **Readiness:** ready once `unlocked` is defined, and `listens` is too (or there's no `before`). Until then, show `<p role="status">Certifying the import…</p>`.
- **Moment:** `useMoment('import-summary:' + key, root, { scope: 'local', ready })`, on `<section className="import-summary" data-moment>`.
- **The section holds:**
  - a top row with the kicker "Import certified" and a `MomentReplay`
  - a `Plaque`:
    - `tier="archive"`, `headingLevel={3}`, `spoken="Import certified:"`
    - `figure`, `unit`: "listens added" when `listens > 0`, else "records added" from `inserted`
    - `name`: "from <file>" or "from N files"
    - `art`: a `Medal tier="archive" text={shortCount(figure)} label="Archive" burst size="100%"` in `.import-summary-medal`, whose holder clips sideways
    - `foot`: "Imported <dayName>"
    - lines:
      - `rangeLines`
      - "N records read · N rejected records retained · N catalog records added", omitting zero parts
      - when `unlocked` isn't empty: `<h4>Milestones unlocked</h4>` and a list of `TierPill` with its line, plus "N more recorded quietly in Milestones." when `quiet > 0`
  - an actions row:
    - "See them in Milestones", only when something unlocked. It is a link to `?tab=moments&section=milestones`. An unmodified click calls `history.pushState` and dispatches `popstate`.
    - "Done", which calls `onDone`.
- **`ArchiveImportPanel`:**
  - It holds `summary` (`readSummary` on mount) and passes `onFinished` to `ImportControls`, which writes the summary and shows it.
  - It renders `ImportSummary` only when `summary && !summary.dismissed`, inside an error boundary and `<Suspense fallback={null}>`, right after the controls.
  - Done writes `dismissed` and focuses the panel's `<h2 tabIndex={-1}>`.

- [ ] **Step 1: Write failing tests** in `tests/ui/import-summary.test.tsx`. Mount `ArchiveImportPanel` with a seeded stored summary and a stubbed `fetch` for `/api/import-jobs` and `/api/milestones`.
  - `rangeLines` and `shortCount` copy, exactly as above.
  - **Plays once:** the first mount shows `.import-summary[data-moment="play"]`, after the plaque is ready. After unmounting and mounting again it is `still`, and Replay is offered.
  - **No flood:** 10 reached milestones are unseen against an existing seen set. Exactly 3 are listed, with the line "7 more recorded quietly in Milestones." Afterwards `planUnlocks(reached, readSeen('music')).queue` is empty, and `readFresh('music')` holds the 3.
  - **First run:** with no seen key, none are listed and all are seeded.
  - **Milestones request fails:** none are listed, and the seen set is untouched.
  - **Done:** the summary goes, focus is on the "Add your listening history" heading, and a remount shows nothing.
  - **Figure:** `before.effective` 1000 and `coverage.effective` 1250 read "250 listens added". Without `before`, `inserted` 300 reads "300 records added".
- [ ] **Step 2: Run.** Expect FAIL.
- [ ] **Step 3: Implement it.** Move the fresh helpers and run `npx vitest run tests/ui/milestones.test.tsx`. Expect PASS.
- [ ] **Step 4: Run** `npx vitest run tests/ui/import-summary.test.tsx tests/ui/import-tape.test.tsx tests/ui/archive.test.tsx tests/ui/import-controls.test.tsx`. Expect PASS.
- [ ] **Step 5:** Run the gate and commit as `feat(import): a certified summary plays once per import`.

### Task 5: Visual check, review, report (controller)

- [ ] Use headless Chromium on my own Vite (5186) and API (3016, a copy of the archive), at 1280px and 375px, in dark and light:
  - Coverage beside `ref02` (tower).
  - The import deck while running, stages pinned with `page.route`.
  - The summary beside `ref07`, on an empty scratch DB importing two files from `data/all-data` in two steps, so the second shows a real range change and milestones.
  - Reduced motion.
  - No sideways scroll.
- [ ] Compare `vite build` sizes with `scratchpad/build-before.log`.
- [ ] Run one whole-phase Opus review of `origin/main..HEAD`, then fix its findings with tests.
- [ ] Write `specs/2026-11-19-site-motion/phase-5b-notes.md` (the report), stop the servers, and delete the DB copies and `temp_data/`.
