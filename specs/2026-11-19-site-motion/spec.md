# Site motion: one physical, music-native style across the app

Status: Approved (2026-11-19, the owner: "trust you, make sure that the style
is consistent through the whole page")

## Why

The owner called earlier versions "plain" and "dull" and asked for colour,
emotion and things that "jump out of the screen". A design team drafted seven
moving proposals with real data. The owner approved five of them and asked for
them to be used across the site:

| #   | Proposal                    | Reference                                       |
| --- | --------------------------- | ----------------------------------------------- |
| 01  | Home · Now Playing          | `reference/01-now-playing.html` (visual target) |
| 02  | On this day · Time Machine  | `reference/02-time-machine.html`                |
| 03  | Favorites · The Countdown   | `reference/03-countdown.html`                   |
| 05  | Life chapters · Discography | `reference/05-discography.html`                 |
| 07  | Certified · unlock moments  | `reference/07-celebrations.html`                |

Habits (04) and the app shell (06) were not approved. They take nothing from
those mockups and change only through the shared tokens below.

**The mockups are behaviour references, not code to transcribe.** Each one
invented its own palette, radii and timings. This spec is the single style
they all build on. Their numbers come from `/api/report` and differ from the
app's own screens, so **no figure or derived claim is copied from them**.
Every page builds from its own API.

**Except Home.** The owner approved 01's look as well as its behaviour: "I
liked this and it's not there". For Home, `reference/01-now-playing.html` is
the visual target.

- Home matches its composition, proportions, hierarchy and effects.
- Home adapts only colours (tokens and `identityColor`), the 13px floor, the
  figures (from `/api/home-timeline`) and the kit parts.
- Where 01 breaks this contract, the contract wins. `home-v2-plan.md` lists
  each substitution.

## The style contract (binding on every phase)

### Shape: widgets everywhere

- Panels become rounded tiles through the existing tokens in
  `src/poster-ui.css`, so untouched pages follow too:
  - `--poster-radius-panel: 22px`
  - `--poster-radius-card: 14px`
  - `--poster-radius-control: 10px`

  Pills stay `--radius-pill`. Nothing hardcodes a radius: Milestones' `22px`
  and `--widget-radius` become the tokens.

- Artwork inside a tile uses `--radius-art: 10px`. Records, badges, avatars and
  medals are round.
- Surfaces:
  - `--bg` is the page
  - `--surface` is the panel
  - `--surface-soft` is a tile on a panel
- Physical objects keep their own colour in both themes, as tokens defined
  once in `src/index.css`:
  - `--object-vinyl: #121014`
  - `--object-groove: #211e24`
  - `--object-flap: #141215`
  - `--object-flap-ink: #f5f3ee`

### Colour: tokens and identities only

- An artist is **one colour everywhere**, from `identityColor(key)`. This
  covers the waveform bars, record spines, chart rows and labels.
- Goals: listens are `--accent` → `--peach`, and hours are `--purple` →
  `--blue`. Home's next listens mark (01's flag and gap) is gold,
  `--tier-gold`.
- Certification tiers (`--tier-bronze|silver|gold|archive` and `--tier-ink`)
  move from `.milestones` to `:root` (light and dark), so plaques, albums and
  medals share them.
- No other hex values appear in component CSS.

### Type

- Bricolage Grotesque (`--font-display`):
  - figures at weight 400 (large, tight tracking)
  - headings at 800
- Inter for body text. Nothing under 13px. CJK names must fit.

### Motion

- Tokens in `src/components/motion/motion.css`:
  - `--motion-quick: 160ms`
  - `--motion-base: 320ms`
  - `--motion-moment: 1200ms`
  - `--ease-out: cubic-bezier(0.2, 0.8, 0.2, 1)`
  - `--ease-spring: cubic-bezier(0.3, 1.4, 0.5, 1)`
  - `--ease-roll: cubic-bezier(0.15, 0.8, 0.2, 1)`
- **One big moment per page per visit.**
  - `useMoment(id, root, { ready, scope })` plays a page's signature animation
    once per browser session (`scope: 'session'`, the default) or once per
    device (`scope: 'local'`, for "once per import" and seen marks). If storage
    is blocked, it falls back to memory for the page load.
  - Moment roots never nest, and the root itself never animates; only its
    descendants do. Dialogs are portalled out of page roots.
  - After that the page opens in its finished state, and a standard
    `MomentReplay` button replays the moment.
  - Moments are pure CSS, gated by `data-moment="play"` on their root.
- **Loops pause when off-screen.** `useInView` sets `data-offscreen` and CSS
  pauses `animation-play-state`. This covers dancing bars, spinning records
  and live dots.
- `prefers-reduced-motion: reduce`, and the in-app "Reduce graph motion"
  choice (`data-reduce-motion` on `<html>`), show final states, with no loops
  and no moments.

### One of each part (the kit)

The parts live in `src/components/motion/`. Each one exists once, and pages
compose them. A phase that needs a new part adds it to the kit; no part is
copied into a page.

| Part                    | First phase                | What it is                                                                                                                                                                                                    |
| ----------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Odometer`              | 1 (moved from Milestones)  | Digits drawn by CSS from their values that roll into place; the value is read once                                                                                                                            |
| `Flaps`                 | 1 (moved)                  | Split-flap tiles that flip in                                                                                                                                                                                 |
| `Equalizer`             | 1 (from the goal cards)    | Bars lit to a share or sized by values, dancing while in view                                                                                                                                                 |
| `Vinyl`                 | 1 (from the year headline) | Record with a picture label, an optional tier ring, an optional progress band (`band` reserves its room); spins                                                                                               |
| `TierPill`              | 1                          | The certification pill: short text shown, the full phrase spoken                                                                                                                                              |
| `Waveform`              | 1 (from 01)                | A timeline of bars coloured by identity, with a playhead and selection; keyboard-operable. Home v2 adds a mirrored, glowing look, a goal flag past the last bar, a playhead tag, band details and a live bar. |
| `Turntable`             | 2                          | Record on a platter with a tonearm and a drop                                                                                                                                                                 |
| `TapeDeck`, `TapeSpine` | 2                          | Counter, reels and labelled spines; blank tapes for gaps                                                                                                                                                      |
| `Plaque`, `Medal`       | 2                          | Certification card and tier medal                                                                                                                                                                             |
| `Sleeve`, `Countdown`   | 3                          | Artwork sleeve that flips in; list revealed bottom-up to #1                                                                                                                                                   |
| `Shelf`                 | 4                          | Spines on a shelf, pulled to play                                                                                                                                                                             |

## Rules that carry over

- **Lifetime by default.** A picked period limits everything on the page.
  Moments and Next stay hidden outside All history, as today.
- Existing behaviour stays:
  - Back to summary, Play as story, and Save card. Save card is reused for
    the plaque's "Save image".
  - Details open within the selection.
  - Life chapters' own chapters and era names. The discography reads them;
    it does not replace them with a heuristic.
  - Artist groups. Nothing hardcodes an alias.
- Decorative duplicates are `aria-hidden`, and the real text is read.
  Colour is never the only signal.
- **Speed:** the kit stays out of Home's critical chunk where it can.
  Compare `vite build` sizes before and after each phase.

## Phases (one branch and PR each)

1. **Kit and Home:**
   - tokens (shape, objects, tiers, motion)
   - `Odometer`, `Flaps`, `Equalizer`, `Vinyl`, `TierPill`, `Waveform`, `useMoment`,
     `useInView` and `MomentReplay`
   - Milestones moved onto the kit
   - Home as Now Playing: the leader on the deck, a waveform month scrubber,
     an odometer total, an "Up next" queue, and albums as certified records
     - Rebuilt to 01's look by Home v2 (`home-v2-plan.md`), which reverses
       rulings R1 and R2.
2. **Moments:**
   - On this day as the Time Machine
   - Milestones unlocks (07): a seen set in localStorage, seeded silently on
     first run and after big imports, with a queue and a plaque
3. **Favorites:**
   - Top lists as the Countdown, playing once per import
   - Weekly favorites as weeks at #1 on flaps
   - On repeat as looping tapes
   - Spoken as a tape rack
4. **Explore:**
   - Life chapters as the Discography shelf
   - Compare eras on twin turntables
   - Rediscovery as a crate
   - Sessions as tapes
5. **Spread:**
   - Artist and song details as a mini deck: waveform, certifications, eras,
     chart peak, and this date in past years
   - Import progress as fast-forwarding tape, with a certified summary
   - Coverage as tape with blank stretches

Phases 2–4 touch separate page folders and may run in parallel once the kit is
frozen. Kit changes go through one owner. Phase 5 comes last.

## Quality bar

Each phase must pass all of these:

- tests (UI tests drive interactions with user-event)
- lint, types and format
- a `vite build` size check
- a visual check in the running app:
  - dark and light themes
  - 1280px and 375px wide
  - the moment playing once, then replaying
  - reduced motion
  - every other section looked at side by side for consistency, including
    pages no phase touches

Screenshots go to the owner as soon as a phase has visuals.
