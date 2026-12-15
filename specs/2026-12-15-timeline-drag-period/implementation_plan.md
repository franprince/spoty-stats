# Timeline drag period: implementation plan

**Goal:** a press-and-drag (or Shift + arrows, then Enter) across Home's
listening timeline makes the spanned months the app's custom period, with a
button back to the period held before.

**Architecture:** `Waveform` gains an opt-in `span` prop; without it nothing
changes. `MonthScrubber` supplies it when Home is given `onSelectPeriod`.
`App` owns the period change (one state update) and the remembered period.
No server change. The public page passes neither prop, so it keeps
drag-to-browse.

**Spec:** `spec.md` in this folder. Tests: Vitest + Testing Library with
`userEvent` only.

## Global constraints

- `PublicHome` and its tests stay untouched and green; no `/api/` request
  under `ReadOnlyContext`.
- The details deck's `Waveform` and the kit gallery keep today's behaviour.
- The drag threshold stays `DRAG_PX = 4` and "a different month".
- Colours come from tokens (`--view-accent`, `--wave-accent`); no colour is
  written in component CSS. No text under 13px.

## Review focus

1. A plain click, and a drag in a wave without `span`, behave exactly as
   before (existing `waveform.test.tsx` cases must pass unedited).
2. Enter on a focused bar with a keyboard span must not also "click" the bar
   and open a month.
3. A release outside the bars applies the span; Escape and window blur drop
   it; document listeners are removed in every ending.
4. Range, from and to change in one render: Home must not fetch an
   intermediate query.
5. Changing the period any other way forgets the remembered period.

## Task 1: span selection in `Waveform`

**Files:** `src/components/motion/Waveform.tsx`, `wave-geometry.ts`,
`waveform.css`; test `tests/ui/waveform.test.tsx`.

**Produces:**

```ts
export type WaveSpan = {
  /** Called once, on release or Enter, with the earlier key first. */
  onSelect: (from: string, to: string) => void;
  /** Names a span in progress: the tag over it and the spoken sentence. */
  describe: (from: string, to: string) => { tag: WaveTag; spoken: string };
};
// on the pressable variant of WaveProps only:
span?: WaveSpan;
```

- `wave-geometry.ts`: `spanStep(count, from, key): number | null` — where
  Shift + ArrowLeft/ArrowRight/Home/End moves a span's far end (by one index,
  gaps included, clamped; `null` for other keys).
- State `marked: { from: number; to: number; how: 'pointer' | 'keys' } | null`.
- Pointer, with `span`: `press` records the gesture as today. The first
  move past the threshold onto another index sets `marked` and adds document
  listeners (`pointermove`, `pointerup`, `pointercancel`, `keydown` for
  Escape) and a window `blur` listener; later moves update `to` from
  `barAt` against the bars' box. `pointerup` calls
  `span.onSelect(lowKey, highKey)` when `to !== from`, clears `marked`, and
  the click that follows is dropped as a scrub's is today. Escape, cancel
  and blur clear `marked` and call nothing. No `onSelect('keys')` call is
  made by a drag when `span` is set.
- Keys, with `span`: Shift + a `spanStep` key on a bar starts or extends
  `marked` from that bar (focus stays). Enter with `marked` set prevents the
  default, applies and clears. Escape, a plain navigation key, or blur of
  the group to outside clears.
- Drawing while `marked`: a `span.kit-wave-span` (aria-hidden) inside the
  bars with `--span-start` and `--span-size`; the tag shows
  `describe(...).tag` centred on the span; `data-spanning` on the root. For
  `how === 'keys'` a `p.sr-only[role=status]` holds `describe(...).spoken`.
- CSS: the block is `color-mix` of `--wave-accent` at low alpha with a 2px
  rule at each end, behind the playhead, no transition.

**Tests (new):** drag from bar A to D calls `span.onSelect('a','d')` once and
`onSelect` never; right-to-left gives the same order; the block and the
described tag show mid-drag and go on release; release outside the group
still applies; Escape mid-drag applies nothing; a 3px slip still clicks;
out-and-back to the pressed bar applies nothing and picks nothing;
Shift+ArrowRight twice then Enter applies and does not call `onSelect`;
the status text is `describe().spoken`; Escape and a plain arrow drop it;
without `span`, existing tests pass unedited.

## Task 2: Home, the scrubber and the deck

**Files:** `src/components/home/month-query.ts`, `MonthScrubber.tsx`,
`Home.tsx`, `NowPlayingDeck.tsx`, `deck.css` if needed; tests
`tests/ui/home.test.tsx`, `tests/ui/public-home.test.tsx` (one added case).

**Produces:**

```ts
// month-query.ts
export function spanDates(first: string, last: string,
  period: { from: string | null; to: string | null }): { from: string; to: string };
// Home Props
onSelectPeriod?: (from: string, to: string) => void; // local days
periodBack?: { label: string; onBack: () => void };
```

- `spanDates` clamps like `monthQuery`; `monthQuery` reuses it.
- `MonthScrubber` takes `onSelectSpan?: (first: string, last: string) => void`
  and builds `span` only when it is set. Tag: title
  `"Mar 2023 – Aug 2023"`, text `"4,812 listens"` (sum of the months'
  `events`, `shortMonthName`, `listens`). Spoken: `"March 2023 to August
  2023, 4,812 listens. Enter to apply, Escape to cancel."` The key text
  gains the sentence from the spec only when `onSelectSpan` is set.
- `HomeView` passes `onSelectSpan` when `onSelectPeriod` exists and the view
  is not read-only; it calls `onSelectPeriod(spanDates(...))`.
- Focus: `Home` (unkeyed) holds a ref set when a span is applied or
  `periodBack.onBack` runs; the next `HomeView` that is `shown` focuses the
  deck heading with `preventScroll` and clears it.
- `NowPlayingDeck` takes `periodBack`; on the summary (no month) it draws a
  `home-deck-pill home-deck-back` button "Back to {label}". Never drawn
  read-only.

**Tests:** dragging two bars on Home calls `onSelectPeriod` with
`('2025-01-01','2025-03-31')`-style days and fetches nothing new; clamps to
`period.from`; "Back to All history" shows only with `periodBack` and calls
it; under `ReadOnlyContext` a drag browses (deck names the month) and no
back button exists.

## Task 3: the app's period

**Files:** `src/App.tsx`; test `tests/ui/music-stats.test.tsx` (or the file
that already drives `App` with Home).

- `type Period = Pick<Filters, 'range' | 'anchor' | 'from' | 'to'>`; state
  `beforeSpan: Period | null`.
- `selectSpan(from, to)`: remember the current period if none is remembered,
  then one `setFilters` with `range: 'custom', from, to`.
- `update` forgets `beforeSpan` for the keys `range`, `anchor`, `from`, `to`.
- Back: one `setFilters` restoring the four keys, then forget.
- Label: `selectionLabel` of the remembered period.

**Tests:** after a drag the period button names the custom dates and exactly
one `/api/home-timeline` request carries `range=custom&from=…&to=…`; "Back
to All history" restores `range=all`; choosing a period in the control
removes the button.

## Task 4: verification

`bun run ci`; lint and `format:check` from a detached copy outside
`.worktrees/`; browser check on an invented archive (`tests/visual/make_fixture.py`,
port 3105): mouse drag both ways, Escape, keyboard path, back button, a
touch-sized viewport, light and dark, and `/share/<token>` unchanged.
Record in `verification.md`.
