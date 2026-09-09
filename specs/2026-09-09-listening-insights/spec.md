# Listening connections and insights

Status: Done.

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

## Verification

- `bun run test`: 62 server tests and 18 UI tests passed, including 15 new insights tests.
- `bun run lint`, `bun run build`, and `git diff --check`: passed.
- Read-only real-archive check: 162,306 music events, 124 recorded months; insights aggregation approximately 1.3 seconds after caching repeated name normalization (approximately 5.4 seconds before). Cached report retrieval was under 1 ms in the measured run.
- Browser visual inspection unavailable: the browser tool reported “No browser is available”. UI interaction and rendering states were verified with Testing Library; no visual screenshot verification is claimed.
