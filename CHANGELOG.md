# Changelog

## [Unreleased] - 2026-09-09

- Add a **Public page** in Your data: off by default, it gives a link (`/share/<token>`) to a read-only copy of Home over All history that anyone can open without signing in. The server rebuilds the copy once a day and serves it as stored bytes (no database read or calculation per visit, no public `/api/` route), the link can be replaced or switched off at any time, and a Cloudflare Cache Rule ([deploy/CDN.md](deploy/CDN.md)) lets the CDN keep it for an hour.

- **One look across every page.** Colours, type sizes, spacing, corners and breakpoints now come from one small set of named values, and every page draws its buttons, fields, panels, tables and messages from the same parts, so Home, Moments, Favorites, Explore, Your data, the details dialog and sign-in read as one product in both themes. The page heading names the section you are on (the destination sits above it), Explore lists Compare eras first, and on a phone the section tabs are one scrolling row that keeps the current tab in view. Buttons and fields have a stronger outline. Text and spacing moved by 1 to 3px in places; the big headlines, the records, tapes and medals, the share cards and the charts' colours are as they were. In the details dialog the page behind no longer scrolls when the dialog reaches its end, in browsers that support it. No URL, saved setting or data changes.

- Add a **Moments** destination, second in the nav (Home, Moments, Favorites, Explore, Your data; phones get a five-tab bottom bar), holding **On this day** and **Milestones** in full with no collapsed card. Both now follow the Period, Content, minimum duration and timezone selection instead of reading full history, and their details are scoped to it. **Home** opens on a summary of the whole selection (lifetime by default): the leading artist and share, the next leaders, records, songs and totals, counted over every listen in it; selecting a month opens it with a "Back to" control. Milestones start song marks at 250 (the 100 mark is removed), cap only song milestones at 100 so every listens, hours and artist milestone is listed, and fill the Next bars from the previous mark. With a period, Milestones count from the selection's first listen and hide Coming up and Next, which appear on All history. `ANALYTICS_VERSION` moves to `analytics-load-v7`.

- Opening **Milestones** shows bars toward the next counted-listens and measured-hours marks, then groups reached milestones by year like On this day: each year with saved artwork has its own picture beside its archive-wide and artist milestones, and its songs are grouped by the count they reached instead of one long list that repeated it on every row. A song group with more than three songs starts folded to its heading ("250 counted listens · 14 songs") and opens on a click or Enter; shorter groups stay open, and every row is still on the page. From 1100px wide two years share a row, as on On this day.

- Opening **On this day** gives every year with saved artwork its own picture (its top artist, else its top song) beside that year's lists, instead of one picture above a long empty column; a year without saved artwork shows no blank square and leads with its heading. From 1100px wide two years share a row, newest first from left to right and then down; below that, and on a phone, they stay in one list. The picture is 160px (72px on a phone), the same as Milestones, so a year is only as tall as its rows, and years read at 20px with each song's listen count at the end of its row like an artist's.

- Home card rows fill the page's width (one column per card, two balanced rows beyond six), and **Your weeks on repeat** shows the three latest full weeks' cards side by side instead of one card beside a column that repeated it.

- Home shows **Your week on repeat**: the newest full week's favorite track as the shareable weekly card (cover, #1, daily bars, Save card), with a link to every week in Favorites. It reads the same report as Favorites, only once the section nears the screen. Card names now take one line so figures sit right under them, and opening a Home panel grows only that card.

- Fix the Gallery layout against real artwork. Text no longer sits on any picture: the Home hero is a square portrait at Spotify's 640px size beside its figures, the month's other leaders and its albums are equal cards with captions underneath, and Top lists follows suit. Sections share one grid so their edges line up. The film-strip timeline becomes rows of monthly portraits with a named band under each run of months one artist led. On this day and Milestones sit above the timeline as two equal panels, and Milestones shows four entries. Small saved thumbnails now load the 640px file, falling back to the saved one if that fails, and Japanese names are drawn as bold as Latin ones.

- Favorites → Top lists opens on an artist mosaic: the most recorded artist in a double frame, eight more around it, each portrait with a plate giving events, share of all counted events, measured hours and a bar against the leader. Missing portraits show initials on the artist's colour.

- Redesign the interface around artwork (**Gallery**). Saved artist portraits and album covers fill large, sharp-edged frames with the figures on solid caption plates; a slim top bar replaces the sidebar, sections become underlined tabs, and one control names and opens the period and filters. Home leads with the selected month's leading artist at full size, then the next three leaders, the month's albums as a cover mosaic beside its top songs, and a contact-sheet timeline with one portrait per month. Dark is the default theme, with a paper light theme on the switch; a saved choice is honoured. Missing artwork shows initials on the artist's colour. Layout shift on page load drops to near zero, and images download at the size each frame shows.

- Stories opens faster: the favorites timelines are no longer part of the first answer. Each one (artists or tracks, by events or hours) is requested when its stage scrolls into view, in a compact form. On a 39,000-listen archive the first Stories answer fell from 422 kB to 60 kB compressed and its largest paint from 4.5 s to 2.3 s on a slow connection.

- Explore no longer jumps when the dashboard report arrives; the placeholder above it now keeps the archive banner's place.

- Built assets are served with Brotli to browsers that accept it (about 15% smaller than gzip), with gzip as the fallback.

- Home: the month in focus can be saved as a 1080 × 1350 share card (leading artist and share of counted listens, next leaders, top songs, counted listens and measured time, in four palettes), and the timeline now shows your life chapters as numbered markers on month tiles and beside each year, with the month's chapters and era name listed in the month detail. Chapter notes stay private and nothing you named appears on the card.

- Add **Favorites → Podcasts & audiobooks**: shows and books ranked by measured listening time (then recorded events), each with recorded events, distinct episodes or chapters, recorded days and first/last recorded day; expanding one pages through its episodes. A "Listening over time" list gives measured spoken time per local month with the leading show, and the latest ten recorded episodes are listed. The section always reads podcast and audiobook records whatever the Content filter says, follows Period, Timezone and the Count filter, and states what applies: the skip rule and exclusions are music-only, the archive holds no episode lengths so nothing claims an episode was finished, and several events for one episode are recorded events, not plays.

- Top lists gains Genres and Decades. Genres split each counted music listen among its artists' saved genres with the same rule as Stories; Decades group listens by the release year saved for the track that was played. Both show how many listens the saved catalog describes, keep the rest as an explicit Unknown figure, state the share denominator, and expand to their leading artists or albums. They follow catalog changes without touching listening statistics.

- Add **Explore → Sessions**: estimated listening sessions (a new session starts when more than 30 minutes pass between one counted event ending and the next starting) with median and average measured time and events per session, a length distribution, start hours, the eight longest sessions and session openers, plus **album runs** (5+ different songs from one album in a row) with the albums you ran through most and a per-year count. Left-out events never split a session by themselves and events sharing a timestamp stay together. Both follow the dashboard filters and state their denominators.

- Home gains two compact panels above the monthly timeline. **On this day** shows what was counted on today's month-and-day in earlier years (counted listens, measured time, top artists and songs per year), with previous/next-day steps. **Milestones** lists round-number moments in the recorded archive (the 1,000th… counted listen and its song, measured-hours marks, songs and artists crossing listen counts) with the local day each happened, plus upcoming anniversaries of an artist's first recorded listen. Both use full counted history regardless of Period, load after the timeline, and fail independently of it.

- Top lists now pages through every ranked artist, track and album in the current selection, 50 at a time, and searches all of them on the server. A searched entry keeps its rank in the full ranking, and anything below the old 100-entry limit can be opened. A new cached `/api/rankings` endpoint serves the pages from the same ranking computation as the report.

- Rankings no longer show a bare "Unknown" for listens without measured time when their track length is known: the table shows a labelled track-length estimate ("≈ X hrs · Track length, not measured"), kept separate from measured time and out of the ranking order. The column is now "Time listened".

- Add a Year choice to the Period picker: one select shows any calendar year from the first to the last recorded year in the selected timezone. A year is the existing inclusive custom range, so counting is unchanged. Years at the edges of the recorded span are marked partial and the year in progress "so far". The list comes from the revision check the app already makes, so no page loads anything extra.

- Make Music Stats installable on a phone home screen with a web app manifest, 192/512 px icons, a maskable icon and an Apple touch icon. No service worker is installed, so nothing from the private archive is cached offline.

- Explore → Listening context gains two views built only from allowlisted extended-export fields. **How plays started** splits counted music events by the export's start reason into Chosen, Continued, Skipped to and Other, ranks the songs and artists you choose and the ones that mostly arrive by continuation (minimum 5 and 20 events with a start reason), and lists every raw value as evidence. **Places and devices** shows device families and the reported connection country per local month with first and last recorded days. Every share states its denominator, unknown values stay visible, and IP addresses and raw rows are still never exposed.

- Add optional scheduled backups. With `BACKUP_DIR` set, the server writes the complete archive backup (the same content as Download archive backup, gzip-compressed) into that folder every `BACKUP_INTERVAL_HOURS` (default 24) when the archive has changed, and keeps the newest `BACKUP_KEEP` (default 7) of its own files. A separate process does the work, files are written under a temporary name and renamed, are private (0600), and never start while an import is running. Your data → Import & backup shows the last backup, the folder contents, the next run and any problem, with **Back up now**. Off by default; copying the folder off the machine remains the owner's job.

- Correct documentation that had drifted from the code: backup format version 9, the skip rule, the Your data → Library path, the removed FilterBar and Overview, and a duplicated block of changelog entries.

- Page Import history 20 entries at a time with Previous and Next. The archive panel no longer downloads every import (one per Spotify sync) on each 30-second refresh; the new `/api/imports` endpoint serves one page.

- Load album and artist images at the size they are shown (Spotify's 64–320px copies instead of 640px), cutting Home's transfer from 2.8 MB to 0.3 MB and Favorites' from 1.6 MB to 0.6 MB. Round favorite shares to four decimals (Stories data 1.46 → 1.08 MB gzipped) and start Home and Stories data alongside their page code. Stories' largest paint drops from 2.1 s to 1.6 s on a throttled connection.

- Build the Docker image's TypeScript check, Vite bundle and video bundle on Node instead of Bun's node shim, cutting each step's memory peak from 1–1.6 GB to about 0.6–0.7 GB so deploys fit beside other services on a small VPS.

- Simplify navigation to four destinations. Home opens on a monthly artist timeline with month details, month-scoped entity details and Play as story. Favorites holds Top lists, On repeat (with the soundtrack video) and Weekly favorites. Explore holds Habits, the exploration tools and Stories. Your data holds Activity, the archive tools and the Coverage calendar. Add a visible Period picker with Last 12 months and a collapsible More filters panel. Old links open their new location. Home starts without loading Stories or the dashboard report, and its startup JavaScript stays within Overview's.

- Apply the approved poster theme consistently across Stories, every Explore tool, Insights, Activity, archive management, entity dialogs and sign-in. Share compact controls, flat cards, framed artwork, metric bands and table headers; keep chart identities stable with theme-aware contrast and fix the narrow Rediscovery header.

- Rebrand the interface and recap exports as Music Stats with bold poster-inspired typography, charcoal artwork frames and lavender/lime/peach/blue stat bands. Redesign Overview around static summaries and leaders, group desktop sections, add a mobile More menu and browser history, remove duplicated Stories from Explore, add Insights/archive indexes and preserve all four recap palettes. Defer page tools, entity details and trend charts to reduce initial Overview JavaScript; replace artist-clock/boomerang playback with direct inspection.

- Add an On repeat section with separate artist, song and album recap cards, a combined trio, four accent palettes and PNG exports. Move weekly favorites out of Overview, retain current filters and preserve weekly charts, ties and partial-week labels.

- Add optional startup cache warming for the default dashboard, Stories and Insights, with a configured timezone, bounded background scheduling, gzip preparation and authenticated progress diagnostics.

- Speed up page loading: let Stories and Activity load directly, calculate Insights only when opened, gzip large responses and static assets, retain unchanged cache results for seven days, and reuse the Buenos Aires timezone aliases.

- Redesign weekly favorites as shareable music posters with saved cover art or artist portraits, daily event charts, bold ranking accents and 1080 × 1350 PNG downloads. Preserve ties, partial weeks, timezone boundaries and artwork overrides, including favorites outside the overall top 100.

- Restore visual Explore pages with saved artwork, artist overlap, and links into discovery journeys. Preserve Stories playback and loading feedback, refresh artwork through catalog-aware caches, and support artist links beyond the first 100 journey choices.

- Add optional private Redis caching for analytical responses, bounded worker execution and memory fallback, and revision-driven browser freshness. Include Docker/Dokploy deployment and rollback instructions plus real Redis outage/recovery tests.

- Add reversible song and artist exclusions across listening calculations, with Exclude actions in music details and a searchable review/removal section in Your data. Preserve source history, exact identities, grouped members, timing evidence and portable exclusion rules in version 9 backups.

- Restore representative album covers from saved tracks when multiple Spotify editions leave the album unmatched. Reuse covers in details, rankings and the overview while preserving edition ambiguity, manual artwork overrides and listening statistics.

- Keep same-filter listening results visible during refresh, show accessible skeletons for uncached selections, and retain results with retry after update failures. Preserve Stories controls and refresh Explore/Stories after imports or archive revision changes.

- Organize Explore, Insights, Pattern Lab and Archive into focused UI modules; move sign-in and report filters out of the application shell. Split analytics, catalog, importer, authentication, Spotify and protected HTTP routes by responsibility while preserving their public APIs and behavior.

- Add Explore with era comparisons, private life chapters, a rediscovery queue, a coverage calendar, artist journeys and extended-export context. Preserve chapters in version 7 full backups while keeping selective exports focused on listening records.

- Fix Paper video contrast: isolate the title from the dashboard theme, strengthen chart/accent colors and use an opaque intro background.

- Add configurable listening-history race videos in Insights, with independent date bounds, rolling/yearly/cumulative rankings, preview and private background MP4 exports. Bundle the renderer, fonts and browser in the production image.
- Clarify merged artist rankings and make them searchable by either credited name. Separate Spotify attribution from names and keep the logo visible in both themes.

- Add passkey sign-in and named passkey management in Your data. Keep the archive password for enrollment, removal and recovery; require verified, single-use WebAuthn ceremonies and persist public credentials privately in SQLite. Removing a passkey revokes its sessions. JSON backups exclude authentication state.

- Restore the requested Activity fallback: recent songs without measured listening time show recorded track duration (or saved catalog duration), labeled as track duration in the time column. Preserve real zero/partial measurements, unknown values when no duration is available, stored observations and measured totals. Cover source/content isolation and fallback precedence in UI tests.

- Add a local Python history updater that reuses the lossless CLI importer, runs once or watches export files, supports explicit paths, and retries failed updates without duplicating observations.
- Add optional systemd user service wrappers and install/uninstall scripts to run the local history updater on a periodic schedule without a foreground watcher.
- Add an optional systemd one-shot Spotify sync mode (`bun run spotify:sync`) for periodic `user-read-recently-played` updates when Spotify is connected.

- Route scheduled Spotify sync through the running server's authenticated API so it shares token refresh, single-flight and disconnect protection. Generate portable systemd units for the current checkout/Bun paths, back up replaced units, and retain the history importer's configured `DB_PATH`/dotenv values.
- Correct Dokploy Application versus Compose setup and explain recovery from Nixpacks' Node 18 build failure. Make the container health check work with a public HTTPS origin while retaining API host and session protection.

- Fix missing artist artwork controls when track or album credits already contain a unique Spotify artist ID but no full artist record is cached. Preserve ambiguous names and unknown images; prefer saved artist metadata after lookup.

- Extend Insights with interactive artist body clocks, shared-day attraction diagrams, monthly taste-shift charts and boomerang paths. Include exact baselines, minimum samples, accessible selections and entity drilldowns; preserve filters, content separation and archive data.

- Add bulk review and reversible joining of duplicate Spotify track IDs with matching artist, title and album names; combine rankings, details and Insights without altering listening records. Preserve groups in v5 backups while accepting v2–v4 archives.

- Redesign the complete interface around white surfaces and calm sage, lavender, peach and blue accents, with a persistent dark-mode switch, responsive bottom navigation, a record-inspired overview, artwork-led ranking highlights, themed charts and refreshed archive tools/dialogs.

- Add an Insights tab with listening variety and concentration, an interactive weekly heatmap, daypart artists, adjacent artist pairings, repeat runs, rediscoveries, monthly discovery and artist breadth. Preserve filter boundaries, unknown measurements and archive identity semantics; reuse entity detail drilldowns.

- Add reversible edition selection for ambiguous name-only tracks, with album/artwork candidates and unchanged listening identities.

- Add on-demand Spotify artwork/player loading and exact-ID catalog completion with field provenance and reversible artwork overrides.
- Add an opt-in persistent metadata queue, daily request limits, negative caching and quota/access pauses; share transport and token refresh with history sync.
- Capture metadata from recent-history responses and preserve single-artist relationships recovered from the legacy cache.
- Make Activity tracks open detail views, including tracks outside the global top 100. Support the verified Spotify `image-cdn-fa` and `image-cdn-ak` image hosts.
- Export v4 portable backups containing metadata provenance, artwork overrides and display associations while continuing to import v2/v3 backups.

## [2.0.0] - 2026-09-08

### Changed
- Restore saved artist and album artwork, genres and catalog identities from the previous cache, with filtered listening detail views and portable catalog backups. Metadata remains separate from listening facts.
- Rebuilt the personal app around a local listening archive that works without Spotify access or catalog enrichment.
- Import extended and standard history with raw source preservation, idempotent reimports, explicit overlap reconciliation, and portable backup/restore.
- Compute rankings, activity and time patterns from shared filters and measured listening duration; retain partial plays and unknown values.
- Make recent Spotify collection optional and server-managed, with bounded retries, persistent cooldowns and explicit coverage limits.
- Add independent local authentication, protected database paths and isolated tests.
- Move the previous application and processing scripts to `legacy/`. The new `data/listening.db` is separate from existing databases; old database files are not migrated in place.

## [1.4.10] - 2026-03-31
### Fixed
- **Dashboard 4-Week Filter**: Corrected the SQLite date modifier from '-4 weeks' to '-28 days' to ensure accurate top item filtering.
- **E2E Test Suite**: Added a new E2E test `src/test/dashboardFilter.e2e.test.ts` to prevent regressions in dashboard time filtering.

## [1.4.9] - 2026-03-24
### Added
- **Artist Enrichment Play Count Filter**: The "Missing Metadata" list now only includes artists with **3 or more total plays**, focusing enrichment efforts on relevant content.

## [1.4.8] - 2026-03-24
### Added
- **Detailed JSON Response Logging**: Full Spotify artist metadata is now logged to the server console for every enrichment request (as requested by user).
- **Enhanced Activity Logs**: Activity log entries in the Enrichment Lab now include genre counts and image status for immediate verification.
### Fixed
- **Artist Persistence in Missing Data**: Successfully enriched artists are now strictly excluded from the "Missing Metadata" list for 24 hours post-sync, even if they have no image on Spotify.

## [1.4.7] - 2026-03-24
### Added
- **Persistent Enrichment Activity Log**: Enrichment actions (requests, successes, failures) are now stored in an `audit_logs` database table and displayed in the Enrichment Lab.
- **Direct Fetch Artist Action**: Added a "Zap" button to the Missing Metadata table to immediately fetch metadata for a specific artist without enqueuing proxy tracks.

## [1.4.6] - 2026-03-24
### Added
- **User-Defined Enrichment Quantity**: Added a UI slider to the Enrichment Lab to select between 1 and 100 artists for throttled enrichment.
### Removed
- **Hard-coded Artist Limit**: Removed the backend restriction of 15 artists per throttled fetch.

## [1.4.5] - 2026-03-24
### Fixed
- **Artist Enrichment Persistence**: Fixed a bug where artists with no image on Spotify would persist indefinitely in the "Missing Metadata" list. Added a `last_sync_at` check to exclude recently synced artists.
- **Spotify URI Support**: Added ID extraction to the individual throttled fetch to support full Spotify URIs.
### Added
- **Direct Artist Enqueuing**: Added "ENQUEUE ARTISTS DIRECTLY" button to the Missing Metadata table to facilitate using the Individual Throttled Fetch flow without proxy tracks.

## [1.4.4] - 2026-03-24
### Added
- **Throttled Individual Artist Fetch**: Added a specific "Slow Individual Fetch" mode for artists that uses the `/v1/artists/{id}` endpoint with a strict 5-second delay between requests. Limited to 15 artists per batch for maximum reliability and rate-limit compliance.

## [1.4.3] - 2026-03-24
### Changed
- **Genre Non-Required**: Artist genres are now considered optional. Artists are only flagged as "Missing Metadata" if they lack an image, though genres will still be fetched and saved whenever possible during an enrichment harvest.
- **UI De-clutter**: Removed the "GENRES" tag from the Enrichment Lab table to clearly distinguish between required (Image) and optional data.

## [1.4.2] - 2026-03-24
### Fixed
- **Manual Enrichment Visibility**: Using `LEFT JOIN` in pending queries to ensure manually added tracks are always visible, even if they haven't been played yet.
- **Artist Priority Propagation**: Harvesting a manual track now automatically enqueues its artists with `is_manual=1` priority.
- **UI Sync Consistency**: Added automatic invalidation for the "Missing Artists" query after successful enrichment.

### Changed
- **Manual ID Entry UX**: Improved the entry box with automatic URI type detection (track/artist/album) and clearer "Next Step" guidance logs.


## [1.4.1] - 2026-03-24
### Added
- **Manual ID Entry**: Added support for bulk-pasting Spotify IDs or URIs directly in the Enrichment Lab.
- **Batch Harvester**: Optimized the playlist enrichment strategy to automatically chunk operations (100 for additions, 50 for extraction).
- **Manual Enqueue API**: New `/api/enrich/manual/enqueue` endpoint for high-throughput queue population.

## [1.4.0] - 2026-03-24
### Added
- **Manual Scanning**: Introduced a "Scan Now" button in the Enrichment Lab to manually trigger a database audit for missing metadata and imagery.
- **Artist/Album Direct Harvesting**: Restored the ability to manually enrich Artists and Albums using a high-speed Direct Batching strategy (up to 50 items), eliminating the need for temporary playlists for non-track entities.
- **Enrichment Hooks**: New `useScanEnrichment` and `useProcessDirectBatch` hooks for granular control over the metadata lifecycle.
- **Metadata Processing Helpers**: Re-implemented dedicated `processArtistMetadata` and `processAlbumMetadata` backend functions to handle direct Spotify API responses.

### Changed
- **Manual-Only Enrichment Model**: Completely removed the background metadata enrichment worker and associated API routes to ensure 100% data integrity and eliminate background rate-limiting overhead.
- **Unified Lab UI**: Optimized the Enrichment Lab as the single point of truth for metadata management, removing obsolete background worker status banners.
- **System-Wide Status Monitoring**: Retired the `isEnriching` system flag in favor of explicit manual status tracking within the Lab.

### Fixed
- **Missing Artist Imagery**: Resolved the issue where new artists (e.g., Greta Van Fleet) would remain without profile pictures due to the disabled background worker.
- **Manual Extraction Logic**: Fixed a regression where the manual harvest would fail to correctly attribute `processed` counts for non-track entities.

## [1.3.4] - 2026-03-23
### Added
- **Manual Enrichment Controls**: Added "Retry Harvest" and "Manual Cleanup" UI controls to the Enrichment Lab to recover from API failures or missing tracking data during playlist extraction.
- **Paginated Enrichment**: The backend `/api/enrich/manual/extract` endpoint now elegantly processes playlists in chunks of 50 items, supporting infinite-length temporary tracking playlists.

### Changed
- **Robust Propagation**: Increased the mandatory wait time for Spotify's data propagation during manual enrichment from 4 to 20 seconds, virtually eliminating "missing tracks" errors.
- **Targeted Harvesting**: Applied exact field filtering and localized market targeting (`market=ES`) to Spotify API extraction calls to ensure fast, predictable parsing.

### Fixed
- **Track Relinking Resilience**: Explicitly fetch and map `linked_from` track references during manual extraction. This prevents "tracks not found" errors when Spotify automatically proxies regional variants back to their playable canonical counterparts (e.g. when `market=ES` is specified).
- **Missing Payload Data**: Removed the `fields` query parameter extraction to prevent Spotify from silently omitting entire track objects when nested relinking data is requested but unavailable.
- **Payload Wrapping Flexibility**: Refactored the manual extraction mapper to correctly detect tracks when the API wraps them as an `item` object instead of a `track` object within the playlist.
- **Data Integrity Constraints**: Provided "Unknown Album" as a fallback value for tracks with empty album titles to prevent `NOT NULL` constraint database crashes during extraction.
- **Error Handling UI**: Updated the `EnrichmentLab` error handler so the Retry button is correctly presented even when underlying API or Database errors short-circuit the harvest flow.
- **Hall of Fame Imagery**: Top Artist API calls now properly join local artist caches to retrieve their native Spotify avatars rather than randomly assigning an album cover.
- **Diagnostics**: Added raw API object logging to the Enrichment Lab failure output to aid future extraction debugging.

## [1.3.3] - 2026-03-23
### Added
- **Missing Artists Enrichment**: Added a new tab in the Enrichment Lab to identify artists missing images or genres and enqueue proxy tracks to fetch their metadata.

### Changed
- **Batch-Only Enrichment**: Completely removed individual entity fetch calls from the background worker. All background metadata fetching now strictly uses Spotify batch endpoints to eliminate rate-limiting penalties.
- **Enrichment Redundancy Fix**: Removed unintended enrichment triggers from `top-items` endpoints that were causing double-processing during polling.
- **Propagation Robustness**: Updated the lite-mode propagation logic to handle mid-flight album ID reconciliation from the Spotify API.

## [1.3.2] - 2026-03-21
### Added
- **Expanded Spotify Scopes**: Added `playlist-read-private` and `playlist-read-collaborative` to the authentication flow. This resolves 403 Forbidden errors when extracting metadata from private playlists in the Enrichment Lab.
- **Improved Auth Testability**: Refactored the authentication module to decouple URL generation from side-effect-heavy redirects, enabling reliable unit testing of requested scopes.
- **Auth Unit Tests**: Added a new test suite specifically for verifying Spotify authorization URL construction and scope compliance.
- **Health Endpoint**: Added `/api/health` returning 200 OK to support Coolify deployment health checks.

- **Manual Enrichment 403**: Fixed a critical issue where the "Harvest Metadata" step would fail for private playlists due to insufficient permissions.
- **Build Stability**: Removed an unused variable in `ProfilePage.test.tsx` that was causing production builds to fail under strict TypeScript checking.
- **Maximized Enrichment Throughput**: Increased the global batch size to 100 items and fixed all residual 10-item bottlenecks across stats, history, and album APIs.
- **System-Wide Status Transparency**: Redesigned the Enrichment Lab with dynamic **Alert Banners**. The UI now explicitly shows **Rate Limits** (with live countdowns) and **Background Worker** activity.
- **Lite Mode Count Clarity**: When Lite Mode is active, the UI now displays both the collapsed count and the total number of tracks affected (e.g., "10 Tracks - Collapsed from 50 total"), clarifying that lower numbers are due to compression, not a technical limit.
- **Robust Error Diagnostics**: Enhanced all enrichment mutations to capture and display technical server-side error messages (e.g., specific HTTP status codes and Spotify API responses) directly in the Process Log.
- **Playlist Extraction**: Updated the manual enrichment extraction endpoint to use `/items` instead of the legacy `/tracks` alias, ensuring better alignment with current Spotify API standards.
- **Unified Enrichment Logic**: Refactored the background enrichment pipeline and manual extraction to use a shared `processTrackMetadata` helper. This ensures that album metadata is correctly propagated during track enrichment, resolving "Album not found" errors in the background worker and reducing redundant API calls.
- **Market-Aware Enrichment**: Added `country` storage to the `users` table and integrated the `market` parameter across all Spotify API enrichment calls.
- **Stability Fixes**: Resolved a regression where the `users.country` migration was missing and restored the artist enrichment trigger during track processing. Improved error reporting in the manual enrichment lab to prevent silent failures.

## [1.3.1] - 2026-03-19
### Added
- **System-Wide Lite Mode**: An "optimized experience" toggle that minimizes background API usage. When enabled, the system enqueues only one track per album for enrichment and automatically propagates metadata (images, release dates) to all other tracks in the same album.
- **Diff-Aware Synchronization**: Optimized the recent activity and top item sync processes to perform database writes only when metadata (like popularity or images) has changed, significantly reducing terminal log noise and redundant disk operations.
- **Persistent Settings**: User preferences like `lite_mode` are now persisted in the backend and synchronized across sessions.

### Fixed
- **Test Suite Stability**: Achieved 100% pass rate across the full test suite (31 tests). Highlights include:
    - Fixed `lucide-react` global mocks using a Proxy for dynamic icon exports.
    - Resolved infinite scroll detection issues in `ActivityPage.test.tsx`.
    - Corrected security E2E tests (`security.e2e.test.ts`, `ssr-xss.e2e.test.ts`) to match current error message and escaping logic.
    - Added comprehensive mocks for missing UI icons (`Medal`, `ChevronLeft`, etc.).

## [1.3.0] - 2026-03-18
### Added
- **Manual Enrichment Lab**: Introduced a dedicated interactive tool in the User Profile that allows users to manually manage enrichment batches. Users are now in charge of every step: Creating the temporary playlist, adding tracks, harvesting metadata, and cleaning up. Includes a **Rescue Mission** mode for retrying failed items.
- **Enrichment Error Tracking**: Added an `error_message` column to the `enrichment_queue` table and updated the pipeline to capture the exact failure reason (e.g., Spotify 429 Rate Limit) for every item.
- **System Status Diagnostics**: Enhanced the "SYSTEM STATUS" dashboard in the User Profile with a new "Recent Failures" section, displaying the most recent 5 enrichment errors with timestamps and specific entity IDs.

### Changed
- **Metadata Pipeline Refactor**: Completely refactored the enrichment process to use **Strict Throttled Individual Fetching** for background tasks.
- **Improved Lab Stability**: Hardened the manual enrichment lifecycle with increased propagation delays (4s) and robust ID/URI matching to ensure 100% harvest rates even with Spotify's eventual consistency.
- **Increased Safety**: Implemented a mandatory 3-second delay between every single Spotify API request, reinforcing the system's "zero penalty" policy.
- **Frontend Data Resilience**: Updated the `useArtistData` hook to robustly handle both minimalist and fully enriched artist data.

## [0.7.3] - 2026-03-18
### Added
- **Enrichment Error Visibility**: Enhanced the metadata enrichment pipeline to provide granular visibility into failures. If a playlist-based enrichment step fails, the specific phase (Create, Populate, Extract) and the exact Spotify API error response are now captured.
- **Status Panel Diagnostics**: Updated the System Status dashboard in the User Profile to display active enrichment warnings, ensuring users can diagnose token or permission issues immediately.
- **Full Artist Metadata**: Capture and return `raw_json` from Spotify for all enriched artists, providing comprehensive metadata (genres, popularity, all images) to the frontend.
### Fixed
- **Fixed Artist Refresh**: Resolved an issue where the "Refresh Information" button would fail for artists with legacy name-based IDs. The system now correctly resolves and maps these to canonical Spotify IDs via a new aliasing mechanism.
- **Fixed Weekly Podium Query**: Corrected a SQL syntax error in the podium statistics that prevented the section from loading correctly.
- **Deprecated Spotify Endpoint**: Replaced the deprecated batch GET `/artists?ids=` with individual `/artists/{id}` calls for better reliability and URL encoding for IDs.
- **Metadata Merging**: Fixed a backend bug where flattened database columns were overwriting rich Spotify objects in the API response.
- **Improved Alignment**: Ensured that forced enrichment updates the database even when partial records exist.

## [0.7.2] - 2026-03-18
### Fixed
- **Database Performance Leak**: Fixed an infinite loop/memory leak in the SQL query logger wrapper (`src/server/db.ts`). The `bun:sqlite` prepared statement cache was causing the same statement object to be wrapped in logging closures repeatedly, exponentially degrading performance on subsequent executions. Added an `_is_wrapped` guard to prevent redundant wrapping.
## [0.7.1] - 2026-03-18
### Added
- **System Status Dashboard**: Integrated a real-time monitoring section into the User Profile.
- **Worker Observability**: Added visual "RUNNING/IDLE" indicators for Recent Activity Sync and Metadata Enrichment pipelines.
- **Enrichment Queue Metrics**: Real-time tracking of pending, processing, and failed items in the metadata queue.
- **Database Performance Stats**: Implemented SQL instrumentation to track total query counts, average latency, and a historical "activity spark" showing the last 10 queries.
- **System Status API**: New `/api/admin/status` endpoint consolidating worker, queue, and database metrics.

### Changed
- **Profile UI**: Enhanced the Profile page with a new System Status category and modern glassmorphism aesthetics.

## [0.7.0] - 2026-03-18
### Added
- **Persistent Enrichment Queue**: Introduced a database-backed queuing system for track, artist, and album enrichment.
- **4-Phase Resilience Pipeline**: Refactored the enrichment orchestrator into four distinct, restartable phases (Detect, Track, Artist, Album) to ensure no data is missed.
- **Crash Recovery**: Added automatic 10-minute timeout recovery for stale 'processing' items, ensuring the pipeline resumes correctly after interruptions.
- **Queue Status API**: New `GET /api/queue/status` endpoint to monitor enrichment progress in real-time.
- **Enrichment Observability**: Enhanced logging and statistics tracking for each phase of the enrichment process.

### Changed
- **Modular Orchestrator**: Completely decentralized the enrichment logic in `index.ts` to use the new `enrichmentQueue` service layer.

## [0.6.8] - 2026-03-17
### Added
- **Playlist Enrichment Strategy**: Implemented an optimized track enrichment path that uses temporary private playlists to fetch metadata in batches (up to 50 tracks at once), reducing Spotify API calls by ~94%.
- **Throttling**: Added mandatory 3-second delays between critical playlist operations (Create, Populate, Extract) for improved stability and rate-limit compliance.
- **Cache Warming**: Enriched metadata (tracks and albums) is now manually cached into `spotify_cache` during enrichment, ensuring instant availability for subsequent single-item requests.

### Fixed
- **Database Transaction Execution**: Fixed a critical bug in `/api/import` where transactions were defined but never explicitly executed.
- **Database Schema**: Guaranteed the existence of the `users` table in `initDb`, which is required for the playlist enrichment strategy.
- **Metadata Persistence**: Corrected SQL `UPDATE` logic in the enrichment process to correctly overwrite stale data with fresh Spotify metadata (popularity, album images, etc.).

## [0.6.7] - 2026-03-17
### Changed
- **Metadata-sync gate:** Lowered the post-sync enrichment gate from 24 hours to 1 hour, so newly-heard artists receive images/genres much sooner after a sync.

### Fixed
- **Lazy enrichment on artist page:** The `/api/artist-stats` handler now also triggers enrichment when an artist record exists but its `image` is `NULL`, not just when the row is entirely missing.
- **Exponential backoff:** `fetchWithRetry` now uses proper exponential backoff (1 s → 2 s → 4 s, capped at 30 s) for transient network errors instead of a flat 1 s delay.
- **401 abort:** `enrichArtistsBatch` now detects a `401 Unauthorized` response, aborts cleanly, and propagates a `tokenExpired` flag instead of silently recording all artists as failed.

## [0.6.6] - 2026-03-17
### Fixed
- Resolved token redundancy in `/api/sync` and `/api/stats/enrich-metadata` by prioritizing the `Authorization` header and removing body tokens.
- Synchronized `resetDb` schema with `initDb` to ensure database consistency after resets (added missing `albums` table and sync columns).
- Fixed race condition in sync guard by moving `isSyncing` state assignment to the top-level handler.
- Verified and fixed `useSync` hook dependency array to include `syncMutation`.
- Ensured `isSyncing` flag is always reset in `runSync` via `try/finally` block.

## [0.6.5] - 2026-03-17
### Fixed
- Fixed fragile infinite scroll detection by implementing a "fetch one extra" pattern on the server, ensuring accurate `has_more` flag.
- Prevented layout shift during infinite scroll by adding `SkeletonActivity` placeholders and stabilizing the loading indicator area.
- Added E2E tests for infinite scroll verification.

## [0.6.4] - 2026-03-17

## [0.6.3] - 2026-03-17
### Added
- Optimized Spotify API usage with smart caching: enrichment helpers now check `last_sync_at` (24h window) and handle confirmed 404s (avoiding redundant calls for non-existent items).
- Reduced database overhead by consolidating enrichment SQL and using the new `albums` table.
- Enhanced `enrich-metadata` batch processing with tracking of synced items.

## [0.6.2] - 2026-03-17

## [0.6.1] - 2026-03-17
### Added
- Created a "Refresh Information" button on Artist Pages to manually update metadata (image, followers, genres) from Spotify.
- Added `force_refresh` support to the `/api/artist-stats` backend endpoint.

## [0.6.0] - 2026-03-17
### Added
- Enhanced JSON Export to include all database tables (play history, tracks, artists, aliases, playlists, and settings).
- Secured JSON Import with database transactions and prepared statements to prevent SQL and code injection.
- Added comprehensive automated security tests for export/import flow in `src/test/exportImport.test.tsx`.
### Changed
- Improved import summary feedback in the UI to show detailed counts of imported items.

## [0.5.0] - 2026-03-16
### Changed
- Increased the display limit of Hall of Fame (Artists) and Collections (Albums) from 12 to 24 items in the Stats Vault.
- Removed the grayscale filter from the artist and album posters, making them display in full color by default.

## [0.4.9] - 2026-03-16
### Changed
- Moved "Listening Rhythm" and "Daily Spotify Activity Timeline" graphs from Activity Page to Stats Page.
- Refactored Stats Page layout to display these graphs full-width for improved visibility.
- Cleaned up Activity Page to focus on Listening History and Data Portability tools.

### Fixed
- Fixed "Listening Rhythm" average calculation to show plays per active day instead of lifetime totals.
- Synchronized "Listening Rhythm" aesthetics with "Weekly Pulse" (solid green bars, rounded corners, hidden axes).
- Resolved bar cropping in rhythm graph by adjusting chart margins and padding.
- Restored missing CSS utility classes (`flex-center`, `flex-between`, `gap-lg`, `text-muted`) that were causing visual regressions on the Login page and across the app.

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.8] - 2026-03-16
### Fixed
- Fixed "activity without a song" tooltip bug by removing redundant data points at identical timestamps.
- Ensured track names in timeline tooltips always have a valid fallback string.

## [0.4.7] - 2026-03-16
### Added
- Created `scripts/purge_skips.ts` to permanently delete skipped tracks from the database.
### Fixed
- Implemented skip filtering logic in the activity timeline to remove "false positives" (overlaps > 10s or < 50% playback).
- Enhanced `/api/daily-timeline` to handle day-boundary overlaps.

## [0.4.6] - 2026-03-16
### Fixed
- Fixed unsightly floating-point artifacts in timeline labels by rounding to minutes in the frontend.
- Improved backend data consistency by rounding fractional minutes to 2 decimal places.
- Rebuilt frontend production bundle to ensure latest changes are served.

## [0.4.5] - 2026-03-16
### Fixed
- Fixed timeline axis labels rounding issue (removed ugly decimals).
- Forced timeline X-axis to a strict linear scale to ensure accurate time representation.
- Refined backend session logic to show precise gaps between tracks without aggressive merging.

## [0.4.3] - 2026-03-16
### Fixed
- Improved Daily Activity Timeline logic to accurately reflect play sessions using song durations and gaps.

### Activity Timeline
- Refined the `/api/daily-timeline` logic to account for song durations with **floating-point precision** (v0.4.3).
- **CRITICAL FIX (v0.4.8)**: Resolved the "activity without a song" issue. Removed redundant state points at the same timestamp that confused the tooltip selection logic.
- **CRITICAL FIX (v0.4.6)**: Resolved the "ugly decimals" issue in timeline labels and tooltips.
- **CRITICAL FIX (v0.4.5-0.4.6)**: Enforced strict **linear scaling** on the X-axis and rebuilt the production bundle to ensure these changes are active.
- **Activity Quality (v0.4.7)**: Implemented a skip filtering heuristic that removes "false positive" activity blocks. Tracks that overlap by $>10$s with the previous session or were played for $<50$% of their duration are now excluded from the timeline.
- Added a standalone script `scripts/purge_skips.ts` to allow users to permanently clean up skipped tracks from the database.
- Added default **Auto-Timezone Detection** to the frontend, ensuring the chart matches the user's local browser time if no preference is saved.

## [0.4.2] - 2026-03-16
### Fixed
- Fixed "Unauthorized" error in database export/import and administrative routes by allowing Spotify token authentication.

## [0.4.1] - 2026-03-16

### Added
- **24h Profile Caching**: Implementation of a 24-hour cache for user profile data, minimizing Spotify API calls and improving startup performance.
- **Persistent User Profiles**: Added a `users` table to the SQLite database for permanent user data storage.
- **Spotify Proxy Resilience**: Extended the backend proxy to handle failures in the `/me` endpoint by falling back to the local database.
- **Offline Mode Indicator**: Added an "OFFLINE" badge to the `UserCard` UI when profile data is served from the cache.

### Fixed
- **Auth stability**: Updated `verifySpotifyToken` to correctly distinguish between network failures (resilient) and token expiration (requires login).
- **Navigation Safety**: Relocated `ErrorBoundary` to ensure navigation remains functional even if page content fails to load.

## [0.4.0] - 2026-03-12

### Added
- **API Resilience Layer**: Implemented a robust proxy caching system for Spotify API responses (Top Tracks/Artists), reducing 429 errors and providing sub-second load times.
- **Local History Fallback**: Backend now automatically calculates Top Items from playback history if the Spotify API fails, ensuring zero downtime.
- **Persistent Fallback Caching**: Locally calculated fallbacks are cached daily to maintain performance and avoid redundant processing.
- **UI Error Boundaries**: Integrated a global Error Boundary and section-level fail-safes to prevent application crashes during data fetching errors.
- **Navbar Persistence**: Decoupled the navigation layout from the error-prone content areas, ensuring the dashboard remains navigable even when individual pages fail.
- **Metadata Centralization**: Introduced `tracks` and `artists` tables to unify metadata and ensure consistent cover art across all application views.

### Fixed
- **Login Alignment**: Refactored the login splash page to use standard Tailwind centering, resolving layout shifts on different screen sizes.
- **Auth Resilience**: Increased token cache TTL and added stale-cache fallback for the Spotify `/me` endpoint to survive rate limits.

## [0.3.1] - 2026-03-11

### Added
- **Mobile Responsiveness**: Complete mobile responsive refactor of the global layout, preserving the desktop experience while optimizing all views (Dashboard, UserCard, ArtistPage, ActivityPage) for devices under 768px width.

## [0.3.0] - 2026-03-09

### Added
- **Database Export/Import**: Functionality to export local database records to JSON and import them back, supporting data portability.
- **Query Logging**: Implemented a database wrapper to log all SQL queries, their parameters, and execution duration for better observability.
- **Security Layer**: Integrated Spotify Token Verification for all API endpoints to ensure data privacy and authorized access only.

### Changed
- **API Architecture**: Restructured API endpoints to enforce authentication and provide better routing for new features.
- **Frontend Security**: Updated dashboard and data hooks to securely pass Spotify Access Tokens in all requests.

## [0.2.1] - 2026-03-09

### Fixed
- **Unused Imports**: Removed unused `motion` import in `Dashboard.tsx` that was causing deployment failures.
- **Data Isolation**: Local data is only exposed to the authenticated user owning the current Spotify session. Export and import actions are protected by the same Spotify authentication.

## [0.2.0] - 2026-03-09

### Added
- **Full Playback History**: Dashboard now merges live Spotify data with historical database records.
- **Infinite Scroll**: Automatic background loading of history when scrolling to the bottom of the Recent Activity list.
- **Date Range Filtering**: Interactive calendar selector on Dashboard to filter playback by custom date intervals.
- **Artist Follower Counts**: Displayed artist followers on Dashboard and Artist Page.
- **Persistent Storage (Coolify)**: Support for persistent volumes in `coolify-adapter` to ensure database persistence across deployments.
- **Vite Proxy**: Configured development proxy to resolve API requests to the backend server.

### Fixed
- **Database Initialization**: Refactored `db.ts` to support late initialization, ensuring the correct `DB_PATH` is picked up from environment variables.
- **API URL Configurations**: Replaced hardcoded localhost URLs with relative paths for better environmental compatibility.
- **Layout shifts**: Stabilized bottom loading area in infinite scroll to prevent screen jumping.
- **Build Errors**: Resolved TypeScript type mismatches in test setup and adapter types.

### Changed
- **Server Scripts**: Updated `package.json` with production-ready `start` and `server` commands, and added `server:dev` for development watch mode.
