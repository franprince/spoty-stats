# 07 · Certified: unlock moments

**Concept:** a milestone is certified like a gold record: the equalizer tops out, the record drops onto a turntable, the needle lands, the tier medal flips in and notes burst in its metal, then it settles into a framed plaque to keep or share.

**Pages:** an app-level dialog the first time a new milestone is seen; Moments › Milestones gains a Celebrations control and Replay on each year's record. Anniversaries arrive quietly as a split-flap strip on the day.

**Motion and meaning:** filling bars mean the goal completes. The drop and needle say it's yours, playing at 33⅓ rpm. The medal names the tier in words. The record slows to the headline badge's turn, and Done flies it into its year card. Gold, silver and archive get the full show; bronze and songs get the card. Reduced motion shows a still card.

**Code:** new `moments/Unlock.tsx` + `unlock.css` (dialog, one cancellable timeline, plaque) reusing `Odometer`, `EQUALIZER_BARS` and `tierOf`; foil tokens in `moments.css`; `AnniversaryStrip.tsx` reuses `Flaps`; Replay in `MilestoneYear.tsx`.

**Data:** `/api/milestones` already returns `reached`, `upcoming`, `media`. Plaque lines derive from `reached` (second artist to 10,000, after Pearl Jam; 602 days from 5,000). New: a seen set keyed by `Milestone.id`, and the celebration preference. The 150,000th listen isn't reached (7,784 to go), so the demo uses the 100,000th.

**Effort:** M.

**Risks:** first launch or a big import could fire dozens of unlocks, so seed seen ids silently and queue only recent marks. Imports can re-date ids.
