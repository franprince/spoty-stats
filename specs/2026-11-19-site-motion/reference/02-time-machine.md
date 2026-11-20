# 02 · On this day: Time Machine

**Concept:** On this day becomes a tape deck that rewinds through your history, beside a tower with one tape spine for every 19 November since 2015.

**Page:** Moments › On this day.

**What moves:** "Rewind from today" rolls the counter back from 2026, wrapping 0 → 9 like a mechanical counter. Reels spin up, then coast to a stop. Tape winds from right to left, so the packs show how much history lies before and after the year. Each passing year flicks the needle to its listens (zero when blank) and highlights its spine. The tape stops at 2016, ten years ago today: the needle swings past 97 and settles, and Pearl Jam's picture develops. Earlier, Later, the slider and the spines wind the same way. Reduced motion jumps straight there.

**Codebase:** `OnThisDay.tsx` splits into `TapeDeck` and `TapeTower` (replacing `ol.otd-years`). They reuse the Milestones counter, `Frame`, `identityColor` and `PanelDetails`. The deck gets a new `tape-deck.css`; the `.otd-*` rules in `moments.css` are rewritten.

**Data:** All from the summary. Blank years join that November's `months` row. Derived: weekdays from the calendar, years ago as 2026 − year, bars as listens ÷ 97 (the busiest day), the needle as raw listens on a 0–100 dial, and "8 of 11" as years with records since 2015.

**Effort:** M.

**Risks:** The deck repeats what the list says, so it is `aria-hidden`. Landing on the oldest year may not suit everyone. This slice has no tracks.
