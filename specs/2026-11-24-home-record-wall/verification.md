# Verification

## Before any change

Measured on 2026-11-24 at `a198e98` (the tip of `main` this work was cut
from), before a line of source changed.

| Check | Result |
| --- | --- |
| `bun run test` | 71 UI test files, 974 tests passed; server and script tests passed |
| `bun run lint` | passed (run inside the worktree) |
| `npx tsc -b` | passed |
| `bunx vite build` | passed |

Home's first chunk, from `bunx vite build`:

| File | Raw bytes | Gzipped bytes |
| --- | --- | --- |
| `Home-*.js` (the script that contains `home-deck`) | 21,699 | 8,060 |
| `Home-*.css` (the stylesheet that holds `.home-deck`) | 14,074 | 3,340 |
| Together | 35,773 | 11,400 |

The allowance (D8) is 1,024 gzipped bytes over the two together, so the
ceiling is 12,424.

`bun run lint` fails in the repository's main checkout, because `eslint .`
there also reads the old worktrees kept under it. That is why the work runs
in `.worktrees/home-record-wall`.

## After the build

Measured on 2026-11-24 at `b40ae44`, on the invented archive from
`tests/visual/make_fixture.py` (49 months, November 2022 to November 2026;
no saved pictures, so every sleeve shows the initials frame).

| Check | Result |
| --- | --- |
| `bun run test` | 75 UI test files, 1,015 tests passed; server and script tests passed |
| `bun run lint` | passed |
| `bun run format:check` | passed |
| `bun run build` | passed |

### Sizes (D8, criterion 13)

Both builds measured with `gzip -9`, chunk by chunk.

| Chunk | Before | After | Change |
| --- | --- | --- | --- |
| `Home-*.js` | 8,045 | 8,540 | +495 |
| `Home-*.css` | 3,340 | 3,340 | 0 |
| `Frame-*.css` (shared with Home; holds the record's styles) | 901 | 965 | +64 |
| `Frame-*.js` (shared with Home; holds `Vinyl`) | 852 | 875 | +23 |
| **Home's first load, together** | | | **+582** (allowance 1,024) |
| `RecordWall-*.js` (the wall's own chunk; holds `wall-data`) | 0 | 2,746 | new |
| `RecordWall-*.css` | 0 | 1,565 | new |
| `Sleeve-*.js` and `Sleeve-*.css` (loaded with the wall) | 1,021 | 1,138 | +117 |

`home-wall-year` appears only in the two `RecordWall-*` files, so the wall is
not in Home's first chunk. Every other chunk moved by a few bytes at most.

### In the running app

Checked at 1320px by hand, and in pictures from `tests/visual/capture.py
--only home` at 360, 820 and 1440px in both themes ("No page is wider than
its window").

- Home's order is the deck and its detail, the wall, the week favorite, the
  footnote. The wall draws 49 tiles under five years and is one tab stop.
- Over All history the wall makes no request beyond the deck's.
- Last 6 months shades its seven months and names the period in the key; no
  tile, share or year sentence changes and the wall asks for nothing.
- A month the period covers in part (May 2026: 16% of 105 listens on the
  deck, 21% of 237 on the wall) and a month outside the period both switch
  to All history and open with the wall's figures at once. Focus lands on
  the deck's heading, no timeline request is made and no "Updating…" line
  shows. The picker shows All history and keeps its custom dates.
- A month the period covers whole (March 2026 under Last 12 months) opens in
  place.
- Custom dates with no listening show "No listening in this selection." with
  the wall under it, no lane and no Shaded line; choosing a month leads out.
- Arrow keys, Home and End move focus without choosing; Enter chooses.
- Under Replay nothing inside the wall animates.
- At 360px each year is two rows of six and nothing scrolls sideways.

### Not seen, and why

- **Portraits on the sleeves.** The invented archive has no saved pictures.
  The frame is the app's own `Frame`, as on the deck.
- **Picture flashes when the period changes.** Home's view is re-created on a
  period change and the wall with it; without pictures a flash cannot show.
  Worth a look on the real archive.
- **"Show all N years".** The invented archive has five years; the button is
  covered by tests only.

### Differences from the reference

- The record's grooves are 2px and 4px and its label is half the record,
  as the kit's are; the reference drew them finer and the label smaller.
- On phones a year whose first six months are missing (2022 here) still
  holds an empty first row.

Screenshots of the wall in both themes and at phone width went to the owner
on 2026-11-24.

## After the whole-branch review

The review (2026-11-24) found no critical issue and three important ones;
one fix wave followed (`2517452`, `e594aa3`, `6bdcf15`).

| Check at `6bdcf15` | Result |
| --- | --- |
| `bun run test` | 75 UI test files, 1,019 tests passed; server and script tests passed |
| "not wrapped in act" lines in the UI run | 8 (10 before this work, 14 before the fix wave) |
| `bun run lint`, `bun run format:check`, `bun run build` | passed |
| Home's first load (`Home-*` and `Frame-*`, scripts and styles, `gzip -9`) | +561 bytes over the baseline (allowance 1,024) |
| `home-wall-year` | only in the two `RecordWall-*` files |

What the review asked to be seen, and what was seen:

- **A newly picked, uncached period** (Last 28 days after a fresh load): while
  it loads, Home's loading state is exactly the window's height (841px of
  841px), and the wall, still holding its 49 tiles, sits below the fold
  (top at 1,257px). When the answer lands the wall shades the period's two
  months. The wall asked for nothing.
- **Pictures on the sleeves.** A scratch proxy gave every leading artist an
  invented 320px picture. The look is as designed. On a picker change and on
  the wall's own switch all 49 pictures are re-created, every one is complete
  when inserted and on each of the next six frames, and `decode()` resolves
  within 12 ms on the wall's switch (56 ms on a picker change, when the wall
  is off screen). No flash is expected; larger pictures on a slow device are
  the remaining risk.
- **The freshness stamp** is gone; with the app's freshness model installed,
  a switch still opens the deck at once with no request and no "Updating…"
  line (`tests/ui/home-wall.test.tsx`).
- **The arrow keys' hint** and the group's name are present in the running
  app.

Still not seen in a browser: focus after "Show all N years" (the invented
archive has five years; covered by a test).
