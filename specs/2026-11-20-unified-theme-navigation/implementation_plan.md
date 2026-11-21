# Unified theme and navigation: implementation plan

**Goal:** Give Music Stats one token source, one explicit cascade order and a
set of shared primitives, then move every destination onto them, one per
commit, deleting the overrides each move makes redundant.

**Spec:** [spec.md](spec.md). Read it first. Its style contract, its approved
decisions (D1 to D6, D9) and its pending items (P1 to P9) bind this plan. A
pending item is not built until the owner answers it.

**Branch:** `feat/unified-theme-navigation`, cut from `origin/main` at
`ad70c80`, in `.worktrees/unified-theme`.

**Tech stack:** React 19, Vite 7 (CSS target `baseline-widely-available`, so
nesting is lowered at build time), plain CSS, Vitest and Testing Library with
user-event, Bun server.

## Architecture

### Why one transitional layer

MDN: "Styles that are not defined in a layer always override styles declared
in named and anonymous layers." So unmigrated sheets cannot stay unlayered:
they would bury every primitive. And today's cascade is decided by
specificity, with source order as the tie-break, across all 46 sheets at once.
Splitting them into several layers in one step would flip winners.

So the first step wraps **every existing rule in one layer, `legacy`**. Inside
a single layer the cascade works exactly as it does unlayered: specificity,
then order. Nothing else is unlayered, so nothing can change. That step must
show a zero-pixel difference.

Order during the migration:

```css
@layer tokens, base, legacy, primitives, kit, shell, sections;
```

- `tokens` and `base` sit under `legacy`: legacy rules still win everywhere
  they apply, so unmigrated pages keep their look.
- `primitives`, `kit`, `shell` and `sections` sit above `legacy`: a migrated
  page wins over every legacy rule, whatever its specificity.
- A rule moves up exactly once: from `legacy` to its final layer, in the
  commit that migrates its page.

### What moving a sheet does

Moving a sheet from `legacy` to `sections` makes it beat `poster-ui.css`
regardless of specificity. Three consequences, each handled in the same
commit as the move:

1. **Stale values resurface.** Where `poster-ui.css` was masking a section's
   own older value (for example a 16px panel radius), the section's value now
   wins. Delete it, or replace it with the token.
2. **`html` prefixes are dropped only as a rule changes layer.** Dropping one
   inside `legacy` would change specificity and flip winners.
3. **The section no longer needs the legacy global rules.** Delete each rule
   of `poster-ui.css`, `index.css` and `music-stats.css` that no unmigrated
   region still matches.

The kit sheets stay in `legacy` until every page that places a kit part has
moved (task 12). Page rules place kit parts, and they must keep winning over
the kit's own rules by specificity until then.

### Arrival order

Inside `sections`, two lazy sheets still arrive in visit order. The contract
test therefore requires each lazy sheet to style only its own class prefix
(spec, cascade rule 2). Shared look moves to the up-front layers.

`SectionTabs.tsx` imports `explore.css` today, so that sheet ships with every
destination that has tabs. The tab rules already live in `shell.css`. The
import moves to `Explore.tsx` once Favorites and Your data no longer use the
`explore-*` classes (tasks 8 to 10).

## Global constraints

- No behaviour change in server, analytics or data. No dependency added.
  Plain CSS.
- Keep every URL, the legacy `?tab=` aliases, Back and Forward, the
  `spotystats-theme` key and the pre-render theme script in `index.html`.
- Keep the lazy-loading boundaries. The startup stylesheet stays at or under
  55.51 kB (11.96 kB gzip).
- Out-of-scope outputs keep their look: `on-repeat.css`,
  `weekly-favorites.css`, `home/month-card.css`, `moments/plaque-card.ts`,
  `src/video/`. Their sheets are wrapped in `legacy` like the rest, and move
  to `sections` in the task of the page that hosts them, with no declaration
  changed inside the card rules.
- No `html`-prefixed selector and no new `!important` in any moved rule.
- UI tests drive interactions with `@testing-library/user-event`.
- A smaller headline, a removed animation or a muted colour needs the owner's
  sign-off. List it; do not ship it.
- Run Prettier on the files a commit touches. `bun run test`, `bun run lint`
  and `bun run build` pass at every commit.
- Commit messages use the repository's conventional style
  (`refactor(ui): …`, `feat(nav): …`, `test(visual): …`, `docs(specs): …`).
  No push, pull request, merge or deploy without the owner's word.

## File structure

Create:

- `src/styles/layers.css`: the layer order statement, nothing else.
- `src/styles/tokens.css`: every token, light and dark, in `@layer tokens`.
- `src/styles/base.css`: element defaults, fonts and the focus ring, in
  `@layer base`. Created in task 13, when the legacy element rules move.
- `src/components/ui/`: one `.tsx` and one `.css` per primitive (`PageHeading`,
  `Tabs`, `Panel` with `Card`, `Button`, `Field`, `Chip`, `Table`, `State`,
  `Dialog`, `Kicker`, `Metric`), plus `index.ts` and `styles.ts`, which
  `main.tsx` imports so the primitives' styles load up front.
- `src/dev/kit-gallery/sections/ui-*.tsx`: one gallery section per primitive,
  in order slots 600 to 699.
- `tests/visual/make_fixture.py`, `tests/visual/capture.py`,
  `tests/visual/compare.py`, `tests/visual/measure_css.py`.
- `tests/ui/ui-primitives.test.tsx`: behaviour of the primitives.
- `specs/2026-11-20-unified-theme-navigation/verification.md`.

Modify:

- `src/main.tsx`: import `./styles/layers.css` first, then `tokens.css` and
  the primitives' styles.
- Every in-scope stylesheet: wrapped in a layer (task 1), then moved and
  cleaned in its destination's task.
- `src/App.tsx`, `src/navigation.ts`, `src/components/SectionTabs.tsx`:
  D1, D2 and D3.
- `tests/ui/style-contract.test.ts`: the layer, prefix and scale gates. Its
  column-0 patterns (`/\n:root \{/`, `/\n\.ms-pill \{/`) stop matching once
  Prettier indents a wrapped sheet; one of them would then pass vacuously.
  Rewrite them in the commit that wraps the sheets.

Delete at the end: `src/poster-ui.css`, `src/music-stats.css`, and the
`legacy` layer name.

## The gate

`tests/ui/style-contract.test.ts` gains, for the list `MIGRATED`:

- **Layered:** after comments are removed, the file is one
  `@layer <name> { … }` block, and `<name>` is the layer its path belongs to.
  `@font-face` may sit outside.
- **Own prefix:** every class selector in a lazy sheet starts with a prefix
  registered for that sheet, as the kit's `PREFIX` map does today. `ui-*` and
  `kit-*` classes may appear only as the subject's ancestor or as a placed
  child, never restyled inside.
- **Scales:** for `border-radius`, `font-size`, `padding`, `margin`, `gap` and
  their longhands, every length is `var(--token)`, `0`, `1px`, `2px`, a
  percentage, or an `em` or container unit. Media and container width
  conditions use the fixed sets. Durations in `transition` use the motion
  tokens. An animation's timing is choreography and stays with the part or
  page that plays it.
- **Colour:** no hex and no `rgb()`, `hsl()` or `oklch()` literal.
- **No bumps:** no selector starts with `html `, and `!important` appears
  only in the listed motion stops.
- **No reaching in:** in the `shell` and `sections` layers, which sit above
  the primitives and the kit, a bare control, `span` or `div` is styled only
  as a direct child of the sheet's own class (`.pager > button`), never by
  descent (`.page button`). Otherwise such
  a rule would beat a primitive or a kit part whatever its specificity.
- **No hidden literals:** a local custom property may combine tokens; it may
  not hold a literal length.
- **Exceptions:** one list, `path :: selector :: declaration :: reason`, for
  display sizes (P7) and kit object geometry (P8). The final report states
  its length.

The existing size checks read only literal `px` and `clamp(…px)`; with tokens
and `rem` they would see nothing. The scale gate replaces them for migrated
sheets, and the 13px floor is checked on the token values themselves.

`MIGRATED` grows with each task. The last task replaces it with "every
stylesheet under `src/`", minus the out-of-scope card rules.

## Screenshots

`tests/visual/capture.py <base-url> <out-dir>` visits each view in both
themes at 360, 820 and 1440px and writes one full-page PNG per state:

- the 21 views of `src/navigation.ts`
- sign-in (a second server run with `APP_PASSWORD` set)
- an entity dialog, the open filters
- a loading state (requests held), an empty selection, and an error state
  (requests failed)

It freezes the page clock, emulates `prefers-reduced-motion: reduce`, and
starts from a fresh profile, so two runs of the same build are identical.
"Before" is always rebuilt from `ad70c80` in a throwaway worktree at compare
time. `tests/visual/compare.py` counts the pixels that differ per pair.

## Migration recipe

Each destination task follows these steps and ends in one commit.

1. **Inventory.** List the destination's stylesheets, and the rules of
   `poster-ui.css`, `index.css` and `music-stats.css` that match its markup.
2. **Primitives in the markup.** Replace hand-rolled buttons, fields, panels,
   tables, kickers, headings and state screens with the `ui/` components.
   Bare `<button>` elements get a `Button` variant or a class of their own;
   the gate refuses `.page button` in a migrated sheet. Before deleting a
   legacy rule, search the components for the class name in `className`:
   one class can have a user in another destination. Keep section-specific
   class names that tests rely on.
3. **Move the sheets** from `@layer legacy` to `@layer sections`. In the same
   edit:
   - drop `html` prefixes
   - delete declarations a primitive now provides
   - delete stale values that `poster-ui.css` was masking
   - replace literals with tokens; snap UI sizes (D5); leave display sizes
     and kit geometry alone and list them as exceptions
   - move viewport queries to the fixed set, or to a container query when the
     rule is about the component's own width (D6)
4. **Delete legacy rules** that no unmigrated region still matches.
5. **Gate.** Add the sheets to `MIGRATED`; run the contract test.
6. **Look.** Capture every view and compare with the previous task's
   capture. Read every difference in the destination's own views. Every other
   destination must show zero difference. Read the size changes in the
   compare log: a changed page height is a layout shift to explain.
7. **Checks.** `bun run test`, `bun run lint`, `bun run build`. Commit.

## Tasks

### Task 0: Verification tools and the "before" set

- Create the four tools in `tests/visual/` and `verification.md`.
- Build `ad70c80`, import the fixture into a scratch database, capture the
  full "before" set, and record the baseline table.
- Run the capture twice and confirm zero difference between the two runs.
- Commit: `test(visual): add the invented archive and the screenshot tools`.

### Task 1: One cascade order

- Create `src/styles/layers.css`; import it first in `src/main.tsx`.
- Wrap every stylesheet under `src/` in `@layer legacy { … }`. `@font-face`
  stays outside. Mechanical: no declaration changes.
- Rewrite the contract test's column-0 patterns; add the "layered" check for
  every stylesheet.
- Verify: the built startup CSS begins with the order statement; dev mode
  shows the same order; **zero-pixel difference** against "before" for every
  capture.
- Commit: `refactor(ui): put every stylesheet in one cascade layer`.

### Task 2: One token source

- Create `src/styles/tokens.css` in `@layer tokens`. Move every `:root` and
  `:root[data-theme='dark']` token block there from `index.css`,
  `poster-ui.css` and `motion/motion.css`. The always-dark stages join the
  dark block's selector list and get `color-scheme: dark`.
- Add the type, spacing, radius, shadow and motion scales and
  `--line-strong`.
- Keep the old names that are still used (`--poster-radius-*`,
  `--poster-lavender` and the rest) as aliases in one marked block; each is
  removed when its last use is migrated.
- Update the contract tests that pin token locations; add "each custom
  property is defined in one place per theme".
- Verify: zero-pixel difference.
- Commit: `refactor(ui): gather every token in one source`.

### Task 3: The shared primitives

- Create the primitives in `src/components/ui/`.
- Add their gallery sections and `tests/ui/ui-primitives.test.tsx`.
- `SectionTabs` gains the edge fades and scrolls the current tab into view
  (D3). The row is scrolled with `scrollTo` on the row itself, so the page
  does not move.
- No page uses the primitives yet. Verify: zero-pixel difference in the app;
  the gallery shows every primitive in both themes.
- Commit: `feat(ui): add the shared primitives and show them in the gallery`.

### Task 4: Shell and navigation

- Move `shell.css` to `@layer shell`. Rebuild the app bar, destinations, page
  heading, footer, coverage banner, the Period control and its panel, the
  theme toggle, and the shared state screens on the primitives.
- D1: `PageHeading` with the destination as eyebrow and the section as h1.
- D2: reorder Explore in `navigation.ts`.
- D3: the new tab row.
- D9: controls use `--line-strong`.
- Update the tests that name the h1 or the tab order.
- Commit: `feat(nav): name the section in the page heading and keep its tab in view`.

### Tasks 5 to 11: one destination per commit

Each follows the recipe.

| Task | Region         | Sheets                                                                                                                              |
| ---- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 5    | Sign-in        | rules in `index.css` and `poster-ui.css` ("Dialogs and sign-in")                                                                     |
| 6    | Home           | `home/home.css`, `deck.css`, `frame.css`, `home-names.css`                                                                           |
| 7    | Moments        | `moments/moments.css`, `milestone-widgets.css`, `time-machine.css`, `unlock.css`                                                     |
| 8    | Favorites      | `favorites/favorites.css`, `metadata-rankings.css`, `spoken.css`; page chrome around `on-repeat.css` and `weekly-favorites.css`      |
| 9    | Explore        | `explore.css`, `explore/*.css`, `explore/context/context.css`, `explore/discography/discography.css`, `listening-stories*.css`, `patterns.css` |
| 10   | Your data      | `archive/*.css`, `explore/coverage-tape.css`, `query-feedback.css`, the archive rules in `index.css`                                 |
| 11   | Entity dialog  | `details/details.css`; `overscroll-behavior: contain` on the dialog                                                                  |

Commit: `refactor(<region>): move onto the shared tokens and primitives`.

### Task 12: The kit joins its layer

- Move `src/components/motion/*.css` from `legacy` to `@layer kit`. Drop the
  `html` prefixes in `shelf.css` and `waveform.css`; update the contract
  assertions that quote those selectors.
- The kit keeps its mirrored reduced-motion convention and its tests.
- Verify: zero-pixel difference in every view that shows a kit part.
- Commit: `refactor(kit): give the motion kit its own cascade layer`.

### Task 13: Remove the transitional layer

- Move what is left of `index.css` to `base.css` or to its owner's sheet.
  Delete `poster-ui.css` and `music-stats.css`. Remove the alias block from
  `tokens.css` and `legacy` from `layers.css`.
- Replace `MIGRATED` with every stylesheet under `src/`.
- Commit: `refactor(ui): remove the legacy layer and the override sheet`.

### Task 14: Verification and documents

- Capture the full "after" set, rebuild "before", and write the per-view
  comparison into `verification.md`, with the baseline table measured again.
- Walk the keyboard: focus visible on every control of each primitive, tab
  order of the shell, both motion switches.
- Update `CHANGELOG.md`, the functional and technical specs where they
  describe the theme or navigation, `tasks.md` and `specs/INDEX.md`.
- Report what could not be verified, including the live archive walk.
- Commit: `docs(specs): record the unified theme verification`.

## Acceptance coverage

| Criterion                               | Tasks        |
| --------------------------------------- | ------------ |
| 1 layers                                | 1, 13        |
| 2 no bumps, no new `!important`         | 4 to 13      |
| 3 scales                                | 2, 4 to 13   |
| 4 colour literals                       | 2, 4 to 13   |
| 5 one definition per token              | 2, 13        |
| 6 override sheet gone, CSS smaller      | 13, 14       |
| 7 own prefix                            | 4 to 12      |
| 8 gallery                               | 3            |
| 9 approved decisions                    | 2, 3, 4      |
| 10 accessibility                        | 3, 4, 14     |
| 11 motion switches                      | 3, 14        |
| 12 screenshots                          | 0, 14        |
| 13 checks                               | every task   |
| 14 boundaries, no dependency            | every task, measured in 14 |
| 15 report                               | 14           |
