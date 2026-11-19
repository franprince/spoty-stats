# Moments page, Home selection summary and right-sized milestones

Status: Implemented

On November 19, 2026 the owner looked at the opened Milestones panel and asked
whether these were "stats for ants". Two problems came out of it:

- **Milestones are dominated by song marks.** In the owner's archive, 538 of
  592 reached milestones are songs, and 476 of those are a song's 100th
  counted listen (40 to 90 a year since 2020). The server keeps only the newest
  100 milestones of every kind, so song marks push every older headline
  milestone out: the list stops around September 2025, and the 100,000th
  listen (2022) and the first artist to 10,000 listens (2018) never show. The
  opened panel becomes a column several times taller than the rest of Home.
- **The period selector looks broken on Home.** The server does cut Home's
  months to the period, but Home opens on the latest month, every rolling
  period ends today, the week cards show the latest weeks, and both panels read
  full history by design. Only the month strip changes, below the tall panels.

The owner decided:

- **Rule:** everything counts lifetime by default; when a period is picked,
  only data from that period is counted. This applies to Home and to the new
  page.
- **On this day and Milestones move to their own page.**
- **Home opens on a summary of the selection** (approach A below).
- **Milestones are right-sized** as recommended: song marks start at 250,
  headline milestones are never capped, and the Next bars fill from the
  previous mark.

Nothing here changes what a counted listen is (skip rules, exclusions, artist
groups and track groups stay as they are).

## Goals

1. Home opens on the selection: who led it, their share, the next leaders, the
   records and the songs, counted over every listen in the selection. With the
   default selection (All history) that is the owner's lifetime.
2. A new **Moments** destination holds On this day and Milestones as two
   sections. Both follow the selection like every other page.
3. Milestones show round numbers worth seeing, and every headline milestone in
   the archive stays reachable.

## Non-goals

- No new counting rule, provider data, Spotify scope or outbound request.
- No redesign of the month view beyond what is listed here.
- No Moments teaser or link panel left on Home (author's call: the owner said
  "move both"; adding one back is a later request).
- Week cards are unchanged: they already follow the selection.

## Anti-goals

These would make the work a failure even if it technically works:

- A period selector shown on a page where changing it changes nothing visible.
- A milestone list where song rows outnumber everything else by an order of
  magnitude, or where older headline milestones silently disappear.
- Summary figures that are approximations. Totals, shares and rankings in the
  summary must be exact counts over every counted listen in the selection.

## Approaches

| | Approach | Trade-off | Outcome |
| --- | --- | --- | --- |
| A | `/api/home-timeline` also returns a summary of the whole selection, shaped like a month; the existing month view renders it with month-only parts hidden | One request, exact numbers, reuses the existing hero and card rows | **Chosen by the owner** |
| B | A separate summary request and a new component designed for long spans (for example a top-10 list or a year-by-year breakdown) | More room to design, but more code and a second wait on Home | Not chosen |
| — | Add up the months on the client | Months keep only their top 6 artists and top 5 songs, so totals and rankings would be wrong | Ruled out |
| — | Use `/api/report` rankings | Home deliberately avoids waiting on the slow dashboard report | Ruled out |

## Design

### Home: the selection summary

**Server.** `HomeTimeline` (`src/shared/home-timeline.ts`) gains a `summary`
computed in the same pass as the month buckets in
`src/server/home-timeline.ts`:

```ts
export interface HomeSummary {
  events: number;
  measured_ms: number;
  measured_events: number; // zero means measured time is unknown
  active_days: number;
  months: number; // local calendar months with at least one counted listen
  leaders: StoryValue[]; // top 6 plus ties at 6th, capped at 10
  songs: HomeSong[]; // top 5, music only
  albums: StoryAlbum[]; // top 6
}
```

- It counts **every** counted listen in the selection. The existing 240-month
  window limits the `months` list only, never the summary.
- Leaders, songs and albums use the same limits, tie rule, sort order, share
  definition (an artist's counted listens divided by all counted listens in
  the selection, unidentified credits kept in the total), hidden-artwork rule
  and media keys as a month. Media for summary entities is added to `media`.
- An empty selection returns a summary with zero totals and empty lists.

**Client.** `Home` opens on the summary instead of the latest month.

- The month strip ("Who led each month") shows no selected month while the
  summary is open. Selecting a month opens the month view exactly as today.
- The month view gains a control that returns to the summary, labelled with
  the selection (for example "Back to All history", "Back to 2023").
- Changing any filter returns Home to the summary (the existing reset on query
  change already does this).
- The accent colour follows the summary's leading artist while it is open.
- If no month has listens, the existing empty state shows instead.

**What the summary shows.** The same layout as the month view:

- Eyebrow: the selection label, then "Your leading artist" or "Joint leading
  artist". Selection labels in sentences and headings are "All history",
  "Last 12 months", "Last 6 months", "Last 28 days", a calendar year, or the
  custom range, sharing the year and custom-range logic of `periodSummary` in
  `src/components/filters/PeriodControl.tsx`. In the middle of a sentence the
  selection reads as a phrase ("your whole history", "the last 12 months",
  "the last 6 months", "the last 28 days", "2023", or the custom range), for
  example "The records behind your whole history" and "Counted within the last
  12 months: totals start on …"; labels stay for the eyebrow, "Back to …" and
  heading lines. The Period control's own button
  keeps its shorter wording ("6 months", "28 days"), because "Back to 6
  months" or "within 28 days" reads badly (changed during planning).
- Figures: the leader's share and "N of M" listens.
- Totals line: counted listens, measured hours (or "measured time unknown"),
  active days.
- The other leaders, the records and the top songs as card rows.
- Opening an artist, album or song shows its details scoped to the selection.

Hidden on the summary because they only make sense for one month: the
months-in-a-row count, **Play as story**, **Save card**, life-chapter and era
names, and the partial-month or few-listens notes. No heading or note on the
summary says "month". The Home footnote's share definition says "in the
selection" while the summary is open and keeps today's wording for a month.

### Moments: a new destination

- `Destination` gains `moments`, label **Moments**, placed second: Home,
  Moments, Favorites, Explore, Your data. Description: one line in the style
  of the others, for example "Dates and round numbers from your listening."
- Sections: `on-this-day` (**On this day**) and `milestones`
  (**Milestones**). Default section: `on-this-day`. Each section has a hint
  and a lucide-react icon like the other sections.
- `?tab=moments&section=milestones` style links work through the existing
  `parseLocation`/`locationSearch`.
- The phone bottom bar (`src/shell.css`, currently a four-column grid) holds
  five destinations and fits a 375px-wide screen without horizontal scroll or
  overlapping labels. Icons and labels both stay; labels may get smaller but
  stay readable.
- The Period control shows on Moments, because both sections now follow it.
- Each section renders the **opened** layout of today's panel directly. The
  collapsed card form and its Show details / Show less toggle are removed,
  along with any code only they used. Each section keeps its own error
  boundary.
- Home no longer renders `HomePanels`.

### Both sections follow the selection

- `/api/on-this-day` and `/api/milestones` read
  `analytics.exploreData(filters)` with the request's period, content, minimum
  duration and timezone. `fullHistory` no longer applies to them.
- The analytics cache request normalization
  (`src/server/analytics-cache/request.ts`) keeps `range`, `anchor`, `from`,
  `to` and `minimum_ms` for these two paths so different selections never
  share a cache entry. They stay clock-dependent as today (On this day without
  a `day`; Milestones always, for anniversaries), and also whenever a rolling
  range is selected.
- The client sends the full filter query for both, not only content and
  timezone (`panelQuery` in `src/components/home/panel-query.ts`). The
  "wait for the timeline first" gate is no longer needed on their own page.
- The minimum-duration filter applies like everywhere else (author's call: the
  owner's rule is that the selection limits what is counted, and minimum
  duration is part of the selection).
- Opening an artist or song from either section shows its details scoped to
  the selection, so a detail never contradicts the row it came from. On this
  day's per-day details keep their one-day range, which always lies inside
  the selection, with the selection's other filters (author's call).
- Both responses change shape, so `ANALYTICS_VERSION` in
  `src/shared/analytics-cache.ts` moves from `analytics-load-v6` to
  `analytics-load-v7`, which keeps stale cached answers from being served
  after a deploy (author's call).

### On this day with a period

- Only years inside the selection appear (the existing "years before the
  day's year" rule still applies on top).
- `first_day` is the first counted local day in the selection.
- When a period is picked and the date has no records, the empty message names
  the selection, for example "No records on November 19 within the last
  12 months."
- The default day stays today and day stepping is unchanged; neither is
  clamped to the selection (author's call). With a past calendar year picked,
  the page shows that date in that year. With the current year picked there
  is no earlier year, and the empty message says so.

### Milestones

**Rules** (`MILESTONE_RULES` in `src/shared/milestones.ts`):

- `song: [250, 500, 1000]`. The 100 mark is removed.
- The `kept` cap stays at 100 and applies to **song milestones only**. Every
  archive-listens, measured-hours and artist milestone is always returned.
  `total` counts every song milestone reached, kept or not, and the "Showing
  the latest N of M" note refers to song milestones and says so.
- `shown` existed only for the collapsed card and is removed with it. The page
  renders every returned milestone, grouped by year with songs grouped by the
  count they reached, as the opened panel does today. On the owner's archive
  that is about 54 headline and 62 song milestones in total.
- Archive-listens, hours and artist thresholds are unchanged, and they are not
  scaled down for short selections.

**With a period:**

- Counting starts at zero at the selection's first counted listen. "1,000th
  counted listen" means the 1,000th inside the selection; a song reaching 250
  means its 250th counted listen inside the selection; hours count measured
  time inside the selection.
- A note under the page lead states the window when a period is picked, for
  example "Counted within 2023: totals start on Jan 1, 2023."
- **Coming up** (anniversaries) and **Next** only make sense for the whole
  history. When the period is anything other than All history the server
  returns `upcoming: []` and `next: null` (`next` becomes nullable in the
  type), and the page shows one line saying both appear on All history.
  Content and minimum duration do not hide them: with All history they still
  describe the whole history of what is counted.
- Every count in the response (`events`, `measured_ms`, an anniversary's
  `events`) means counted within the selection; the field names stay.
- Short selections often reach nothing. The empty message names the selection.

**Next bars.** `next.listens` and `next.hours` also carry the previous
threshold (`from`, 0 before the first). A bar fills by progress since `from`
divided by `threshold − from`. Example from the owner's archive: 167,361
counted listens toward 200,000 fills 35%, not 84%.

### Documentation

`README.md`, `FUNCTIONAL_SPEC.md`, `TECHNICAL_SPEC.md` and `CHANGELOG.md`
describe Home's panels, full-history reading and the old song thresholds;
update them to match. Add this spec to `specs/INDEX.md` and set its status
when implemented.

## Acceptance criteria

1. With All history, Home opens on a lifetime summary whose totals equal the
   counted listens, measured time and active days of the whole selection, and
   whose leaders, songs and albums match a direct count, ties included.
2. Picking Last 12 months, 28 days, a calendar year or custom dates changes
   the summary's figures and rankings to that selection; the strip lists only
   its months.
3. Selecting a month opens it as before (run, story, card and names intact);
   the back control returns to the summary; changing the selection returns to
   the summary.
4. The summary never shows the run, story button, share card, chapter names or
   month notes, and none of its headings says "month".
5. The nav shows five destinations in the stated order on desktop and phone;
   at 375px wide the bottom bar has no horizontal scroll and labels do not
   overlap.
6. Moments → On this day and Moments → Milestones render the opened layouts
   with no collapse toggle; Home no longer shows either panel.
7. Changing the period on Moments changes both sections' answers, and two
   selections never share a cached answer.
8. Song milestones start at 250; every headline milestone in the selection is
   returned regardless of how many song milestones exist.
9. With a period, Milestones counts from the selection's first listen, hides
   Coming up and Next with an explanatory line, and states the counting
   window.
10. Next bars fill from the previous threshold.
11. Existing server and UI tests pass; new behaviour has tests (UI tests drive
    interactions with user-event, using fireEvent only for image errors and
    range inputs, as the project already does).

## Left to the builder

- Exact copy within the rules above, icons, hints and CSS details.
- Whether panel components move to `src/components/moments/` or stay where
  they are, and how shared pieces (`Frame`, `PanelArt`, `PanelDetails`) are
  imported.
- How `MonthDetail` is generalized for the summary (a prop, a wrapper, or a
  shared inner component), as long as the month view's behaviour is unchanged.
- Test organization.
