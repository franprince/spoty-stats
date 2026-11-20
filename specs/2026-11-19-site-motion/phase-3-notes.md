# Site motion: phase 3 notes (Favorites)

What phase 3 changed, what still differs from mockup 03 and why, and the rulings behind it. The plan is `phase-3-plan.md`; the code is the source of truth.

## What changed

- **Kit: `Countdown`** (`src/components/motion/Countdown.tsx`, `countdown.css`, `useCountdown.ts`, `countdown-timing.ts`, `countdown-sound.ts`; gallery section at order 300).
  - `useCountdown` keeps the clock: the last entry up to #2, then a drum roll, then #1. It starts finished.
  - `Countdown` draws the lit stage:
    - a numeral that rolls (`Odometer`) and grows heavier toward #1
    - the entry's `Sleeve` flipping in from the crate
    - a blank sleeve shaking in the roll
    - #1 dropping in, its record waiting `'in'` its sleeve, then sliding `'out'` and turning
    - two sweeping beams, a vignette in the roll and a burst on #1
    - a rack: an `Equalizer` of real listens in dim tracks, lit with `lit` as entries are revealed (the newest is the head), with thumbnails and places
  - It sizes from its own width (a container query), so it fits a gallery tile and a phone.
  - An opt-in drum roll is synthesised with Web Audio. It is off by default.
- **Top lists** is the Countdown. In order:
  - the stage, with the artists, songs and albums switch
  - Replay, Skip to number one, the drum-roll toggle and progress
  - the latest week's #1, linking to Weekly favorites
  - the full chart: the top 20 in two columns, blurred until revealed, each row opening the details dialog
  - `Rankings`, unchanged, below
  - The mosaic, top songs and top albums are gone.
- **Once per import:** `useMoment('favorites-countdown:<revision>', stage, { scope: 'local', ready })`.
  - The revision is read once at mount, so a change made while the page is open never replays it.
  - Later visits open finished, with "Replay the countdown".
  - Reduced motion opens finished, with no Replay and nothing marked seen.
- **Weekly favorites** is "Weeks at number one", a dark flap tile holding:
  - the week's song on split flaps, one `Flaps` per word, capped at 40 characters
  - the artist and a fact line, with Earlier and Later, which flip the new title in with `Flaps enter`; the board's moment plays only on arrival
  - Replay
  - The week's `FavoriteCard` (poster, Save card and Spotify) sits beside the tile.
  - Below: the run of weeks (brackets over an artist's weeks in a row, only across consecutive weeks), tallies by artist, and the song with the most weeks.
- **On repeat** is looping tapes.
  - The selected song sits on a `TapeDeck`: the counter shows its listens, and the meter shows its share of the top song.
  - Its reels turn faster the more it was played: `TapeDeck turn`, 800ms a turn for the top song, up to 3.6s.
  - A rack of `TapeSpine`s holds the ten most-played songs, in their artists' colours, with listens at the side and a level bar of their share of the top song. Picking one pulls it out.
  - The cards to share, the Trio, the palettes and the soundtrack video stay below.
- **Podcasts & audiobooks:** the shows are a tape rack, one `TapeSpine` per show inside its expand button, with the measured time at the side and a level bar of its share of the longest show. The expanded show is pulled out. The tape is the button's description, so counts and time are read aloud.
- **Kit merge:** the final kit (`a468097`) is merged. Sleeve's `size` is now the case, so nothing passes 1.5×, and every loop on the Countdown stage reads `--kit-loop`.
- **Shared fixes:**
  - The global pill shape for buttons (`poster-ui.css`, specificity 0,2,1) rounded the chart rows and run tiles. They now use three-class selectors.
  - `favorites.css`, `weekly-favorites.css`, `on-repeat.css` and `spoken.css` joined the style guard (`OWNED`): no colour literals, no literal tile radii, nothing under 13px.

## Rulings

- **P3-1, mockup scope.** Mockup 03 covers Top lists and Weekly. Its On repeat ("Chart cards") and Spoken (left as is) gave way to the brief: looping tapes and a tape rack. The kit gallery was their visual reference.
- **P3-2, Rankings and details.** `Rankings` stays below the full chart, so search, pages, genres and decades survive. Chart rows open `EntityDetails` instead of the mockup's inline facts, which keeps exclusions and details within the selection.
- **P3-3, moment id.** The moment is the stage only. Its id carries the revision, not the kind. A kind switch shows the new kind's #1 dropping in, not a new countdown. Exclusions, groups and chapter edits bump the revision too, so "once per import" is "once per data change" (the kit owner accepted this).
- **P3-4, own clock.** The countdown runs about 15s, beyond `MOMENT_MS`.
  - `useMoment` supplies only "first time for this revision" and Replay.
  - Each step's entrance is a keyed `Sleeve enter` and an `Odometer roll`, the kit's way to animate on its own state.
- **P3-5, timing,** from the mockup: 400ms a step from #20 to #11, 720ms to #4, 1.4s for #3, 2.3s for #2, then a 2.4s roll. The record pulls out 700ms after the drop.
- **P3-6, no "months at #1".** The Favorites report has no monthly leaders (`insights=0`), and no server work was in scope.
- **P3-7, "replayed" means listens:** `report.tracks[].count`. `repeat_runs` lives in insights, which Favorites never loads.
- **P3-8, the weekly board.** The flap tile is the page's moment, played on arrival only; picking a week flips the new title in with `Flaps enter`. The week's poster card sits beside the tile, outside the moment.
- **P3-9, one colour per artist.**
  - Artists use their key.
  - Songs and albums use the key of the artist ranking entry with the same name, else the artist's name.
  - Weeks use `artist_key`.
- **P3-10, the numeral.** The loaded Bricolage has `wght` 200–800 and no `wdth`, so the numeral isn't condensed. Its weight runs from 260 at the bottom of the list to 800 at #1.
- **P3-11, no spoilers in the rack.** Unrevealed bars are unlit (`Equalizer lit`) and a cover dims their heights; their thumbnails stay hidden. The mockup shrinks those bars to stubs instead.
- **P3-12, the full chart blurs pending rows; it never hides them.** The status line tells screen readers that the full chart is below.

## What still differs from mockup 03, and why

- **No "months at number one" chip, and no "Longest run" detail.** There is no monthly leader series in the page's own API (P3-6).
- **The numeral isn't condensed.** No `wdth` axis is loaded (P3-10). At 375px it is 44% of the stage's width, so "20" and its sleeve fit.
- **Copy.**
  - Counts read "listens", as on Home, not "plays".
  - "Number one, all time" appears only over All history. A picked period says "Number one" and "The countdown", with the period's dates in the sub line.
  - The teaser says "Latest week at number one", since a past period's latest week isn't "this week".
- **Chart row details open the shared details dialog,** not an inline fact list (P3-2).
- **Replay replaces "Play the countdown".** It is the kit's `MomentReplay`, as on every page.
- **The rack's gap is the Equalizer's 3px,** not 8px.
- **On repeat and Spoken** follow the brief, not the mockup (P3-1).
- **Weekly.**
  - The flaps sit on the shell colour, so they stand out from the flap-dark tile.
  - Each word staggers on its own.
  - The run grid always has 12 columns.

## Bundle (kB gzip)

"Before" is the kit branch as phase 3 started (`85c3ea4`); "after" includes the final kit merge.

| Chunk           | Before | After | Change |
| --------------- | ------ | ----- | ------ |
| Entry JS        | 84.07  | 84.12 | +0.05  |
| Home            | 11.09  | 10.63 | −0.46  |
| Favorites       | 2.39   | 6.53  | +4.14  |
| WeeklyFavorites | 3.04   | 4.90  | +1.86  |
| OnRepeat        | 5.84   | 7.22  | +1.38  |
| SpokenContent   | 3.73   | 3.97  | +0.24  |

- Favorites now carries the Countdown, since Top lists renders without a lazy chunk.
- The shared kit chunks were re-split: Odometer went from 2.18 to 1.56, plus MomentReplay 0.82, Flaps 0.22 and TapeSpine 0.49.

## Verified

- Headless Chromium, against a copy of the archive (revision 81), at 1280px and 375px, dark and light:
  - the countdown at #8, in the roll and finished, compared side by side with the mockup's `?final=1`
  - weeks at number one, On repeat and Spoken
  - no sideways scroll on any of them
- Reduced motion: opens finished, with no Replay, no blurred rows and still beams.

## Whole-phase review (Opus) and fixes

The review found no blocker. Moment rules, StrictMode, unmounting, the existing features and the CSS guards all held. It raised eight findings, all fixed and pinned by tests:

1. **Focus fell to the page body** when Skip and Replay swapped, when a kind switch moved the switch in or out of the stage, and when leaving through the teaser.
   - The stage now has one button that reads Skip while counting and Replay after, with the kit's `kit-replay` look.
   - A kind switch refocuses the pressed button.
   - Weeks at number one focuses its heading when opened from the teaser.
2. **Number one was drawn for one frame before the count.** The countdown now starts in a layout effect, before the first paint.
3. **The revision-latch test could pass without the latch.** It now checks that the new revision stays unseen. A deliberate break of the latch was confirmed to fail it.
4. **Two Review Focus cases had no test:** Replay inside the opening moment, and a kind switch mid-count. Both are now covered, with focus.
5. **The first Replay on a finished page started the count twice** (two drum ticks). Replay now marks the count started. A deliberate break was confirmed to fail the test.
6. **Turning motion off mid-count kept counting.** It now lands on number one at once.
7. **Data honesty.**
   - A run that reaches the oldest of the 12 weeks the report keeps reads "at least N", in the teaser, the brackets and the facts.
   - A missing artist name reads "Unknown artist".
   - A tied #1 is announced as tied.
8. **The phone run tiles lost a specificity fight to the desktop rule.** They now get their left stripe.

Full gate after the fixes: lint, types and format are clean, and 576 UI tests pass.
