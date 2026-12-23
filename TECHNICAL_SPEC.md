# Technical specification — Music Stats

React 19 and TanStack Query render local reports. Recharts is lazy-loaded only when the Habits trend disclosure opens. Vite builds the frontend; Bun serves it and the API. SQLite is the authoritative persistent data store; optional Redis holds disposable analytical responses. No queue service, browser scraper, external metadata service, or client secret is required.

## Modules

- `src/server/database.ts`: independent v2 schema, protected database paths, revision state.
- `src/server/importer.ts`: stable importer API assembled from `src/server/importer/` modules for source parsing, transactional ingestion, reconciliation, folder import and portable backup/restore.
- `scripts/update_history.py`: Python standard-library wrapper around the Bun import CLI; optional sequential folder polling, file size/mtime change detection, explicit paths and failure reporting. Record parsing and database writes remain in the application importer.
- `scripts/systemd/*`: optional host-level user service templates and Python renderer. Installation resolves checkout/Bun paths and preserves previous units as backups. The history wrapper retains `DB_PATH`/dotenv configuration unless explicitly overridden by `SPOTY_STATS_DB_PATH`.
- `scripts/sync_spotify_history.ts`: authenticated HTTP client for the running server's sync endpoint. It signs in, requests sync and logs out; it never opens SQLite or creates another Spotify client. Host/Origin headers use `PUBLIC_URL`; transport defaults to loopback and rejects redirects.
- `src/server/analytics.ts`: stable analytics API assembled from `src/server/analytics/` modules for filter validation, IANA calendar conversion, reports, details, history and revision-aware caching.
- `src/server/explore.ts`: stable exploration API assembled from focused calculations in `src/server/explore/` (era comparisons, rediscovery, coverage, journeys and context). `src/server/chapters.ts` stores owner-authored chapters.
- `src/server/catalog.ts`: stable catalog API assembled from `src/server/catalog/` modules for read-only legacy recovery, validation, exact-ID/unique-name display matching, artwork overrides, associations and independent cache revision.
- `src/server/metadata.ts`: exact-ID oEmbed/catalog completion, persistent deduplicated jobs, leases, budgets, backoff, negative caching and explicit quota/access pauses.
- `src/server/spotify.ts`: stable optional Spotify API assembled from `src/server/spotify/` modules for PKCE, token refresh, serialized requests, catalog lookups, single-flight collection and persistent cooldown.
- `src/server/auth.ts`: session and passkey API composed from `src/server/auth/` modules for password checks, cookies, origin policy and bounded WebAuthn ceremonies.
- `src/server/http.ts`: host/origin validation, mutation coordination and protected API dispatch. Feature handlers in `src/server/routes/` serve reports, Explore, archive, metadata and Spotify after those shared checks.
- `src/server/index.ts`: configuration, CLI entry point, static serving and scheduler lifecycle.
- `src/shared/types.ts`: evidence-aware data contracts.
- `src/App.tsx`: session/report orchestration and navigation. `src/components/SignIn.tsx` owns sign-in interactions; `src/components/filters/` owns report filter controls (`PeriodPicker` and the collapsible `MoreFilters`).
- `src/components/OnRepeat.tsx`: lazy-loaded filtered ranking posters, separate/trio presentation, palette selection and accessible mobile summaries. It consumes the existing dashboard report and hosts `WeeklyFavorites`, which is no longer rendered by Overview. `weekly-favorites.ts` exports SVG posters as PNGs with configurable output dimensions and embedded artwork; no new endpoint or stored data is required.
- `src/components/explore/`: one stateful view per Explore section, with shared presentation formatting in `format.ts` and explicit saved-artwork lookup in `ArtworkLookup.tsx`. `src/components/Explore.tsx` selects the active section and carries artist journey navigation between sections.
- `src/components/insights/` and `src/components/pattern-lab/`: focused pattern panels selected by `Insights.tsx` and `PatternLab.tsx`.
- `src/components/archive/`: archive data/actions hook and focused panels composed by `YourData.tsx`. Other components cover overview, rankings and searchable activity.

## Storage

`observations` contains normalized facts plus their original JSON. `source_records` preserves every input row and its relationship to the observation or rejection. `imports` and `import_observations` preserve manifests and source membership. `rejected_records` provides diagnostics. `reconciliation` stores derived source-precedence decisions. `effective_events` is the view used by reports. Raw observations are never rewritten to apply reconciliation. `state` stores the revision and private integration state; private state is excluded from JSON backups.

The default path is `data/listening.db`. Legacy databases are never migrated in place. The schema deliberately has no timestamp-only primary key or five-minute deduplication rule. No statistic depends on a successful metadata request.

`catalog` stores selected display metadata by kind and Spotify ID, with field provenance, artist references and separate manual artwork overrides. Its independent `catalog_revision` refreshes display lookups without invalidating or changing listening reports. HTTP responses attach catalog data after analytics. Album responses also expose optional `album_artwork` with an image and source track ID, separate from catalog identity. The catalog-revision-scoped lookup chooses the cover supported by the most saved tracks with exact normalized album/artist names, breaking ties by image URL. Unique album matches restrict candidates to that album ID; saved album images take precedence, hidden album artwork is excluded, and track-specific overrides never propagate to the album. Unmatched fallback images render without an edition link. Catalog recovery only selects track/artist fields from the legacy source and never copies authentication or account data. Complete and selective portable backups use version 9 and retain applicable listening exclusions; versions 2 through 8 remain readable. Complete backups include life chapters; selective backups omit chapter notes. `metadata_jobs` and operational state persist queue progress and budgets locally but are excluded from portable backups.

## APIs

GET `/api/session`, POST `/api/session`, DELETE `/api/session`; GET `/api/report`, `/api/history`, `/api/entity`, `/api/archive`, `/api/review`, `/api/export`; POST `/api/import`; POST `/api/spotify/connect`, `/api/spotify/sync`, `/api/spotify/disconnect`; GET `/api/spotify/callback`. `/api/health` is public. All other archive routes require a local session when APP_PASSWORD is configured. `/api/entity` takes the common report filters plus `kind` and `key`, and aggregates full matching history before limiting detail lists. No reset or harvesting routes exist.

GET `/api/explore/compare`, `/api/explore/rediscovery`, `/api/explore/coverage`, `/api/explore/journeys`, `/api/explore/context` provide local exploration. GET/POST/DELETE `/api/chapters` manage owner-authored notes under the same session and origin protections as other archive mutations.

## Verification

Metadata routes: GET `/api/metadata`; POST `/api/metadata/resolve`, `/api/metadata/backlog`, `/api/metadata/settings`; POST/DELETE `/api/metadata/artwork`; POST `/api/spotify/polling`. They use the same local-session and mutation-origin protections as archive routes. Provider URLs are constructed from validated kinds and Spotify IDs. The UI constructs the player iframe URL and never injects returned HTML. Field refreshes are isolated from observations; provider ID mismatches become review jobs.

Active tests are under `tests/server` (Bun, SQLite and mocked HTTP) and `tests/ui` (Vitest/jsdom). Legacy source is excluded from lint, build and default test discovery. Database protections reject non-temporary persistent paths in test mode. See the feature's tasks for current verification results.

`catalog_associations` stores owner-selected track IDs by normalized source title and artist, with selection time. `POST/DELETE /api/metadata/association` validates candidates and shares existing HTTP protection. Entity responses expose matching local candidates and the current association only for name-only music. Associations override ambiguous name lookups, never explicit Spotify URIs, and increment only catalog revision. Version 4 and later backups retain associations; restoration validates targets transactionally and keeps existing selections on conflict.

## Analytical loading states

`QueryFeedback` and `AnalyticsSkeleton` render query loading, refresh, offline and
retry states without replacing retained same-query data. `analytics-queries.ts`
centralizes dependent query invalidation for completed imports and report revision
changes. Coverage keys follow timezone/year rather than archive revision, and
Stories retain workspace state while preserving valid positions on timeline resize.

## Listening exclusions

`listening_exclusions` stores validated rule JSON keyed by a deterministic digest of
kind and sorted captured member identities, with at most 10,000 rules and 1,000
members per rule. Music matching uses exact source track
identities or normalized recorded artist names, never catalog guesses or substrings.
Group members are captured at exclusion time and survive regrouping independently.

GET/POST/DELETE `/api/exclusions` share archive authentication, origin protection and
import mutation coordination. Actual rule changes bump the analytical revision in
the same transaction. All analytical event selectors apply the shared matcher.
Neighbor intervals retain raw timing anchors; Insights keeps excluded positions as
barriers without using them for first-listen or rediscovery baselines. Raw archive
coverage and exported observations remain unchanged.

Full version 9 backups contain all rules; selective backups contain complete rules
intersecting selected raw music observations. Restore validates and merges rules
transactionally; older backups default to no imported exclusions. A new video
export rejects a preview whose exclusions have changed since it was prepared;
already generated artifacts remain frozen snapshots.

The detail Exclude action closes the removed entity, cancels pre-change queries
and invalidates analytical data so late responses cannot restore excluded results.
The searchable Exclusions panel under Your data supports removal, retry, loading
and empty states; overlapping rules are explicit.

## Optional Redis analytics cache

The production entry point injects an analytics service backed by one read-only
SQLite worker. Validated report, entity, Activity, Stories and Explore requests
share versioned serialized results in private Redis when REDIS_URL is set, or in
a 16 MiB memory fallback. Revisions are checked after asynchronous cache reads,
worker calculations, writes and shared-result delivery. Origin/era, artwork and
display-association changes commit their counters atomically.

The worker separates observation selection from report building and retains
bounded selections, timezone calendars, artist journey indexes and allowlisted
context fields. A new application namespace on every startup prevents restored
archives or different instances from colliding. Auth runs before lookup.

The browser checks /api/analytics/revision every 30 seconds while visible and on
focus/reconnect. Source headers reject superseded in-flight results; mutations
invalidate affected analytics and session loss clears private queries. Inactive
analytical data expires after five minutes and is limited to 32 MiB.

See [Redis deployment](deploy/REDIS.md) for optional Compose files, a pinned
unprivileged Redis image, ACLs, metrics, outage behavior and rollback.

Explore's synchronous `routeExploreReports` is shared by the HTTP routes and the
analytics calculator, so saved artwork is resolved inside the same read snapshot
as the counts. Compare, rediscovery and journey responses include catalog revision
in their cache identity; coverage and context do not. Browser freshness applies
the same distinction when catalog revision changes.

## Music Stats interface and load boundaries

The [stats simplification](specs/2026-10-04-stats-simplification/spec.md) replaced the section layout described below with four destinations (Home, Favorites, Explore, Your data; the [Moments page](specs/2026-11-19-moments-page/spec.md) later added Moments as the second, so there are five) and `?tab=<destination>&section=<tab>` URLs. Overview no longer exists: its leaders live in Favorites → Top lists and its rhythm and trend in Explore → Habits. The load boundaries and styling rules below still apply.

`navigation.ts` defines section roles and validates existing tab/ranking-kind URLs. App uses browser history with popstate restoration, groups desktop navigation by Library/Discover/Archive, and exposes mobile secondary destinations through a dismissible More menu. Page-level dynamic imports cover Overview, Rankings, Insights, Explore, Stories, On repeat, Activity, Archive and SignIn.

Overview consumes the existing dashboard report with static hourly selection, source-honest summary cards and artist/track/album leaders. `ListeningTrend.tsx` owns Recharts and loads only after disclosure. EntityDetails is deferred in Overview/Rankings. Explore dynamically imports each tool on first visit and retains mounted visited tools so drafts survive section changes; inactive queries remain disabled. Its duplicated Stories page is removed, and artist journeys use manual month selection with valid selections retained through refresh. Insights uses a section index; artist clocks use a manual hour slider and boomerangs use a static diagram rather than playback loops. Video previews and temporal Stories retain their dedicated controls.

`music-stats.css` provides the shared responsive foundation; `poster-ui.css` adds bold editorial typography, charcoal framing and the four approved poster inks with explicit contrast in both themes; system fonts avoid new font downloads. Artwork uses asynchronous decoding and existing lazy loading/fallback rules. Existing preference keys, provider identifiers, schemas and API contracts remain unchanged. See the redesign verification for production asset-size measurements.

Shared theme tokens live in `music-stats.css`; `poster-ui.css` owns the visual grammar for route panels, cards, controls, tables and dialogs. The main element exposes `data-section` for navigation-group accent colors. Shared control selectors retain precedence after lazy page styles arrive. `identityColor` hashes to a stable index and returns a theme-aware CSS color variable with a literal fallback, used consistently by story/journey graphics and legends. No extra queries, dependencies or timers are introduced.

## Rankings, year span, context views and scheduled backups

`src/server/analytics/rankings.ts` is the only place rankings are counted. The engine keeps the full sorted lists per selection (bounded, cleared on revision change); `/api/report` slices its 100 leaders from them and the cached `GET /api/rankings?kind=&search=&offset=&limit=` pages and searches them, returning each item's rank in the unsearched order. Ranking items carry optional `estimated_ms`/`estimated_events` (unmeasured events with a known track length), which never enter `measured_ms` or the sort.

`/api/analytics/revision` also returns `first_day` and `last_day`, the local days of the first and last effective event, from two index-ordered single-row lookups. The Period picker builds its Year list from them; a year is the existing `custom` range.

`/api/explore/context` accepts `view=starts|places`. All three views share one bounded index of the six allowlisted extended-export fields (`src/server/explore/context-index.ts`); without `view` the response is unchanged. `src/server/explore/platform-family.ts` holds the unit-tested platform normalizer.

`src/server/backups/` validates `BACKUP_DIR`, `BACKUP_INTERVAL_HOURS` and `BACKUP_KEEP` at startup, schedules a child process (`src/server/backup-worker.ts`) that reads one WAL snapshot through the same `exportBackup` builder as `/api/export`, and writes gzip atomically (exclusive temp file, fsync, rename). "Unchanged" compares archive revision, catalog revision and life chapters, because chapters and catalog edits are in the backup without bumping the archive revision. State lives in the private `scheduled_backup` row. `GET /api/backups` and `POST /api/backups/run` use the normal session and mutation-origin protections.

The web app manifest and icons are public static files; `src/server/static.ts` serves `.webmanifest` as `application/manifest+json`. No service worker is registered.

`/api/on-this-day` and `/api/milestones` (`src/server/on-this-day.ts`, `src/server/milestones.ts`, assembled by `src/server/home-panels.ts`) follow the selection: they read `analytics.exploreData(filters)` with the request's range, content, minimum duration and timezone, no longer full history. The analytics cache request normalization (`src/server/analytics-cache/request.ts`) keeps `range`, `anchor`, `from`, `to` and `minimum_ms` for both paths so selections never share an entry. Both stay clock-dependent cached calculations: On this day without an explicit `day`, Milestones always (30-day anniversary window), and either whenever a rolling range is selected. The page is `src/components/moments/` (`Moments.tsx`, `OnThisDay.tsx`, `Milestones.tsx`, `PanelDetails.tsx`, `panel-query.ts`): each section renders the opened layout directly behind its own error boundary and sends the full filter query. Entity details open scoped to the selection; On this day's per-day details keep their one-day range plus the selection's other filters. `first_day` is the first counted local day in the selection. Thresholds live in `MILESTONE_RULES` in `src/shared/milestones.ts`: songs reach 250/500/1,000, and the `kept` cap of 100 applies to song milestones only (`total` counts every song milestone reached); archive-listens, hours and artist milestones are always returned. With any period other than All history, counting starts at the selection's first counted listen, `upcoming` is `[]` and `next` is `null` (nullable in the type); content and minimum duration do not hide them. `next.listens` and `next.hours` carry `from`, the previous threshold (0 before the first), and a bar fills by progress since `from` over `threshold - from`. `Destination` gains `moments` (second; sections `on-this-day` default, `milestones`) and the phone bottom bar is a five-column grid in `src/shell.css`.

`/api/home-timeline` (`src/server/home-timeline.ts`, `src/shared/home-timeline.ts`) also returns `summary` (`HomeSummary`: `events`, `measured_ms`, `measured_events`, `active_days`, `months`, `leaders`, `songs`, `albums`) computed in the same pass as the month buckets over every counted listen in the selection; the 240-month window limits only the `months` list, and the timeline note reads "The timeline shows the latest 240 months." when truncated. Leaders, songs and albums use a month's limits, tie rule and media keys. Home opens on the summary through the same month components (month-only parts hidden) with a "Back to {label}" control; the selection label logic is shared with `periodSummary` in `PeriodControl.tsx`.

`/api/explore/sessions` (`src/server/explore/sessions.ts`, `album-runs.ts`) follows the dashboard filters. Unlike the Insights adjacency rules, sessions are a claim about continuity in time: only counted events are considered, a 30-minute gap from the previous event's timestamp to the next event's derived start ends a session, left-out events are invisible, and tied timestamps stay together. Order-dependent results handle ties explicitly: a session whose earliest timestamp is shared has no determinable opener, and a tie group spanning albums ends an album run.

`/api/rankings` also serves `kind=genres|decades` from `src/server/metadata-rankings.ts`. These lists depend on the catalog, so they are never stored in the engine's archive-revision cache: the service keys its own results by archive revision and catalog revision, and the engine refuses these kinds. Genre attribution is the Stories rule, shared through `src/server/genre-attribution.ts`; a test asserts both views agree.

`/api/spoken` and `/api/spoken/episodes` (`src/server/spoken.ts`) force the content type server-side: they select with `content: 'all'` and keep only podcast and audiobook rows, and `calculationFor` canonicalizes the Content value so every setting shares one cache entry. They are not catalog-dependent. The app shell skips its "no listening events" panel for this section, because the dashboard report it tests follows the Content filter.

Home's month card (`src/components/home/MonthCard.tsx`) is a lazy chunk that reuses `favoritePng` and the recap-card palettes and draws only from the timeline response. Chapter and era-name markers come from a second lazy chunk (`TimelineNames`) that requests `/api/chapters` and the new uncached `GET /api/listening-era-names` after the timeline answers; neither is part of the cached `/api/home-timeline` response, and chapter notes are dropped when the response is read.

`/api/listening-stories` no longer carries the favorites timelines. `/api/listening-stories/favorites?kind=artist|track&metric=events|hours` returns one timeline in a compact form (`src/shared/listening-stories-favorites.ts`): identity facts once in `entities`, windows as index tuples, with rank, share and leaders derived on the client by `expandFavoriteTimeline` using the server's arithmetic. A test rebuilds the previous combined answer from the parts and matches the existing snapshot. The client requests a timeline when the stage nears the viewport. `ANALYTICS_VERSION` is `analytics-load-v7` (bumped for the Moments response shapes). The static handler serves Brotli (quality 5) to clients that accept it and gzip otherwise, from two bounded caches.

## Gallery shell and Home

Theme tokens in `src/index.css`, `src/music-stats.css` and `src/poster-ui.css` carry the Gallery palette for both themes; dark is the default when no choice is saved (`index.html` inline script, `src/theme.ts`). The only web font is Bricolage Grotesque (optical-size variable, latin subset, self-hosted from `@fontsource-variable/bricolage-grotesque`, preloaded, `font-display: swap`) for display headings. `src/shell.css` holds the top bar and slim section tabs; `src/components/section-tabs-slot.ts` lets a destination render its tabs into the bar. `src/components/filters/PeriodControl.tsx` names the selection and discloses the period picker and More filters. `#root { display: flow-root }` stops the startup card's margin collapsing through `<body>`, which had caused a layout shift on every page. Home images use `responsiveImage` with per-slot `sizes`, the hero is eager with `fetchpriority="high"`, everything else lazy and async-decoded inside fixed aspect-ratio frames.

Real artwork exposed geometry the first Gallery stand-ins hid: Spotify artist images are square and at most 640px. Home and Top lists therefore never lay text over a picture, the hero is a square capped at 640px, and cards are a sixth of the page grid with fixed-height captions. `spotifySrcSet` recognises every size prefix and the `image-cdn-*.spotifycdn.com` hosts and offers the full set up to 640px; `useImageFallback` (`src/components/image-fallback.ts`) retries a failed srcset candidate with the saved URL alone before showing initials, used by `Frame`, `Artwork` and `StoryArtwork`. `Frame` takes an explicit `sizes` where a picture is cropped taller than wide. The root sets `font-synthesis: weight`, and the display stack lists Japanese system fonts with a real bold, so Japanese names are not drawn lighter than Latin ones.

## Public page

Specification: [public Home](specs/2026-12-15-public-home/spec.md). Deployment: [deploy/CDN.md](deploy/CDN.md).

Link previews ([specification](specs/2026-12-15-public-share-card/spec.md)): `buildCopy` derives `ShareCardData` (`src/shared/share-card.ts`) from the public timeline, hashes it with the packaged card bundle fingerprint (`shareCardId` and `shareCardFingerprint` in `src/server/public-page/card.ts`), and skips rendering when the active card already matches (retiring any previous `oldCard` so it only answers for one build). When the hash changes, it renders the `ShareCard` still (`src/video/ShareCard.tsx`, registered in `src/video/index.tsx`) through `renderShareCard` (child process `src/server/share-card-worker.ts`, 60 s limit; degraded artist-photo fallbacks get a non-reusable random 32-hex name so the next build retries) and writes the escaped tag block from `src/server/public-page/meta.ts` before `</head>` through `pageTemplate`'s second argument. The JPEG is stored as `card.jpg` beside the copy with its 32-hex name in `copy.json`, held in memory and served by `servePublicPage` at `/share/card/<name>.jpg` with the page's cache and robots headers. When a new card is rendered, the previous build's card is kept as `card-old.jpg` (`Copy.oldCard`) and answers at its own name for one more build before the next build retires it. `shareCardData` drops the picture of a leader whose shared frame has `source: 'Initials'`. A failed render reuses the previous card or leaves the image tags out (`twitter:card` becomes `summary`). The copy holds no token, `og:url` or canonical link. The build identity (`publicBuild`) hashes the manifest and `share.html`.

`GET`/`HEAD /share/<token>` (22-character `base64url` token) is answered by `src/server/public-page/serve.ts` before `/api/` and before the signed-in Home page (`src/server/fetch.ts`). It receives only the setting and the stored copy held in memory, so a visit reads no database row, opens no session and runs no calculation; it imports nothing from `http.ts`, auth, the analytics cache or `bun:sqlite`. It checks the host, compares the token in constant time and returns the prepared bytes (Brotli, gzip or identity) with `Cache-Control: public, max-age=300, s-maxage=3600`, an `ETag` (304 on a match), `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Vary: Accept-Encoding` and never `Set-Cookie`. Other methods answer 405; a wrong token, a page that is off, no copy or a copy from another build answer 404 with `no-store`. Query strings are ignored.

The setting and copy live in `<directory of DB_PATH>/public-page/`, not in SQLite, so exports and backups never carry the link: `setting.json` (enabled, token), `copy.json` (day, build, built-at, ETag), `copy.html`, `copy.html.gz` and `copy.html.br`, each written atomically; a stored copy whose HTML does not match its ETag reads as missing. The directory is skipped when `DB_PATH` is `:memory:`. `src/server/public-page/index.ts` holds both in memory and rebuilds the copy when it is missing, from an earlier local day (in the owner's timezone) or from another build of the app, when the owner switches the page on, and not when the archive changes during the day. The build identity is a hash of the browser build's manifest, so a server-only change keeps the day's copy until the next daily build; switching the page off and on forces a rebuild. A tick every minute starts a due build only while no import, Spotify update, metadata update or owner change is running; a failed build keeps the previous copy and retries after 60 seconds. `build.ts` takes the All history, music, `minimum_ms=0` answer of `/api/home-timeline` through the analytics service, keeps only known timeline fields (no `revision`, session, preferences, passkeys or chapters; from preferences only the frames of artists on Home) and renders it with the server renderer. `loadPublicTemplate` in `src/server/home-page.ts` reads `dist/share.html` and the `share.html` manifest entry; `dist/share.html` references only hashed `/assets/` files (`tests/server/public-page-assets.test.ts`), so every file the page requests is served `immutable`. An empty archive builds no copy.

`src/public.tsx` mounts `src/components/public/PublicHome.tsx` from the data embedded in the page; `src/read-only.ts` keeps it from making any request, so it makes no `/api/` call and no details dialog, Play story, frame editor, period control or navigation exists. Owner routes, behind the usual session, origin and import-running checks: `GET /api/public-page` (state), `PUT /api/public-page` with `{ "enabled": boolean }` and `POST /api/public-page/link` (new token; the old path answers 404 at once); the last two answer 503 without a server-rendering build. `PublicPagePanel` in Your data (after scheduled backups) drives them.
