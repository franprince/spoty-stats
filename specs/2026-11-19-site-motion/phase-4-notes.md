# Site motion: phase 4 notes (Explore)

Branch `site-motion-explore`, cut from `feat/site-motion-kit-2` with the final kit (`a468097`) merged in. The kit branch is on GitHub at `a468097`; this branch is not pushed.

## Rulings

- **P4-R1: the shelf's eras are the app's own.**
  - Every life chapter is a record with its own days.
  - The months no chapter covers are cut at Listening stories' turning points, which are the months Stories offers "Name this era" on.
  - Each piece takes the era name saved on one of its months, or else the artist with the most listens across it.
  - Why: the owner has 0 chapters and 0 era names today, so chapters alone would give an empty shelf, and the mockup's leader-run rule is ruled out.
  - Cost if wrong: one function, `pressRecords` in `discography/eras.ts`.
  - Real archive: 20 records of 3 to 16 months.
- **P4-R2: one request.** The Discography reads `/api/listening-stories` with Stories' own query key. It carries monthly leaders, media, turning points and era names, so the home timeline is not fetched as well.
- **P4-R3: thickness and type.**
  - Spine thickness is continuous: `min(16, 3 + 0.36 × months)` units. The format words follow the mockup.
  - A spine's name takes the size its spine and its length allow, up to 28px in one column.
- **P4-R4: Rediscovery and Sessions keep their APIs.**
  - Rediscovery stays track-level, because the API returns tracks, not artists.
  - Sessions' rack shows the API's longest sessions, because it returns no other per-session list.
- **P4-R5: "Now pressing"** shows only over All history. It goes to the latest era, or to a chapter still open on the archive's last day.
- **P4-R6: chapters can always be added and edited.**
  - "Add a chapter" on any days is always available.
  - Drafts survive tab switches.
  - Chapters outside the shelf's months are listed as buttons that open them to edit or delete.
- **P4-R7: a chapter's own figures.**
  - A chapter's report runs on its days within the selection's counted days. When those miss each other, no report is asked for, and the liner says so.
  - The liner's and deck's figures come from that report; the month figures are labelled as its months'.
- **P4-R8: the shelf, deck and moment wait for both requests.** A shelf of chapters alone never plays and is then rearranged by the eras.
- **P4-R9: Compare's decks use each era's own top artists, by rank.**
  - The payload's `leaders` are the 30 that changed most, so an era's number one can be missing. Then nobody is named on top.
  - The earlier era is always the lighter tint, so the two eras read apart even when one artist tops both.

## What still differs from mockup 05, and why

- **Titles repeat.** Many spines read "Pearl Jam" or "植田真梨恵", because the app's turning points cut finer than the mockup's leader runs. Naming eras in Stories, or adding chapters, gives them their own titles.
- **No alias merging.** UEDA MARIE and 植田真梨恵 stay apart until the owner groups them, because the server applies artist groups.
- **Colours.** They are identity colours, not the mockup's hand-picked ones. An artist is one colour everywhere.
- **The legend sits under the shelf**, not beside it, because 20+ spines fill the width.
- **The deck** is the kit `Turntable` (plinth, platter and arm) rather than the mockup's bare platter.
  - The needle steps a groove at a time with CSS transitions, not the mockup's continuous rAF arm, and there is no spin-down.
  - The sleeve flips in with the kit's `enter`, not the mockup's fly-out from the spine.
- **The head is a little taller**, because the lede carries the chapter note, "Add a chapter" and Replay.
- **On phones** the DOM keeps the shelf before the deck, while the layout shows the deck first, so tab order differs from what is seen there.
- **Rediscovery on phones:** the crate list runs one column of every item, 40 on the real archive.

## Review

- **Reviewer:** one whole-phase Opus review of `a468097..HEAD`, which found 13 issues. All are fixed in `a2ed85d`, each with a test except two:
  - The needle lifting when its record leaves the deck has no test.
  - The phone's DOM-versus-visual order is unchanged.
- **Highs:**
  - Chapters outside the shelf could not be edited or deleted.
  - Compare named the wrong top artist.
- **Mediums:**
  - Inverted report days left "Calculating" forever.
  - Chapter facts used whole-month figures.
  - A closed chapter could be "Now pressing".
  - The moment started before the eras arrived.
  - Focus was lost after save and delete.
- **Lows:**
  - A failed chapters request read as "No chapters yet".
  - The add form's error showed in the wrong place.
  - The pile's arrow keys ran backwards.
  - Side buttons were ignored while the needle ran.
  - A split era repeated its name.
  - The needle kept running after its record left the deck.

## Verification

- `bun run lint`, `npx tsc -b`, `bun run format:check` and `npx vitest run` pass: 591 tests.
- **Headless Chromium at 1280px and 375px, in dark and light:** Discography beside mockup 05, then Compare, Rediscovery and Sessions. No sideways scroll anywhere.
  - The crate's flip-in had widened a 375px page to 443px. The crate and deck now clip their flipping sleeves.
- **Reduced motion and Replay, in the running app (headless Chromium):**
  - Under reduced motion the Discography opens finished: the moment is still, there is no Play button, every groove is lit and no animation runs.
  - Replay plays the moment again: the spines rise, the sleeve flips, the record drops and the arm swings on, then the needle runs.
- **Sessions:** the tapes' running time sits in the kit's new `side` slot, at the right end.

## Bundle (kB gzip)

| Chunk            | Before | After                                                     |
| ---------------- | ------ | --------------------------------------------------------- |
| Entry JS         | 84.07  | 84.18 (+0.11, within ±0.5)                                |
| LifeChapters     | 2.06   | 9.59 (+3.82 css): Shelf, deck, liner, eras                |
| CompareEras      | 2.19   | 2.75 (+0.68 css), with Turntable shared (0.74 + 1.14 css) |
| RediscoveryQueue | 1.58   | 2.32 (+1.29 css), with Sleeve shared (0.34 + 0.67 css)    |
| Sessions         | 5.05   | 5.50                                                      |
