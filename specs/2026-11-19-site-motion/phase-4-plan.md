# Phase 4: Explore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the controller builds the tasks; one whole-phase Opus review at the end). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Explore's Life chapters, Compare eras, Rediscovery and Sessions take the Discography mockup's look: a shelf of record spines that play on a `Turntable`, twin turntables, a crate of `Sleeve`s and a rack of `TapeSpine`s.

**Architecture:** One pure module presses records from the app's own data (life chapters, Listening stories' turning points and era names, monthly leaders); `LifeChapters.tsx` stays the lazy entry and composes the new kit part `Shelf` with the kit `Turntable` and `Sleeve`. The other three sections keep their queries and features and change their markup and CSS only.

**Tech Stack:** React 19, TanStack Query, plain CSS with tokens, Vitest + Testing Library + user-event.

**Spec:** `specs/2026-11-19-site-motion/spec.md`, visual target `reference/05-discography.html` (+ `.md`).

## Global Constraints

- Colours: tokens and `identityColor(key)` only; no hex in component CSS (`tests/ui/style-contract.test.ts`). Objects use `--object-*` (paper is `--object-paper` / `--object-paper-ink`).
- No text under 13px. No sideways scroll at 375px. Dark and light themes.
- Reduced motion: both `prefers-reduced-motion: reduce` and `:root[data-reduce-motion]` show final states, no loops, no moments, no needle run.
- One moment per section per visit (`useMoment`); moment roots never nest and never animate themselves.
- Period rule: lifetime by default; a picked period limits everything. "Now pressing" only over All history (`isAllHistory(query)`), as Next is.
- Artist identity comes from the server (artist groups applied there); never alias a name on the client.
- In `src/components/motion/` add only `Shelf.tsx` + `shelf.css`; gallery section at `src/dev/kit-gallery/sections/shelf.tsx`, `order = 400`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; before each: `bun run lint`, `npx tsc -b`, `bun run format:check`, `npx vitest run`.

## Rulings (the report lists them; each says what changes if wrong)

- P4-R1: The shelf's eras are the app's own. Every life chapter is a record with its own days. The months no chapter covers are cut at Listening stories' turning points (the months Stories offers "Name this era" on), and each piece is titled by its era name, otherwise by the artist with the most listens across it. The owner has no chapters and no era names today, so chapters alone would give an empty shelf, and the mockup's leader-run rule is ruled out. If this is wrong, only `pressRecords` changes.
- P4-R2: One request, `/api/listening-stories?<query>`, with Stories' key `['listening-stories', query]`. It carries monthly leaders, media, turning points and era names, so the 510 KB home timeline is not fetched too. If this is wrong, the eras get their months from another query.
- P4-R3: Thickness is continuous: `min(16, 3 + 0.36 × months)` shelf units. Format words follow the mockup: single 1–2 months, EP 3–5, LP 6–23, double LP 24–35, box set 36 or more. If this is wrong, it is one function.
- P4-R4: Rediscovery stays track-level, because the API returns tracks. Sessions' rack shows the API's longest sessions, because it returns no other per-session list.

## Review Focus

1. A selection with no listening months, or a failed stories request: chapters still shelve from their own days, the add form still works, nothing throws. (Task 3 test.)
2. A chapter partly outside the picked period is clipped; one wholly outside is left off and counted in a line. (Task 1 test.)
3. 30+ records, a 41-month box set, CJK titles: the shelf fits 375px and 1280px with 13px spine text. (Task 2 test + visual check.)
4. Pulling another record mid-run, or leaving the tab mid-run: the old run's timers stop, and the new one starts from groove 1. (Task 3 test.)
5. Reduced motion: no auto-run and no Play button; all grooves lit and the arm at rest. (Task 3 test.)

---

### Task 1: Press records from chapters, turning points and era names

**Files:**
- Create: `src/components/explore/discography/eras.ts`
- Test: `tests/ui/discography-eras.test.ts`

**Interfaces — Produces:**
```ts
export type RecordFormat = 'single' | 'ep' | 'lp' | 'double' | 'box';
export interface ShelfChapter { id: string; title: string; note: string; from_day: string; to_day: string }
export interface PressedMonth { month: string; events: number; measured_ms: number; leader: StoryValue | null }
export interface PressedRecord {
  id: string;                      // `chapter:${chapter.id}` | `era:${first}`
  source: 'chapter' | 'era';
  chapter: ShelfChapter | null;
  cat: string;                     // '01', by shelf order
  title: string; named: boolean;   // chapter title / era name → named
  first: string; last: string;     // YYYY-MM, clipped to the selection
  months: PressedMonth[];          // every month first..last
  leader: { key: string; name: string } | null;
  led: number;                     // months whose top leader is `leader`
  events: number; measured_ms: number;
  format: RecordFormat;
  guests: { key: string; name: string; months: string[] }[];
}
export function pressRecords(input: {
  months: readonly { month: string; events: number; measured_ms: number; leaders?: readonly StoryValue[] }[];
  turns: readonly string[];
  names: Readonly<Record<string, string>>;
  chapters: readonly ShelfChapter[];
}): { records: PressedRecord[]; outside: ShelfChapter[] };
export const formatOf: (months: number) => RecordFormat;
export const spineUnits: (months: number) => number;
export function recordDays(record: PressedRecord): { from: string; to: string };
export function readChapters(body: unknown): ShelfChapter[];   // like home's homeChapters, keeps note
export function readStories(body: unknown): { months; turns: string[]; names: Record<string,string>; media: Record<string, StoryMedia> } | null;
```

- [ ] **Step 1: Write failing tests**: `presses one record per observed era, cut at turning points`; `titles an era by its era name, else its leading artist`; `an era name on a month that is no boundary still titles its era`; `a chapter is its own record and eras fill only uncovered months`; `overlapping chapters are two records`; `a chapter straddling two eras splits neither chapter`; `a chapter partly outside the selection is clipped, wholly outside is in outside`; `without months, chapters shelve from their own days`; `formats and thickness by length` (`formatOf(2)==='single'`, `formatOf(3)==='ep'`, `formatOf(24)==='double'`, `formatOf(36)==='box'`, `spineUnits(12)≈7.32`, `spineUnits(60)===16`); `guests are the other monthly leaders`; `readStories ignores a Report-shaped body` (returns null).
- [ ] **Step 2: Run** `npx vitest run tests/ui/discography-eras.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement.**
  - A chapter covers a month when any of its days falls in it, as in `chaptersInMonth`.
  - Records are sorted by `first`, then chapters before eras, then `from_day`, then id. `cat` is the 1-based index, padded to 2 digits.
  - An era's leader is the leader key with the most `events` summed over the months' `leaders`; ties go to the key that sorts first.
  - A month's leader is `leaders[0]` when `events > 0`.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(explore): press discography records from chapters and observed eras`.

### Task 2: Kit part `Shelf` and its gallery section

**Files:**
- Create: `src/components/motion/Shelf.tsx`, `src/components/motion/shelf.css`, `src/dev/kit-gallery/sections/shelf.tsx`
- Test: `tests/ui/motion-shelf.test.tsx`

**Interfaces — Produces:**
```ts
export type ShelfSpine = {
  id: string; cat: string; title: string; years: string;
  label: string;          // the button's accessible name
  color: string;          // any CSS colour; ink is --on-accent
  units: number;          // thickness in shelf units
  short?: boolean;        // a single stands shorter
  pressing?: boolean;     // white-label test pressing with the "Now pressing" tag
};
export function Shelf(props: {
  spines: readonly ShelfSpine[]; pulled: string | null;
  onPull: (id: string, spine: HTMLElement) => void;
  label: string; legend?: ReactNode; className?: string;
}): JSX.Element;
```

**What it does:**
- An `ol` of `button`s with `aria-pressed` on the pulled spine and a roving tabindex: Arrow keys, Home and End move focus; click, Enter or Space pulls.
- `--u: min(10px, 100cqi / var(--shelf-units))`, from the sum of `units` plus the gaps.
- Wide shelves follow the mockup: vertical names at `max(13px, …)`, a ledge, a lift on hover (8px) and on pull (34px), and the test pressing in `--object-paper` with an `--accent` stamp and a pulsing dot. Spines enter one after another under `[data-moment='play']`, capped at 800ms.
- Below a 600px container width it becomes a pile: horizontal bars, newest on top, offset sideways when pulled.
- Reduced-motion guards cover both forms of the setting.
- Decorative text is `aria-hidden`; the button's `label` is read.

- [ ] **Step 1: Write failing tests**:
  - `names each spine and marks the pulled one`.
  - `arrow keys move focus without pulling; Enter pulls`, using user-event `{ArrowRight}`, `{End}` and `{Enter}`.
  - `sizes the unit from the total thickness`: style `--shelf-units` equals the sum plus gaps.
  - `the pressing spine carries its tag`.
  - In `tests/ui/kit-gallery.test.tsx`, the gallery lists a "Shelf" section.
- [ ] **Step 2: Run** `npx vitest run tests/ui/motion-shelf.test.tsx tests/ui/kit-gallery.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the part, its CSS and the gallery section. The section's tiles are: Shelf (a moment), Pull a record, 30 records, CJK names, Phone pile (a 360px box).
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(motion): Shelf, record spines that are pulled to play`.

### Task 3: Life chapters becomes the Discography

**Files:**
- Modify: `src/components/explore/LifeChapters.tsx` (still exports `LifeChapters({ active, query, onCompare })`)
- Create: `src/components/explore/discography/{Deck.tsx,Liner.tsx,EraCover.tsx,ChapterForm.tsx,useNeedle.ts,copy.ts,discography.css}`
- Modify: `src/components/Explore.tsx` (passes `onCompare`), `src/components/explore.css` (drop `.chapter-*`)
- Test: `tests/ui/discography.test.tsx`; update the chapters test in `tests/ui/explore.test.tsx`

**Interfaces:**
- Consumes `pressRecords`, `recordDays`, `readStories`, `readChapters`, `Shelf`, `Turntable`, `Sleeve`, `Frame` (`../home/Frame`), `Equalizer`, `useMoment`, `MomentReplay` and `useMotionPreference`.
- Produces `onCompare(periods: { earlier_from; earlier_to; later_from; later_to })`, which Task 4 receives as `seed`.
- `useNeedle(count: number, record: string): { index: number; running: boolean; play(): void; lift(): void }`:
  - The run takes `clamp(count × 260, 2600, 9000)` ms, in `count` even steps, after a 1200ms drop.
  - `index` is −1 outside a run.
  - Changing `record`, or unmounting, clears the timers.
  - `play` does nothing under reduced motion.

**Layout (mockup grid):**
- Areas run head / shelf / rule / deck + liner (1.25fr : 1fr). Below 980px it is one column; below 640px the deck comes before the shelf.
- **Head:** "Your discography" at `clamp(44px, 6.6vw, 84px)`, weight 800, with the lede: "N records pressed from M months … Pull a record off the shelf to play it: every groove is a month."
- **Shelf panel:** a wall of `color-mix(var(--surface-soft), var(--bg))` with the legend.
- **Rule:** a `details`, "How a record is pressed", stating P4-R1 in plain words.
- **Deck:** a `--surface-soft` tile.
  - The stage has the `Sleeve` (art = `EraCover`) on the left, over the `Turntable` on the right.
  - The turntable's label is the record's colour with its catalogue number (none on a single, which plays at 45 rpm). Its grooves are one per month: `share` = the month leader's share, `color` = `identityColor(leader.key)`.
  - The readout shows the month, "**Leader** led with S% of N listens" and "Side B, track 3. Month 7 of 14.", or the record's summary.
  - The Play again / Lift the needle button is hidden under reduced motion.
  - An sr-only status line names the record on the deck.
- **Liner:** square edges, with a 6px top border in the record's colour.
  - h3 title, then the by-line and the format sentence.
  - The "Still pressing" note, on the now record only.
  - Facts. Chapters use their exact `/api/report` custom-range figures and their leading artists with `Artwork`, kept from today.
  - Featuring, then sides by year with the tracklist (the playing row shows an `Equalizer`).
  - Chapter actions: "Name this record" opens the form with the record's days and "Add chapter". "Edit chapter" opens it with "Save changes". "Delete chapter" and Cancel stay.
  - A private note shows on chapter records. A `details`, "Compare with the record before", holds the table and an "Open in Compare eras" button.
- With no records at all, the shelf says so and the liner holds the open "Add a chapter" form.
- "No chapters yet …" shows while there are no chapters.
- The section is the moment root, `useMoment('explore-discography', root, { ready })`.
  - On a playing visit, the newest record (or the now record) runs once.
  - A pull re-keys the Turntable and Sleeve with `enter` and runs.

- [ ] **Step 1: Write failing tests** in `tests/ui/discography.test.tsx`, with a stories fixture of 14 months, 2 turns, 1 era name and 1 chapter:
  - `shelves chapters and eras oldest first, with the era name and Now pressing over All history`.
  - `no Now pressing under a picked period`.
  - `pulling a spine puts it on the deck, its tracklist by side, and the readout`.
  - `the needle runs month by month and stops`, with fake timers: the readout shows the first month, then the summary after the run.
  - `pulling another record mid-run restarts from month 1`.
  - `reduced motion shows the finished record and no Play button`, using `document.documentElement.dataset.reduceMotion`.
  - `naming a record posts a chapter with its days and shows it as a record`.
  - `editing and deleting a chapter`.
  - `Open in Compare eras hands over both records' days`.
  - `with no listening months the add form still saves`.
  - Update the explore.test chapters test to the new flow, keeping its POST and `from=`/`to=` assertions.
- [ ] **Step 2: Run** `npx vitest run tests/ui/discography.test.tsx tests/ui/explore.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Parse defensively: the explore tests answer unknown URLs with a Report body.
- [ ] **Step 4: Run** the tests, then the whole suite. Expected: PASS.
- [ ] **Step 5: Visual check** against `reference/05-discography.html` at 1280 and 375, in dark and light (headless, own Vite port, real archive read-only). Fix what differs.
- [ ] **Step 6: Commit** `feat(explore): Life chapters as the Discography shelf`.

### Task 4: Compare eras on twin turntables

**Files:** Modify `src/components/explore/CompareEras.tsx` (+ `seed` prop), `src/components/Explore.tsx`; create `src/components/explore/compare.css`; test in `tests/ui/explore.test.tsx`.

**Layout:**
- **Head:** the display h2 "Two eras, side by side." and the lede.
- **Two deck tiles**, earlier and later, which stack below 760px. Each holds:
  - a playing `Turntable`. Its label is the era's top artist (`Frame`, with the catalog image, honouring overrides). Its grooves are the era's top 8 artists by that era's count, `share = count / era.events`, in identity colours.
  - the era's fieldset, with the same legends and labels (From, Through).
  - the readout: events in display figures, measured hours, measured events and recorded days.
- **The thread** (overlap) as a strip between them, then "Artists that changed most", restyled with identity stripes. Its bars, journey buttons and "Show all N artists" stay.
- `seed`: a new seed object replaces the periods. Explore keys CompareEras on the seed count.
- Moment `explore-compare`: the decks drop.

- [ ] **Step 1: Failing tests**: `each era plays on its own turntable with its top artists`; `Open in Compare eras pre-fills both periods` (from the Discography, through Explore). The existing compare test still passes unchanged.
- [ ] **Step 2: Run**, expect FAIL. **Step 3: Implement.** **Step 4: Run**, expect PASS.
- [ ] **Step 5: Commit** `feat(explore): Compare eras on twin turntables`.

### Task 5: Rediscovery as a crate of Sleeves

**Files:** Modify `src/components/explore/RediscoveryQueue.tsx`; create `src/components/explore/crate.css`; test `tests/ui/explore-crate.test.tsx`.

**Layout:**
- **Head:** a display h2 "Rediscovery queue", the rule text, and the Download button.
- **Crate panel on the wall colour.**
  - The front `Sleeve`: art is the track's `Frame`, `record="peek"`. It is keyed on the item, `enter` after the first flip, with the edges of the next three sleeves behind it (`aria-hidden`).
  - Previous and Next buttons with "3 of 20", which wrap round. ArrowLeft and ArrowRight work on the crate group.
- **Liner beside it:** "FORMER FAVORITE · 03", the title (with its Spotify link), the artist journey button, plays, days away, "Last heard …" and Find cover.
- **"In the crate":** every item as a button, with `aria-current` on the front one.
- Moment `explore-rediscovery`: the front sleeve flips in.
- The empty state and footnote stay.

- [ ] **Step 1: Failing tests**:
  - `flips through the crate with Next and Previous and wraps`.
  - `picking from the crate list brings it to the front`.
  - `keeps the Spotify link, artist journey and URI download`.
  - `empty crate keeps its message`.
- [ ] **Step 2–4:** Run (FAIL), implement, then run (PASS).
- [ ] **Step 5: Commit** `feat(explore): Rediscovery as a crate of sleeves`.

### Task 6: Sessions as tapes

**Files:** Modify `src/components/explore/Sessions.tsx`, `src/components/explore/sessions.css`; test `tests/ui/explore-sessions.test.tsx`.

**Layout:**
- **Head:** a display h2 "Estimated sessions".
- **Longest sittings:** an `ol` (still named "Longest estimated sessions") of `TapeSpine`s, one per session.
  - title: "{day} · started HH:MM", or "first recorded at".
  - sub: "N events" (plus "· M with measured time").
  - color: `identityColor` of the first artist.
  - body: artist name buttons with counts, and the running time in display figures ("1 h 20 min", "measured").
- The rack sits on the wall colour. Moment `explore-sessions`: spines slide in.
- Summary, charts, start hours, openers, method and AlbumRuns stay; they follow the tokens only.

- [ ] **Step 1: Failing test** `each long session is a tape with its running time`. Existing session tests keep passing; update only the selectors that named the old list rows.
- [ ] **Step 2–4:** Run (FAIL), implement, then run (PASS).
- [ ] **Step 5: Commit** `feat(explore): Sessions as tape spines`.

### Task 7: Visual pass, bundle sizes, notes

- [ ] Compare each section with the mockup's language, headless at 1280 and 375, in dark and light, with reduced motion on, and with a moment replayed. Untouched sections (Habits, Journeys, Context, Stories) are checked for consistency only.
- [ ] Run `npx vite build`. Compare the sizes of the LifeChapters, CompareEras, RediscoveryQueue and Sessions chunks and the entry against the baseline: 2.06 / 2.19 / 1.58 / 5.05 kB gzip, and 84.07 kB entry.
- [ ] Write `specs/2026-11-19-site-motion/phase-4-notes.md`: the rulings, what still differs from the mockup and why, and the sizes. Commit `docs(site-motion): phase 4 notes`.

### Task 8: Whole-phase review

- [ ] One Opus review of `feat/site-motion-kit-2..HEAD`. Fix its findings, re-run every check, and commit.
