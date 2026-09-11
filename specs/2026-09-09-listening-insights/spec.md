# Listening connections and insights

Status: Done (including additional patterns).

Authorization: The user requested many creative relationships and interesting statistics. This covers implementation of a new Insights view and supporting local analytics.

## Outcome

Turn the listening archive into an explorable portrait of habits, connections and change. Add a dedicated Insights tab, using the existing date, content, duration and timezone filters.

## Scope and acceptance criteria

1. Show listening variety, repeat share, artist concentration, average measured event duration, and observed daily intensity with explicit denominators.
2. Show a weekday/hour heatmap and daypart favorites, using local source timestamps rather than assumed playback start times.
3. Show artist connections based on adjacent retained archive events within 30 minutes, with sample counts; never describe these as musical similarity or causation.
4. Show repeat runs and returns after at least 30 days without another recorded event for that track. Prior archive history informs returns and first observations, even outside the selected dates.
5. Show monthly artist leaders and discovery/revisit trends, plus artist breadth and most concentrated track favorites.
6. Preserve unknown measurements, zero-duration and partial events. No catalog or network dependency, no new account actions, no mutation of listening history.
7. Empty and sparse results explain their evidence requirements. Sorting is deterministic. Large archives use bounded displayed results and linear aggregation where possible.
8. Add meaningful server and UI tests; pass the repository test, lint and build commands.

Relationships use credited artist names and existing track identity rules. Archive gaps are not proof of silence. Filtered-out events must not create false adjacent connections or repeat runs. Mixed content types must not create cross-type relationships.

Ordered pairings and repeat runs also exclude tied timestamp groups and differing timestamp conventions. Artist pair identities use normalized credits, so case and whitespace variations do not split a pairing.

## Spec refinement

Declined: user said “go” after the offer; proceed with planning and implementation.

## September 9 continuation

Authorization: the user requested continuing with more unusual patterns, relationships and graphics. This extends the existing approved scope and retains the declined refinement choice.

- Artist body clocks: compare hourly event shares for up to 12 artists with at least 10 events against identified credits of the same content type. Show the peak hour and its baseline ratio; a circular chart must not average midnight and noon together.
- Shared-day attraction: among the 40 most recorded artists per content type with at least five active days, count overlapping local days. Require at least three shared days and display observed / expected overlap, where expected = left days × right days / all selected active days of that content type. Rank above-baseline pairs and show a selectable connection graphic. Describe this as association, not statistical significance or musical similarity.
- Taste shifts: compare artist event shares across consecutive calendar months of each content type, requiring 20 identified events in each. Use total variation distance (0–100%), show counts and largest gaining/losing shares. Missing calendar months break comparisons; boundary months may be partial.
- Boomerangs: count A → B → A artist triples only when all three events are retained, both edges meet existing adjacency rules, and A differs from B. Show counts and local return days. Ties, excluded rows, content changes, timestamp conventions and gaps must break triples.
- All graphics need text evidence, keyboard-accessible controls, theme support, sparse states and bounded output. Preserve grouping behavior and archive data. Add regression tests and run all repository gates.

## Continuation verification

- `bun run test`: 75 server tests and 32 UI tests passed, including six new server regressions and three new UI tests.
- `bun run lint`, `bun run build`, and `git diff --check`: passed.
- Read-only real-archive aggregation: 162,306 music events in approximately 1.7 seconds, producing 12 clocks, 12 shared-day pairs, 113 month comparisons and eight boomerang patterns. Additional pattern payload approximately 59 KB before compression. Full report timing was unavailable on the read-only archive because it has not yet received the existing track-grouping table migration; the application aggregator was measured directly without changing its schema or records.
- UI tests verified graphic evidence, artist selection, the hourly table, year/month/content controls, boomerang direction, stale-selection fallback, empty states and filter-preserving drilldowns. Browser visual inspection remains unavailable: CUA returned no browsers or apps. Responsive and themed CSS is implemented, but no screenshot QA is claimed.

## Previous verification

- `bun run test`: 62 server tests and 18 UI tests passed, including 15 new insights tests.
- `bun run lint`, `bun run build`, and `git diff --check`: passed.
- Read-only real-archive check: 162,306 music events, 124 recorded months; insights aggregation approximately 1.3 seconds after caching repeated name normalization (approximately 5.4 seconds before). Cached report retrieval was under 1 ms in the measured run.
- Browser visual inspection unavailable: the browser tool reported “No browser is available”. UI interaction and rendering states were verified with Testing Library; no visual screenshot verification is claimed.
