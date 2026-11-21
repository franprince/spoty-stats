# Unified theme and navigation: one token source, one cascade order, shared primitives

Status: Approved (2026-11-20, the owner: "Yes, write spec", with the
recommended answers to the audit's decisions). The items under
[Pending sign-off](#pending-sign-off) are not approved and are not built until
the owner answers them.

Implemented on `feat/unified-theme-navigation` (2026-11-21), not merged. What
was checked, what changed and what was not verified is in
[verification.md](verification.md).

## Why

The app grew one section at a time. Each section brought its own stylesheet,
sizes and breakpoints. The 2026-09-29 "Theme consistency follow-up" made the
look uniform by stacking an override sheet (`src/poster-ui.css`) on top, so it
drifted again as soon as new sections arrived.

This time the consistency is structural: a new section inherits the look and
the navigation without effort, and a test fails when it does not.

## What must not be lost

The owner, 2026-11-20: "Make sure it doesn't lose the spark, the dynamism, the
boldness."

- This work unifies the **chrome**: controls, panels, tables, state screens,
  spacing, the cascade and navigation.
- These stay expressive and keep their own tier in the token set:
  - the oversized poster headlines and figures
  - the physical kit parts (`src/components/motion/`)
  - identity colours
  - one big moment per page (`specs/2026-11-19-site-motion`)
- A smaller headline, a removed animation or a muted colour is a **look
  change**. It needs the owner's sign-off; it is never "drift to fix".
- The poster direction of `specs/2026-09-29-music-stats-redesign` and the
  style contract of `specs/2026-11-19-site-motion` stay in force. This spec
  consolidates them; it does not invent a new look.

## Scope

**In:** every destination and section in `src/navigation.ts`, sign-in, entity
detail dialogs, filters, and loading, empty and error states, in dark and
light.

**Out (their look is left alone):**

- shareable outputs: On repeat cards, weekly and month cards, the plaque
  image, anything exported as an image, and the Remotion video in `src/video/`
- chart identity colours
- `legacy/`
- all server, analytics and data behaviour

Exported images are serialized SVG with their own colour attributes
(`src/components/weekly-favorites.ts`), so token and layer changes cannot
reach them. The page chrome around those cards is in scope.

## Baseline

Measured on `origin/main` at `ad70c80`. The live site serves the same
`index-CP4-dafS.css` and `index-DQGI-jVQ.js` as a local build of that commit.

| Measure                                  | Value                                                               |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Stylesheets / lines                      | 50 / 16,821 (46 / 15,754 in scope)                                  |
| Built CSS                                | 36 files, 476,758 bytes; 264 kB without the video player's fonts    |
| Startup CSS (`index-*.css`)              | 55.51 kB, 11.96 kB gzip; the other 35 files arrive with lazy code   |
| Global sheets                            | 5 (`index`, `music-stats`, `shell`, `poster-ui`, `motion/motion`)   |
| `@layer`                                 | 0                                                                   |
| `html`-prefixed rules                    | 143 in 9 sheets (83 in `poster-ui.css`, on 117 lines)               |
| `!important`                             | 12, all motion stops                                                |
| Distinct radius values                   | 52                                                                  |
| Distinct font sizes                      | 94 (31 plain px, the rest `clamp()` or container units)             |
| Distinct px spacing lengths              | 44                                                                  |
| Viewport breakpoints                     | 27 widths, plus 14 container-query widths                           |
| Colour literals outside the token sheets | 14 (`explore.css` 8, `listening-stories.css` 4, `home/frame.css` 2) |
| Custom properties                        | 143 names, 26 defined in more than one sheet                        |

The 12 `!important` declarations, so "no new `!important`" stays decidable:
`index.css:2199-2201`, `music-stats.css:284`, `components/explore.css:844-845`,
`components/listening-stories.css:834,835,918` and
`components/motion/motion.css:14,29,37`.

What the walk of all 21 views found (local build of `ad70c80`, invented
archive, both themes, 320 to 1440px):

- **Cascade.** Lazy sheets land in `<head>` in visit order: the same 13
  sheets arrive in a different order when Favorites is opened before Explore.
  `explore.css` ships with the section tabs and styles Favorites and Your
  data. 103 of 198 buttons carry no class and take their look from the bare
  `button` rule plus ancestor selectors.
- **Headings.** The page heading is consistent (h1 72/44/36px at
  1440/820/360). The first h2 of a section comes in 12 sizes from 26 to 84px.
  Kickers use four letter-spacings under six class names.
- **Surfaces.** `.panel` padding is 25, 30, 38 or 42px. Its radius is 22px
  except on Moments (0). Cards have six paddings and stray 13px radii.
- **Controls.** Pill buttons come in 8 heights (36 to 56px) and fields in 4.
  The Period row mixes 36, 46 and 38px and capitalises "All History" beside
  "All history".
- **Focus.** 9 outline declarations and 6 offsets across 16 sheets.
- **Tables and states.** 3 table header styles, 14 "empty" class families,
  5 error or notice families, and two stacked status lines while loading.
- **Breakpoints.** The shell changes at 750px; sections change at nine other
  widths between 600 and 1100.
- **Motion.** Tokens exist, but 33 durations are written literally.
- **Accessibility.**
  - Text contrast: no failures (lowest 4.51:1).
  - Control borders: `--line` is 1.26 to 1.57:1 against every surface.
  - No page overflow from 320 to 1440px.
  - Sessions sets six `<small>` nodes at 10.8px, under the 13px floor.
  - Coverage has 389 tab stops and Habits 340.
- **Navigation.** See [Navigation](#navigation).

## Decisions

### Approved

The owner approved the audit's recommended answers on 2026-11-20.

| #   | Decision        | Answer                                                                                                                              |
| --- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Heading model   | The h1 names the section. The destination becomes the eyebrow. Poster headlines stay as they are.                                   |
| D2  | Explore order   | Compare eras is listed first. The default section does not change, so the heavier Habits request stays off the default load.        |
| D3  | Phone tab row   | One scrolling row, with a fade at an edge that hides more tabs, and the current tab scrolled into view.                             |
| D4  | Your data       | No change. The button opens Activity; a bare `?tab=data` keeps opening Import (old links), pinned by `tests/ui/navigation.test.ts`. |
| D5  | Type            | Sizes in `rem`. UI text snaps to the scale by 1 to 2px. Display sizes are untouched.                                                |
| D6  | Breakpoints     | The shell stays at 750px. Page-level queries use 480, 750, 1000 and 1280px. Component layout moves to container queries.            |
| D9  | Control borders | A stronger border token brings field and button outlines to 3:1. This is a visible change.                                          |

### Pending sign-off

Until the owner answers, each item keeps today's behaviour or stays out of
the build.

| #   | Question                                                                                                                                                                                                                                                                                                                                                                         | Until answered                                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| P1  | First-visit colour scheme: follow the system (the platform guide's default; stored choices are kept) or stay dark.                                                                                                                                                                                                                                                               | Dark stays the default. The token source supports either with one change.                         |
| P2  | Browser support: evergreen only, or Baseline Widely available with fallbacks.                                                                                                                                                                                                                                                                                                    | Widely available is the floor. Newer features are used only as progressive enhancement.           |
| P3  | Destinations and section tabs as real links (`<a href aria-current="page">`). Gains open-in-new-tab and copy link. Loses Space activation, and their role changes from button to link.                                                                                                                                                                                           | They stay buttons.                                                                                |
| P4  | Section tabs drawn by the shell, so they stay on screen for an empty selection and for invalid custom dates. Today the lazy section component draws them through a portal.                                                                                                                                                                                                       | The portal stays.                                                                                 |
| P5  | The line under the new h1: the section's hint ("See what changed"), the destination's description, or nothing.                                                                                                                                                                                                                                                                   | The destination's description stays.                                                              |
| P6  | Remove section h2s that only repeat the section's name (for example "Import & backup" on Your data).                                                                                                                                                                                                                                                                             | They stay.                                                                                        |
| P7  | Display sizes on a named scale. D5 says they are untouched, and "Done when" says every font size comes from a small scale. Proposal: five fluid display steps (to 44, 56, 72, 84 and 104px); each headline moves to the nearest step, and every move is listed for approval first.                                                                                               | Display sizes keep their current values and are listed as exceptions in the test.                 |
| P8  | Kit object geometry. Grooves, hinges, reels and bars are drawn with container units and fit thresholds, not with UI spacing. Proposal: they stay proportional and are listed as exceptions, part by part.                                                                                                                                                                        | Listed as exceptions in the test.                                                                 |
| P9  | Optional extras: a cross-fade between sections (View Transitions, feature-detected, off under both motion switches), and `<meta name="color-scheme">` in `index.html`.                                                                                                                                                                                                           | Left out.                                                                                         |
| P10 | Tape-deck keys. On this day draws its three keys (Earlier, Later, Rewind) as pills; Coverage and Import draw theirs as keys with 10px corners. On this day's own stylesheet also says 10px, but the override sheet's pill rule had been winning. One shape for all three decks: keys (recommended, it is what each page's own rule asks for) or pills.                           | On this day keeps the pills that production shows.                                                |
| P11 | Habits figure tiles. The first tile of each row has no top line; the other three have a lime, peach or blue one. It is an accident: the page's own rule cleared the border colour, and only the override sheet's per-position colours got past it. All four get a line (lavender on the first, recommended), or none does.                                                       | Production's look stays: three lines of four.                                                     |
| P12 | Compare eras, "Artists that changed most". The page's stylesheet draws a stripe in the artist's colour down the left edge of each card. The override sheet's `box-shadow: none` had been hiding it, so production shows plain cards. Bring the stripe back (recommended: it is the page's own design and adds colour), or leave the cards plain.                                 | The cards stay plain. The hidden rule is removed; the artist colour is still on each card for it. |
| P13 | Built CSS size. Acceptance criterion 6 asks for fewer built bytes than the baseline. The build has 3.1% more (491,559 against 476,758), and 0.3% more gzipped, because a token's name is longer than the literal it replaces; lines are down and the startup sheet is 29% smaller. Accept that (recommended: what a visitor downloads is unchanged), or shorten the token names. | The token names stay readable; the criterion is recorded as missed.                               |

## The style contract

Binding on every task of this spec, and on every section added after it.

### Cascade

One layer order, declared in `src/styles/layers.css`, which `src/main.tsx`
imports before anything else. A build of this arrangement puts the statement
at byte 0 of the startup stylesheet.

Final order: `tokens, base, primitives, kit, shell, sections`.

| Layer        | Holds                                                                  | Loads          |
| ------------ | ---------------------------------------------------------------------- | -------------- |
| `tokens`     | Custom properties only                                                 | Up front       |
| `base`       | Element defaults, the focus ring, fonts                                | Up front       |
| `primitives` | The shared `ui-*` classes                                              | Up front       |
| `kit`        | The motion kit parts (`kit-*`)                                         | With a part    |
| `shell`      | App bar, destinations, section tabs, page heading, footer              | Up front       |
| `sections`   | One sheet per destination or section, for what only that section draws | With a section |

During the migration a seventh layer, `legacy`, sits between `base` and
`primitives`. It holds every rule that has not moved yet. It only shrinks,
and the last task deletes it.

Rules:

1. **Every rule is in a named layer.** Unlayered rules beat every layer, so
   one unlayered sheet would bury the primitives.
2. **A lazy sheet styles only its own class prefix.** Two lazy sheets then
   never style the same element, and arrival order cannot change the result.
   The kit already follows this rule.
3. **Shared look lives up front.** A section sheet never restyles a
   primitive's inside; it places primitives and draws what is its own.
4. **No `html`-prefixed specificity bump and no new `!important`.** The 12
   existing motion stops stay.
5. **No new override sheet.** `poster-ui.css` is dismantled, not replaced.

### Tokens

One source: `src/styles/tokens.css`. Existing names are kept, as the platform
guide asks ("Check for any existing conventions around naming and levels
before inventing your own"). Each token is defined once per theme.

**Colour.** The existing semantic names keep their values: `--bg`,
`--surface`, `--surface-soft`, `--text`, `--muted`, `--line`, `--hover`,
`--accent`, `--accent-soft`, `--on-accent`, `--purple`, `--peach`, `--blue`
and their `-soft` forms, `--warning-*`, `--error-*`, `--identity-1` to
`--identity-8`, `--tier-*`, `--object-*`, `--chart-*` and `--heatmap-rgb`.

- New: `--line-strong`, for the boundary of a control (D9).
  - light `#868284`: 3.42, 3.63 and 3.07:1 on `--bg`, `--surface` and
    `--surface-soft`
  - dark `#706c74`: 3.83, 3.42 and 3.08:1
- Removed duplicates: `--poster-lavender`, `--poster-peach` and
  `--poster-blue` equal `--purple`, `--peach` and `--blue`. `--poster-lime`
  equals `--identity-8`. `--poster-ink` and `--poster-paper` equal the dark
  `--bg` and the light `--bg`.
- Stages that stay dark in the light theme (`.story-premiere`,
  `.explore-journey-hero`) take the dark values from the same block as the
  dark theme, and set `color-scheme: dark`.

**Type.** `rem`, so text follows the visitor's browser font size.

| Token           | Size             | Use                             |
| --------------- | ---------------- | ------------------------------- |
| `--fs-meta`     | 0.8125rem (13px) | The floor: labels, meta, tables |
| `--fs-body`     | 0.875rem (14px)  | Body, controls                  |
| `--fs-lead`     | 1rem (16px)      | Lead text                       |
| `--fs-h4`       | 1.125rem (18px)  | Card titles                     |
| `--fs-h3`       | 1.25rem (20px)   | Sub-headings                    |
| `--fs-h2`       | 1.5rem (24px)    | Panel headings on phones        |
| `--fs-title`    | 1.875rem (30px)  | Panel headings                  |
| `--fs-headline` | 2.25rem (36px)   | Section headings                |
| `--fs-page`     | 36 to 72px fluid | The page h1 (today's values)    |

- Display sizes above `--fs-headline` keep today's values (D5), until P7 is
  answered.
- Weights: 400, 600 and 800. 500 and 550 become 400 or 600; 620 and 650
  become 600; 700 to 760 become 600 or 800, whichever is nearer in use.
- Line heights: 1 (display), 1.1 (headings), 1.35 (controls), 1.5 (body).
- Letter spacing: `-0.04em` (display), `-0.03em` (headings), `0.1em`
  (kickers).

**Spacing.** `--space-2`, `-4`, `-6`, `-8`, `-12`, `-16`, `-20`, `-24`, `-32`,
`-40` and `-56`, in px. Odd lengths (5, 7, 9, 10, 14, 18, 22px and so on) move
to the nearest step.

**Radius.** `--radius-mark` 4px, `--radius-control` 10px, `--radius-card`
14px, `--radius-panel` 22px, `--radius-pill` 999px and `--radius-round` 50%.
`--radius-art` stays as an alias of `--radius-control`. The
`--poster-radius-*` names are removed.

**Shadow.** `--shadow-none`, `--shadow-raised` and `--shadow-dialog`. The
kit's object shadows stay built from `--object-*`.

**Motion.** `--motion-quick` 160ms, `--motion-base` 320ms, `--motion-slow`
600ms (new), `--motion-moment` 1200ms, and the three existing easings.
Transitions use these tokens. The timing of an animation (a moment, a loop,
an entrance) is choreography: it stays with the part or page that plays it.

**Breakpoints.** Custom properties cannot be used in a media query, so the
scale is a fixed set that the test enforces.

- Viewport: 480, 750, 1000 and 1280px (D6).
- Container: 360, 480, 640 and 800px.

### Shared primitives

React components in `src/components/ui/`, each with one stylesheet in the
`primitives` layer. Class prefix `ui-`.

| Primitive     | Covers                                                                    |
| ------------- | ------------------------------------------------------------------------- |
| `PageHeading` | Eyebrow, h1, optional line and action                                     |
| `SectionTabs` | The scrolling row, edge fades, current tab in view                        |
| `Panel`       | Surface, padding, optional `PanelHeading` (kicker, title, action)         |
| `Card`        | A tile on a panel                                                         |
| `Button`      | Primary, secondary, quiet and text; two sizes (44 and 36px); `IconButton` |
| `Field`       | Label, input, select, search, help and error text; `Checkbox`             |
| `Chip`        | A single chip and the segmented row                                       |
| `Table`       | Header, rows, numeric cells, the scroll wrapper; `ListRow`                |
| `State`       | Loading (skeleton), empty, notice and error                               |
| `Dialog`      | The frame of a modal dialog                                               |
| `Kicker`      | The uppercase mono label                                                  |
| `Metric`      | A figure with its label                                                   |

- Every primitive is shown in the dev gallery (`?kit=gallery`), beside the
  kit parts, in both themes. The gallery is the living reference.
- A primitive declares every property it depends on, so nothing from the
  `legacy` layer shows through it.
- Targets are at least 24x24 CSS px, and 44x44 on touch screens
  (form-factor guide).
- One focus ring for every control: `outline: 2px solid var(--accent)`,
  `outline-offset: 3px`, on `:focus-visible`.

### Navigation

Problems found, costliest first:

1. On phones the section row hides most tabs and the current one. At 360px
   the Explore row is 803px wide in a 344px window (Your data 722, Favorites
   465). There is no scrollbar or fade, and the row never scrolls to the
   current tab. Explore also overflows at 820px.
2. A section is named three times in three styles (tab, 13px eyebrow, its own
   headline), while the h1 names only the destination.
3. The tabs vanish on an empty selection and on invalid custom dates.
4. Explore lands on its second tab.
5. Your data has two landings.
6. Destinations and tabs are buttons, and the brand link reloads the app.
7. The Period panel pushes the page down 74px (212px on phones).

Approved changes:

- **D1.** `PageHeading` shows the destination as the eyebrow and the section
  as the h1. Home keeps its screen-reader-only h1, "Home". The document title
  already reads "Favorites · Top lists".
- **D2.** `navigation.ts` lists Compare eras before Habits.
  `defaultSection.explore` stays `compare`.
- **D3.** The tab row scrolls the current tab into view when the section
  changes and on load. An edge with more tabs behind it fades. The selected
  tab keeps its underline, which is a border, so forced-colours mode keeps it.
- **D4.** No change.

Problems 3 and 6 are answered by P3 and P4. Problem 7 is not changed here.

Kept working: every URL, the legacy `?tab=` aliases, Back and Forward, the
`spotystats-theme` storage key and the pre-render theme script in
`index.html`.

### Platform features

Statuses are quoted from the `modern-web-guidance` guides retrieved on
2026-11-20, except cascade layers, where the guide gives no status and MDN's
`@layer` page was read instead.

| Feature                         | Status                                                   | Use                                                                                                                   |
| ------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Cascade layers                  | MDN: "Widely available … since March 2022"               | Adopted. MDN: "Styles that are not defined in a layer always override styles declared in named and anonymous layers." |
| `color-scheme`                  | "Widely available. It's been Baseline since 2022-02-03." | Adopted, also on the always-dark stages                                                                               |
| `light-dark()`                  | "Newly available. It's been Baseline since 2024-05-13."  | Not used (P2). The theme blocks keep `[data-theme]`.                                                                  |
| Container size queries          | "Widely available. It's been Baseline since 2023-02-14." | Adopted for component layout                                                                                          |
| `text-wrap: balance`            | "Newly available. It's been Baseline since 2024-05-13."  | Adopted on headings. Guide: "No fallback is needed."                                                                  |
| `overscroll-behavior` on dialog | "Limited availability"                                   | Adopted. Guide: "Treat scroll containment as progressive enhancement."                                                |
| View transitions                | "Newly available. It's been Baseline since 2025-10-14."  | P9                                                                                                                    |
| Popover, anchor positioning     | "Newly available" / "Limited availability"               | Not used                                                                                                              |

Reduced motion: new code declares motion only where neither switch is on,
in one rule, so no mirror and no `!important` is needed:

```css
:root:not([data-reduce-motion]) .ui-tabs {
  @media (prefers-reduced-motion: no-preference) {
    scroll-behavior: smooth;
  }
}
```

The kit keeps its tested convention (each reduced-motion guard mirrored under
`:root[data-reduce-motion]`). The global stop in `index.css` stays.

## Acceptance criteria

1. Every in-scope stylesheet has all its rules in one of the named layers, and
   `layers.css` is the first import of `main.tsx`.
2. No `html`-prefixed selector remains. No `!important` exists beyond the 12
   listed under Baseline (they may move files with their rules).
3. In in-scope stylesheets, every radius, font size, spacing value, viewport
   breakpoint and container threshold is a token or a value of the fixed sets
   above. Allowed literals: `0`, `1px` and `2px` hairlines, percentages, and
   `em` or container units. Exceptions are listed in the test, each with its
   reason: display sizes (P7) and kit object geometry (P8).
4. No colour literal remains outside `src/styles/tokens.css`, in CSS or in
   in-scope TSX. Out-of-scope outputs and `identityColor.ts` are exempt.
5. Each custom property is defined in one place per theme.
6. `poster-ui.css` and the `legacy` layer are gone. Total CSS lines and built
   CSS bytes are lower than the baseline, and the startup stylesheet is not
   larger than 55.51 kB (11.96 kB gzip).
7. Each lazy stylesheet styles only its own class prefix.
8. The primitives are shown in the dev gallery, in both themes.
9. D1, D2, D3, D5, D6 and D9 are in. Each pending item is in only if the
   owner approved it.
10. Text contrast stays at AA in both themes. Control boundaries reach 3:1.
    Focus is visible on every control. Every control is reachable by
    keyboard. Nothing overflows the page at 320px.
11. Both motion switches are honoured: `prefers-reduced-motion` and the
    in-app `data-reduce-motion`.
12. Every view has before and after screenshots in both themes at 360, 820
    and 1440px, taken on the invented archive: the 21 views, sign-in, an
    entity dialog, the open filters, and a loading, an empty and an error
    state.
13. `bun run test`, `bun run lint` and `bun run build` pass. No server,
    analytics or data behaviour changes. UI tests drive interactions with
    `@testing-library/user-event`.
14. The lazy-loading boundaries are kept. No dependency is added. The CSS is
    plain CSS.
15. The final report lists everything that could not be verified.

## Verification

- **Invented archive.** `tests/visual/make_fixture.py` writes a deterministic
  Spotify extended-history export (12,943 listens, seeded). No real listening
  data is used. The owner's archive is never opened.
- **Screenshots.** `tests/visual/capture.py` drives a headless Chromium over
  the DevTools protocol against `bun src/server/index.ts` on a scratch
  database. It freezes the page clock, emulates reduced motion, uses a fresh
  profile, and writes PNGs to `temp_data/theme-shots/` (git-ignored).
  - "Before" is rebuilt from `ad70c80` at compare time, so both sets share the
    clock and the data.
  - The task that wraps existing rules in the `legacy` layer must produce a
    zero-pixel difference.
- **Differences.** `tests/visual/compare.py` counts the pixels that differ
  per picture and writes before, after and difference side by side.
- **Measurements.** `tests/visual/measure_css.py` prints the baseline table.
- **Gate.** `tests/ui/style-contract.test.ts` enforces criteria 1 to 5 and 7.
  A sheet joins the gated list when its destination is migrated; at the end
  the list is every in-scope sheet.

`.AGENTS.md` asks for standalone scripts in Python, documented, with their
purpose explained first. The four tools above are verification tools, not
ingestion: they are Python, they are documented in
[verification.md](verification.md). `capture.py` needs the `websockets`
package and a local Chromium; `compare.py` needs Pillow. They are not part
of `bun run test`.

The live archive was not walked during the audit; it stayed behind sign-in.
Only its sign-in page was checked. A walk with real data stays open.

## Spec refinement

Pending. The brief asked for the spec, the plan and the tasks in one step, so
planning went ahead under that authorization. The offer stands: the owner can
ask for a spec roast at any time.

## Constraints

- No push, pull request, merge or deploy without the owner's word.
- Files may be created and edited under `src/`, `tests/` and `specs/`.
  `index.html` and `vite.config.ts` are not touched without asking (P9).
- Raw exports, legacy databases and the owner's archive are never opened.
