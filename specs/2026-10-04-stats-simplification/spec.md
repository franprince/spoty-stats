# Stats simplification

Status: Approved

## Authorization

The owner invoked `grill-with-docs` to improve and simplify stats. This session
authorizes design exploration and documentation. The owner confirmed every
decision on 2026-10-05; implementation planning may begin.

## Confirmed decisions

- Simplify the screens, navigation and explanations. The existing counting
  rules are outside the selected scope.
- Prioritize understanding how the owner's taste changes over time when
  opening the app, ahead of an overview focused on listening totals and
  favorites or a collection of pattern-discovery tools.
- Reduce the number of main navigation destinations while keeping the
  existing detailed tools accessible through secondary navigation or detail
  views. Feature removal is outside the selected scope.
- Artists are the main signal of listening evolution. Songs and albums
  provide detail for the selected period; genres remain a detailed tool.
- Start with the entire recorded history, with an easy way to focus on a
  more recent period.
- Use four main destinations: Home for the taste timeline, Favorites for
  rankings and exports, Explore for deeper analysis, and Your data for
  recorded history and archive management.
- Home uses a manual monthly timeline grouped by year. The latest recorded
  month is selected initially; the animated Stories player remains accessible
  as a separate workspace.
- The main measurement is each artist's share of the month's counted listens,
  using the existing event-share calculation. Absolute listen counts and
  measured listening time remain available in detail.
- Follow each month's leaders so a short-lived favorite remains visible. Keep
  the fixed whole-period artist landscape available in deeper analysis.

## Navigation structure

| Destination | Confirmed purpose | Existing capabilities to retain |
| --- | --- | --- |
| Home | Understand listening evolution | Manual monthly artist timeline grouped by year, selected-month detail and access to Listening stories |
| Favorites | Browse favorites and export recaps | Rankings, On repeat and weekly favorites |
| Explore | Inspect deeper questions | Insights and the six existing Explore tools |
| Your data | Inspect and manage the archive | Activity and all Your data tools |

Playback, entity details, comparisons, chapters, rediscovery, journeys, coverage,
context, metadata management and archive controls must remain reachable. Their
precise entry points and interaction with the main timeline remain open.
Keep the soundtrack video preview and MP4 export accessible as part of the
retained detailed tools.

## Secondary navigation

Confirmed by the owner on 2026-10-05.

| Destination | Secondary tabs and entry points |
| --- | --- |
| Home | Monthly timeline with selected-month detail; a Play as story button opens Listening stories at the selected month |
| Favorites | Top lists (Rankings plus Overview's top artists, songs and albums) · On repeat (including the soundtrack video preview and MP4 export) · Weekly favorites |
| Explore | Habits (Insights, daily rhythm and listening trend) · Compare eras · Life chapters · Rediscovery · Discovery journeys · Listening context · Stories |
| Your data | Activity · Import & backup · Library · Connections & artwork · Access & security · Coverage calendar |

- Weekly favorites becomes its own tab rather than a section of On repeat.
- The soundtrack video moves from Insights' monthly soundtrack panel to
  On repeat.
- Coverage calendar moves from Explore to Your data because it describes
  archive completeness rather than taste.
- Secondary tabs are addressable by URL so links and browser history restore
  them.

## Deferred decisions

None. Visual detail within the approved poster theme is settled during
planning and verified against the acceptance criteria.

## Overview and filter decisions

Confirmed by the owner on 2026-10-05.

- **Overview content is split.** Home shows a slim totals line for the
  selected month (counted listens, measured time and active days). The top
  artists, songs and albums move to Favorites, beside Rankings. The daily
  rhythm chart and listening trend move to Explore with Insights. Overview is
  removed as a destination; none of its information is lost.
- **Only Period stays visible.** Period is the only filter visible by default,
  as a chip with quick choices: All history, Last 12 months, 6 months, 28 days
  and Custom dates. Last 12 months is a new period choice that uses the
  existing period mechanism; it does not change counting rules. Content, Count,
  Window ends and Timezone move under More filters, which shows a badge when
  any of them differs from its default.

## Review decisions

Proposed in the 2026-10-05 project review and confirmed by the owner.

- **Month selection stays local to Home.** Selecting a month changes Home
  detail and month-scoped entity details only; the shared period used by
  Favorites and Explore stays unchanged. This resolves the third open decision.
- **Lean Home data.** Serve Home from a dedicated monthly summary (per-month
  counted listens, measured time, partial/supported flags, leaders, top albums
  and top songs, plus their artwork) and load the full Listening stories
  response only in the Stories workspace.
- **Visual form.** A year-grouped strip of month tiles, each showing the first
  leader's artwork and share; selecting a tile shows the month's leaders, songs
  and albums. A continuous line or stream chart suits a fixed artist set, which
  conflicts with following each month's leaders.
- **Evidence display.** Each month shows its counted-listen total; partial and
  unsupported months are visually distinguished and explained in plain
  language rather than hidden.
- **Ties.** Home extends the visible leaders to include every artist tied with
  the last displayed rank, with a reasonable cap.
- **Single Stories entry point.** Remove the duplicate sidebar and Overview
  heading links in favor of one entry from Home.

## Acceptance criteria

Confirmed by the owner on 2026-10-05.

- Opening the app without a `tab` parameter shows Home with the latest
  recorded month selected and every recorded month reachable, grouped by year.
- Each month's displayed shares equal the existing monthly event-share
  calculation for the same filters and timezone; unidentified credits remain
  in the denominator.
- Recording gaps, partial months and unsupported months are labeled and never
  shown as zero-listening months without explanation.
- Selecting a month shows its artist leaders, songs and albums; opening an
  entity shows details scoped to that local month without changing shared
  filters or timezone.
- Main navigation has four destinations on desktop and mobile; every existing
  tool listed under Navigation structure remains reachable, including Stories
  playback, soundtrack preview and MP4 export.
- Every tool reaches its location in the secondary navigation table, and
  secondary tabs restore from the URL and browser history.
- Every existing `?tab=` value resolves to its new location, and Rankings
  links keep their `kind` parameter.
- Home's initial request does not load the full Listening stories response,
  and its initial JavaScript does not exceed the current Overview's.
- Overview's totals, top lists, daily rhythm chart and listening trend are
  each reachable from Home, Favorites or Explore as decided above.
- Period is the only filter visible by default; More filters shows a badge
  when Content, Count, Window ends or Timezone differs from its default, and
  Last 12 months returns the same results as the equivalent custom range.
- Keyboard access, screen-reader labels, mobile layout, light and dark poster
  themes and saved timezone preference keep working.
- Existing counting rules and calculations are unchanged; server and UI tests
  pass.

## Existing behavior informing the design

- Stories already groups counted events by local calendar month. The monthly
  stage shows the first six monthly artist leaders and their shares of that
  month's counted events. Ties for first place are labeled as co-leaders, but a
  tie at the sixth place is cut by key order (`.slice(0, 6)`), not by rank.
- Each month carries artists, genres, origins and its six leading albums, but
  no songs. Song detail for a selected month needs new month-level data or a
  month-scoped entity-details request.
- A month is `supported` only when it is complete and has at least 40 counted
  listens on at least 7 distinct days. Shares from smaller months are valid
  arithmetic but weak evidence.
- The artist landscape instead follows the eight leading artists across the
  selected period and groups the remaining artists as Other. This describes
  lasting presence and can miss a short-lived monthly favorite.
- Measured listening hours are separate from event shares and cover only events
  with known measured duration. Changing the main display does not authorize
  changing either calculation.
- Counted listens need not be completed tracks or have measured duration.
  Monthly shares include unidentified credits in the denominator. The default
  music view describes artists; other content selections retain their existing
  source-credit and denominator rules with truthful labels.
- Monthly taste shifts and multi-month turning points have different sample
  requirements and meanings. Keep both available as detailed tools rather than
  treating their scores as interchangeable.
- Stories represents empty months as recording gaps, marks boundary months
  partial and returns at most the latest 240 calendar months. The current
  archive spans 2015-09 to 2026-09 (about 133 months, 213,744 observations),
  and 240 months reaches back before Spotify existed, so the limit does not
  restrict the full-history Home in practice. Home must still report the
  existing `truncated` flag truthfully if it ever applies.
- The Listening stories response also builds genres, origins, favorite
  timelines, turning points and a media gallery of up to 4,096 entries. Using
  it as the landing payload would undo much of the redesign's initial-load
  reduction.
- The coverage banner reports archive bounds in UTC dates, while the timeline
  uses local calendar months.
- `?tab=` links currently use `overview`, `rankings`, `insights`, `on-repeat`,
  `explore`, `stories`, `activity` and `data`; unknown values fall back to
  Overview. The page heading hardcodes a count of eight sections.
- Existing entity details accept independently scoped filters. Home can scope a
  detail view to the selected local month, intersected with any shared period,
  without changing shared filters or the selected timezone. Current Stories
  details use its broader selection, so Home must provide the appropriate
  month-scoped selection explicitly.

Sources: `src/server/listening-stories.ts`,
`src/components/listening-stories/MonthStage.tsx`,
`src/components/pattern-lab/TasteShifts.tsx` and `src/server/patterns.ts`.

## Existing constraints

Preserve source observations, the distinction between measured time, estimates
and unknown values, optional connections, privacy and existing archive features.
The app must remain usable without provider metadata. The currently approved
poster theme, keyboard access, mobile support and saved preferences are the
starting point for this discussion.

## Domain documentation

`CONTEXT.md` defines listening evolution as changes in recorded artists across
time, with songs and albums providing context, and defines counted listens and
monthly artist share. Its primary display uses the existing monthly
counted-listen share. Record an ADR only for decisions with a
meaningful reversal cost, non-obvious rationale and a genuine trade-off.
