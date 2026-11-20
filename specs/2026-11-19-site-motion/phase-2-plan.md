# Site motion phase 2: Moments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Moments › On this day becomes mockup 02's Time Machine. Moments › Milestones gains mockup 07's Certified unlock moments, plus the kit parts `Medal` and `Plaque`.

**Architecture:**

- Both pages compose the frozen kit: `TapeDeck`, `TapeSpine`, `Turntable`, `Odometer`, `Equalizer`, `TierPill`, `useMoment`, `useInView` and `MomentReplay`.
- Page sequences, the year-by-year wind and the unlock queue, are driven by page state. Entrances stay pure CSS under `[data-moment='play']`.
- New logic lives in pure `.ts` modules with unit tests.

**Tech Stack:** React 19, Vite, plain CSS, Vitest with Testing Library and user-event, TanStack Query.

**Spec:**

- `specs/2026-11-19-site-motion/spec.md`, the binding style contract
- `phase-1-notes.md`
- Visual targets: `reference/02-time-machine.html` and `.md`, and `reference/07-celebrations.html` and `.md`

## Global Constraints

- Colours come from tokens and `identityColor(key)` only. Component CSS has no hex, `rgb()` or `hsl()`, and no literal radius of 8px or more in kit CSS.
- No text under 13px. No sideways scroll at 375px. Dark and light themes.
- Reduced motion covers both `prefers-reduced-motion` and `:root[data-reduce-motion]`. Every kit guard is mirrored under `:root[data-reduce-motion]`, as the style-contract test checks.
- One moment per page per visit. Moment roots never nest, and the root never animates. Dialogs portal out of page roots.
- Each entrance's duration plus delay is within `MOMENT_MS` (2000ms). Staggers are `min(var(--i) * N, 800ms)`.
- Kit conventions:
  - `kit-*` classes, one CSS file per part.
  - `.tsx` files export only components, types and primitive constants.
  - Parts that may sit in buttons render spans.
  - A part spells "no tier" by omitting `tier`.
  - No kit file imports from `home/`, `moments/` or `src/dev/`.
- Figures come from `/api/on-this-day` and `/api/milestones`, never the mockups.
- Before each commit, all of these pass:
  - `bun run lint`
  - `npx tsc -b`
  - `bun run format:check`
  - `npx vitest run`
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings (phase 2)

- **P2-R1: Spines are load buttons.** Each tower spine is a `TapeSpine` inside the page's `<button aria-current>`, as the kit intends. The tower's accessible name per year is "2016 Saturday, 10 years ago Pearl Jam / Incubus / Eddie Vedder 97 listens".
  - Name buttons for details move to an "In the deck" card under the deck. The card lists the loaded year's top artists **and top songs**, with pictures and counts.
  - The mockup's slice had no songs; the API, the old page and its tests do.
  - Cost if wrong: moving name buttons into the spine body.
- **P2-R2: The deck is two stacked units.** The kit `TapeDeck` puts its meter and counter on top of its own shell. The page's transport unit sits under it as a second hi-fi unit, in the same object colours:
  - the plate ("Time machine", "<date>, every year")
  - Earlier, Later and Rewind from today
  - the scrub slider and its dots

  The meter sits above the cassette rather than beside the keys. Cost if wrong: a kit layout change through the kit owner.

- **P2-R3: The rewind moment lands on the oldest recorded year,** as mockup 02 does.
  - Its step time is `min(240, 1600 / steps)` ms after a 300ms lead-in, so it ends within `MOMENT_MS`.
  - User winds (keys, slider, spines) step every 240ms.
  - Reduced motion jumps straight there.
  - The page opens on the oldest recorded year after the moment, on later visits and under reduced motion.
- **P2-R4: The VU level and the spine bar** are listens ÷ the busiest day's listens. The kit meter has no 0–100 scale.
- **P2-R5: Tower span.**
  - It starts at the first year whose date falls on or after `first_day`.
  - It ends the year before the date's year under All history, or at the newest recorded year under any other period.
  - For 29 February, only leap years are tapes.
  - Years in the span without records are blank tapes ("No records on this date").
- **P2-R6:** The mockup's blank-year line "That November as a whole: …" is dropped, because it needs the month API. It is reported as a difference.
- **P2-R7: Seen set.**
  - Storage: `localStorage["spotystats-milestones-seen:<content>"]`, a JSON array of `Milestone.id`. It runs under All history only, since ids such as `listens:1000` mean other things in other periods.
  - **First run** (no key): seed every reached id, queue nothing.
  - **Later visits:** `new = reached − seen`.
    - The queue is the **3 newest new ids by `day`**, ordered by tier rank (gold, listens, silver, hours, bronze), then by newest.
    - The other new ids are seeded silently. This covers big imports.
  - Each queued id is written seen when its card first shows, and closing writes the whole queue.
  - Ids are never pruned.
  - The queue is computed once per data load, never re-read from storage in an effect.
- **P2-R8: The unlock is a local moment inside the dialog**, not `useMoment`, so Replay and Next always play.
  - `play` (2000ms) is the stage inside the plaque's own layout: the record drops and the arm swings, the medal flips in, notes burst, the figure rolls, the bars rise, and the lines and the metal frame arrive last.
  - `still` is the framed plaque.
  - There is no layout switch (no FLIP). Skip sets `still`.
- **P2-R9:** Gold, silver and archive get the full show. Bronze, and songs of any tier, open as the still card, with the medal flipping in (`Medal enter`). Reduced motion is the still card with nothing entering.
- **P2-R10: One moment per visit.** Milestones adopts `useMoment('milestones', root, { ready })`. While an unlock opened on load is up, the page's moment stays `still` and unready, so it never plays behind the dialog.
  - Each year's headline record gets a Replay button that opens its unlock (`list: [item]`).
  - Queued milestones carry a "New" pill on the page for the rest of the visit.
- **P2-R11: Out of scope**, reported as differences:
  - the Celebrations preference control
  - the anniversary flap strip
  - an app-level dialog (the unlock lives on Milestones)
  - the record flying back into its year card

  "Copy text" and "See it in Milestones" are in scope; the latter closes, scrolls to the year card and focuses its heading.

- **P2-R12: Medal foil is derived** from `--tier-<tier>` with `color-mix` against `--object-paper` and `--object-vinyl`, with the ink in `--tier-ink`. No new tokens, since `index.css` is shared with phase 3. The light-theme medal is darker than the mockup's.
- **P2-R13: Save image** rasterises a separate, lazy-loaded SVG plaque card, 1080×1350, through `favoritePng`, as `MonthCard` does. The file is `music-stats-<id-slug>.png`.

## Review Focus

1. **A history of one year, or a date before `first_day` in its first year.** The tower has no phantom blank tape for the year before history starts, and Earlier and Later disable at the ends. Pinned in Task 2's `tapeYears` tests.
2. **Interrupting a wind.** Clicking Later, a spine or the slider during the rewind moment cancels the sequence and winds from where the counter is. Unmounting mid-wind leaves no timer. Pinned in Task 2's wind test with fake timers.
3. **Storage blocked or corrupt.** A private window, or JSON that is not an array of strings: no crash, no dialog storm. It is treated as a first run in memory for the page load. Pinned in Task 3.
4. **Long CJK names at 375px** on the plaque name, the deck subtitle and the spine body. They wrap with no sideways scroll. Pinned by the gallery's CJK tiles and the controller's 375px check (Task 5).
5. **The page refetching while the dialog is open,** for example a background refetch or a period change. The queue does not recompute or reopen, and a period change away from All history closes nothing that is open. Pinned in Task 4: a rerender with new data keeps "1 of 2".

---

## File map

**Kit:** each part is created with its CSS and a gallery section.

- `src/components/motion/Medal.tsx`, `medal.css`
- `src/components/motion/medal-notes.ts`: deterministic note vectors
- `src/components/motion/Plaque.tsx`, `plaque.css`
- `src/dev/kit-gallery/sections/medal.tsx` (order 200) and `plaque.tsx` (order 210)
- Tests:
  - `tests/ui/motion-plaque.test.tsx` (new)
  - `tests/ui/kit-gallery.test.tsx`, where `KIT` gains `'Medal', 'Plaque'`

**On this day:**

- `src/components/moments/time-machine.ts` (new, pure)
- `src/components/moments/useWind.ts` (new)
- `src/components/moments/TimeMachine.tsx` (new): the deck, the transport and the loaded card
- `src/components/moments/time-machine.css` (new)
- `src/components/moments/OnThisDay.tsx` is rewritten around these. The `.otd-*` rules in `moments.css` are removed where they are unused.
- Tests:
  - `tests/ui/on-this-day.test.tsx` (rewritten)
  - `tests/ui/time-machine.test.ts` (new)

**Milestones:**

- `src/components/moments/unlock-seen.ts` and `unlock-story.ts` (new, pure)
- `src/components/moments/Unlock.tsx` and `unlock.css` (new): the dialog
- `src/components/moments/PlaqueCard.tsx` (new, lazy): the SVG card for Save image
- `Milestones.tsx`, `MilestoneYear.tsx` and `Badge.tsx`: Replay, the "New" pill and the moment
- Tests:
  - `tests/ui/unlock-model.test.ts` (new)
  - `tests/ui/milestones.test.tsx` (extended)

**Style guard:** `tests/ui/style-contract.test.ts`, where `OWNED` gains `time-machine.css` and `unlock.css`.

---

### Task 1: Kit parts `Medal` and `Plaque`

**Files:**

- Create:
  - `src/components/motion/Medal.tsx`, `medal.css`, `medal-notes.ts`
  - `src/components/motion/Plaque.tsx`, `plaque.css`
  - `src/dev/kit-gallery/sections/medal.tsx`, `plaque.tsx`
  - `tests/ui/motion-plaque.test.tsx`
- Modify: `tests/ui/kit-gallery.test.tsx` (`KIT`)

**Interfaces:**

- Consumes: `TierPill`, `Odometer`, `Equalizer`, the `Tier` type, and the tokens `--tier-*`, `--tier-ink` and `--object-*`.
- Produces:
  - `Medal({ tier?: Tier; text: string; label: string; burst?: boolean; enter?: boolean; size?: string; className?: string })`
    - The coin shows `text` ("10K", "8,000 h") in display type.
    - `label` ("Gold") is a large `TierPill` on the coin's lower rim.
    - The whole medal is `aria-hidden`.
    - `burst` renders 14 notes (`span.kit-medal-note`) that fly out under a playing moment or `enter`, and rest invisible otherwise.
    - The coin flips in (rotateY, scale), then glints, under `[data-moment='play']` or `[data-enter]`. Its delay is set by `--medal-delay` (default 0), so a page can sequence it.
    - `size` is the coin width (default `120px`).
  - `noteVectors(count: number): { dx: number; dy: number; r: number; delay: number; shape: 0 | 1 | 2 | 3 }[]` in `medal-notes.ts`
    - `dx` and `dy` are in coin widths, mostly upward; `r` is in degrees; `delay` is in ms.
    - It is deterministic, built from `sin` and `cos` of the index like `barShapes`.
    - Every `delay + 1000 ≤ 2000`.
  - `Plaque({ tier?: Tier; art: ReactNode; figure: string; suffix?: string; unit: string; name?: ReactNode; by?: ReactNode; spoken?: string; headingId?: string; headingLevel?: 2 | 3; foot?: ReactNode; children?: ReactNode; className?: string })`
    - `article.kit-plaque[data-tier]`, framed in the tier's colour (`--plaque-tier`). It is a container (`container-type: inline-size`).
    - At 560px or wider: `art` on the left; on the right the heading, then `by`, then `children` (the lines). Under 560px they stack.
    - Below both, an `Equalizer share={1}` row 40px tall in the tier's colours (`--eq-a`, `--eq-b`), then the foot: "Music Stats" on the left, `foot` on the right.
    - The heading reads `spoken` as sr-only, then the `figure` as an `Odometer` with `suffix`, then `unit`, then `name`.
    - Under `[data-moment='play']`, the frame (border and inset ring) and the lines arrive from 1300ms. Each ends by 2000ms.

- [ ] **Step 1: Write the failing tests** in `tests/ui/motion-plaque.test.tsx`

```tsx
it('Medal is decorative, names its tier on a pill and spells no tier by omission', …)
// render <Medal tier="gold" text="10K" label="Gold" burst />:
//   container.firstChild has aria-hidden="true", [data-tier="gold"]
//   .kit-pill has text "Gold"; .kit-medal-coin has text "10K"
//   14 .kit-medal-note elements
// <Medal text="1K" label="Plain" />: no data-tier on the medal or the pill
it('noteVectors is deterministic and every note lands within MOMENT_MS', …)
// noteVectors(14) deep-equals noteVectors(14);
// every v.delay + 1000 <= MOMENT_MS; most dy < 0 (at least 10 of 14)
it('Plaque reads its tier, figure, unit and name as one heading', …)
// render <Plaque tier="gold" art={<span />} figure="10,000" unit="counted listens of"
//   name="植田真梨恵" spoken="Gold milestone:" headingId="h">Reached on Sep 4, 2025.</Plaque>
// getByRole('heading', { level: 2 }) has accessible name
//   "Gold milestone: 10,000 counted listens of 植田真梨恵"
// article has data-tier="gold"; text "Music Stats"; paragraph "Reached on Sep 4, 2025."
it('Plaque without a tier wears the surface', …)
// no data-tier attribute on article.kit-plaque
```

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/ui/motion-plaque.test.tsx`. Expected: FAIL, because the modules are missing.
- [ ] **Step 3: Implement** `medal-notes.ts`, `Medal.tsx` and `medal.css`, then `Plaque.tsx` and `plaque.css`.
  - The look is mockup 07's `.medal`, `.coin*` and `.plaque` in its settled state:
    - the foil is a radial gradient from `color-mix(--tier, --object-paper)` to `--tier` to `color-mix(--tier, --object-vinyl)`
    - rings are inset box-shadows
    - the figure is display type at 800, condensed with `font-stretch: 75%`, and up to 104px in the wide plaque
  - Notes are SVG glyphs in `currentColor`, coloured with `color-mix` shades of the tier and `--peach`.
  - Each reduced-motion guard is mirrored under `:root[data-reduce-motion]`, `[data-enter]` included.
- [ ] **Step 4: Add the gallery sections.**
  - **Medal** (order 200):
    - a "Flip in" moment tile with one medal per tier plus one without a tier, each with `burst`
    - an "Enter on click" tile whose button re-keys a medal with `enter`
    - a "Small" tile at 64px
  - **Plaque** (order 210):
    - a "Gold artist" moment tile: a `Turntable` playing with a `Medal` overlapping its corner as `art`, and a CJK name
    - an "Archive listen" tile with `suffix="th"` and a `by` line
    - a "Narrow" tile in a 320px column
  - Add `'Medal', 'Plaque'` to `KIT` in `kit-gallery.test.tsx`.
- [ ] **Step 5: Run the tests.** Run `npx vitest run tests/ui/motion-plaque.test.tsx tests/ui/kit-gallery.test.tsx tests/ui/style-contract.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** The message is `feat(motion): Medal and Plaque, the certification medal and its framed card`.

### Task 2: On this day as the Time Machine

**Files:**

- Create:
  - `src/components/moments/time-machine.ts`
  - `src/components/moments/useWind.ts`
  - `src/components/moments/TimeMachine.tsx`
  - `src/components/moments/time-machine.css`
  - `tests/ui/time-machine.test.ts`
- Modify:
  - `src/components/moments/OnThisDay.tsx`
  - `src/components/moments/moments.css` (drop the unused `.otd-*` rules)
  - `tests/ui/on-this-day.test.tsx`
  - `tests/ui/style-contract.test.ts` (`OWNED`)

**Interfaces:**

- Consumes:
  - `TapeDeck` and `Reels`, `TapeSpine`, `identityColor` and `useMoment`
  - `useMotionPreference().reducedMotion`
  - `Frame`, `PanelDetails`, and `panel-query` helpers (`weekday`, `listens`, `measuredTime`, `monthDayName`, `historyQuery`, `ranking`)
- Produces, in `time-machine.ts`:
  - `type Tape = { year: number; day: string; record: OnThisDayYear | null }`
  - `tapeYears(data: OnThisDay, wholeHistory: boolean): Tape[]`, newest first, following P2-R5
  - `landingYear(tapes: Tape[]): number | null`, the oldest year with a record
  - `yearsAgo(year: number, thisYear: number): string`: "a year ago" or "10 years ago"
  - `woundShare(year: number, first: number, today: number): number`, which is `(year − first) / (today − first)`, clamped
  - `stepDelay(steps: number): number`, which is `Math.min(240, Math.floor(1600 / Math.max(1, steps)))`
- Produces, in `useWind.ts`:
  - `useWind(initial: number | null)` returns `{ shown, target, reels, goTo(year, opts?: { step?: number; from?: number }), stop() }`.
  - It steps `shown` one year at a time toward `target`, every `opts.step ?? 240` ms.
  - `reels` is `'rewind'` while stepping down, `'wind'` while stepping up, and `'still'` at rest.
  - `from` jumps first, as the moment's lead-in does from today's year.
  - Under `reducedMotion` it jumps.
  - It clears its timer on unmount and on each new `goTo`.

The page layout follows mockup 02:

- Panel head and sub as today.
- `div.otd-machine` is a grid: `minmax(0, 540px) minmax(0, 1fr)` at 1000px and wider, one column below. It holds two columns.
- **Left column**, `.otd-deck-col`, sticky at 16px on wide screens:
  - `div.otd-deck`, with:
    - `TapeDeck`
      - `counter` and `title` are the shown year (today's year while rewinding).
      - `subtitle` is "10 years ago today · A / B / C" at rest, "Rewinding" or "Winding forward" while moving, and "Today" at the lead-in.
      - `picture` is the leader's `Frame`, at rest only.
      - `color` is `identityColor(lead.key)`.
      - `blank`, `reels`, `progress` (from `woundShare`) and `level` are as above.
    - a transport unit `div.otd-transport`, with:
      - the plate
      - keys in `role="group"` labelled "Transport": Earlier, Later, and "Rewind from today", which is `moment.replay`, or a jump to the landing year when `!moment.canReplay`
      - the scrub: `<label>Wind to a year</label>`, then `<input type="range">` from the first tape year to the last, with `aria-valuetext` "2016, 97 listens" or "2017, no records", then dots and end labels (`aria-hidden`)
  - `section.otd-loaded`, labelled by its `h3` "In the deck: <year>":
    - the line "<Weekday> · N listens counted · <measured>", then Top artists and Top songs lists, with `Frame`, name buttons opening details scoped to that day, and counts
    - for a blank year: "No records on <Month day>, <year>." and the existing proof note
- **Right column**, `.otd-tower-col`:
  - the sum: "**8 of 11** earlier years have records on November 20. Pick one to load it into the deck."
  - `ol.otd-tower`, labelled "Every November 20 since 2015", with `overflow-x: clip` and an inline-start padding of 12px. Each `li` holds:
    - `button.otd-spine[aria-current]` wrapping a `TapeSpine`, with the year as the title, "Saturday, 10 years ago" as the sub, `color`, `blank`, `current` and `index`
    - in the spine body: `span.otd-spine-names` ("A / B / C"); `span.otd-spine-count` (**97** and "listens", the figure at 24px display); and `span.otd-spine-level`, an absolute bar along the spine's foot at `--level` in the identity colour, `aria-hidden`
    - a blank year's body reads "No records on this date"
  - the foot note: "**Your history starts <first_day>.** A blank tape means no records on this date, which isn't proof that nothing was played. The bars compare each day's listens with the busiest one." Outside All history, "within <period>" replaces the first sentence.
- An sr-only `aria-live="polite"` line announces "In the deck: <year>, <weekday>, <ago>: N listens." after a user wind settles, and never during the moment.
- The moment:
  - `useMoment('on-this-day', root, { ready: tapes.length > 0 })`, with `data-moment` on the section.
  - When the state becomes `play` with tapes, run `goTo(landing, { from: thisYear, step: stepDelay(thisYear − landing) })` after a 300ms lead-in.
  - Spines slide in through the kit.
  - A new day jumps the deck to that day's landing year.

- [ ] **Step 1: Write the failing unit tests** in `tests/ui/time-machine.test.ts`:

```ts
it('spans the first year on or after the first day to last year, with blanks', …)
// data: day '2026-11-20', first_day '2015-09-06', years 2025, 2021, 2016 →
// tapeYears(..., true).map(t => [t.year, !!t.record]) equals
// [[2025,true],[2024,false],[2023,false],[2022,false],[2021,true],[2020,false],
//  [2019,false],[2018,false],[2017,false],[2016,true],[2015,false]]
it('skips the first year when the date comes before the first day', …)
// first_day '2015-12-01' → last tape is 2016
it('ends at the newest record outside All history', …)
// wholeHistory false, years 2021, 2019 → [2021, 2020, 2019]
it('lists only leap years for 29 February', …)
// day '2028-02-29', first_day '2015-01-01', years 2024 → [2024, 2020, 2016]
it('lands on the oldest recorded year, or nothing', …)
it('rewinds within MOMENT_MS', …)
// 300 + stepDelay(n) * n <= MOMENT_MS for n in 1..40; stepDelay(5) === 240
```

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run tests/ui/time-machine.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `time-machine.ts`. Then run the tests again. Expected: PASS.
- [ ] **Step 4: Rewrite the page tests** in `tests/ui/on-this-day.test.tsx`. Keep the existing empty-state, day-step, wrap, scope, failure and retry tests, adapted to the new markup. These replace the article and picture tests:

```tsx
it('reads the tower as a list of years, blank ones included', …)
// list "Every November 18 since 2019": buttons named
//   "2025 Tuesday, a year ago Alpha 12 listens" … "2023 … No records on this date"
// the landing year's button has aria-current="true"
it('loads a year from its spine, the keys and the slider, and announces it', …)
// localStorage 'spotystats-reduced-motion' = 'true' (jumps);
// click spine 2025 → heading "In the deck: 2025"; status text contains "In the deck: 2025"
// Earlier → 2024 (blank: "No records on November 18, 2024.");
// slider: user.click + keyboard ArrowRight → next year; Later disabled at the newest year
it('rewinds from today once per visit, year by year, and replays', …)
// vi.useFakeTimers({ shouldAdvanceTime: true }); motion on;
// right after load the spine for 2025 is not yet current; advance 2000ms →
//   the oldest year is current; sessionStorage 'spotystats-moment:on-this-day' === '1';
// "Rewind from today" restarts it (advance again, current again)
it('opens details for a loaded year’s artists and songs, scoped to that day', …)
// click spine 2022, then "Song one" in "In the deck: 2022" → dialog;
// last fetch query has range=custom&from=2022-11-18&to=2022-11-18
```

- [ ] **Step 5: Implement** `useWind.ts`, `TimeMachine.tsx` and `time-machine.css`, and rewrite `OnThisDay.tsx`.
  - Add `time-machine.css` to `OWNED`.
  - Remove the `.otd-year*` and `.otd-lists` rules if nothing uses them; keep the row list styles, which the loaded card reuses.
- [ ] **Step 6: Run** `npx vitest run tests/ui/on-this-day.test.tsx tests/ui/time-machine.test.ts tests/ui/style-contract.test.ts`. Expected: PASS.
- [ ] **Step 7: Check the page in the browser** at 1280px and 375px, dark and light, against `ref02`. Read `scrollWidth` at 375px during the entrance.
- [ ] **Step 8: Commit.** The message is `feat(moments): On this day as the Time Machine, a tape deck and a tower of years`.

### Task 3: The unlock model

**Files:**

- Create:
  - `src/components/moments/unlock-seen.ts`
  - `src/components/moments/unlock-story.ts`
  - `tests/ui/unlock-model.test.ts`

**Interfaces:**

- Consumes: `Milestone` and `MILESTONE_RULES` from `src/shared/milestones`; `tierOf` and `Tier` from the motion `certification`; `number` and `dayName`.
- Produces, in `unlock-seen.ts`:
  - `QUEUE_MAX = 3`
  - `seenKey(content: string): string`, which returns `spotystats-milestones-seen:${content}`
  - `readSeen(content: string): Set<string> | null`
    - `null` when the key is absent or unreadable, or when the value is not an array of strings.
    - When storage throws it falls back to an in-memory map, so a second call in the same load answers from memory.
  - `writeSeen(content: string, ids: Iterable<string>): void`, which merges with what is stored and falls back to memory
  - `planUnlocks(reached: Milestone[], seen: Set<string> | null): { queue: Milestone[]; seed: string[] }`
    - With `seen === null`, `queue` is `[]` and `seed` is every id.
    - Otherwise `fresh = reached.filter(id ∉ seen)`. The queue is the `QUEUE_MAX` newest by `day`, sorted by `unlockRank` descending, then by `day` descending. `seed` is the rest of `fresh`.
  - `unlockRank(item: Milestone): number`, which ranks gold 5, listens 4, silver 3, hours 2 and everything else 1, as `rank` in `milestone-badges.ts` does. Move the function here and import it there.
  - `fullShow(item: Milestone): boolean`: tier gold, silver or archive, and kind not `song`
- Produces, in `unlock-story.ts`:
  - `type Story = { figure: string; suffix?: string; unit: string; name?: string; by?: string; line: string; more?: string; plain: string; spoken: string; pill: string }`
  - `plaqueStory(item: Milestone, reached: Milestone[]): Story`, following mockup 07's `story()`:
    - **artist:**
      - The unit is "counted listens of" and the name is the artist.
      - The line is "Reached on <Mon D, YYYY>." followed by one of:
        - "The first artist to get here."
        - "The <ordinal> artist to get here, after A in <Mon YYYY> and B in <Mon YYYY>.", with at most two before it
        - "The <ordinal> artist in your archive to reach <N>."
      - `more` is "<prev> to <N> took D days." when the same artist has a lower mark.
    - **song:**
      - The unit is "counted listens of" and the name is the song.
      - `by` is "by <artist>".
      - The line is "Reached on …", with the ordinal among songs at that threshold.
      - `more` is the previous mark of the same song, if any.
    - **listens:**
      - The suffix is "th" and the unit is "counted listen".
      - The name is the track and `by` is "by <artist>".
      - The line is "Played on <day>."
      - `more` is "D days after the <prev>th, <track> by <artist>."
    - **hours:**
      - The unit is "measured hours of music".
      - The line is "Reached on <day>. About <N/24 rounded> days of nonstop music."
      - `more` is "<prev> to <N> hours took D days."
    - `spoken` is "<Tier> milestone:", where the tier is Gold, Silver, Bronze or Archive.
    - `pill` is `pillText(item)`.
    - `plain` is the copy-text sentence from the mockup.

- [ ] **Step 1: Write the failing tests** in `tests/ui/unlock-model.test.ts`:

```ts
it('seeds every milestone silently on the first run', …)
// planUnlocks(reached, null) → queue [], seed = all ids
it('queues the three newest new milestones, ranked, and seeds the rest', …)
// 5 new: bronze artist 2026-09-10, gold artist 2026-09-04, song 250 2026-09-01,
//   listens 2026-08-01, bronze 2025-01-01 →
//   queue ids [gold(09-04), bronze(09-10), song(09-01)]; seed [listens(08-01), bronze(2025)]
it('queues nothing when everything was seen, and keeps stored ids not in the answer', …)
it('treats corrupt or blocked storage as a first run without throwing', …)
// localStorage key = '{"a":1}' → readSeen → null;
// vi.spyOn(Storage.prototype,'getItem').mockImplementation(() => { throw … })
//   → null, then writeSeen works in memory and readSeen returns the ids
it('keys the seen set by content', …)
it('tells the plaque story of an artist, a listen and hours', …)
// artist 10,000 with Pearl Jam's 10,000 earlier in 2021-01:
//   line 'Reached on Sep 4, 2025. The second artist to get here, after Pearl Jam in Jan 2021.'
//   more '5,000 to 10,000 took 602 days.' given its 5,000 on 2024-01-11
// listens 100000: suffix 'th', by 'by 植田真梨恵', unit 'counted listen'
// hours 8000: line ends 'About 333 days of nonstop music.'
it('gives songs and bronze the card, and gold, silver and archive the full show', …)
```

- [ ] **Step 2: Run them to see them fail,** then implement both modules. Run them again. Expected: PASS.
- [ ] **Step 3: Commit.** The message is `feat(moments): the unlock model, a seen set seeded on first run with a ranked queue, and plaque stories`.

### Task 4: The unlock dialog on Milestones

**Files:**

- Create:
  - `src/components/moments/Unlock.tsx`
  - `src/components/moments/unlock.css`
  - `src/components/moments/PlaqueCard.tsx`
- Modify:
  - `Milestones.tsx`, `MilestoneYear.tsx` and `Badge.tsx`
  - `milestone-widgets.css` or `moments.css`, for the Replay and New styles
  - `tests/ui/milestones.test.tsx`
  - `tests/ui/style-contract.test.ts` (`OWNED`)

**Interfaces:**

- Consumes: Tasks 1 and 3; `Turntable` and `useMotionPreference`; `favoritePng` and `posterLines` from `../weekly-favorites`.
- Produces:
  - `Unlock({ list: Milestone[]; reached: Milestone[]; media; firstDay: string | null; onShown(id: string): void; onClose(how: 'done' | 'show', item: Milestone): void })`
    - It is portalled into `document.body` and is a native `<dialog>`, opened with `showModal` in a ref callback as `EntityDetails` does. `onCancel` closes it.
    - Its inner `div.unlock-stage` is the moment root, with `data-moment` set to `play` or `still`.
    - The state is local. It is `play` for `MOMENT_MS` when `fullShow(item) && !reducedMotion`; otherwise `still`, with `Medal enter` when motion is on.
    - The content is keyed on `item.id`, so Next replays.
  - Its markup, top to bottom:
    - the top bar: "New milestone" with "1 of 3", then "Skip to the card" (only while `play`), then a Close button
    - `Plaque`:
      - `art` is a `Turntable` with the item's `Frame` as label, its `tier` and `playing`, plus a `Medal` with `burst` (full show only) at the bottom right
      - the figure, suffix, unit, name and by come from `plaqueStory`
      - the `children` are the line and more paragraphs; the line's id is the dialog's `aria-describedby`
      - `foot` is "Recorded since <Mon D, YYYY>"
    - actions: "Save image", "Copy text", "See it in Milestones", and "Done" (primary, on the tier colour)
    - the queue line: "2 more since your last visit: X reached 1,000, Y reached 1,000." and "Next: X"
    - an sr-only `role="status"` line for the Copy and Save results
  - `PlaqueCard({ item, story, media })` is lazy and renders a hidden SVG at 1080×1350 with the same facts. It exports `savePlaque(svg, item)`, which calls `favoritePng` and downloads the file.
  - On Milestones:
    - `rootRef` and `useMoment('milestones', rootRef, { ready: !!data && !held })`, where `held` is true while the unlock opened on load is up.
    - `data-moment` is `held ? 'still' : moment.state`.
    - On the first data load under All history, compute `planUnlocks` once, keyed by `query`, with a ref guard. Write `seed`, and open `Unlock` with the queue when it is not empty.
    - `MilestoneYear` gets `onReplay(item)` and `fresh: Set<string>`. The headline shows `button.ms-replay` ("Replay" with a play icon; sr-only " the moment: <plain>").
    - Badges get `isNew`, which shows a `span.ms-new` "New" pill.
    - On close with `'show'`, scroll the year's article into view and focus its `h4`, which gets `tabIndex={-1}`. On `'done'`, focus returns to the opener: the Replay button, or the panel heading for the load queue.

- [ ] **Step 1: Write the failing tests** in `tests/ui/milestones.test.tsx`. Stub `HTMLDialogElement.prototype.showModal` and `close` as `on-this-day.test.tsx` does, and clear `localStorage` and `sessionStorage` in `afterEach`.

```tsx
it('seeds the seen set on the first visit and celebrates nothing', …)
// no dialog named /New milestone/; localStorage seen key holds every reached id
it('celebrates milestones new since the last visit, one after another', …)
// seen = all ids except two → dialog "New milestone"; text "1 of 2";
// heading "Gold milestone: 10,000 counted listens of Alpha";
// click "Next: Beta" → "2 of 2"; click "Done" → dialog closed; both ids now seen;
// both badges show "New"; remount → no dialog
it('replays a year’s headline from its record', …)
// click "Replay the moment: …" button in 2025 → dialog with that headline; no "of" count
it('celebrates only under All history', …)
// query range=28d with an unseen id stored → no dialog
it('keeps the queue when the answer refetches while open', …)
// rerender with a new query client answer → still "1 of 2"
it('plays the page arrival once per visit, and not behind a celebration', …)
// first visit without unlocks: region has data-moment "play"; with a queue: "still"
```

- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `Unlock.tsx`, `unlock.css`, `PlaqueCard.tsx` and the Milestones changes.
  - The unlock styles follow mockup 07:
    - a full-screen backdrop, `color-mix(--bg 88%)` with a 14px blur and a radial glow in the tier colour
    - the top bar
    - the plaque up to 860px wide
    - the actions as pill buttons, with "See it in Milestones" pushed right
    - at 640px and under: a two-column button grid, with Done spanning
  - Add `unlock.css` to `OWNED`.
- [ ] **Step 4: Run** `npx vitest run tests/ui/milestones.test.tsx tests/ui/unlock-model.test.ts tests/ui/style-contract.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** The message is `feat(moments): Certified unlock moments on Milestones, with a queue, Replay and a plaque to save`.

### Task 5 (controller): side by side, bundle, review, report

- [ ] **Bundle:** run `npx vite build` and compare with `baseline-sizes.txt`. The Moments chunk JS and CSS are reported. `PlaqueCard` must be its own chunk.
- [ ] **Side by side** with `ref02` and `ref07` at 1280px and 375px, dark and light, by headless screenshots:
  - **Time Machine:**
    - the deck on the left, the tower on the right
    - the counter, the label with year, line and names, and the reels at the oldest year
    - spines with stripe, year, sub, names, count and level bar
    - blanks dashed
    - the current spine pulled out and ringed
  - **Unlock:**
    - the framed plaque, the turntable and the medal overlapping
    - the big tier-coloured figure, unit and name
    - the lines, bars and foot
    - the actions and queue line
  - The moment plays once, then Replay replays it. Check reduced motion (OS and app).
- [ ] **Whole-phase review** (Opus, one agent) over `git diff feat/site-motion-kit-2...HEAD`. Fix the findings.
- [ ] **Report:** `specs/2026-11-19-site-motion/phase-2-notes.md` records the rulings, the bundle and the differences from the mockups. Then commit.
