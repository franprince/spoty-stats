# 01 Home: Now Playing

**Concept.** Home's lifetime summary becomes a now-playing deck: the leading artist is the track, and every month since 2015 is its waveform and scrubber.

**Changes.** Home only: the hero becomes the deck, "Also leading" becomes Up next, albums a turntable shelf. The waveform replaces the strip as month picker.

**What moves.** On load, or on Replay, a playhead sweeps from 2015 to the last listen. Bars rise in each month leader's colour, and an odometer counts cumulative listens to exactly 142,216. At "now" the share rolls in and a dotted track runs to a 150,000 flag ("−7,784"): history's remaining time. Small loops stop for Pause motion and reduced motion.

**Codebase.**
- `LeaderDetail.tsx` → `NowPlayingDeck`, `Odometer`
- `MonthStrip.tsx` → `Waveform` (roving tabindex, arrows, pointer scrub), which sets the existing `picked`
- `home.css`, plus a new `deck.css`
- Glow comes from `identityColor` and a blurred `aria-hidden` art copy. There are no canvas reads, so CORS doesn't apply.

**Data.** All available.
- Derived: cumulative listens, queue gaps, and pace (the Sep 2025–Aug 2026 mean of 1,733 a month, so about 4½ months to 150,000).
- Album tiers reuse the artist marks (1,000/5,000/10,000), and songs reuse 250/500/1,000.
- Album and month-leader art come from home-timeline.

**Effort.** M.

**Risks.**
- Bars are about 1px wide on phones. Scrubbing works, but exact taps are fiddly.
- The gold records may overlap with #7.
- The pace could read as a promise.
