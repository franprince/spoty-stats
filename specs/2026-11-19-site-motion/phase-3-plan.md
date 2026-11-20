# Phase 3: Favorites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the brief asks for one whole-phase review at the end, not one per task). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Favorites matches mockup 03. Top lists becomes the Countdown, Weekly favorites becomes weeks at #1 on a flap board, On repeat becomes looping tapes, and Spoken becomes a tape rack. Every existing feature stays.

**Architecture:**
- A new kit part, `Countdown`, plus its `useCountdown` hook:
  - The hook owns a timed reveal (#N to #2, a drum roll, then #1).
  - The part draws the lit stage: numeral, sleeve slot, callout slot, equalizer rack and lights.
- Each Favorites section is its own page with one moment:
  - Top lists uses `useMoment('favorites-countdown:<revision>', root, { scope: 'local' })`.
  - The other sections use session-scoped moments.
- Pages compose kit parts and keep their data from `/api/report` (and `/api/spoken`).

**Tech Stack:** React 19, plain CSS, Vitest + Testing Library + user-event.

**Spec:** `specs/2026-11-19-site-motion/spec.md`. The visual target is `reference/03-countdown.html` and `.md`. Rulings are in `phase-1-notes.md`.

## Global Constraints

- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, never a "Generated with" line.
- Before each commit, these pass: `bun run lint`, `npx tsc -b`, `bun run format:check` and `npx vitest run`.
- No text under 13px. No sideways scroll at 375px. Both themes.
- Reduced motion is honoured both ways:
  - under `@media (prefers-reduced-motion: reduce)`
  - and mirrored under `:root[data-reduce-motion]`, which `style-contract.test.ts` checks for every kit CSS file.
- One moment per page per visit. Moment roots never nest. The root never animates itself. Loops pause under `[data-offscreen]`.
- Colours come only from tokens and `identityColor(key)`. Component CSS has no hex values.
- Radii come from `--poster-radius-panel|card|control`, `--radius-art` and `--radius-pill`.
- Kit changes are limited to the new `Countdown` files and a gallery section, with order 300–399. Shared-part changes need the parent session's OK; a message was sent asking about Equalizer `lit` and TapeDeck `turn`.
- Copy says "listens" (as Home does), never "plays". Period copy follows `report.period`, never "all-time" unless the range is all.
- UI tests use user-event. `fireEvent` is only for image errors.

## Rulings

- **P3-1, mockup scope.** Mockup 03 covers Top lists and Weekly only. For On repeat (its "Chart cards") and Spoken, the brief wins, and the kit gallery is the visual reference. On repeat keeps its export cards, Trio, palettes and `SoundtrackStudio`.
- **P3-2, Top lists layout.** The stage, the weekly teaser and the 20-row "full chart" replace the mosaic, top songs and top albums. `Rankings` stays below, untouched.
  - Chart rows open `EntityDetails`, in place of the mockup's inline facts, so exclusions and details-within-selection survive.
- **P3-3, moment root and id.**
  - `data-moment` sits on the stage section only. `EntityDetails` renders outside it.
  - The moment id is `favorites-countdown:<revision>`, without the kind. The revision is latched with `useState` at mount, so a revision bump mid-visit never replays.
  - Switching kind shows the new kind's finished state, with the #1 drop.
  - Exclusions, groups and chapter edits bump the revision too. This is reported, not fixed.
- **P3-4, the countdown runs on its own clock.**
  - It plays for about 15s for 20 entries, which goes beyond `MOMENT_MS`.
  - `useMoment` supplies only "first time for this revision" and Replay.
  - The sequence starts on the moment's first `play`, and Replay restarts it.
  - Each step's entrance uses a keyed `Sleeve enter` and `Odometer roll`, the kit's way to replay an entrance outside the moment.
  - Under reduced motion, nothing autoplays and Replay is hidden.
- **P3-5, step timing** (copied from the mockup):
  - index ≥ 10: 400ms
  - index 3–9: 720ms
  - index 2: 1400ms
  - index 1: 2300ms
  - the drum roll: 2400ms
  - #1's record slides out 700ms after the drop
- **P3-6, months at #1 are dropped.** The Favorites report has no monthly leaders (`insights=0`), so those callout chips are left out and listed under "differs". No server work.
- **P3-7, On repeat speed.** "Replayed" means `report.tracks[].count`. A turn takes `round(3600 - 2800 × count / top)` ms. If TapeDeck `turn` is refused, the fallback is `reels="wind"` for the top three and `"play"` for the rest.
- **P3-8, the weekly flap tile is its own moment root** (`favorites-weekly`). Earlier, Later and the run tiles call `moment.replay()` when `canReplay`, so the board flips per week without a Flaps change. The selected week's `FavoriteCard` (poster plus Save card) sits beside the tile, outside the root.
- **P3-9, identity colour.** Artists use `artist.key`. Tracks and albums use the key of the `report.artists` entry with the same name, else the artist name. Weeks use `artist_key`.
- **P3-10, the numeral.** The loaded Bricolage has `wght` 200–800 and no `wdth` axis. The numeral is 300px at 1280 and 150px at 375, with the case at 200px and 104px. Weight runs from 260 at #N to 800 at #1, via `font-weight`.

## Review Focus

1. **Fewer than 20 entries, ties, an empty list.**
   - Albums can have 3 entries or none.
   - Two artists can tie at #1.
   - Expected: the reveal runs by index from the last to #2 then the roll, labels show competition rank ("Tied at number 1"), and an empty kind shows a sentence, not a broken stage.
   - Tests: Task 1 (`useCountdown(1)` and `(0)`) and Task 2 (ties, empty albums).
2. **Replay during the 2s moment window and after it.** Both restart the sequence from #N, and the `Skip to number one` button ends it. Test: Task 2.
3. **Changing kind or period mid-count.**
   - A kind change stops the clock and shows the new kind's #1.
   - A period change remounts the page (`Favorites key={query}`), which opens finished for the same revision.
   - Test: Task 2.
4. **Long titles and CJK at 375px.** Flap words wrap (the `.kit-flaps` row wraps inside the board), and the flap title is capped at 40 characters plus "…". Callout names clamp to 3 lines. Tests: Task 3 (cap), plus the visual check.
5. **Week runs with gaps.** A missing week (no records) breaks "N weeks in a row". Runs count only weeks 7 days apart. Test: Task 3.

---

### Task 1: Kit `Countdown`, `useCountdown` and their gallery section

**Files:**
- Create: `src/components/motion/countdown-timing.ts`, `useCountdown.ts`, `Countdown.tsx`, `countdown.css`
- Create: `src/dev/kit-gallery/sections/countdown.tsx` (order 300)
- Test: `tests/ui/motion-countdown.test.tsx`
- `style-contract.test.ts` already globs `countdown.css` through `motion()`. Tasks 2–5 add each rewritten page stylesheet to `OWNED` (no colour literals, no literal tile radii, nothing under 13px) once it complies.

**Interfaces (produces):**
```ts
// countdown-timing.ts
export const ROLL_MS = 2400;
export const PULL_MS = 700;
export function stepMs(index: number): number; // P3-5
export function countdownMs(length: number): number; // sum of steps + ROLL_MS (0 for 0)

// useCountdown.ts
export type CountdownPhase = 'count' | 'roll' | 'one';
export type Countdown = {
  at: number;          // index on the podium; 0 when phase is 'roll' or 'one'
  phase: CountdownPhase;
  playing: boolean;
  reveal: number;      // bumps each time #1 arrives with a drop (count end, skip, kind change)
  run: number;         // bumps on every play(), for keys
  play(): void;        // from the last index; length 1 goes straight to 'roll'
  finish(drop?: boolean): void; // ends now on #1; drop (default true) bumps reveal
};
export function useCountdown(length: number, options?: { sound?: boolean }): Countdown;
// Initial state: finished ('one', at 0, playing false, reveal 0).

// Countdown.tsx
export type CountdownEntry = { key: string; rank: number; value: number; art: ReactNode; thumb: ReactNode };
export function Countdown(props: {
  entries: readonly CountdownEntry[]; // #1 first
  state: Pick<Countdown, 'at' | 'phase' | 'playing' | 'reveal' | 'run'>;
  head: ReactNode; callout: ReactNode; controls: ReactNode; className?: string;
}): ReactNode;
```

**Design notes:**
- The timer is an effect keyed on the state. It schedules the next transition and clears it on cleanup, so it is StrictMode-safe and needs no timer refs.
- `Countdown` markup, inside `.kit-countdown[data-phase]`:
  - `.kit-countdown-lights` (aria-hidden): two beams and a burst, keyed on `reveal`.
  - The head slot.
  - `.kit-countdown-show`:
    - podium (aria-hidden): `.kit-countdown-rank` holding `<Odometer value roll>`, styled with `--countdown-weight`, plus `.kit-countdown-slot` holding the `Sleeve`
    - the callout slot, keyed `${run}:${at}:${phase}` for its swap
  - `.kit-countdown-rack` (aria-hidden): an `Equalizer` of `value`s, then a grid of thumbs and rank labels (#1, every 5th, and the last).
  - The controls slot.
  - `useInView` on the root pauses the beams.
- Sleeve per phase:
  - count: `key=run:at`, `enter={playing}`, `size="calc(100% * 2 / 3)"`
  - roll: blank art `<span class="kit-countdown-blank">?</span>`, with the slot shaking
  - one: `record` is `'peek'` and then, after `PULL_MS` (when `reveal > 0` and motion is on), `'out'`, at `size="100%"`, with `label={art}`
- Colours: `--countdown-a` and `--countdown-b`, defaulting to `--accent` and `--peach`. The page sets them per kind.
- Rack: with Equalizer `lit`, the values go reversed inside a `dir="rtl"` wrapper, with `lit` set to the revealed count. Without it, the fallback is all values, lit only once phase is `'one'`; during the count the bars stay as unlit lines (a wrapper class dims them).

- [ ] Step 1: Write the failing tests.
  - `stepMs(19)=400`, `stepMs(9)=720`, `stepMs(2)=1400` and `stepMs(1)=2300`.
  - `countdownMs(20)` is 15,140.
  - The `useCountdown(20)` play order with fake timers: `at` 19→1, then `'roll'`, then `'one'` with `reveal` 1 and `playing` false.
  - `finish()` mid-count goes to `'one'` and bumps `reveal`. `finish(false)` does not bump it.
  - `useCountdown(1).play()` goes straight to `'roll'`.
  - `Countdown` shows the blank sleeve in `'roll'` and a record in `'one'`, and its podium and rack are aria-hidden.
- [ ] Step 2: Run `npx vitest run tests/ui/motion-countdown.test.tsx` and expect failures.
- [ ] Step 3: Implement the timing, hook, part and CSS, including the reduced-motion guards mirrored under `:root[data-reduce-motion]`.
- [ ] Step 4: Gallery section `countdown.tsx`, order 300. A "Stage" tile has Play and Skip buttons and 12 entries from `NAMES`.
- [ ] Step 5: Run the test and the style contract, and expect both to pass. Commit.

### Task 2: Top lists becomes the Countdown

**Files:**
- Modify: `src/components/favorites/TopLists.tsx` (rewrite), `favorites.css` (drop the mosaic, songs and albums rules)
- Modify: `src/components/favorites/Favorites.tsx` (pass `onSection` to `TopLists`)
- Create: `src/components/favorites/countdown-copy.ts` (entries, ranks, gaps, chips, sizes)
- Create: `src/components/weekly-runs.ts` (shared with Task 3)
- Test: `tests/ui/favorites.test.tsx` (replace the mosaic tests)

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
// weekly-runs.ts — `weeks` newest first, as in report.weekly
export function consecutive(a: string, b: string): boolean;   // b is 7 days after a
export function artistRun(weeks: WeeklyFavorite[], index: number): number; // weeks in a row, ending at index, same artist_key
// countdown-copy.ts
export type ChartKind = 'artists' | 'tracks' | 'albums';
export type ChartRow = { item: Ranking; index: number; rank: number; tied: boolean; above?: Ranking; next?: Ranking; artistKey: string };
export function chartRows(items: Ranking[], artists: Ranking[], limit = 20): ChartRow[];
export function gapText(row: ChartRow): string;        // "Level with X" | "N listens ahead of X" | "N listens behind X" | ""
export function nameSize(name: string): 'xl' | 'l' | 'm' | 's'; // CJK counts 1.9 per char; ≤9 xl, ≤15 l, ≤26 m
```

**Page structure:**
- `section.countdown-stage[data-moment][data-kind]`, labelled "The countdown" or "The all-time countdown" (the latter only when `report.period` has no from or to).
  - The sub line comes from the period: "Your N most-played {noun} {since X | between X and Y | in all your history}, counted down to number one."
  - Kind switch: `role="group"` named "Chart to count down", with `aria-pressed` buttons: Artists, Songs (Tracks unless content is music), Albums.
- Controls:
  - `MomentReplay` labelled "Replay the countdown", shown while not playing.
  - "Skip to number one", shown while playing.
  - "Drum roll: off|on" (`aria-pressed`).
  - Progress "k of N", aria-hidden.
  - An sr-only `role="status"`: "Counting down your top N {noun}. The full chart is listed below." at the start, and "Number one: X, N listens." at the end.
- Callout:
  - kicker: "At number N", "Tied at number N", "And at number one…" (roll) or "Number one" (finished)
  - name, with `data-size` from `nameSize`
  - by: the artist, or "{h} hours measured" for artists with measured time
  - chips, as `ul`:
    - "<b>N</b> listens"
    - `gapText`
    - for the #1 artist: "<b>x.x%</b> of everything in this selection" (count ÷ `summary.events`)
    - for songs and albums at rank ≤ 2: "{artist} has <b>k</b> of these N" when k > 1
- Teaser `aside.week-teaser`, when `report.weekly` has entries:
  - `<Flaps text="1"/>`
  - "Latest week at number one"
  - "{title}, {artist}"
  - the note "{artist} has had your top song <b>N weeks in a row</b>." when N > 1, else "<b>N</b> listens that week."
  - a button "See weeks at number one" calling `onSection('weekly')`
- Full chart `section.countdown-chart`, with h2 "The full chart":
  - `ol` of `ChartRow`s, two columns at 1101px and up (`grid-auto-flow: column`), one below that.
  - Each row is a button opening `EntityDetails`. It holds:
    - the rank, with sr-only "Number "
    - a `Sleeve` of 56px (46px on phones) with a `Frame`
    - the name and its by-line
    - "<b>N</b> listens", plus a "Tied" pill
  - `data-pending` blurs a row while the countdown has not reached it (index < `at` while playing).
- Kind colours: artists `--accent`/`--peach`, tracks `--purple`/`--blue`, albums `--blue`/`--chart-green`.

- [ ] Step 1: Write the failing tests in `favorites.test.tsx`. Mock `matchMedia` as needed; `localStorage` is cleared per test.
  - **"plays once per import, then opens finished with Replay":**
    - The first mount (revision 7) shows "Skip to number one" and the status "Counting down your top 11 artists…".
    - After `vi.advanceTimersByTime(countdownMs(11) + 100)`, the status names number one.
    - Remount with revision 7: no Skip, and "Replay the countdown" is shown.
    - Remount with revision 8: it plays again.
  - **"a revision bump while open does not replay":** rerender with revision 9, and Skip stays hidden.
  - **"reveals from the last entry to number one":** with fake timers, the callout kicker reads "At number 11", then 10, … 2, then "And at number one…", then "Number one". `data-pending` counts go 10, 9, … 0.
  - **"Replay restarts and Skip ends at number one":**
    - Clicking Replay while finished shows Skip.
    - Clicking Skip shows "Number one" and returns focus to Replay.
  - **"reduced motion opens finished without Replay":** with `matchMedia` reduce, there's no Skip and no Replay, and all rows are revealed.
  - **"switches kind to the finished chart":** Songs shows tracks with the "Tracks" label when content is all, and the kind is `aria-pressed`.
  - **"ties share a rank and say so":** two artists level at #1 give "Tied at number 1" on index 1 and "Tied" pills on both rows.
  - **"the full chart opens details and shares are honest":**
    - A row opens the dialog.
    - The #1 chip reads "22.5% of everything in this selection" (90 of 400).
    - An artist without measured time has no "hours measured".
  - **"the teaser opens weeks at number one":** clicking it calls `onSection('weekly')`.
  - Keep **"switches sections through the shared tabs"** and the Rankings heading assertion.
- [ ] Step 2: Run them and expect failures.
- [ ] Step 3: Implement `weekly-runs.ts`, `countdown-copy.ts` and `TopLists.tsx`, and restyle `favorites.css`.
- [ ] Step 4: Run `npx vitest run tests/ui/favorites.test.tsx tests/ui/rankings.test.tsx`, and expect them to pass.
- [ ] Step 5: Send the owner a first screenshot of the stage, at 1280 dark. Commit.

### Task 3: Weekly favorites becomes "Weeks at number one"

**Files:**
- Modify: `src/components/WeeklyFavorites.tsx` (keep `FavoriteCard` exported and unchanged)
- Modify: `src/components/weekly-favorites.css`
- Test: `tests/ui/weekly-favorites.test.tsx`, plus the weekly test in `favorites.test.tsx`

**Interfaces:**
- Consumes: `artistRun` and `consecutive` from Task 2.
- `WeeklyFavorites({ weeks, timezone })` keeps its props.

**Structure:**
- h2 "Weeks at number one" (`tabIndex=-1`). Sub: "Your most-played song in each Monday to Sunday week, for the latest N weeks in this selection."
- The flap tile `div.weeks-flap[data-moment]` (dark object colours):
  - meta: "Week of <b>{favoriteWeekLabel}</b>", and "Latest week" or "N weeks before the latest"
  - the board: one `<Flaps>` per word of the title, capped at 40 characters plus "…"
  - artist and fact lines (aria-hidden)
  - an sr-only `aria-live` sentence
  - controls: "Earlier week", "Later week" (disabled at the ends) and `MomentReplay`
- Beside it: `<FavoriteCard key={week.week} week accent />` for the selected week.
- "The run": oldest to newest.
  - Brackets ("{artist}, N weeks in a row") over consecutive same-artist weeks, from 1101px.
  - Tiles are buttons with `aria-pressed`, a top stripe in `identityColor(artist_key)`, the date, title and artist, and "Latest" on the newest.
- "Weeks at the top, by artist": a tally list with identity bars. The song fact names the song with the most weeks, or says no song held it twice.
- The note (ranking rule, dashed days, timezone, gaps), adapted from the old one.

**Fact line:**
- The song's kth week at #1 in these weeks.
- The artist's kth week in a row.
- Else "Took the top spot from {previous artist}." or "The oldest week shown here."
- Add "Tied with N other songs." and "Partial week." when they apply.

- [ ] Step 1: Write the failing tests. Keep the three existing poster tests (they render `FavoriteCard` through the page), and add:
  - **"puts the latest week on the flap board and steps through weeks":** Earlier and Later change the sr-only sentence; the run tile becomes `aria-pressed`; the buttons disable at the ends.
  - **"counts runs only across consecutive weeks":** weeks 09-21, 09-14 and 08-31 by the same artist give "2 weeks in a row" on the bracket, not 3.
  - **"caps long flap titles at 40 characters":** the board's `data-char`s join to the first 40 characters plus "…".
  - **"tallies weeks by artist":** "3 of 4 weeks".
- [ ] Step 2: Run them and expect failures.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `npx vitest run tests/ui/weekly-favorites.test.tsx tests/ui/favorites.test.tsx tests/ui/week-favorite.test.tsx` and expect them to pass. Commit.

### Task 4: On repeat as looping tapes

**Files:**
- Modify: `src/components/OnRepeat.tsx`. Rename its SVG `Sleeve` to `PosterSleeve`, since it is the poster drawing `favoritePng` needs.
- Modify: `src/components/on-repeat.css`
- Test: `tests/ui/on-repeat.test.tsx`

**Structure:**
- `section.repeat-tapes[data-moment]` (`useMoment('favorites-on-repeat', root)`), with the heading "On repeat." and the period line.
  - A `TapeDeck` for the selected song:
    - `title`, `subtitle` (the artist), `picture` (a `Frame`), `color` (the identity), `counter={number(count)}`
    - `reels="play"`, `turn` per P3-7, `level={count / top}`
  - A caption in words: "{name} by {artist}: N listens, number r in this selection. Its reels turn faster the more you played it."
  - `ol.repeat-rack`, named "Songs on repeat": the top 10 tracks.
    - Each is a `button` with `aria-current` when selected, holding a `TapeSpine` with the title, the artist as sub, the identity colour and "N listens".
  - `MomentReplay`.
- Below it, "Cards to share": the existing layout switch, cards and Trio, unchanged.
- Then `SoundtrackStudio`.
- No tracks: a sentence, and no deck.

- [ ] Step 1: Write the failing tests:
  - **"loads the top song on the deck and swaps tapes from the rack":** the spine button becomes `aria-current`, and the caption names the new song.
  - **"turns more-played tapes faster":** the deck's `--deck-turn` for #1 is shorter than for #10. Skip this if `turn` was refused, and test the reels fallback instead.
  - Keep the existing five tests.
- [ ] Step 2: Run them and expect failures. Step 3: Implement. Step 4: Run them and expect passes. Commit.

### Task 5: Spoken as a tape rack

**Files:**
- Modify: `src/components/favorites/SpokenContent.tsx` and `spoken.css`
- Test: `tests/ui/spoken.test.tsx`

**Structure:**
- The shows `ol` becomes `ol.spoken-rack`, inside `section.spoken-block[data-moment]` (`useMoment('favorites-spoken', root)`), with `MomentReplay` by its heading.
- Each `li` holds the toggle `button`: `aria-expanded`, the existing `aria-label`, wrapping `<TapeSpine>`:
  - `title`: the name
  - `sub`: "N recorded events · N episodes · N recorded days{partly}"
  - `color`: `identityColor('spoken:' + key)`
  - `current`: expanded
  - `index`
  - body: the time, then "measured time"
- Below it: "First recorded … · last recorded …", then `Episodes` when expanded.

- [ ] Step 1: Update the tests:
  - Shows are found as the list items of `getByRole('list', { name: /Shows by measured/ })`.
  - The show "headings" become `getByText`.
  - Keep every other assertion, including no `button` named exactly "Deep Talks".
- [ ] Step 2: Run them and expect failures. Step 3: Implement. Step 4: Run them and expect passes. Commit.

### Task 6: Verify, review, report

- [ ] Step 1: Run the full gate (lint, tsc, format, vitest), then `npx vite build` sizes compared with the baseline (entry 84.07, Favorites 2.39, Weekly 3.04, OnRepeat 5.84 and Spoken 3.73 kB gzip).
- [ ] Step 2: Visual check on my own Vite (port 5180) and server (3006), against a scratch copy of `data/listening.db` with Spotify sync off. Mockup and page side by side, at 1280 and 375, dark and light. Check reduced motion, the moment once and then Replay, and that every Favorites section has no sideways scroll.
- [ ] Step 3: One whole-phase review (Opus). Fix its findings.
- [ ] Step 4: Write `specs/2026-11-19-site-motion/phase-3-notes.md`: what changed, what still differs and why, rulings P3-1 to P3-10, and bundle sizes. Ask the owner about pushing and opening a PR (based on `feat/site-motion-kit-2` if it's on GitHub).
