# 03 · Favorites · The Countdown

**Concept:** Favorites as a chart show. Your all-time top 20 counts down on a lit stage to a drum roll and a big #1 reveal.

**Pages:** Favorites › Top lists (stage and full chart), Weekly favorites (Weeks at number one) and On repeat (Chart cards).

**What moves:** The rank numeral rolls like an odometer and gets heavier near the top (wght 260 to 800). Sleeves flip in like records in a crate. An equalizer of the entries lights up one by one, with bar height set by plays. At the drum roll the digits spin, a blank sleeve shakes and the lights close in. Then #1 drops in, its record slides out and spins, and its bar shoots up. A split-flap board shows the weekly #1. The drum-roll sound is opt-in. With reduced motion there is no autoplay and nothing animates.

**Codebase:** a new `favorites/Countdown.tsx` and `countdown.css` replace the mosaic in `TopLists.tsx` and `favorites.css`, reusing `Artwork`, `identityColor` and `EntityDetails`. The flap board and the run go into `WeeklyFavorites.tsx` and `weekly-favorites.css`. `OnRepeat` `ExportCard` (`on-repeat.css`) takes the final-frame layout, still exported by `favoritePng`.

**Data:** ranks, plays and weekly picks already exist. Derived: share (plays ÷ 142,216), gaps, months at #1 and longest runs (from `months[].leader`), and weekly runs. Favorites also needs the monthly leader series.

**Effort:** M.

**Risks:** a 15-second autoplay gets old, so play it once per import. Unrevealed rows are blurred, not hidden. CJK flaps use system fonts.
