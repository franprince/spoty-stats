# Listening graphs with motion and personality

Status: Done.

Authorization: The user asked for a plan for good-looking graphs that are fun to
watch with animations, and confirmed SpotyStats as the target. They clarified
additional questions: most-played genres, major taste changes, artists by country,
when a change started, and whether it lasted. They explicitly requested keeping
the original proposal and adding these ideas to it. This authorizes design and
planning. The user's subsequent instruction, “do all tasks in paralel,
coordinate with Astra”, explicitly authorizes implementation of the full
additive scope and parallel coordination by Astra. No deployment is requested.
The subsequent request to create a PR authorizes committing and publishing the
feature branch for review.

## Direction

Make the archive feel like a personal music documentary, with artist journeys,
body clocks, ranking races, musical eras and returns. Add the story of changing
taste: what dominated, when it changed and whether it endured. Keep the existing light
and dark themes, generous spacing, restrained sage/lavender/peach/blue palette,
and readable type. Each graph answers one question and offers one deliberate
way to watch its story unfold. Charts are useful immediately; playback is an
optional experience with pause, scrub and replay.

Use brief motion when values change and longer, user-started playback for
stories. Artist identity and color remain stable across views. Album or artist
artwork, when already cached, provides personality without making chart marks
hard to read. Numeric graphics stay geometrically honest. A linked timeline can
connect the original artist stories with genre shares, artist origins and the
evidence behind a selected turning point; each graph remains useful on its own.

## Existing foundations

- `src/components/Overview.tsx`: Recharts listening-hours area and hourly bars,
  currently configured with animation disabled.
- `src/components/pattern-lab/ArtistClock.tsx`: custom SVG showing an artist's
  hourly share against the archive baseline, with a full data table.
- `src/components/explore/DiscoveryJourneys.tsx`: monthly event counts, first and
  last counted appearances, saved artwork, and returns after 30 days.
- `src/video/SoundtrackVideo.tsx`, `SoundtrackStudio.tsx`, `SoundtrackPlayer.tsx`:
  working Remotion bar race, configurable preview, and deterministic MP4 export.
- Monthly soundtrack, taste shifts, coverage, shared days and boomerangs already
  offer real data for later visual treatments.
- `CatalogItem.genres` and catalog ingestion already support genre tags. The
  implementation audits coverage and reports it per month. This is an artist-tag view
  unless verified track-level tags are separately available.
- Current taste shifts compare artist-event distributions in consecutive
  calendar months, require at least 20 events in each, and skip missing months.
  They report distribution distance and the largest rise/fall; they do not
  locate change onset or establish persistence.
- Artist origin country is not in the current catalog model. The export
  `conn_country` shown by listening context is playback connection country and
  must never be reused as artist origin.

## Original proposed graphs — preserved

### 1. Artist journeys — the first release

Question: When did this artist become part of my life, and when did I return?

Show a clean monthly events timeline with cached artwork and direct labels.
Play moves a date cursor through a fully readable chart over about 12–20 seconds.
At a few substantiated moments, show a short annotation: first recorded event,
strongest recorded month, or return after a recorded gap. A month scrubber lets
the owner control the pace. Existing owner-written life chapters can add context
later, but private chapter notes never appear in a shareable export by default.

Expand the calendar axis instead of omitting inactive months. Existing journey
data does not establish monthly completeness: use “No artist events recorded;
archive completeness unknown” for empty months unless additional evidence is
available. No smooth line may imply measured listening across an unknown interval.

### 2. Body clock — a small, distinctive companion

Question: Which artists belong to my mornings, afternoons or late nights?

Keep the current 24-hour radial chart and accessible table. Morph its shape in
about 450 ms when switching artists; compare against the existing baseline.
Use one radial scale derived from all eligible artists of the selected content
type for a comparison, including their baselines. Update the selected name and
comparison labels immediately so the shape transition is clearly a change of
artist, not a historical change. A deliberate hour-by-hour scan
can spotlight counts and shares; stop after one pass. This is an aggregate of
recorded timestamps, never a reconstruction of one actual day.

### 3. Soundtrack premiere — enhance the existing race

Question: How did my favorites change?

Retain the existing race and export system. Add a small number of factual
milestones, such as a new leader in the selected ranking window or an artist
entering the displayed ranks. Labels, artwork and a readable date receive more
emphasis than decoration. Milestones must be derived from the same frozen
dataset as preview/export; existing summary snippets with different filters
cannot be spliced in. Additional first-appearance or return claims need their
own matching evidence. Keep both preview and export deterministic.

### 4. Musical eras — artist-share landscape

Question: What portion of my recorded listening did each artist occupy over time?

A stacked monthly area chart uses stable artist identities, a consistent group
of leading artists, and an explicit Other band. A moving cursor reveals each
month's ranking; selecting an artist emphasizes their band. Counts, shares and
hours are separate modes with explicit denominators. This needs complete monthly
artist distributions; the existing monthly leader summary alone is insufficient.
Prefer a fixed zero-baseline stack for readable quantities. No smoothing that
overshoots or generates negative shares.

### 5. Returns and connections

Question: What did I keep coming back to?

Animate the selected aggregate A → B → A pattern along a short path, explicitly
labeled as a pattern rather than an individual event replay. Existing boomerang
data contains counts and days, not individual event timestamps; an exact replay
would need a new bounded evidence response and is deferred. Use calendar arcs
only for supported return dates. Start from a user's selection and stop at the
end. Each graphic retains counts, dates and existing association/gap wording.
Avoid a constantly moving force graph or an invented genre/mood map.

## Additional graphs requested by the user

### 6. Genre landscape — what dominated my listening?

Pair a ranked genre list for the selected period with a monthly stacked-area
chart. Colored bands show how genre shares grow and fade; scrubbing time updates
the ranks and the contributing artists. Keep a fixed set of leading genres for
the whole view, plus Other and Unknown, rather than changing category identity
every month. Retain fine-grained source tags under a documented, versioned
mapping to broader families when a simpler view is needed.

Default to recorded event share. Offer measured listening time as a separate,
clearly labeled metric, with unknown-duration coverage shown. Avoid assigning a
whole event to every genre: normalize its allocation across supported artist
identities and distinct tags so stacked shares total 100%. Unresolved identity
or metadata contributions remain Unknown. This weighting rule is a proposed
design default, not a claim that artist tags describe every song accurately.

Genres added by a later metadata refresh must not masquerade as changes in the
listener's taste. Compare periods with one fixed catalog/mapping revision and
show time-varying classification coverage. Results describe history classified
using the chosen metadata snapshot, not historical provider labels.

### 7. Turning points — when did something really change?

Show a timeline of changes in artist listening shares, followed by genre shares
when metadata coverage is sufficient. Selecting a peak opens an aligned
before/after view and lists the artists/genres responsible for the difference.
Distinguish artist turnover within the same genres from a broader genre shift.

Use rolling distributions to explore candidate transitions; a previous
three-month baseline is an initial design default. Consolidate nearby candidate
peaks into one transition interval. Identify both abrupt and gradual shifts;
do not treat every unusual month or one-artist binge as a lasting new era.
Describe an estimated onset window and the first supporting observed period,
not an exact psychological date or a cause for the user's preferences.

Minimum evidence, calendar windows, coverage and detection thresholds must be
documented and calibrated against the archive before automatic era labels are
finalized. Require enough recorded events across distinct days, flag partial
periods, and withhold conclusions across missing or incomparable evidence.
Existing month-to-month distance is an exploratory signal, not a probability
that a meaningful change occurred.

### 8. Did it stick? — brief phase, new habit or comeback?

After selecting a candidate turning point, show genre/artist shares before the
transition and over the following months. Mark checkpoints at one, three and
six months, with a longer view when records exist. Compare the subsequent
distribution with the old baseline and the initial changed distribution.

Use explanatory labels such as brief phase, sustained shift, gradual return or
not enough later history. Labels must come from documented rules over several
adequately observed periods, rather than a single end point. A recent shift can
only be described as sustained through the last supported observation; future
persistence is unknown. Missing months break the evidence and are not zeroes.

Playback follows the post-change curve, adding each checkpoint as it is reached.
Keep a fixed scale so its apparent persistence is not a rescaling artifact.

### 9. Artist origins — where did my soundtrack come from?

Use a world map with proportional country marks and a linked country ranking.
Animate mark size and ranked values as the time cursor moves. Selecting a
country reveals contributing artists and their listening histories. Offer
recorded listening share and distinct artist count as separate measures.

Define country as sourced artist origin, with the source and meaning retained
(for example, a group's formation place). Do not silently mix origin, current
residence, citizenship, listener location and recording location. Country
assignment needs a separate verified metadata source, durable identity links,
an Unknown state, and owner correction support. Do not infer origin from names,
language, appearance or genre. Ambiguous/multiple origins remain explicit;
distinct-artist country counts may overlap and must not be shown as an additive
total. Any normalized listening-share allocation must state its weighting rule.

### 10. New favorites and changing loyalties

Question: Who or what became a favorite, when did it happen, and did it last?

Add a favorites timeline for artists and tracks. Follow rising ranks, mark
lead changes, and connect each milestone to its existing artist/track detail or
journey. These moments extend the original graphs and soundtrack race without
changing their priority.

Candidate story types:

- New number one: an artist or track becomes the most played in the chosen
  window, with the previous leader alongside it.
- Instant obsession: a recently first-recorded artist or track rises quickly
  and receives repeated listening across several days.
- Slow burn: an artist recorded much earlier gradually rises into the favorites.
- Comeback favorite: a former favorite returns to a leading position after a
  supported recorded absence or lower-share period.
- Rivalry: two favorites repeatedly exchange leading positions.
- Long reign: one favorite holds the leading position across consecutive,
  adequately observed periods.
- Passing phase: a sharp rise followed by a supported decline; show the peak,
  duration and subsequent evidence rather than judging the listener's taste.

Use an animated rank timeline: artist/track lines move between labeled ranks,
direct labels remain attached, and a brief spotlight marks a supported lead
change. Selecting a moment reveals counts, listening share, first recorded date,
the previous favorite and later checkpoints. Preserve ties as co-leaders; do
not invent a winner from alphabetical tie-breaking. Pair rank with values so a
small rank change is not visually presented as a large listening shift.

“Favorite” is a presentation label inferred from recorded listening, not an
explicit preference or proof of affection. Explain the ranking measure. Distinct
stories separate newly recorded music from familiar music newly reaching the
top. First recorded date is not a claim about first ever hearing the music.

Proposed default: compare rolling 28-day event rankings at weekly checkpoints,
with a separate measured-hours mode. Confirm evidence thresholds against real
coverage before issuing automatic milestone labels. Calculate ranks over the
full eligible population and follow existing artist/track grouping and skip
rules. Overlapping rolling windows are not independent evidence of persistence;
use the observed days and non-overlapping follow-up periods for lasting-favorite
claims. Sparse windows and incomplete history yield a qualified or pending
result. These are in-app story moments, not a request for scheduled notifications.

### Shared era timeline — connects the original and added graphs

A shared horizontal timeline connects the genre landscape, origin map and
turning-point evidence. Select an era, brush a period, or play through the
archive month by month. Playback can pause briefly at a few strong supported
changes and new-favorite moments, reveal what replaced what, then show how long
the new pattern held.

Era boundaries come from the change/persistence evidence, not decorative
segmentation. Suggested names describe the dominant observed artists or genres;
the owner can rename them. Separate tentative periods from supported sustained
eras. Keep owner-authored life chapters as optional context and never infer
causes or reveal private notes in an export by default.

## Delivery priorities

Preserve the initial proposed order: shared motion policy and artist journeys,
then body clocks, the existing soundtrack race, the artist-share landscape, and
optional returns/connections. The user's new ideas extend this proposal; they
do not replace or demote any original graph.

Add the analytical views in their dependency order alongside the original plan:

1. Audit metadata/time coverage and extend artist taste shifts with before/after
   and persistence evidence, plus new-favorite milestones from artist/track
   rankings. Keep the original artist journeys and clock work.
2. Add genre rankings and the genre landscape, with visible tagging coverage and
   documented attribution rules.
3. Add verified artist origins, the country map and linked ranking.
4. Connect original artist stories and all new views through a shared era
   timeline; reuse deterministic story data for later video-export enhancements.

## Motion and interaction rules

- Initial render is complete and readable. Do not delay data behind an entrance.
- Ordinary transitions target roughly 200–500 ms with gentle ease-out; data
  values do not bounce or overshoot.
- Story playback is explicitly started, has pause/replay and native keyboard
  controls, and never loops automatically. Scrubbing responds immediately.
- Only the active, visible story advances. Pause when its panel or document is
  hidden. Filtering or changing dataset cancels the previous animation.
- Reduced motion uses instant state changes and manual step controls with the
  same information. Honor the system preference and an app-level motion option.
- Keep axes stable within a comparison. Match ranks by persistent artist
  identity and clock shapes by hour; make artist selection changes explicit.
- Large archives use bounded aggregates; animation frames never trigger API
  requests or full-history aggregation. Reuse Recharts, SVG and Remotion.
- Tooltips work on tap; essential values also appear in labels or a table.
  Announce selections and completed steps, not every animation frame.

## Acceptance criteria

1. A design review can identify the question, units, time range and selected
   entity of every proposed graph without depending on animation.
2. Preserve the original first increment: a shared motion policy plus artist
   journey playback, followed by the clock. Additional change, genre and country
   views complement that scope and disclose metadata dependencies/unknowns.
3. Pause, replay, scrubbing, filter changes, hidden tabs and reduced motion have
   explicit behavior, including empty, one-month and sparse histories.
4. Source timestamps, timezone, skips, grouped identities and unknown durations
   retain existing meanings. First appearance means first in the archive.
5. Proposed visuals work in light/dark themes and at 360 px and desktop widths;
   labels never shrink into illegibility to fit a chart.
6. Existing soundtrack preview/export parity and data tables remain intact.
7. The motion study uses clearly labeled illustrative data. The original
   planning stage leaves app code, archive records and existing uncommitted
   edits intact; implementation proceeds under the subsequent authorization.
8. Change onset is an estimated observed interval; persistence conclusions are
   bounded by recorded follow-up and supported sampling. No causal or personality
   claims are generated from listening changes.
9. Genre weighting, country semantics, metric denominators, unknown values and
   metadata revision are explicit and consistent across synchronized charts.
10. A turning point opens inspectable evidence: dates, before/after artist and
    genre shares, change contributors, subsequent checkpoints and coverage.
11. Favorite milestones identify their ranking window, measure, evidence and
    ties; distinguish first recorded appearances, new leaders and returning
    favorites. Lifetime rankings alone cannot establish a current favorite.

## Spec refinement

Skipped by subsequent explicit execution authorization: the user requested
doing all tasks in parallel with Astra coordinating. That instruction supersedes
the optional pending refinement checkpoint. Preserve all agreed scope, produce
the implementation plan and proceed without asking for another approval.

## Remaining design assumptions

- Calm, polished motion is the default; energetic storytelling happens only
  after Play. The existing light/dark aesthetic remains the starting direction.
- Artist counts and monthly change signals provided the starting point. The
  implementation adds bounded onset/persistence aggregation, measured genre
  coverage and separately sourced artist geography.
- Journey counts/returns and clock data retain their original place in the
  proposal. The new analytical graphs are additive, as explicitly requested.
- New graph export formats are deferred. The current artist race already has a
  working video export pipeline to reuse later.

## Design review and motion study

- Created a separate, interactive artist-clock study with illustrative counts,
  a shared radial scale, artist selection, 450 ms shape transitions, one-pass
  comparison playback, pause/replay, and an hourly values table.
- Browser inspection confirmed the chart at desktop and 360 px widths in the
  active dark theme; playback advanced artists and stopped, Pause worked, and
  the hourly table expanded with the selected artist's values.
- Fixed an interaction-state echo that interrupted playback in the study and
  kept fractional percentage-ring labels precise.
- Inline JavaScript syntax, DOM references, unique IDs and literal markup were
  checked. Reduced-motion behavior is implemented in the study but was not
  separately exercised with a browser preference override.
- This validates a design example, not application performance or integration.
  Application code and existing uncommitted changes were not modified.

## Execution outcome

All additive graph streams are implemented locally. See [validation.md](validation.md)
for delivered behavior, verification, metadata limits and the screenshot-capture
limitation. The shared month timeline connects artist/genre/country distributions
and turning points; favorites and original stories retain independent playback.
