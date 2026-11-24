# Record wall: every month of the archive, always on Home

Status: Implemented (approved 2026-11-24 by the owner: "Approve, plan it")

On November 24, 2026 the owner showed a picture of Home's old month grid (one
row per year, one portrait per month, the month and the leader's share under
it) and asked whether it still existed. It does not: it was removed on
November 20, when the waveform became Home's timeline (site motion, phase 1).
The grid was not rejected for itself; it left with the layout it lived in.

The owner then asked for it back "as a all time fixed overview", chose the
contact sheet out of three proposals, and added: "make it look awesome".

The owner decided:

- **The grid returns to Home** as its own section, in the shape of the
  picture: a row per year, a large picture per month, the month and the share
  under every picture.
- **It is fixed on all time.** It always shows the whole history and does not
  follow the period.
- **It has to look awesome**, in the site's physical, music-native style.

**This is a deliberate exception to the rule of November 19** (moments page:
"when a period is picked, only data from that period is counted", on Home
too). That rule exists because full-history panels made the period picker
look broken. The wall answers that concern in three ways: its own text says
it always shows the whole history, the months inside the picked period are
shaded and named, and it sits below everything that does follow the period.
No other part of Home leaves the rule.

Everything else below is the builder's call, listed under Decisions for the
owner to check.

`reference/record-wall.html` is the visual target (see Reference).

## Goals

1. Home has a section that shows every month of the archive at once: who led
   it and by how much.
2. The section does not change when the period changes. Content, minimum
   length and timezone still apply, so its shares match the deck's.
3. The share is something you see, not only a number: each month's record
   stands out of its sleeve by the leader's share.
4. A month can be opened on the deck from the wall.
5. Home's first paint is no slower, and the Now playing deck is untouched.

## Non-goals

- No change to the deck, the waveform, the month and summary details, the
  chapters list, the week favorite or the footnote.
- No new server endpoint and no change to `/api/home-timeline`.
- No chapter markers on the tiles (the old strip had them). A month's chapter
  stays in its tile's spoken label.
- No entrance animation and no second moment on Home.
- No "save as image" for the wall.

## Anti-goals

- A wall that shrinks to the picked period, or dims the months outside it.
- Records whose height is decoration: the height is the share, from zero.
- Text on a picture, text under 13px, or a colour written in component CSS.
- A second timeline that competes with the deck: the wall sits below the
  deck's own detail and never above it.
- The wall holding back the deck's data or code.

## Approaches

Three shapes were drawn for the owner:

- **A, contact sheet (picked):** the picture's layout. The tallest of the
  three, about one more screen for four years, and the only one that keeps
  both a large picture and a share on every month.
- **B, mosaic wall:** small pictures with no captions and one readout. A third
  of the height, but it drops the share under each tile.
- **C, year posters:** one card per year in a sideways shelf. A constant
  height, but one month cannot be compared down the years.

Within A, three looks were weighed:

- **The old strip restored as it was.** Honest, but it is the "plain" look the
  site moved away from, and the owner asked for more.
- **The kit's sleeve with its record beside it** (`peek` and `out`). A sleeve
  with a record is half again as wide, so twelve to a row would make every
  picture a third smaller.
- **The record standing above the sleeve by the share (chosen).** The picture
  keeps the full column, the share becomes a shape, and a year reads as a row
  of records at different heights, as in a crate.

## Decisions

Approved by the owner:

- The three points in the introduction.
- The look in the reference, on November 24, 2026 ("Yes, this look"):
  - **D1. The record's height is the share.** See "A month".
  - **D2. Records on the wall are pressed in the artist's colour.** The kit's
    record is near black in both themes and would disappear on the dark page;
    the pressing also puts the artist's one colour on every month. This adds to
    two kit parts (see "Kit").

The builder's calls, approved with this spec on November 24, 2026:

- **D3. Choosing a month the picked period does not cover whole switches the
  period to All history**, then opens the month. The deck can only show what
  is inside the period, so the alternatives are tiles that do nothing, or a
  deck that opens a slice of the month with other figures than the tile's.
- **D4. Arrow keys move along the wall without choosing.** On the waveform
  they choose; here a choice can change the period, so it takes Enter, Space
  or a click.
- **D5. A long archive opens on its latest six years**, with one button for
  the rest.
- **D6. The heading is "Every month since 2023"** (the year of the first
  counted listen).
- **D7. The wall is drawn even when the picked period holds no listening.**
  It is the one part of Home that can still show something there, and
  choosing a month leads out of the empty period.
- **D8. Home's first chunk may grow by up to 1 kB gzipped**, scripts and
  styles together, for the record's pressing colour and for mounting the
  wall. Everything else stays out of it.

Recorded after the build (2026-11-24), for the owner to overrule:

- **On an archive longer than the timeline's 240 months, the heading names
  the oldest year the wall draws**, not the year of the first counted listen
  (D6): it is the truthful reading of what is on the wall.
- **Opened years close when Home itself is hidden**, which happens while
  Custom dates is picked with dates missing or reversed. A period change that
  keeps Home on screen never closes them.
- **The wall is re-created with Home's view on a period change** (see "Where
  it sits"). With pictures on the sleeves this was measured: every picture is
  ready in the frame it is drawn, so nothing flashes.
- **While a newly picked period loads, Home's loading state is as tall as the
  window**, so the wall stays below the fold instead of showing under a short
  placeholder and being pushed down again.

## Design

### Where it sits

Home's order becomes: the deck with its timeline, the summary's or the month's
detail, **the wall**, the life chapters list, the week favorite, the footnote.
The wall is its own section, a sibling of the deck's section, with its own
heading. "Who led each month" stays the waveform's name.

Today everything inside Home is rebuilt when the period changes (the view is
keyed on its query). For the wall that rebuild must never show: a period
change, including the switch a chosen month can cause, brings no loading
state, no request, no closing of opened years and no jump of the page. Only a
change of content, minimum length or timezone gives the wall a new answer.
(Clarified while planning, 2026-11-24: the rule is about what the owner sees,
not about how React keeps the section.)

At the app's full width (1320px of content) a picture is about 83px across,
the same share of the row as in the owner's picture. Putting the year above
the row instead of beside it would make pictures about 99px and every year
about a third taller; the reference keeps the year beside the row.

### Data

The wall reads the same `/api/home-timeline` answer as the deck, asked for All
history.

- **The wall's query is the deck's query with only `range` set to `all`.**
  `from`, `to` and every other value stay as they are. The All history chip
  does the same (it sets `range` and leaves the dates), and the server
  ignores the dates when the range is All history.
- When the deck's range is already `all` (the default), the two queries are
  the same text and so the same cache key: the wall uses the deck's answer
  and makes no request.
- With any other period, the wall makes one request of its own, and only when
  it nears the screen.
- Because the wall's query is what the deck asks after a switch to All
  history, the deck draws at once from the answer the wall already holds
  (see "Choosing a month"). The picker keeps the dates it had.
- A month's leader is `leaders[0]`, as on the waveform. Its share is that
  leader's counted listens over the month's counted listens.
- The timeline's limit of 240 months applies. When the answer is cut, the wall
  says "The wall shows the latest 240 months."

### A year

Each year is one tile (`--surface`, `--radius-panel`), newest first.

- **Head:** the year in the display face at weight 800, large (the reference
  has it at about 76px on a wide window). Under it, one sentence: "**Clara
  Luz** led 9 of 11 months". The artist is the one who led the most months of
  that year; a tie goes to the one with more counted listens across the months
  they led. The count is out of the year's months with listening.
- **Light:** the tile is lit from its lower corner in that artist's colour, a
  quieter cousin of the deck's wash. The sentence is the text for that colour.
- **Row:** twelve columns, January to December. A month before the archive's
  first or after its last has no tile; its column stays empty.
- All sleeves in a year stand on one line. The tile keeps room above them for
  that year's tallest record only, so a calm year is shorter than a year with
  a 64% month.

### A month

A month with listening is one button holding a sleeve and, under it, two lines
of text.

- **Sleeve:** the leader's picture in a square, through `Frame` (the same
  saved picture and the same initials-on-colour fallback as everywhere).
- **Record:** behind the sleeve, 92% of the sleeve's side across, as in the
  kit. It stands above the sleeve's top edge by `share × its own height`: at
  50% half the record shows, at 13% a thin arc. Nothing is rounded up to a
  minimum. From about a quarter (the kit's label is half the record), the
  paper label comes into view, so big months look different without a rule
  saying so.
- **Pressing:** the grooves are the artist's `identityColor`, in two tones
  mixed toward dark; the label is `--object-paper` with a spindle hole; the
  kit's sheen stays.
- **Caption:** the short month name (13px, muted) and the share (display face,
  weight 400, tabular figures, about 19px). Text is under the picture, never
  on it.
- **States:**
  - partial month: a dashed outline around the sleeve;
  - few listens (`supported` is false): the sleeve and record are faded, the
    caption is not;
  - no listening: a hatched empty sleeve, no record, "–" for the share, not a
    button;
  - listening but no known leader: an empty sleeve, no record, "?" for the
    share;
  - the month on the deck: a solid outline in `--text` around the sleeve and
    its month name in `--text` at weight 600, with `aria-pressed`.
- Under the grid, a key explains dashed, faded and hatched, as the old strip's
  did.

### Bands

Under each run of months one artist led, within a year, a 3px line in that
artist's colour with the name under it (13px, muted, one line, cut with an
ellipsis). The bands are decoration for the eye (`aria-hidden`); each tile's
label already names its leader.

### The period on the deck

The wall never filters, but it shows where the deck is looking.

- With All history, nothing is marked.
- With any other period, the months inside it stand on a shaded lane
  (`--surface-soft`) that runs behind their sleeves and captions, rounded at
  its two ends. The key gains a line that names it: "Shaded: Last 6 months,
  the period on the deck".
- The lane covers every month the deck's own timeline lists, including a
  first or last month the period covers only in part.
- **When the period holds no listening** (custom dates, or a rolling range on
  an archive that stops earlier), Home shows "No listening in this
  selection." and the wall is still drawn under it, with no lane. The wall is
  hidden only when its own all-history answer has no listening.

### Choosing a month

Click, Enter or Space on a month with listening:

The month that opens is always the month the tile showed.

- **The period covers the whole month:** the month goes on the deck, as when
  its bar is chosen. "Covers the whole month" means the deck's timeline lists
  the month with the same counted listens as the wall's.
- **The period covers part of the month, or none of it, or holds no listening
  at all:** the period becomes All history (the picker shows it), then the
  month goes on the deck. Opening it in place would show a slice with another
  share, perhaps another leader.
- In every case the deck's heading comes into view and takes focus, since the
  wall is far below the deck. After a switch the deck needs no wait: its
  answer is the wall's.

Keyboard: the wall is one tab stop. It rests on the month on the deck, or on
the latest month with listening. Left and Right move through the months with
listening in time order, across years; Home and End go to the first and the
last. None of them chooses.

### Kit

Two additions, so no part is copied into Home:

- **`Sleeve`** learns one more place for its record: standing above the case
  by a share from 0 to 1. In that position the case keeps the sleeve's full
  width (no room is held beside it), the room above is the caller's to
  reserve, and the record does not turn. `in`, `peek` and `out` are unchanged.
- **`Vinyl`** learns an optional pressing colour. Without it, a record is
  drawn exactly as today.

Both appear in the kit gallery. Sleeves on the wall take no part in Home's
moment or its Replay: they never flip in.

### Motion

- Nothing moves on arrival.
- Hover and keyboard focus lift the sleeve by 4px over `--motion-quick`.
- No loops. Reduced motion (the system's or the app's) removes the lift's
  transition.

### Narrow screens

Container widths, from the fixed set:

- **Under 800px:** the year and its sentence sit on one line above the row.
- **Under 640px:** each year is two rows of six, January to June and July to
  December. A band that crosses June is drawn in both rows, with the name in
  each. Nothing scrolls sideways at 360px.

### Long archives

The wall opens on the latest six years. With more, a button under them reads
"Show all 14 years" and opens the rest in place. With six or fewer there is no
button.

### Loading and speed

- The wall's code is its own chunk, kept out of Home's first chunk and fetched
  once Home has its answer, as the week favorite's is. Its request, when it
  needs one, waits until the wall nears the screen, as the week favorite's
  does.
- `Sleeve` travels with the wall's chunk. `Vinyl` is already in Home's first
  chunk (the summary's records use it), so its pressing colour is added
  there; that, and mounting the wall, are the only growth allowed in the
  first chunk.
- Its arrival moves nothing above it.
- Pictures load lazily into boxes of fixed size.
- While its answer loads it shows the shared loading state; on failure, the
  shared error state with a retry, and the rest of Home keeps working.
- With no listening at all, Home's empty state stands and the wall is not
  drawn.

### Reading it aloud

- The section is a region named by its heading. Each year is named by its
  year.
- A month's label is the full sentence the old tile had (`tileLabel`): month
  and year, leader, share, and "partial month" or "few listens" when they
  apply, then its life chapter when one covers it.
- Colour is never the only signal: the record's colour repeats the leader
  named in the label, the lane is named in the key, and the states have their
  outlines and words.

### Copy

- Heading: "Every month since 2023".
- Under it: "The artist who led each month. The record stands out of its
  sleeve by their share of that month's listens, so a taller record is a
  bigger lead. This wall always shows your whole history."
- Key: "Dashed: partial month", "Faded: few listens, shares can swing",
  "Hatched: no listening recorded".

## Reference

`reference/record-wall.html` opens in a browser on its own. `?theme=light` and
`?period=all|6m|2025` open it in those states.

- **Binding:** the composition, the proportions, the hierarchy, how the record
  stands and what its height means, the states and the phone layout.
- **Not binding:** its artist names and pictures (invented stand-ins), its
  copied token values, its markup and its script. The app's tokens, `Frame`
  and the kit parts win wherever they differ.

## Acceptance criteria

1. Home shows the wall below the month or summary detail and above the life
   chapters. The deck, the waveform and the details look and behave as before.
2. With All history, the wall lists every month from the first counted listen
   to the last, one row per year, newest first, and makes no request of its
   own.
3. Picking Last 28 days, a year or custom dates changes the deck but not one
   tile, share or year sentence on the wall. The months inside the period are
   shaded and the key names the period. No rebuild shows: the wall makes at
   most one request for its all-history answer however often the period
   changes, years opened with the button stay open, and the page does not
   jump.
4. Changing content or minimum length changes the wall together with the deck.
5. A record stands above its sleeve by its leader's share of the record's
   height, within a pixel: 0.5 shows half, and two months with the same share
   stand at the same height in every year.
6. Every record on the wall is in its artist's `identityColor`, in both
   themes; a `Vinyl` given no pressing colour renders as it did before.
7. Partial, few-listens, no-listening and unknown-leader months each show
   their state as described, and the key explains the first three.
8. Choosing a month the period covers whole puts it on the deck. Choosing one
   it covers in part or not at all sets the period to All history (the dates
   in the picker are kept) and then puts it on the deck, with the leader and
   share the tile showed and without a loading state. Both bring the deck's
   heading into view and focus it.
9. With a period that holds no listening, the wall is still drawn under
   "No listening in this selection.", and choosing a month works as in 8.
10. The wall is one tab stop; the arrow keys, Home and End move focus without
    choosing; Enter and Space choose.
11. At 360px wide nothing scrolls sideways and no text is under 13px; each
    year is two rows of six.
12. With more than six years, only the latest six show until the button is
    used; with six or fewer there is no button.
13. The wall's code and `Sleeve` are not in Home's first chunk, and a
    `vite build` size check shows that chunk's scripts and styles together no
    more than 1 kB gzipped larger than before.
14. Nothing on the wall animates on arrival, under Home's moment or under its
    Replay; reduced motion removes the hover lift's transition.
15. The style contract test passes: tokens only, the fixed breakpoints, the
    cascade layers.
16. Existing tests pass and the new behaviour has tests; UI tests drive
    interactions with user-event. `bun run test`, `bun run lint` and
    `bun run build` pass.
17. Checked in the running app in both themes at 1280px and 375px, beside the
    other Home sections, with screenshots sent to the owner.

## Left to the builder

- Names of components, props, classes and files, and where the run and year
  helpers live (`monthReigns` already finds runs for the waveform).
- How `App` tells Home to open a month after switching the period, and how
  what must survive that switch is kept (the wall's answer, its opened years
  and the month waiting to open), since Home's view is keyed on its query.
- Exact spacing and sizes within the reference's proportions, and the loading
  state's shape.
- How much room is held before the wall's answer arrives.
- Test organization, and whether README's description of Home needs a line.

## Spec refinement

declined (2026-11-24: offered a roast, the owner chose "Approve, plan it")
