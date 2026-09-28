# Animated listening graphs — implementation plan

Status: Done. Authorized by the user's instruction to execute all tasks
in parallel with Astra coordinating. Branch: `codex/animated-listening-graphs`,
based on freshly fetched `origin/main` at `b2106fc`.

## Parallel work and ownership

1. **Astra coordination and new graph UI:** freeze the shared response contract,
   coordinate two workers, build the new ListeningStories view, responsive
   styles, and navigation integration. Implement the artist/genre landscape,
   selected turning-point evidence, persistence checkpoints, favorites, artist
   country map/ranking and shared timeline using real bounded server data.
2. **Analytics worker:** own `src/shared/listening-stories.ts`, server
   aggregation/routes, artist-origin persistence, backup round trips and server
   regression coverage. Preserve canonical artist/track identity, skip and
   duration semantics; do not aggregate from truncated ranking lists.
3. **Original-graph worker:** own shared motion controls/hooks, artist journeys,
   fixed-scale body clocks, one-pass boomerang/return motion,
   and deterministic soundtrack-race milestones plus focused tests.
4. **Root integration/review:** own these planning documents, provider research,
   `src/shared/world-map.ts`, `src/server/artist-origin-lookup.ts`, its tests,
   final integrated review, quality gates and browser checks.

Workers share this checkout and have disjoint file ownership. Contract changes
must be communicated before dependent edits. The implementation authorization
excluded deployment and publication. The subsequent user request, “create a PR”,
authorizes committing this feature, pushing its topic branch and opening a pull
request. Deployment and merging remain outside that request.

## Interfaces and evidence

- New authenticated `GET /api/listening-stories` returns a bounded typed report
  using existing filters and canonical statistical observations.
- Sourced origin mappings use protected owner mutation routes and persist in
  full portable backups. Country data is artist metadata; `conn_country` is
  explicitly excluded. Unknown and ambiguous metadata remain visible.
- An optional explicit MusicBrainz candidate search returns ID, name, ISO2
  countries, source URL, description and geographic meaning. Selecting a
  candidate saves owner-reviewed metadata. Requests are fixed-host, bounded,
  cached and rate-limited; the archive is not uploaded or batch-enriched.
- Bundled Natural Earth geometry supplies a compact offline world map and
  country labels/points with provenance and no runtime mapping-service calls.
- Genre shares normalize attribution, show Unknown and document current saved
  metadata classification. Time-based rankings only use measured durations;
  unknown durations are counted and disclosed separately.
- Turning points compare adequately observed consecutive periods with a
  historical baseline. Keep thresholds and before/after denominators visible;
  recent or sparse follow-up cannot establish persistence.
- Favorites distinguish first recorded appearance, first lead, return and long
  reign. Handle ties, source gaps, changing rank windows and canonical groups.

## Sequence and acceptance coverage

| Milestone | Outcome | Acceptance criteria |
| --- | --- | --- |
| Contracts and audit | Canonical shared report, explicit metrics/evidence and metadata provenance | 1, 4, 8, 9, 10, 11 |
| Original graphs | Artist journey/clock/returns motion and existing race enhancements | 2, 3, 4, 5, 6 |
| Analytical graphs | Artist/genre landscapes, change onset/persistence and favorites | 1, 3, 4, 5, 8, 9, 10, 11 |
| Artist geography | Sourced country editor/search, accurate map, rankings and unknown states | 1, 4, 5, 9 |
| Integrated story | Linked timeline, period selection, playback, accessible static equivalents | 1, 3, 5, 6 |
| Verification | Focused evidence regressions, existing gates and browser checks | all implemented criteria |

## Validation

Use focused server regressions for normalized genre totals, unknown metadata,
artist/track merging, skips, incomplete periods, change persistence, new-favorite
classification and authenticated origin mutation/backup behavior. Test provider
lookup with injected responses, not live personal artist queries.

Use focused UI checks for meaningful interaction behavior: selection/scrubbing,
pause/replay, reduced-motion policy, empty/sparse states, genre/country coverage
and route integration. Verify soundtrack frame parity and milestone evidence.

Once integrated, run the repository's required test/lint/build gates and the
deployment persistence checks as applicable. Visually inspect populated and
empty screens with a disposable fixture database, including mobile width,
themes, chart legends and playback. Never run the app against the personal
archive merely to render a preview. Record actual results and limitations in
`validation.md` before marking the task complete.

## Initial read-only audit

The local archive copy has 182,980 effective music rows across 133 UTC months
(2015-09 through 2026-09), each with at least 20 rows before final statistical
filtering. Its catalog has 61 artist profiles; 46 contain genres, covering 49
distinct tags. Approximate unambiguous name matching finds 70,394 tagged rows.
These are planning inputs, not canonical grouped coverage metrics; exact app
coverage must use the implemented identity resolution and filters.

## Data sources

- MusicBrainz API: <https://musicbrainz.org/doc/MusicBrainz_API>
- Artist-area semantics: <https://musicbrainz.org/doc/Style/Artist>
- Request limits: <https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting>
- Natural Earth: <https://www.naturalearthdata.com/about/terms-of-use/>
