# Implementation and verification

Date: 2026-09-27. Branch: `codex/animated-listening-graphs`.
Status: Done. Local implementation and verification complete.

## Delivered scope

- Preserved original graphs: calendar-complete artist journeys with story
  annotations, comparable artist-clock morphs and hour scans, aggregate return
  playback, and deterministic milestones in the existing soundtrack race.
- Added Explore → Listening stories: artist and genre landscapes, event/share/
  measured-hours measures, stable identities, Other and Unknown, artist
  contributors, calendar selection, and accessible data tables.
- Added candidate taste transitions with aligned before/after artist and genre
  evidence, estimated onset intervals, one/three/six-month checkpoints,
  persistence classifications, mixed evidence, and owner-written era names.
- Added artist/track favorite histories and seven supported narrative types,
  ties, first-recorded dates, actual values, duration coverage, and existing
  entity detail links.
- Added sourced country assignments, MusicBrainz candidate lookup, an offline
  Natural Earth map, proportional marks, country ranks, artist detail links,
  unknown metadata, corrections, and portable backup version 8.
- Shared month playback links the artist/genre landscapes, country listening
  shares and turning-point selection. Favorites use weekly checkpoints;
  journeys, clocks, aggregate returns and soundtrack race retain their own
  deliberate playback controls.
- Motion honors the system preference and app control; manual steps remain
  available. Only one story plays, and hidden/offscreen stories pause. The
  discrete timeline commits React updates at checkpoints; cached favorite
  geometry avoids rebuilding history at every animation frame.

## Review corrections

- Before/after genre buckets align over both periods, so omission from a
  truncated ranking cannot become a false zero.
- Sufficient but conflicting follow-up is mixed evidence, rather than missing
  history. Sparse calendar gaps interrupt persistence claims.
- Favorite passing-phase evidence distinguishes a genuinely absent entity
  from one below a truncated ranking. Lasting story categories require
  supported intervening windows.
- Country lookup results are tied to the artist being edited; a late response
  cannot populate a different artist's form.
- Country code validation is independent of available map points. Monthly
  country marks use a fixed 100% scale and proportional area.
- Original canonical identities, source duration/skip semantics and source
  timezone handling are retained. Grouping does not silently transfer country
  provenance to a new identity.

## Checks performed

- Full repository test command passed: **194 server tests, 118 UI tests and
  10 script tests**. The final empty-state wording correction also passed scoped
  ESLint. Full modified-source formatting and `git diff --check` passed.
- ESLint, TypeScript, Vite production build and Remotion bundle passed.
- Deployment harness unit suite: 35 passed.
- Disposable production-container persistence check: passed replacement on the
  same volume and idempotent reimport; all five owned resources removed.
- Provider tests use injected responses, including bounded response size,
  fixed host, escaping, rate limiting, request coalescing, queue/cache limits,
  malformed responses and provider failures. No private artist searches run.
- Browser uses a disposable in-memory fixture: 10,404 synthetic events,
  synthetic artists, genre tags, sourced country examples and a deliberate
  empty calendar month. No personal archive is used for the preview.
- Browser interactions verified navigation, synchronized change selection,
  before/after evidence, later unsupported checkpoints, country values,
  keyboard End scrubbing, reduced-motion controls, and dark-theme selection.
  Playback advanced checkpoints, Replay reset the cursor, and Pause stopped
  it. Journey scrubbing reached the final month with its strongest-month
  annotation and preserved the explicit November gap/December return.
- The empty fixture displayed no-data states, disabled timeline controls and
  no favorite ranking windows. No browser console errors were reported.
- At 360 px viewport the document had equal scroll/client widths (345 px),
  with no page-wide horizontal overflow. Each landscape/rank chart had a
  279 px scroll container and 720 px SVG, with 15-unit axis text (approximately
  14 rendered pixels). The viewport override was reset and previews stopped.
- Screenshot capture repeatedly timed out in the in-app browser. DOM/state
  interaction and computed layout checks succeeded; no screenshot-based visual
  approval is claimed.
- The first sandboxed test run could not bind local test-server sockets or
  execute import subprocesses. The normal-permission rerun passed. The
  sandboxed Remotion bundle stalled; the normal-permission build completed.

## Practical limits

- Genres use the current saved catalog's artist tags, equally weighted across
  supported artist identities and their tags. Unknown is retained; historical
  provider labels are not reconstructed. No broad-family mapping is invented.
- Artist geography starts Unknown until sourced assignments are saved.
  MusicBrainz supplies an associated-country candidate, which is not always a
  birthplace or formation place. Selecting a candidate remains an owner action.
- Thresholds are explicitly provisional exploratory rules, not probabilities
  or claims about a listener's motives. Recorded-date span does not establish
  complete archive coverage.
- Reports retain at most 240 calendar months, 12 favorite ranks per checkpoint,
  60 moments per timeline and the 500 most-recorded artists in the country
  editor. Country counts include the full eligible population. Country marks
  need a bundled map point; every valid country remains in the ranking.
- The month brush controls monthly landscapes/country shares. Country distinct
  counts and contributor totals use the dashboard date range; labels say so.
- Existing soundtrack export remains the supported video format. No new
  graph-export formats or deployment are included.
