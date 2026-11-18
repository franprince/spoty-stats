# Backlog features: rankings, Home, context, sessions, spoken content and backups

Status: Implemented

On November 18, 2026 the owner asked for a review of the app and a list of
possible features, then asked for that backlog to be built with subagents. Each
feature was built on its own branch, reviewed, and merged into
`claude/charming-volta-ir1rw4`. Nothing here changes an existing counting rule,
adds a Spotify scope, or makes an outbound request.

## Scope

| # | Feature | Where |
| --- | --- | --- |
| 1 | Full rankings with archive-wide search | Favorites → Top lists |
| — | Track-length estimate for unmeasured listens | Favorites → Top lists |
| 2 | Calendar-year choice | Period picker |
| 3 | On this day | Home |
| 4 | Milestones and anniversaries | Home |
| 5 | Month share card | Home → month detail |
| 6 | Installable app (manifest and icons) | App shell |
| 7 | How plays started (chosen vs. continued) | Explore → Listening context |
| 8 | Estimated listening sessions | Explore → Sessions |
| 9 | Album runs | Explore → Sessions |
| 10 | Places and devices over time | Explore → Listening context |
| 11 | Genres and Decades | Favorites → Top lists |
| 12 | Life chapters and era names on the timeline | Home |
| 13 | Scheduled backups | Server, Your data → Import & backup |
| 14 | Podcasts & audiobooks | Favorites |

The review also corrected documentation that had drifted from the code.

## Acceptance criteria

- **Rankings.** Every ranked artist, track and album in the selection can be
  paged (50 per page) and searched on the server. A searched entry keeps its
  rank in the full ordering. `/api/report` still returns its 100 leaders from
  the same computation.
- **Estimates.** A ranking row with unmeasured listens and known track lengths
  shows a labelled track-length estimate. It is never added to measured time and
  never affects order. With neither value the cell says Unknown.
- **Year.** One control selects any calendar year from the first to the last
  recorded year. It is the existing custom range, so counts are unchanged, and
  it adds no request. Edge years are marked partial and the current year "so far".
- **Home panels.** On this day and Milestones read full counted history, load
  after the timeline, fail independently of it and stay compact (about 200px at
  1280px, about 420px stacked at 320px). A date without records is "no records".
  Wording is "first recorded", never "first heard".
- **Month card.** A 1080 × 1350 PNG in the style of the existing recap cards,
  from data already in the timeline response. Partial and low-evidence months
  say so. Chapter titles and notes never appear on it.
- **Chapters on the timeline.** Month tiles and month details show the life
  chapters covering them and the month's era name, each labelled as what it is.
  Notes are never shown on Home. Chapters and era names are fetched separately
  from the cached timeline.
- **Installable.** A manifest and icons are served as public static files; every
  `/api` route still needs the session. There is no service worker.
- **Listening context.** Only the six allowlisted extended-export fields are
  read, within the existing memory bound. Start reasons are matched exactly;
  anything else is Other and listed as evidence. Connection country is labelled
  as reported by the export. Every share states its denominator.
- **Sessions.** Sessions are formed from counted events by time alone (30
  minutes from the previous event's timestamp to the next event's derived
  start). Left-out events are invisible, tied timestamps stay together, and a
  session with a tied first timestamp has no determinable opener. Session time
  is measured time only. Album runs use recorded album names, never catalog
  track counts.
- **Genres and Decades.** Both show coverage and an explicit Unknown figure,
  share a denominator of all counted music listens, and use the Stories genre
  rule. They follow catalog changes without an archive revision bump, and no
  other statistic depends on them.
- **Podcasts & audiobooks.** The section ignores the Content filter, ranks by
  measured time, and never claims an episode was finished.
- **Scheduled backups.** Off unless `BACKUP_DIR` is set. Files come from the
  same builder as the download, are written atomically with private
  permissions, and only this feature's own files are pruned. A backup never
  starts while an import is writing.

## Decisions made during the work

- Sessions deliberately differ from the Insights adjacency rules, which end a
  chain at any left-out or tied event. Applied to sessions, those rules let an
  exclusion or the minimum-duration filter fragment sittings, and minute-precise
  standard exports shatter into single events.
- Genres and Decades are not part of the engine's ranked-selection cache,
  because that cache is cleared only by the archive revision.
- The scheduled backup's "unchanged" check includes the catalog revision and
  life chapters, which are in the backup but do not bump the archive revision.
- The Home panels sit above the timeline but were cut down to a compact default
  so the timeline stays in view.
- "Measured time" in the rankings table became "Time listened", since the column
  can now hold an estimate.

## Not included

- Importing Last.fm or ListenBrainz history: a new source type would need its
  own reconciliation policy.
- Saving the rediscovery queue as a Spotify playlist: it needs a playlist-write
  scope the app has avoided.
- A skipped-songs view: the owner chose to keep skips out of statistics and
  Activity.

## Verification

Each branch passed format, lint, typecheck, server tests, UI tests and a Vite
build before merging, and the merged branch was re-checked after every merge.
The built app was run against a synthetic archive and each new view was
screenshotted at desktop and phone widths with no console errors, failed
requests or horizontal overflow. Not run: the video build, the Python, Redis
and deployment tests, a real export, and a physical phone.
