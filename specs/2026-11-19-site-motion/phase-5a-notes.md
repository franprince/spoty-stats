# Site motion: phase 5a notes (details as a mini deck)

Branch `site-motion-details`, cut from `main` at `deace22`. The plan is `phase-5a-plan.md`; the code is the source of truth.

## What changed

- **The details dialog** (`EntityDetails`, opened from every artist, song and album name) reads as Home's Now Playing deck:
  - one tile lit by two washes of the entity's colour and a blurred copy of its picture, the picture square on the left (on top on a phone);
  - a kicker (equalizer, "Artist", "Song" or "Album", the selection's name), the name at deck size with CJK fitting, a song's or album's artist and album;
  - figures: the share of the selection's counted listens as the hero (`Odometer`), counted listens, measured hours with how many listens were timed;
  - its certification: a `Vinyl` ringed in its tier with a progress band, a `TierPill`, "N more to 10K", and the rule;
  - its own read-only waveform of months (busiest month tagged, a band under each run at number one), then first and last recorded and its chart peak;
  - below the tile: the eras it led on the Discography shelf, the years it was in the top three on this date, then every section the dialog had (notes, tracks, albums, saved catalog data, exclusion, track grouping, edition chooser, artist options, metadata controls). The track and album lists show ten until "Show all".
- **The dialog is portalled to `<body>`** (R18). The two `html #root …` input rules in `poster-ui.css` read `html :is(#root, body) …`, which keeps their weight.
- **Its entrance** answers the open: the tile rises (320ms) and the months unroll from the left (900ms). Both reduced-motion settings stop it, along with every kit loop inside.
- **Kit:** `Waveform` gains `readOnly`. It draws spans, not buttons, has no tab stop, and is one `role="img"` named by its summary and described by the page. The gallery has a Read-only tile. The interactive path is unchanged, and Home is pixel-identical before and after.
- **Server:** `/api/entity` adds `selection_events` and `months` (every local month of the selection, with the entity's listens, measured time and chart rank). They come from the pass it already makes. Album keys are now normalized once per lookup, so an album's details take about 60ms over the whole archive, down from about 0.5s.

## Rulings

- **P5a-R1, one server pass.** No new endpoint. The new fields are optional on the client, so an older cached payload still opens.
- **P5a-R2, chart rank:** the entity's place among its kind that month by counted listens. Ties share a place, and a month without listens has no rank.
  - Songs chart among songs, as Home's months list them; an episode or chapter has listens but no place.
  - The chart peak is the best place, the first month it was reached, and how many months held it.
  - Like Home's timeline, the months stop at the latest 240. An archive longer than 20 years shows its peak within those months, while "first recorded" is the true first listen.
- **P5a-R3, marks:** artists and albums use 1,000, 5,000 and 10,000 (as Home's albums). Songs use 250, 500 and 1,000 (as Milestones). Outside All history the tier shows with no next mark and no band (R16), and an uncertified entity reads "Not certified in this selection".
- **P5a-R4, eras only when cheap.** Listening stories is 217 kB gzip (about 2.3s cold). The eras show at once when Stories or Life chapters already loaded it this session; otherwise "Find its eras on the shelf" loads them. Cached eras aren't downloaded again on each open, but a data change still refreshes them. Eras show for artists only, since a record's leader is an artist. They are pressed by Life chapters' own `pressRecords`.
- **P5a-R5, on this day** reads Moments' `/api/on-this-day` (15 kB), which keeps each year's top three. The copy therefore says "in your top three on this date". It shows for artists and songs, and only when the entity placed. A failed request hides the section.
- **P5a-R6, the portal target is `<body>`,** as `Unlock`'s is.
- **P5a-R7, no wave under three months.** One or two bars make a block, not a shape, and the figures already say it. This replaces the plan's Review Focus 2 ("draws one bar").
- **P5a-R10, an unnamed era leads with its months.** On the shelf an unnamed era is titled by its leader, which in this list is always the artist itself. So an unnamed era leads with its months, and a named one with its name. The list shows six until "Show all".
- **P5a-R9, a key change keeps the deck.** When Artist options moves the details to a new key, the last details stay on screen until the new ones arrive. Nothing empties, and the entrance doesn't play again.
- **P5a-R8, no picture:** the initials on the entity's colour, as Home's frames. The deck, the picture and the record label share one identity: the artist's key, or a song's or album's artist's.

## What differs from Home's deck, and why

- **No transport row.** The dialog has nothing to step through or replay, and its entrance is not a moment.
- **The picture is 320px, not 420px,** because the dialog is at most 1040px wide. Type sizes follow the dialog's width (container queries), not the window's.
- **Copy:** "first recorded" and "last recorded" replace "First recorded … · Last recorded …". "unknown" replaces "Unknown" for hours, as on Home.

## Whole-phase review (Opus) and fixes

The review had no shell, so it read the code against a sibling worktree's copy of the old files. It found one medium and five low issues. All are fixed, each pinned by a test:

1. **Medium: a key change from Artist options emptied the dialog** and replayed the months' entrance (P5a-R9). The test was confirmed to fail without the fix.
2. **Low: songs were ranked against episodes under All content** (P5a-R2).
3. **Low: on this day turned a tie into different places.** Tied years now share a place.
4. **Low: the record's label repeated the picture to screen readers.** The record is now hidden from them.
5. **Low: a hidden heading showed with no wave under it.** It now renders only with the wave.
6. **Low: the 240-month window** is now noted under P5a-R2.

Tests were added for its gaps: an album, CJK and long names, a single listen, failed chapters, a non-UTC month boundary, and an episode's rank.

## Bundle (kB gzip)

| Chunk                | Before | After                            |
| -------------------- | ------ | -------------------------------- |
| Entry JS             | 84.38  | 84.42 (+0.04, within ±0.5)       |
| EntityDetails (lazy) | 5.34   | 8.64 + 2.12 css                  |
| Waveform (shared)    | in Home | 3.37 + 2.20 css                 |
| Home                 | 10.68  | 7.97 (loads Waveform)            |
| eras (shared)        | in LifeChapters | 2.52                    |
| LifeChapters         | 10.12  | 8.07 (loads eras)                |

Pages that import the dialog grew by about 0.1–0.2 each.

## Verification

- Gate: lint, types, format, 716 UI tests, 387 server tests.
- Headless Chromium against a scratch copy of the archive, at 1280px and 375px, dark and light. The views checked were:
  - Pearl Jam (gold, 36 months at number one);
  - 植田真梨恵 (CJK name, no picture);
  - "Stranger" (a song, silver);
  - "Lost Dogs" (an album, bronze with progress);
  - one month from Home's deck (a dated selection).
- No sideways scroll in any view.
- Motion: the entrance runs with motion on. Under the OS setting and under the app's choice, nothing runs in the dialog.
- The dialog's parent is `<body>`, never inside `.home[data-moment]`. Viewport shots show it reads as a dialog over the dimmed page.
- On the real archive, Pearl Jam's eras list the same 12 records Life chapters' shelf shows for it, out of 20.
- Artist options' fields keep their pill shape and accent colour after the portal.
- Escape and Close both return focus to the name that opened the dialog, at both widths and in both themes.
- The scratch copy's server tried a Spotify sync on its first starts, using the authorization copied with the archive. Every attempt was rejected: the last success was 2026-09-12. Sync was then switched off in the copy only.
