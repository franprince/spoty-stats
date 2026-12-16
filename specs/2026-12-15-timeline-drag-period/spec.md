# Timeline drag: select a span of months as the period

Status: Implemented (approved 2026-12-15 by the owner: "Approve, plan it")

On December 15, 2026 the owner asked: "can we implement that dragging when
clicking in the listening timeline let's you select a period of time?"

Today a press and horizontal drag on Home's listening timeline browses month
by month on the deck, the same as the arrow keys. The only way to look at a
span such as March to August 2023 is to open "Period and filters" and type
two dates.

The owner decided:

- **A dragged span sets the period.** The span becomes the app's custom
  period (the existing `range=custom` with `from` and `to`), so Home and every
  other view count it, exactly, through the existing requests.
- **The drag replaces drag-to-browse** on Home's timeline. Browsing month by
  month stays on click, the arrow keys and the deck's Earlier and Later month
  buttons.
- **The public page is left out.** (The owner first asked for it there too,
  then withdrew it. Measured on the real archive, an exact span summary on a
  page that makes no requests needs every month's full counts embedded:
  852 KB compressed, or 192 KB with only the entries any span could show, and
  it would publish far more of the history than the top lists the page
  carries today.)

Everything else below is the builder's call, listed under Decisions for the
owner to check.

## Goals

1. On Home, signed in, pressing on the timeline and dragging across it
   selects the months between the press and the pointer. Releasing makes that
   span the period.
2. While dragging, the span is visible on the timeline and named in words
   with its first month, last month and counted listens.
3. The span uses the existing period model. The "Period and filters" control
   names it, and every other view follows it, as for dates typed by hand.
4. One press takes the owner back to the period held before the drag.
5. The same selection can be made with the keyboard and by touch.
6. The public page at `/share/<token>` behaves exactly as today and still
   makes no `/api/` request.

## Non-goals

- No drag-selection on the public page. Its timeline keeps today's
  drag-to-browse.
- No server change: no new endpoint, no change to `/api/home-timeline` or to
  the filters the server parses.
- No change to the other `Waveform` on the details deck, to the record wall,
  to the deck's figures or to the month and summary details.
- No selection finer than whole months, and no handles to adjust a span after
  release. A new drag inside the zoomed timeline narrows it further.
- No period in the page address (the period is not there today).

## Anti-goals

- A plain click that no longer opens its month, or a small slip of the
  pointer that changes the period.
- A second period model beside the custom range.
- A drag that fetches while it moves. Only the release changes the period.
- A zoomed timeline with no visible way back.
- A muted or smaller timeline: the bars, bands, tag and playhead keep their
  look.

## Approaches

- **A, set the custom period on release (picked).** The waveform reports the
  two month keys; Home turns them into `from` and `to`; the app sets
  `range=custom` with both in one change. Home is already keyed on the query,
  so it redraws on the span through the request it already makes. Exact, and
  no server work.
- **B, a Home-only focus computed in the page.** Sum the months already
  loaded. Totals are exact but rankings are not (a month carries only its top
  6 artists, 5 songs and 6 albums), and the other views would not follow.
  Rejected by the owner's choice of "set the period".
- **C, drag-select behind Shift, drag-to-browse kept.** Less discoverable.
  Rejected by the owner's choice of "replace it".

## Behaviour

### The drag

- A primary-button press on the bars that moves at least 4px **and** reaches
  a different month starts a span (the rule that tells a drag from a click
  today). Anything less is a click and opens the month, as today.
- The span runs from the pressed month to the month under the pointer, in
  either direction. Months with no listening may sit inside it or at its
  ends. Over the room kept for the goal flag, the pointer is on the last
  month.
- While it is held, the months in the span are marked on the timeline (a
  tinted block behind the bars in the view's accent, with a rule at each
  end, and the bars outside it stepped back), and the tag over the playhead is replaced by the span in words:
  "Mar 2023 – Aug 2023 · 4,812 listens". The deck does not change.
- The drag follows the pointer when it leaves the bars; past either edge it
  holds the first or last month. Releasing anywhere applies it.
- Escape, a cancelled pointer or a lost window focus drops the span and
  changes nothing.
- A span that ends on the month it began on applies nothing and opens no
  month.
- A span whose months have no counted listens applies nothing: its period
  would have nothing to show and no deck to come back from.
- Nothing is announced per pointer move. Once a span is applied, focus moves
  to the deck's heading, which names the new period.

### What is applied

- `range=custom`, `from` the first day of the earliest month, `to` the last
  day of the latest month, `anchor` unchanged. When the current period
  already starts or ends inside those months, its own edge is kept, as
  `monthQuery` does for one month.
- Home redraws as for any change of period: the deck opens on the span's
  summary and the timeline shows only the span's months. A drag inside it
  narrows the period again.
- A span that covers January to December of one year reads as that year
  ("2023"), since it is the same custom range the year picker sets.

### The way back

- The app remembers the period held before the first drag. While a dragged
  span is the period, the deck's summary shows a button, "Back to All
  history" (or the remembered period's name, such as "Back to Last 12
  months" or "Back to 2023"). It restores that period and moves focus to the
  deck's heading.
- Further drags keep the first remembered period. Any other change of period
  (the period control, the record wall's switch to All history) forgets it,
  and the button goes with it.
- The remembered period lives in memory only, like the period itself: a
  reload opens on All history, as today.

### Keyboard

- With a month focused, Shift + Left or Right starts a span at that month
  and extends it a month at a time; Shift + Home or End extends to the first
  or last month. The span is marked as in a drag, and a polite live region
  says it: "March 2023 to August 2023, 4,812 listens. Enter to apply, Escape
  to cancel."
- Enter applies it. Escape, a plain arrow key or leaving the timeline drops
  it. Plain arrows, Home and End browse as today.
- The explanatory text under the timeline gains one sentence: "Drag across
  months, or hold Shift with the arrow keys and press Enter, to make them the
  period."

### Touch

- The bars already let vertical movement scroll the page
  (`touch-action: pan-y`), so a horizontal drag with a finger selects a span
  by the same rules, and a tap opens a month.

### Motion, Replay and Pause

- The page's entrance plays once a session, as today; applying a span does
  not replay it. Replay and Pause keep their meaning. Pause is reset by the
  redraw, as for any change of period today.
- The span's block appears without animation, so reduced motion needs no
  special case.

### Record wall

- Unchanged. It shades and names the span's months as it does for any
  period, and choosing a month outside the span switches to All history as
  today.

## Decisions

Builder's calls, for the owner to correct:

1. The public page keeps drag-to-browse; span-drag is switched on only where
   Home is given a way to set the period.
2. Spans are whole months, clamped to the current period's own edges.
3. The way back is one button on the deck that restores the period held
   before the first drag, not a history of periods.
4. The keyboard equivalent is Shift + arrows, then Enter.
5. A custom range of whole months keeps today's label ("2023-03-01 –
   2023-08-31"). A friendlier label ("Mar – Aug 2023") would change the
   period control everywhere and is left out; say if it is wanted.
6. `Waveform` gets the span as an opt-in prop; without it (the details deck,
   the public page, the kit gallery) a drag browses as today.
7. The app sets range, from and to in one state change, so Home redraws and
   fetches once.

## Edge cases

- Timeline of one month: no span can be made; a click still opens it.
- A period with a 240-month cap notice: spans are made of the months shown.
- A drag that starts on a gap month: allowed; the gap is the span's first
  month.
- A drag while a month is on the deck: the release leaves the month view,
  since the new period opens on its summary.
- Custom dates typed by hand that are invalid still hide Home as today; a
  dragged span is always a valid pair.
- Pointer released outside the window: treated as a cancel if the release is
  never seen (lost focus).

## Acceptance criteria

1. Dragging from one month's bar to another on Home's timeline calls the
   app's period change once, with `range=custom` and the whole-month `from`
   and `to` of the two months in order, whichever way the drag went; Home
   then requests `/api/home-timeline` once with that query.
2. A click on a bar, and a press that slips less than 4px or stays on its
   month, opens that month and leaves the period alone.
3. During the drag the span's months are marked and the tag names the span
   and its counted listens; the deck's content does not change and no request
   is made until release.
4. Escape during a drag leaves the period and the deck as they were.
5. After a span is applied the deck shows "Back to <previous period>";
   pressing it restores the earlier range, anchor, from and to in one change
   and removes the button. Changing the period from the period control
   removes the button.
6. Shift + arrows marks a span and announces it; Enter applies the same
   period a drag would; Escape drops it. Plain arrows still browse.
7. The period control's button names the applied span as it names typed
   custom dates.
8. Under the read-only context Home's timeline has no span selection: a drag
   browses months as today, no "Back to" button is drawn, and
   `tests/ui/public-home.test.tsx` and `tests/server/public-page*.test.ts`
   pass unchanged, with no `/api/` request.
9. The details deck's waveform and the kit gallery behave as before.
10. `bun run ci` passes; lint and `format:check` are clean from a copy
    outside `.worktrees/`; the drag, the keyboard path, the way back and a
    touch drag are checked in a browser on an invented archive, in light and
    dark.

## Spec refinement

declined
