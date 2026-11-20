# 05 · Discography

**Concept:** eras as a shelf of records; pull one and it plays, a groove per month.

**Page:** Explore › Life chapters, linking to Compare eras.

**Motion:** a spine flies out and opens into its sleeve. The disc slides onto the platter and spins (33⅓ rpm, or 45 for singles). The needle tracks inward, lighting each month's groove as the readout and tracklist follow. Spine thickness is era length; groove arcs are leader share. Replay reruns it; reduced motion shows the finished state.

**Era rule:**
1. Consecutive months with the same leader form a run (UEDA MARIE counts as 植田真梨恵).
2. A 1–2 month detour between same-artist runs, where either run is 3+ months, folds in as a feature. The longer run wins ties.
3. A run of 3+ months is a record. Leftover short runs become singles, or compilations when they sit next to each other.

Result: 11 records summing to 142,216 listens. Leader plays = listens × share over months led (approximate).

**Codebase:**
- `LifeChapters.tsx` becomes the shelf, with new `Shelf.tsx` and `Turntable.tsx`. `.chapter-*` styles in `explore.css` move to `discography.css`; `Explore.tsx` still mounts it.
- Naming a record uses the existing chapters POST and DELETE.
- Compare pre-fills `CompareEras` `periods`.
- Covers use `Artwork`.

**Data:** monthly leaders from `HomeMonth.leaders` (`/api/home-timeline`) plus art; no new endpoint.

**Effort:** M.

**Risks:**
- The era rule is a heuristic, and the alias belongs in artist groups.
- Long eras produce long tracklists.
- Vertical CJK spines need testing.
