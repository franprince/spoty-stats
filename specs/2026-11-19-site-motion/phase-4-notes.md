# Site motion: phase 4 notes (Explore)

Branch `site-motion-explore`, cut from `feat/site-motion-kit-2`, which is not on GitHub.

## Rulings

- **P4-R1: the eras.** The shelf's eras are the app's own.
  - Every life chapter is a record with its own days.
  - The months no chapter covers are cut at Listening stories' turning points, the months Stories offers "Name this era" on.
  - Each piece is titled by its era name, otherwise by the artist with the most listens in it.
  - Why: the owner has 0 chapters and 0 era names today, so chapters alone would give an empty shelf, and the mockup's leader-run rule is ruled out.
  - Cost if wrong: one function, `pressRecords` in `discography/eras.ts`.
  - Result on the real archive: 20–21 records, 3 to 16 months each.
- **P4-R2: one request.** The Discography reads `/api/listening-stories` with Stories' own query key. It carries monthly leaders, media, turning points and era names, so the home timeline is not fetched too.
- **P4-R3: thickness.** It is continuous, `min(16, 3 + 0.36 × months)` units. The format words follow the mockup.
- **P4-R4: Rediscovery and Sessions keep their APIs.**
  - Rediscovery stays track-level, because the API returns tracks, not artists.
  - Sessions' rack shows the API's longest sessions, because the API returns no other per-session list.
- **P4-R5: "Now pressing".** It shows only over All history, as Next does.
- **P4-R6: adding chapters stays open.**
  - "Add a chapter" (any days) is always available. Unsaved drafts survive tab switches, kept from the old screen.
  - Two existing tests now click that button first.
- **P4-R7: chapter reports.** A chapter's report is clipped to the selection's first and last counted days.

## What still differs from mockup 05, and why

- **Titles repeat.** Many spines say "Pearl Jam" and "植田真梨恵", because the app's turning points cut finer than the mockup's leader runs. Naming eras in Stories, or adding chapters, gives them their own titles.
- **No alias merging.** UEDA MARIE and 植田真梨恵 stay separate until the owner groups them, because the server applies artist groups.
- **Colours.** They are identity colours, not the mockup's hand-picked ones. An artist is one colour everywhere.
- **Legend placement.** The legend sits under the shelf, not beside it, because 20+ spines fill the width.
- **No needle spin-down.** The needle moves a groove at a time with CSS transitions, not the mockup's continuous requestAnimationFrame arm.
- **Sleeve entrance.** The sleeve flips in with the kit's `enter`, not the mockup's fly-out from the spine.
- **Spine type.** The display font has no width axis, so spine names wrap instead of condensing.

## Bundle (kB, raw; gzip unchanged within noise for entry)

| Chunk            | Before | After                                      |
| ---------------- | ------ | ------------------------------------------ |
| Entry JS         | 264.99 | ~265 (84.18 gzip, +0.11)                   |
| LifeChapters     | 5.16   | 9.52 + 3.77 css                            |
| CompareEras      | 5.70   | 2.74 + 0.67 css (shares kit)               |
| RediscoveryQueue | 3.51   | 2.32 + 1.29 css                            |
| Sessions         | 16.29  | 5.39 (kit parts split into a shared chunk) |

## Not done in this session

- The whole-phase Opus review. The usage limit was reached.
- A full side-by-side pass at 375px of Compare and Sessions in light theme. The Discography and Rediscovery were checked at 1280px and 375px.
- Reduced motion was only checked in tests.
