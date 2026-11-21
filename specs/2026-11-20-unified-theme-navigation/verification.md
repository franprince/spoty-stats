# Verification

Results are added here task by task. Nothing in this file touches the owner's
archive: every check runs on an invented one.

## Tools

Four standalone Python scripts in `tests/visual/`. They are verification
tools, not ingestion, and are not part of `bun run test`.

| Script            | Purpose                                                                                                        | Needs                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `make_fixture.py` | Writes a deterministic Spotify extended-history export: 12,943 invented listens, seeded, 2022-11 to 2026-11    | Python 3 standard library                  |
| `capture.py`      | Drives a headless Chromium over the DevTools protocol and saves one full-page PNG per view, theme and width    | The `websockets` package, a local Chromium |
| `compare.py`      | Counts the pixels that differ between two capture folders and writes before, after and difference side by side | The Pillow package                         |
| `measure_css.py`  | Counts stylesheets, lines, tokens, scale values, breakpoints, colour literals, `html` bumps and `!important`   | Python 3 standard library                  |

How to run a comparison:

```bash
python3 tests/visual/make_fixture.py /tmp/music-stats-fixture
```

```bash
DB_PATH=/tmp/music-stats-scratch/listening.db bun src/server/index.ts --import /tmp/music-stats-fixture
```

```bash
bunx vite build
```

```bash
DB_PATH=/tmp/music-stats-scratch/listening.db PORT=3105 HOST=127.0.0.1 bun src/server/index.ts
```

```bash
python3 tests/visual/capture.py http://127.0.0.1:3105 temp_data/theme-shots/after
```

```bash
python3 tests/visual/compare.py temp_data/theme-shots/before temp_data/theme-shots/after --sheets temp_data/theme-shots/sheets
```

"Before" is the same sequence run in a throwaway worktree of `ad70c80` on
another port. `temp_data/` is git-ignored.

`capture.py` also takes `--signin-url` (a server started with `APP_PASSWORD`,
for the sign-in page) and `--empty-url` (a server on an empty database, for
the first-run screen). One run saves 168 pictures: the 21 views plus the
dialog, the open filters, an empty selection, a loading state, an error
state, sign-in and first run, in two themes at three widths.

## Baseline (`ad70c80`, 2026-11-20)

See the table in [spec.md](spec.md#baseline). Method:

- `measure_css.py` over `git ls-files 'src/**/*.css'`.
- Built sizes from `bunx vite build`.
- The live site links `index-CP4-dafS.css` and `index-DQGI-jVQ.js`, the same
  hashes as the local build of `ad70c80`.
- Per-view measurements were read from computed styles in a browser on the
  local build, at 1440px dark for all 21 views, then at 820, 360 and 320px,
  and in the light theme at 360, 820 and 1440px.

Cascade behaviour checked in real builds of this repository:

- A lazy stylesheet wrapped in `@layer sections { … }` keeps its layer in the
  built chunk.
- With `import './styles/layers.css'` as the first import of `main.tsx`, the
  built startup stylesheet begins with the order statement (byte 0). Placed
  at the top of `index.css` instead, it lands after the CSS that `App`
  imports, which is too late.

## Task 0: tools and the "before" set (2026-11-21)

- The "before" build is `ad70c80`, kept as a copy of its `dist` and served
  from its own ports.
- **Repeatable.** Two captures of that build, one after the other: 168
  identical, 0 different, of 168. So a difference in a later comparison is a
  real change.
- Two pages load a panel only when it scrolls into view (Home's weeks, the
  Stories timeline). `capture.py` walks each page until nothing is loading,
  so a full-page picture never catches them half loaded.

## Task 1: one cascade order (2026-11-21)

Every stylesheet under `src/` is wrapped in `@layer legacy`, and
`src/styles/layers.css` is the first import of `src/main.tsx`.

- **Same rules.** For each of the 50 stylesheets, the new text minus the
  wrapper equals the text at `ad70c80` once whitespace is removed. Only the
  wrapper and Prettier's indentation changed.
- **Same pixels.** `capture.py` against the `ad70c80` build and against this
  build, then `compare.py`: 168 identical, 0 different, of 168 (21 views and
  7 states, two themes, three widths).
- **Order statement first.** The built startup stylesheet begins
  `@layer tokens,base,legacy,primitives,kit,shell,sections;`.
- **Tests.** Three tests read stylesheets by column position and one fed them
  to jsdom, which does not apply rules inside a layer; all four were adjusted.
  The contract test now checks the order statement and that every stylesheet
  keeps its rules in one named layer (it fails on a stray rule).
- `bun run test` (387 server, 830 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.
- Not checked: the order of injected styles in the Vite dev server.

## Task 2: one token source (2026-11-21)

Every custom property that was set on the root (in `index.css`,
`poster-ui.css` and `motion/motion.css`) now lives in
`src/styles/tokens.css`, in the `tokens` layer, with the new scales beside
them.

- Moved as they were: 68 light, 40 dark, 13 shape, 12 dark identity and hue,
  10 stage and 6 motion definitions. `--section-ink` had no use and is gone.
  The eight dark identity colours were defined twice; they are defined once.
- New and not used yet: `--line-strong`, the type, spacing, radius, shadow
  and control-height scales, and `--motion-slow`.
- The `--poster-radius-*` names are now aliases of `--radius-*`.
- **Same pixels:** 168 identical, 0 different, of 168.
- The contract test checks that the token source holds only custom
  properties, defines each once per theme, and that no other stylesheet sets
  one on the root (it fails on a stray one).
- `bun run test` (387 server, 833 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 3: the shared primitives (2026-11-21)

`src/components/ui/` holds twelve primitives (kicker, page heading, tabs,
panel, card, button, field, chip, table, state, metric, dialog), one
stylesheet each in the `primitives` layer, loaded up front through
`src/components/ui/styles.ts`.

- **Gallery.** `?kit=gallery` (development only) shows each one after the kit
  parts. Looked at in both themes at 1200px: page heading, tab rows with two
  and with eight tabs (the last one current, scrolled into view, left edge
  faded), panels, buttons, fields, chips, a table, the empty and notice
  states, metrics and the dialog.
- Read from the page in the light theme: button and field borders are
  `--line-strong` (`#868284`), 40px tall; chips 36px; tabs 44px.
- **Dev order.** In the Vite dev server the first injected styles are
  `layers.css`, `tokens.css`, then the primitives.
- **The app is unchanged:** 168 identical, 0 different, of 168. No page uses
  a primitive yet.
- **The scale gate** is in `tests/ui/style-contract.test.ts` and covers the
  eleven primitive stylesheets. Fed deliberate violations, it reported an
  off-scale padding, radius, font size and gap, a literal duration, an `html`
  prefix and a 640px breakpoint.
- `tests/ui/ui-primitives.test.tsx`: 15 tests, driven with user-event.
- `bun run test` (387 server, 871 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.
- The startup stylesheet is 67.1 kB (13.6 kB gzip) at this point: the
  primitives and scales are in, and nothing has been deleted yet. The budget
  of 55.51 kB applies at the end.
- `base.css` is not created yet. Element defaults stay in the `legacy` layer
  until task 13 moves them, so nothing changes under unmigrated pages.

## Task 4: shell and navigation (2026-11-21)

The app bar, the destinations, the section tabs, the page heading, the
Period control and its panel, the theme switch, the coverage banner, the
footer and the shared loading, empty and error states now sit on the tokens
and the primitives. `shell.css` and `filters/filters.css` are in the `shell`
layer; `query-feedback.css` is in `primitives`.

Approved decisions now in:

- **D1.** The h1 names the section; the eyebrow names the destination. Home
  keeps its screen-reader-only "Home".
- **D2.** Explore lists Compare eras first. `defaultSection.explore` is still
  `compare`, pinned by a new test in `tests/ui/navigation.test.ts`.
- **D3.** On a 360px screen the current tab is in view with the left edge
  faded on Explore · Stories, Your data · Coverage calendar and
  Favorites · Podcasts & audiobooks. At audit time all three sat off screen.
- **D9.** Buttons and fields take `--line-strong`, including the ones still
  styled by the legacy rules, so the border changed everywhere at once.

What else changed on screen, for the owner to accept or send back:

| Change                                                                                      | Why                                              |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Period chips read "All history", "Last 12 months" (were capitalised by a style rule)        | The same words are sentence case everywhere else |
| The current destination is weight 800 (was 700)                                             | The weight scale is 400, 600 and 800             |
| The theme switch is 44px tall on sign-in too (was 36px there); its knob is 12px (was 10px)  | One switch, one size                             |
| Page gutters are 24px below 1376px wide (were 28px); destination padding is 12px (was 14px) | Spacing scale                                    |
| The empty-selection title is 30px (was 32px)                                                | Type scale                                       |
| The loading skeleton has no outline and the panel's 22px corners (were 16px)                | It stands where a panel will                     |
| A failed request shows as the shared error notice (10px corners, no outline)                | One error look                                   |
| The Period button and the "More filters" button are outline pills at 44px and 36px          | The shared button                                |

Checks:

- **Sizes.** Every picture differs from "before", as the heading is on every
  page. Page heights moved by a few pixels to about 50px. The larger moves:
  at 820px the wider content lets the weekly flap board fit one line (113px
  shorter); at 360px the long titles "Podcasts & audiobooks" and
  "Connections & artwork" take two lines (about 30px taller).
- **A regression caught and fixed.** Import grew by 117px in the first
  capture: the export controls still use the `.filters` class whose legacy
  rules had been deleted. They are restored until Your data is migrated.
- **320px.** `capture.py` now reports any page wider than its window. One
  pass at 320px over all 28 states: none.
- **The gate** covers `shell.css`, `filters.css` and `query-feedback.css`,
  and gained two rules for the layers that sit above the primitives and the
  kit: no bare control (`.page button`) styled from outside, and no bare
  `span` or `div` reached by descent. A local variable may no longer hold a
  literal length. Fed violations, it reported all three.
- `bun run test` (387 server, 875 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.
- From here on, each task is compared with the previous task's capture, so
  the destinations it does not touch must show zero difference.

## Task 5: sign-in (2026-11-21)

`src/sign-in.css` (shell layer) styles the sign-in card and the two screens
shown before the archive opens. The page uses the kicker, field, input,
button and notice primitives. Its legacy rules are gone, and `.login` and
`.period-panel` left the override sheet's selector lists.

- **Compared with task 4:** 162 identical, 6 different, of 168. The six are
  the sign-in pictures.
- **A task 4 slip, fixed here.** In the task 4 commit the theme switch on
  sign-in sat beside the brand mark instead of top right: the new shell rule
  for the switch outranked the legacy rule that placed it. Every picture
  changed in task 4, so it went unseen. Task 5 places it again.
- **Listed exceptions (3):** the title's `clamp(34px, 6vw, 58px)` (a display
  size, P7), and the card's `10vh` and `6vh` top margin, which follows the
  window's height.
- **Noise.** Three phone pictures differed from task 4 by ten pixels of one
  level each, in the faded edge of the scrolled tab row. `compare.py` gained
  `--tolerance`; comparisons from here on use 2 levels of 255.
- `bun run test` (387 server, 877 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 6: Home (2026-11-21)

Home's four stylesheets (`home.css`, `deck.css`, `frame.css`,
`home-names.css`) are in the `sections` layer and pass the gate.

- **The layer move alone changed nothing:** with the sheets moved and no
  value touched, Home's six pictures were identical.
- **Then the scale.** 104 values moved to tokens. Ties go up (10px to 12px,
  14px to 16px, 22px to 24px; 15px text to 16px, 17px to 18px), so Home is
  about 2% taller: 3344 to 3417px at 1440, 5750 to 5891px at 360. The deck,
  the wave, the queue and the records keep their composition.
- **Breakpoints.** The deck's two viewport queries (860 and 600px) are
  container queries on the page itself (800 and 640px), which trip at almost
  the same window widths.
- **By hand:** the queue card's button has its own class
  (`home-card-open`); the two colour literals in `frame.css` use the new
  mixing tokens `--mix-dark` and `--mix-light`.
- **Listed exceptions (6):** the deck's display sizes (the artist's name, the
  share figure, the clock figures and the section headline), kept as they are
  under D5 until P7 is settled.
- **Gate change.** A transition must use a motion token. An animation's
  timing is choreography and may stay literal: snapping the deck's 420ms drop
  or its bloom delay would change approved motion.
- **Compared with task 5:** 162 identical, 6 different, of 168. The six are
  Home.
- `bun run test` (387 server, 881 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 7: Moments (2026-11-21)

Moments' four stylesheets (`moments.css`, `milestone-widgets.css`,
`time-machine.css`, `unlock.css`) are in the `sections` layer and pass the
gate.

- **The layer move showed a masked value.** With the sheets moved and nothing
  else changed, the three tape-deck keys on On this day turned from pills
  into keys: the page's own rule gives them the 10px control radius, and the
  override sheet's pill rule had been beating it. The page's radius is
  removed, so the keys stay the pills that production shows. Coverage and
  Import draw the same keys as keys, so the three decks differ; see P10 in
  the spec.
- **Then the scale.** 139 values moved to tokens. Both sections are about 2%
  taller (Milestones 2827 to 2883px at 1440).
- **By hand:** the day stepper and the year scrubber have their own classes;
  the panel's failure message is the shared error notice and button; three
  dead rules are gone; the nine `html`-prefixed rules for the fold button
  lost the prefix.
- **Breakpoints.** 720 and 640px moved to 750px, 520px to 480px. The 370px
  rule for very narrow milestone rows is a container query at 360px on the
  page, so it now applies to windows up to 392px wide (was 370px).
- **Listed exceptions (5):** the widget and goal figures, the calendar day
  and On this day's panel title (display sizes, P7).
- **Compared with task 6:** 156 identical, 12 different, of 168. The twelve
  are the two Moments sections.
- `bun run test` (387 server, 885 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 8: Favorites (2026-11-21)

Favorites' stylesheets are in the `sections` layer and pass the gate:
`favorites.css`, `metadata-rankings.css`, `spoken.css`, the page chrome of
`on-repeat.css` and `weekly-favorites.css`, and two new sheets,
`favorites/rankings.css` and `favorites/soundtrack.css`, that hold the 58
rules the three legacy sheets kept for Favorites' own classes.

- **The layer move showed three masked values.** On repeat's palette select
  and save buttons and the weekly card's save button carried a 10px radius
  that the pill rule had been beating. Removed, so they stay pills. After
  that the move changed no pixel in the four sections.
- **Then the scale.** 246 values moved to tokens. Sections are 1 to 4%
  taller (Podcasts 3054 to 3172px at 1440).
- **The cards keep their look.** Rules for the shareable cards' frames
  (`repeat-card`, `repeat-trio`, `weekly-poster`, `month-card`) are left as
  they are and are outside the scale check, as the spec's scope asks.
- **Selectors.** 28 rules that styled a bare control by descent
  (`.spoken-pager button`) are direct-child chains (`.spoken-pager > button`).
  The gate now accepts a bare control as a direct child of the sheet's own
  class, and refuses it by descent. The rewrite changed no pixel, apart from
  a 3-level tint where a shadow's colour became a token.
- **Breakpoints.** Eleven viewport queries moved to the fixed set: 1100 and
  900px to 1000px; 760, 720 and 680px to 750px; 560, 500, 420 and 380px to
  480px. No picture at 360, 820 or 1440px changes because of them; widths in
  between do.
- **Listed exceptions (11):** the countdown's names and ranks, the weekly
  board, and three section headlines (display sizes, P7).
- **Compared with task 7:** 128 identical, 40 different, of 168: the four
  Favorites sections, the dialog and the filters pictures taken on Top lists,
  and Home, which shows the weekly cards from the same stylesheet (3 to 10px
  taller).
- `bun run test` (387 server, 894 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 9: Explore (2026-11-21)

Explore's eleven stylesheets are in the `sections` layer and pass the gate:
`explore.css`, `compare.css`, `context.css`, `crate.css`, `discography.css`,
`habits.css`, `sessions.css`, `listening-stories.css`, `favorites-stage.css`,
`patterns.css` and a new `insights/insights.css`. The 124 rules the three
legacy sheets kept for Explore's own classes moved into them and were folded
into the rules they overrode. Rules for 35 classes that no component uses are
gone from the legacy sheets, and 39 dead selectors from Explore's own.

- **A new check: computed styles.** A pixel comparison says that something
  moved. `styles_diff.py` (a working helper, not committed) opens a view on
  the previous commit's build and on the candidate, and lists every element
  whose computed style changed, property by property. It was run on all
  eight tools at 1440, 820 and 360px in both themes, with every disclosure
  open, and on the chapter form and the two other Listening context views.
- **The layer move showed twelve masked values.** Each was a value of the
  page's own that the override sheet had been beating. They are removed, so
  production's look stays:
  round artwork on leader cards, the artist strip, the journey portrait and
  a chapter's artists (production: the 10px artwork corner); 4, 8 and 20px
  corners on the heatmap cells, "Find cover" and the Stories selects
  (production: pills); the leader cards' colour stripe (P12); a 1.35 line
  height on pattern headings; a 16px gap on the journey scrubber; a 16px
  corner on the race stage on phones. After that the move changed no
  computed style, apart from the colour of four zero-width borders.
- **Habits figure tiles keep an accident (P11).** The first tile of a row has
  no top line and the other three do. That is what production draws; it is
  now written down in the page's sheet instead of falling out of two sheets.
- **Then the scale.** About 650 values moved to tokens; 341 of 390 groups of
  changes are 2px or less. Pages are 0.4 to 2.4% taller (Listening context
  1779 to 1821px at 1440).
- **Outside D5's 1 to 2px, named here:** figure values in Habits lists and
  the shared-days lift go from 27 to 30px (27 sits exactly between two
  steps; ties go up). Gaps of 28px go to 32px and one of 36px to 40px.
- **Panel headings have a named size.** `--fs-panel` is
  `clamp(--fs-h2, 2.3vw, --fs-title)`: 24px up to about 1040px wide, then
  growing to 30px. Production's rule was `clamp(24px, 2.3vw, 32px)`, so the
  four Explore headings and the Habits figures that used it are 2px smaller
  on wide windows only (32 to 30px at 1440). The `ui-title` primitive uses
  the same token, so the empty-selection heading is 24px at 820px again, as
  in production (Task 4 had made it 30px there).
- **Selectors.** 81 rules that styled a bare control, `span` or `div` by
  descent are direct-child chains. The 18 `html` prefixes are gone.
- **Breakpoints.** 19 viewport queries moved to the fixed set: 1200px to
  1280px; 1100, 980, 900 and 860px to 1000px; 800, 760, 640 and 600px to
  750px; 540, 520, 500 and 370px to 480px. No picture at 360, 820 or 1440px
  changes because of them. Read at 390, 560, 700, 900 and 1100px: only 700px
  differs, where the narrow layout now applies (a chapter's plays column
  hides, the journey hero stacks, the compare thread drops its picture).
- **Listed exceptions (31):** 25 display sizes (P7): the tool headlines,
  readouts and stage figures, and the chapter sleeve's three type sizes,
  which follow the sleeve's width. 6 transitions of the Stories stages
  (the race, the month ranking, the cover scene, the share bars), whose
  timing goes with their playback.
- **Reduced motion in Stories.** The blanket `.motion-off *` rule with
  `!important` is an explicit list of the stages' own moving parts. Checked
  with only the in-app choice on (system setting off): no animation differs,
  loading state included; buttons inside Stories keep their 160ms colour
  fade, which the blanket rule used to remove. With the system setting on,
  everything stops as before. With all motion allowed, every animation name
  matches the previous build in five tools.
- **Two entrance animations stayed reachable.** The shared panel classes sit
  in `explore-scaffold.css`, which every page loads; the keyframes they use
  moved there with them. A new contract test refuses an animation that is
  defined only in a sheet that may not have loaded.
- **A Task 4 slip, fixed.** The placeholder that holds the coverage banner's
  place above Explore while the report loads had lost its spacing to the
  feedback primitives. The rule is back, in `query-feedback.css`, with the
  banner's measured heights (48, 72 and 91px). With requests held, Explore's
  content starts where it does once loaded at 1440, 820, 750, 480, 360 and
  320px, 1px off at 600px, and 19px off between about 481 and 560px, where
  the banner's text wraps before the placeholder's height changes.
- **320px.** All eight tools were captured at 320px: no page is wider than
  its window.
- **Compared with task 8:** 106 identical, 62 different, of 168: the eight
  Explore tools, the loading and error pictures (taken on Habits), and the
  empty-selection picture at 820px (the heading size above).
- `bun run test` (387 server, 908 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Tasks 10 and 11: Your data and the details dialog (2026-11-21)

One commit for both. The catalogue controls (track grouping, edition and
artist choices) are drawn in Library and in the dialog, and the dialog's own
sheet restyles them as tiles. That restyling only wins while both sheets are
in the same layer, so moving one without the other left the dialog's tiles
with the wrong frame. A first try with Your data alone showed it; the two now
move together.

Sheets now in the `sections` layer and through the gate: a new
`archive/archive.css` and `catalog-controls.css` (the 88 rules the legacy
sheets kept for these classes, rewritten on tokens), `import-summary.css`,
`import-tape.css`, `coverage-tape.css` and `details/details.css`.

- **The layer move showed four masked values**, all removed so production's
  look stays: on the Import panel a 36px field height (production: 40px), a
  26px heading and 34px padding (production: the panel's own); and the round
  corner on the dialog's close button (production: the pill rule, the same
  circle). The green top rule of the Connections panel was dead and is gone.
- **The dialog takes its frame from the `ui-dialog` primitive.** The
  primitive is matched to production first: 90dvh tall, no shadow, the
  backdrop's exact colour as a new token (`--scrim`), and the narrow frame
  under 750px. The page sheet keeps only the dialog's container. Measured at
  eight widths from 1440 to 320px: same width, padding, corners and backdrop
  as before, and never wider than the window.
- **Two changes of the dialog to know about.** The narrow frame (8px padding,
  up to the window's height less 16px) now starts at 750px instead of 600px.
  And the dialog and its backdrop carry `overscroll-behavior: contain`, as
  the approved plan lists: where a browser supports it, the page behind no
  longer scrolls when the dialog reaches its end.
- **Then the scale.** Changes are 2px or less, except three ties that go up:
  the coverage machine's and the dialog deck's 28px to 32px and 36px to 40px.
  Section headings under "Your data" go from 28 to 30px. Figure tiles'
  counts are 30px on windows wider than 1280px (were 28px at 1440) and 20px
  below, where production's fluid size went from 20 to 25px.
- **Selectors.** The coverage tape and the dialog drop 125 `html`-prefixed
  declarations; 24 bare-control rules are direct-child chains; the import
  job's retry button has a class (`import-retry`) and the export filter row
  is `export-filters`.
- **Breakpoints.** 900px to 1001px (the import deck sits beside its words
  from there), 600 and 599px to 750 and 640px, 559px to 640px, 500px to
  480px. Six fit thresholds are listed exceptions (P8): the four widths at
  which the coverage tape gains day columns, and the dialog deck's 720 and
  520px. Moving the deck's 720px either way would change a common tablet
  width (two columns get tight at 768px, or the 820px picture stacks).
- **Listed exceptions:** the dialog's four display sizes (P7).
- **Motion.** With all motion allowed, and with only the in-app choice on,
  every animation and transition in the six sections and the dialog matches
  the previous commit.
- **Hidden states read too:** Library with track grouping open, and the
  dialog for an artist, a song and an album with every disclosure open.
- **320px.** The six sections were captured at 320px: no page is wider than
  its window.
- **Compared with task 9:** 134 identical, 34 different, of 168: five of
  Your data's sections (Activity does not change) and the dialog picture.
  Pages are at most 0.5% taller.
- `bun run test` (387 server, 916 UI, 10 script tests) and `bun run lint`
  pass on this commit; `bun run build` passed on the next one (task 12).

## Task 12: The kit's layer (2026-11-21)

The fifteen kit sheets are in the `kit` layer, above the primitives and below
the shell and the pages. The month card and the dev gallery's sheet are in
`sections`.

- **No look change.** Computed styles were compared on 21 views at 1440, 820
  and 360px in both themes, and on the dialog: no property differs. Then the
  pictures: **168 identical, 0 different, of 168** against tasks 10 and 11.
- **What moved inside the kit.** The 68 `html`-prefixed declarations of the
  shelf and the waveform lost the prefix. 43 measures that already sat on the
  scale became tokens, only where the whole declaration is on it: a
  half-converted shorthand reads worse than the literal, and three kit tests
  pin a part's geometry. A journey's small chart moved to Explore's sheet;
  one unused rule is gone.
- **Listed exceptions (P8):** 79 kit declarations keep their own measures,
  and seven thresholds (five container widths and two window widths) at which
  a part changes its fit. They are listed part by part in the contract test.
  The labels inside the parts (13 to 28px) are among them: they are fitted to
  the objects, so they were not snapped.
- **The gate grew.** It now covers the kit, the month card and the gallery;
  it pins the list of `!important` declarations (three, all motion kill
  switches in the kit's shared sheet) so a new one fails; and it refuses an
  id used as an ancestor, the same bump as an `html` prefix.
- **The dev gallery.** Its picture frames fill their boxes again. They had
  shrunk since task 6, when Home's frame sheet moved above the gallery's own
  rule; nobody had looked. The gallery was compared between two dev servers:
  its computed styles match apart from that and the gallery page's own
  snapped values. Sizes could not be compared there, because the reference
  dev server did not load the display font.
- `bun run test` (387 server, 933 UI, 10 script tests), `bun run lint` and
  `bun run build` pass.

## Task 13: The legacy layer goes (2026-11-21)

`index.css`, `music-stats.css`, `poster-ui.css` and the Explore scaffolding
sheet are deleted. The layer order is `tokens, base, primitives, kit, shell,
sections`, and every stylesheet under `src/` is in the contract test's gate.

- **Where the rules went.** Rules for a bare element are `styles/base.css`,
  written out as what the three sheets together drew: pill buttons and
  fields, a 40px field height, display headings, the quiet monospace table
  header, the two focus rings. Rules for a shared class name that most pages
  still carry (`panel`, `section-heading`, `eyebrow`, `segmented`, `badge`,
  `artwork`, `muted`, `notice`, `empty` and the `explore-*` panel names) sit
  in the primitive's sheet for the same thing, in the `primitives` layer, on
  tokens. Classes that only Habits uses (`metric`, `week`, `chart`) moved to
  its sheets; the tier names moved to the kit. Markup did not change.
- **Checked with computed styles, not only pictures.** Against the previous
  commit: the 21 views at 1440, 820 and 360px in both themes with every
  disclosure open; the dialog for an artist, a song and an album; the open
  period panel with its extra filters; sign-in; the empty archive; the
  loading state; Library with track grouping open. Sign-in is identical. No
  group of changes is on a `ui-` element, so no older class rule took over a
  primitive.
- **Hover and focus, forced.** One control of each kind was put in `:hover`
  and then `:focus-visible` through the DevTools protocol, with transitions
  off so the end value is read, and its colours, borders, shadow, outline
  and decoration compared with the previous commit: 620 controls across the
  21 views in both themes, then the dialog for a song, an artist and an
  album, the open period panel and sign-in. The one difference is a name
  button's border colour on hover, on a border that is 0px wide. (A first
  run of this check left transitions on and so read resting values; it is
  not counted.)
- **Opening pages in a different order.** Lazy sheets stay loaded once a
  page has been opened. Four trails were walked inside the running app, by
  clicking and without a reload (Habits, Stories, Life chapters, then Top
  lists; Habits, Stories, then Import; Coverage, Podcasts, then Home; Top
  lists, Library, Milestones, then Compare eras). Each last page was
  compared with the same page opened fresh, with up to 19 stylesheets loaded
  against 5 to 10: no computed style differs. The contract test now also
  refuses a rule in a page's sheet that names no class of the page's own.
- **No token is used undefined.** Every `var(--name)` without a fallback, in
  a stylesheet or a component, resolves to a definition; this is a contract
  test now. (`--shadow-dialog` had sat undefined in the dialog primitive
  since task 3.)
- **What changed, all on purpose.** 271 of 346 groups are 2px or less: 5 to
  6px under a sub-line, 10 and 11 to 12px in cells and buttons, 14 to 16px
  beside artwork, 15 to 16px for ranks and table headers, 22 to 24px between
  panels, 25 to 24px inside them. Beyond 2px:
  - Section headings in the older panels (Top lists, Activity, Library) go
    from 27 to 30px, and from 25 to 24px under 750px. 27 sits between two
    steps.
  - A plain panel on a phone has 20px above and below and 16px at the sides.
    Production had 20px all round from 371 to 750px and 16px all round at
    370px and under, so a 360px phone gains 4px above and below and a 390px
    phone loses 4px at each side. This is the `ui-panel` primitive's step.
  - A tool's panel (Explore, Coverage, Podcasts) had fluid padding from 22
    to 38px; it is 40px above 1280px, 32px to 1000px, 24px to 750px and 20px
    below. Its headline keeps its fluid size as a named token, `--fs-tool`.
  - A name button's corner (seen only in its focus ring) is 10px, was 11px.
- **Motion.** With only the in-app choice on, every animation and transition
  matches the previous commit. With all motion allowed the only differences
  are entrance animations caught mid-play, and the reference differs from
  itself in the same way from one load to the next.
- **Keyboard.** Tab was pressed through all 21 views at 1440px and four at
  360px: every visible control is reached, and each shows an outline or a
  shadow when it is.
- **Tokens.** The three `--poster-radius-*` aliases and two unused tokens are
  gone. `--scrim`, `--fs-panel` and `--fs-tool` are new.
- **Size.** 68 stylesheets and 16,556 lines (baseline: 50 and 16,821). The
  startup stylesheet is 39.55 kB, 7.89 kB gzip (baseline 55.51 and 11.96).
  **Built CSS is not smaller:** 491,559 bytes in 39 files against 476,758 in
  36, and 135,809 against 135,414 bytes gzipped. A token's name is longer
  than the literal it replaces, and `var(--…)` appears 4,042 times in the
  built CSS against 2,003. A scan for classes no component uses found none
  left to delete. Acceptance criterion 6 asks for fewer built bytes; it is
  met for lines and for the startup sheet, and missed by 3.1% raw and 0.3%
  gzipped for the whole.
- `bun run test` (387 server, 968 UI, 10 script tests), `bun run lint` and
  `bun run build` pass. The UI count grew with the contract test: one test per
  page sheet for the rule above.

## Task 14: The whole, before and after (2026-11-21)

- **Pictures.** The final capture (168 pictures: 28 states, both themes, 360,
  820 and 1440px) against the previous step: 32 identical, 136 different.
  The last step touched nearly every page by a pixel or two (cell, button and
  paragraph spacing), so that is expected; sign-in, the open filters, the
  empty selection, On this day and Weekly favorites are identical. Against
  the site before this work (`ad70c80`) all 168 differ, as they must: the
  page heading changed everywhere (D1).
- **Before and after, side by side.** `pairs.py` (a working helper) writes
  one picture per state, theme and width with the site at `ad70c80` on the
  left and this branch on the right, and an index page. They are in
  `temp_data/theme-shots/before-after/` (not committed: 168 pictures, 48 MB).
- **Page heights, before to after.** Pages are 0 to 4.6% taller, because a
  value between two steps goes up: Home 3355 to 3420px at 1440, Top lists
  9566 to 9720px, Podcasts 3055 to 3196px (the most), Access unchanged.
- **Contrast, overflow and targets, probed on every view** (21 views, both
  themes, 1440, 820, 360 and 320px, with the audit's probe):
  - No page is wider than its window at any of the four widths.
  - Text contrast is AA everywhere the background is a flat colour, except
    three small labels in Stories on tinted tiles (3.21 and 3.55 to 1 in
    light, 4.11 to 1 in dark). The site before this work has the same three.
    They use chart identity tints, which this work leaves alone.
  - Controls under 24px are the same kinds as before: chart marks (heatmap
    cells, rhythm bars, wave bars), inline name buttons (now 22 to 23px
    high, were 21px), a tick box and summary lines.
- **Keyboard, motion, hover, focus and visit order:** see task 13. They were
  run on the final build.
- **Acceptance criteria.** Met: 1 to 5, 7 to 9, 11 to 15, and 10 except as
  listed under "Not verified". Criterion 7 rests on the visit-order walk and
  the own-class test of task 13. Criterion 6 is met for lines and the startup
  sheet and missed for built bytes (task 13). Criterion 2: six `!important`
  declarations remain of the baseline's twelve, all motion kill switches,
  pinned in the test.
- **Exceptions in the test, in total:** 54 display sizes and 2 window-height
  margins (P7 and sign-in), 6 playback-timed transitions, 79 kit
  declarations and 14 thresholds (P8: the kit's, the coverage tape's, the
  dialog deck's and the trend chart's).

## Not verified

- **The live archive with real data.** It stayed behind sign-in; only the
  sign-in page was checked on the live site, during the audit. Everything
  here was checked on an invented archive of 12,943 listens: real names,
  real artwork and longer lists may wrap or fit differently.
- **Contrast of text on pictures or gradients** (9 to 35 nodes per view).
  The probe only judges text on a flat colour.
- **States the invented archive cannot draw:** genre cards and a turning
  point's checkpoints in Stories, a journey with returns, a chapter's
  leading artists and its playing row, the dialog's edition chooser, an
  import job's retry button. Their rules were read, not rendered.
- **Hover and focus by eye.** They were compared by computed style on one
  control of each kind, not looked at control by control.
- **Browsers other than Chromium.** Every capture and probe ran in headless
  Chromium. Cascade layers and container queries are Baseline Widely
  available; the dialog's scroll containment is a progressive enhancement
  that Safari does not apply yet.
- **Widths between the captured ones**, except where a section above says a
  width was read.
- **A real device.** Touch targets, the phone tab bar and scrolling were
  checked at phone widths in a desktop browser only.
- **The dev gallery's sizes** (task 12).
