# Site motion: phase 2 notes (Moments)

What phase 2 built, decided and left different from mockups 02 and 07. The plan is `phase-2-plan.md`; its rulings P2-R1 to P2-R13 stand unless a line below changes them.

## What changed

**On this day as the Time Machine** (`OnThisDay.tsx`, `TimeMachine.tsx`, `time-machine.ts`, `useWind.ts`, `time-machine.css`)

- The deck on the left (sticky from 1000px) and the tower on the right; one column on phones, deck first.
- The deck is the kit `TapeDeck`. It shows:
  - the plate ("Time machine", "<date>, every year") opposite the counter, which rolls year by year
  - a label with the year, "N years ago today · names", the leader's picture and a stripe in `identityColor`
  - reels that rewind and wind
  - a controls row: the VU level at listens ÷ the busiest day with its reading, then Earlier, Later, "Rewind from today" and the "Wind to a year" slider. The slider's dots mark years with records, and rings mark blank years.
- The moment, once per visit:
  - the counter jumps to today, then rewinds a year at a time to the oldest year with records, within `MOMENT_MS`
  - the tapes slide into the rack
  - "Rewind from today" replays it
  - reduced motion (OS or app) jumps straight there
- The tower has one large `TapeSpine` per year since the first one with the date, newest first. Blank tapes read "No records on this date."
  - Each spine has the 28px year, its artists as detail buttons, a load button laid over it ("Load 2016 into the deck", with `aria-current` on the loaded year), the big count and "In the deck" tag at its side, and a level bar.
  - Spines enter from the left, so nothing widens the page at 375px.
- "In the deck: <year>" sits under the deck and says in words what is loaded: the line, then top artists and top songs with pictures. Their names open details scoped to that day.
- A polite live line announces each year a visitor loads.

**Milestones gets Certified unlocks** (`Unlock.tsx`, `unlock.css`, `unlock-seen.ts`, `unlock-story.ts`, `plaque-card.ts`, kit `Medal` and `Plaque`)

- **Seen set:** `localStorage["spotystats-milestones-seen:<content>"]`, under All history only.
  - The first run seeds every id silently.
  - Later visits queue the 3 newest unseen ids, strongest first, and seed the rest. A big import therefore never brings dozens.
  - Each card is marked seen as it shows; closing marks the whole queue.
- **The dialog** is portalled to `<body>` as a native modal `<dialog>`:
  - **Gold, silver and archive:** for 2s the record drops onto the `Turntable`, the arm swings, the `Medal` flips in and notes burst in its metal, the figure rolls, the bars rise, and the frame and lines arrive. Then the framed `Plaque` remains.
  - **Bronze and songs** open on the plaque, with the medal flipping in.
  - **Reduced motion** opens on a still plaque.
  - **Controls:** Skip, Close and Escape; Save image, Copy text, "See it in Milestones" and Done; and the queue line with "Next: <name>".
- **Save image** draws a separate 1080×1350 SVG card, loaded on demand, through the existing `favoritePng`.
- The dialog and its turntable, medal and plaque are a lazy chunk that loads only when a celebration opens.
- **On the page:**
  - Each year's headline record gets "▶ Replay", which opens its plaque titled "Certified".
  - This visit's new milestones wear a "New" pill.
  - The page's own arrival now uses `useMoment('milestones')`, with a Replay in the panel head, and it stays still when a celebration opened on load (one moment per visit).

## Rulings added while building

- P2-R1 revised, with the kit owner: spines are no longer inside buttons. Names are detail buttons in the spine body, and a separate load button lies over the spine, as 02 does. "In the deck" under the deck stays, for the loaded year's top songs.
- P2-R2 revised, with the kit fix: the plate, keys and scrub go in `TapeDeck`'s `plate` and `children` slots, so the deck is one unit. The meter's reading ("25 listens that day") sits beside the meter, `aria-hidden`.
- P2-R14: a replayed milestone's dialog is titled "Certified", not "New milestone", and never writes the seen set.
- P2-R15: Milestones gets the standard page Replay for its own arrival. It stays still while a celebration opened on load is up, and after it, until replayed.
- P2-R16: a song's place among peers is dropped from its plaque when `reached` holds the capped 100 song marks, since older peers may be missing. Peers are matched by key, not name.
- P2-R17: the unlock is a lazy chunk (bundle).

## Review

One whole-phase review (Opus) found 8 issues. All 8 are fixed in `265e0d6`, each with a test where one fits:

- focus dropping to the page when the show ended
- 29 February's "years ago"
- the glow outliving `MOMENT_MS`
- Save image text overflow
- New pills and the still arrival not lasting the session
- the first milestone ever being seeded silently
- a failed chunk taking the page down
- two tests that didn't test what they claimed

## Still different from the mockups, and why

**02 Time Machine**

- The meter sits on its own row above the keys at 540px, not beside them: the kit's controls row wraps when the keys can't keep 220px.
- The VU meter has no 0 and 100 marks and reads listens ÷ the busiest day (P2-R4).
- Blank years don't say "That November as a whole: …": that needs the month API (P2-R6).
- The tower's names are artists only, as in 02. Top songs live in "In the deck" under the deck, which 02 doesn't have.
- The panel keeps the app's mono uppercase sub line ("NOVEMBER 20 · TODAY · ALL HISTORY · MUSIC") rather than 02's sentence, to stay the same on both tabs.
- Spines don't flash as the tape passes them.

**07 Certified**

- The stage plays inside the plaque's own layout for 2s (P2-R8). 07 instead plays about 4.7s centred, then morphs (FLIP) into the plaque. The settled plaque matches.
- The turntable is the kit's 5:4 deck, not 07's square one. The medal shows the number on the coin and the tier on a pill, not "Gold" above "10K".
- Condensed figures: `font-stretch: 75%` has no effect, because the app loads only the opsz axis of Bricolage. Figures are wider than 07's.
- The equalizer's last bar is the kit's white head bar; 07's bars are all gold.
- The light-theme medal is darker, derived from the light `--tier-*` tokens (P2-R12).
- Not built (P2-R11): the Celebrations preference, the anniversary flap strip, an app-level trigger, and the record flying back into its year card.

## Bundle (kB gzip, `vite build`, before → after)

| Chunk                                       | Before | After | Change |
| ------------------------------------------- | ------ | ----- | ------ |
| Entry `index.js`                            | 83.93  | 83.93 | 0      |
| `Moments.js`                                | 5.84   | 10.91 | +5.07  |
| `Moments.css`                               | 2.85   | 5.98  | +3.12  |
| `Unlock.js` + `Unlock.css` (lazy, new)      | –      | 7.63  | +7.63  |
| `plaque-card.js` (lazy, on Save image, new) | –      | 1.66  | +1.66  |
| Shared kit chunk (JS + CSS, after kit fix)  | 3.53   | 4.36  | +0.83  |

Moments' growth is the Time Machine (TapeDeck, TapeSpine and the page) and Milestones' moment wiring. Splitting the two tabs into their own lazy chunks would halve what each tab loads; that's left as a follow-up.
