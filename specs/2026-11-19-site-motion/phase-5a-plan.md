# Phase 5a: details as a mini Now Playing deck — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The artist, song and album details dialog (`EntityDetails`, opened from every name on the site) reads as Home's Now Playing deck: lit header, its own waveform of months, its certification, the eras it led, its "on this day" appearances, and everything it shows today.

**Architecture:** `/api/entity` gains three small fields computed in the pass it already makes over the selection. The kit `Waveform` gains a `readOnly` variant. `EntityDetails` portals its `<dialog>` to `document.body` (R18) and renders a new `DetailsDeck` header plus tiles for the kept sections, styled by its own `details.css` (Home's `deck.css` loads with Home only and is `.home`-scoped).

**Tech Stack:** React 19, TanStack Query, plain CSS (container queries), Bun server, Vitest + Testing Library + user-event, `bun test` for the server.

**Spec:** `specs/2026-11-19-site-motion/spec.md` (Phases item 5, first bullet), `phase-1-notes.md` (R16, R17, R18).

## Global Constraints

- Visual target: Home's deck (`src/components/home/NowPlayingDeck.tsx`, `deck.css`), at 1280px and 375px, dark and light.
- No text under 13px. No sideways scroll at 375px. No colour literal or literal tile radius in new CSS (style guard `OWNED`).
- Reduced motion: every animation is off under both `@media (prefers-reduced-motion: reduce)` and `:root[data-reduce-motion]`.
- The dialog's entrance answers the open; it is not a page moment (no `useMoment`, no storage).
- Only the kit `Waveform` (read-only variant) and its gallery tile change in the kit.
- Copy follows Home: "counted listens", "measured hours", "N more to 1K" (R17).
- Outside All history: the tier shows, no next mark and no progress band (R16).
- Gate before each commit: `bun run lint`, `npx tsc -b`, `bun run format:check`, `npx vitest run`; plus `bun test tests/server` after server changes.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings (decided here)

- **P5a-R1, one server pass.** `/api/entity` adds `selection_events` (the selection's counted listens, the deck's share denominator), `months` (every local month from the selection's first to its last, with the entity's listens, measured time and chart rank) — computed in the filter pass it already makes. No new endpoint. Old cached payloads without them still render (fields optional).
- **P5a-R2, chart rank** is the entity's place among its kind that month by counted listens, competition-ranked (ties share a place), `null` in a month without listens. The chart peak is the best rank, the first month it was reached, and how many months held it.
- **P5a-R3, certification marks:** artists and albums take the artist marks (1,000 / 5,000 / 10,000, as Home's albums), songs the song marks (250 / 500 / 1,000, as Milestones).
- **P5a-R4, eras are fetched only when cheap.** Listening stories is 217 kB gzip (2.3 s cold). The eras show at once when Stories' query is already cached (Life chapters or Stories was opened); otherwise a "Find its eras on the shelf" button loads them. Artists only: a record's leader is an artist.
- **P5a-R5, on this day** reads `/api/on-this-day` (15 kB) with Moments' key. It holds each year's top three, so the copy says "in your top three on this date", never "listened on this date". Artists and songs only. Nothing shows when the entity never placed.
- **P5a-R6, the dialog is portalled to `document.body`,** as `Unlock` is. The two `html #root …` input rules become `html :is(#root, body) …`, keeping their specificity.

## Review Focus

1. A request for stories, chapters or on-this-day fails (strict test mocks throw): the dialog still opens, the section says it couldn't load, never "none".
2. An entity with one listen, or a selection of one month: the waveform draws one bar, no ticks collision, no NaN share.
3. A CJK or 60-character name at 375px: wraps inside the header, no sideways scroll.
4. ArtistOptions changes the target key: the header updates without replaying its entrance.
5. A song or album: no eras section, no artist-only copy.

---

### Task 1: `/api/entity` months, rank and selection total

**Files:** Modify `src/server/analytics/details.ts`, `src/server/analytics/engine.ts` (`details`), `src/shared/types.ts` (`EntityDetails`). Test: `tests/server/entity-months.test.ts`.

**Interfaces — Produces:**
- `export interface EntityMonth { month: string; events: number; measured_ms: number; rank: number | null }`
- `EntityDetails.selection_events?: number`, `EntityDetails.months?: EntityMonth[]`
- `buildEntityDetails(filters, kind, key, selectedRows, aliases, keyForTrack, resolveArtist, local: (t: number) => { day: string })`

- [ ] Test (bun): an archive with artist A (3 listens in Jan, 1 in Mar), B (2 in Jan, 5 in Mar), nothing in Feb → `/api/entity?kind=artist&key=a` has `selection_events: 11`, `months` = Jan `{events:3, rank:1}`, Feb `{events:0, rank:null}`, Mar `{events:1, rank:2}`; a tie gives both rank 1; a track's rank counts tracks.
- [ ] Implement: one pass keyed by the entity kind's own key (`keyForTrack`, `resolveArtist(row).key`, album key), tallying per local month; months filled from the selection's first to last local month.
- [ ] Run `bun test tests/server` (all pass, snapshots unchanged), gate, commit.

### Task 2: `Waveform readOnly` and its gallery tile

**Files:** Modify `src/components/motion/Waveform.tsx`, `waveform.css`, `src/dev/kit-gallery/sections/waveform.tsx`. Test: `tests/ui/waveform.test.tsx`.

**Interfaces — Produces:** `Waveform` props become a union: interactive (`selected: string | null; onSelect(key, how)`) or `readOnly: true` with optional `selected` (it only places the playhead and tag). Read-only: bars are `<span class="kit-wave-bar">` (gaps carry `data-gap`), the bars row is `role="img"` named by `label` and described by `describedBy`, no pointer handlers, no tab stop, `.kit-wave.is-readonly` (cursor default). Ticks, bands, tag, goal, playhead draw as before. The interactive path is unchanged.

- [ ] Tests: read-only renders no buttons and one `img` named by the label; tick text and band names are in the DOM; a gap bar has `data-gap`; `selected` moves `--at`. Existing waveform tests pass unmodified.
- [ ] Implement; CSS selects `:is(button, span).kit-wave-bar` and `:is(:disabled, [data-gap])` so both variants share one look.
- [ ] Gallery: a "Read-only" tile (mirrored, the same bars, a summary label). `kit-gallery.test.tsx` passes.
- [ ] Gate, commit.

### Task 3: the deck model (pure)

**Files:** Create `src/components/details/deck-model.ts`. Test: `tests/ui/details-model.test.ts`.

**Interfaces — Produces:**
- `detailsColor(kind, data: { key: string; artist: string }): string` — `identityColor(key)` for an artist, else `identityColor` of the artist name as Home's lists use (P3-9).
- `monthBars(months: EntityMonth[], color: string): WaveBar[]` — value = events, gaps disabled, a tick at each January and at the first bar, label "March 2019: 412 counted listens, number 1 that month".
- `numberOneRuns(months): WaveBand[]` — runs of rank 1, label "Number one", detail ", N months".
- `busiestMonth(months): EntityMonth | null`, `chartPeak(months): { rank: number; first: string; months: number } | null`.
- `certification(kind, events, allHistory): { tier: Tier | null; mark: number | null; next: number | null; progress: number | undefined; marks: readonly number[] }` (P5a-R3, R16: `next`/`progress` only over All history).
- `waveSummary(months, name): string` — "Counted listens per month, September 2015 to September 2026. Most in March 2019: 412."

- [ ] Tests for each, with the spec's marks (1,000/5,000/10,000; 250/500/1,000) and R16.
- [ ] Implement, gate, commit.

### Task 4: the deck dialog, portalled

**Files:** Create `src/components/details/DetailsDeck.tsx`, `src/components/details/details.css`. Modify `src/components/EntityDetails.tsx`, `src/poster-ui.css` (P5a-R6), `tests/ui/style-contract.test.ts` (`OWNED` += `details.css`). Test: `tests/ui/entity-details.test.tsx`; update `tests/ui/catalog.test.tsx` copy where it changed.

**Interfaces — Consumes:** Task 1 fields, Task 2 `readOnly`, Task 3 model. **Produces:** `DetailsDeck({ kind, item, data, query })`.

Layout (Home's deck at dialog scale, sized by container query on the dialog): a `--surface` tile lit by two radial washes of `--deck-color` and a blurred `aria-hidden` art copy; art square left (full width under 640px of dialog); kicker (Equalizer + "Artist"/"Song"/"Album" + `selectionLabel(query)`); the `h2#entity-title` name (display 800, `nameFit` for CJK and long names); the song's or album's artist and album; figures (share as `Odometer` hero "of your N counted listens", counted listens, measured hours); certification row (`Vinyl` with the art as label, tier ring, progress band over All history, `TierPill` with spoken words, "N more to 1K"); Spotify link; then the read-only mirrored waveform across the tile (playhead and tag on the busiest month, number-one bands) and a clock row (first recorded, last recorded, chart peak). Below the tile, the kept sections as `--surface-soft` tiles: catalog data, exclusion, track grouping, edition chooser, artist options, metadata controls, tracks, albums, plus Task 5's sections.

Entrance: the top rises and the wave unrolls from the left (`clip-path`) on insertion, 320ms / 900ms, both reduced-motion gates.

- [ ] Tests: the dialog's parent is `document.body` and it has no `[data-moment]`/`[data-paused]` ancestor when rendered inside `.home[data-moment=play][data-paused]` (R18); the heading names the dialog; share "11.0%" from 18,124 of 164,418; the waveform `img` and its summary; certification spoken text and "N more to 10K" over All history, none with `range=28d`; kept: first/last recorded, grouping notice, unmatched-track note, tracks list, Close.
- [ ] Implement; fix the `#root` selectors; widen the dialog to `min(1040px, 100% - 32px)`.
- [ ] Gate (all existing dialog tests pass), commit.

### Task 5: eras and on this day

**Files:** Create `src/components/details/DetailsEras.tsx`, `src/components/details/DetailsOnThisDay.tsx`; add to `details.css`. Test: `tests/ui/entity-details.test.tsx`.

**Interfaces — Consumes:** `readStories`, `readChapters`, `pressRecords`, `spineYears`, `FORMAT_NAME` from `explore/discography`; query keys `['listening-stories', query]`, `['chapters']`, `['on-this-day', query]`.

- [ ] Tests: cached stories → the eras the artist led listed (title, years, format, months); uncached → button, click loads them; stories failing → "Couldn't load the eras", not "none"; an artist that led none → says so; on-this-day appearance → "2019 · number 1 · 34 listens"; on-this-day failing or absent → no section, dialog still works; songs show no eras.
- [ ] Implement (requests start only after the entity arrives), gate, commit.

### Task 6: visual check, review, notes

- [ ] Headless Chromium, 1280 and 375, dark and light: Home's deck beside the dialog (artist with long run, CJK artist, song, album, a 28-day selection). No sideways scroll. Reduced motion.
- [ ] `vite build` sizes against the baseline (entry 84.38 kB gzip, EntityDetails 5.34 kB).
- [ ] One whole-phase Opus review; fix findings with tests.
- [ ] `phase-5a-notes.md` and a hand-over note in the shared notes folder.
