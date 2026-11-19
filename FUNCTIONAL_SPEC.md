# Functional specification — Music Stats

Music Stats is a single-owner local listening archive. The active specification is [lossless history](specs/2026-09-08-lossless-history/spec.md); operational behavior is documented in [README](README.md).

The app works without Spotify. Users import original extended or standard streaming-history JSON, inspect coverage and excluded ambiguities, and browse an overview, rankings and activity. Every source row is retained, even when invalid for statistics. Filters never delete records. Measured time, estimated track length and unknown data are distinct.

Explore adds side-by-side era comparisons with artist overlap, private life chapters, a local rediscovery queue with URI export, per-day source coverage, artist journeys and extended-export context. Saved catalog covers and artist portraits appear across Explore; missing artwork is loaded only by an explicit owner action for a known Spotify ID. Comparison and rediscovery artists link to their journeys. Empty calendar days are unknown rather than proven silence. Chapter notes are stored separately from observations and included only in complete portable backups.

The local Python updater can import export files once or watch a folder for changes. It calls the same application importer, preserves source files and duplicate handling, and retries failed updates on later checks. It does not download exports; recent-play collection remains the optional Spotify connection. A periodic systemd one-shot service is available for Linux users via `scripts/systemd` and package scripts.

Recent-play collection can also be triggered by a one-shot Spotify sync command (`bun run spotify:sync`) and scheduled timer. The command authenticates with the running web server, so all collection shares the server's worker and disconnect protection. It requires that server to remain running; it never reads the database or Spotify credentials itself.

Local password sessions protect network deployments. Optional server-side Spotify OAuth/polling provides provisional recent activity, with bounded retries, persistent cooldowns and explicit export precedence. It does not guarantee complete history.

Rankings and activity display saved artwork. Track, artist and album names in rankings open a detail view with statistics for the current filters, recorded tracks/albums and saved catalog data. The owner can recover the legacy catalog read-only. Catalog matches and image availability never change listening facts; ambiguous matches and unknown metadata remain unknown. Saved metadata includes provenance and is preserved in portable backups. Image URLs require connectivity to Spotify's image CDN. Albums without a unique catalog match may show a representative saved cover from tracks with the same recorded album and artist. This display fallback does not select a Spotify edition or change listening statistics.

Previous requirements for completion-only ingestion, playlist harvesting, fuzzy destructive enrichment, popularity statistics and browser-held Spotify credentials are retired. Their implementation remains in `legacy/` for reference and is not part of the active app.

Metadata completion is optional: explicit detail actions load public artwork/player information or authenticated catalog fields. Owner-started batches process missing metadata under a daily request budget and visible pause/error states. Manual artwork overrides are reversible. History polling can be paused independently. See the [completion specification](specs/2026-09-09-metadata-completion/spec.md).

Explore → Habits explores listening variety, artist concentration, local weekly rhythms, daypart favorites, adjacent artist pairings, repeat runs, rediscoveries, monthly discovery and artist breadth. All views share existing filters, expose their evidence and denominators, and link to entity details. Prior archive records inform first appearances and returns; excluded events never create false adjacency. See the [listening insights specification](specs/2026-09-09-listening-insights/spec.md).

Its curiosity cabinet adds selectable artist body clocks against same-content hourly baselines, shared-day attraction against expected day overlap, monthly artist-mix shifts on a fixed 0–100% scale, and artist A → B → A boomerangs. Graphics include textual evidence, sample requirements, accessible controls and theme support. Artist associations remain descriptive; gaps, unknown credits and ambiguous ordering are handled explicitly.

The interface defaults to a near-black theme with a paper light theme behind a persistent switch on both the app and sign-in screen. Home, Top lists and rankings highlight real report data and saved artwork; mobile navigation stays at the bottom of the screen. Forms, charts, Insights, archive tools and dialogs share the same themes. See the [UI refresh specification](specs/2026-09-09-ui-refresh/spec.md).

The **On repeat** section collects filtered artist, song and album rankings as separate cards or a combined trio. Each export uses saved artwork, recorded event counts and lavender, lime, peach or sky-blue accents. Missing album data remains explicit. On repeat sits under Favorites next to Weekly favorites, which retain their daily charts, tied ranks and partial-week labels. PNG downloads are 1080 × 1350 for individual cards and 1080 × 840 for the trio. Narrow screens provide readable trio summaries. See the [On repeat specification](specs/2026-09-29-on-repeat/spec.md).

The owner can review and join duplicate Spotify track IDs in bulk when their recorded artist, title and album names match. Groups are reversible, survive backups and consistently combine track statistics across rankings, details and Insights. Original listening events, IDs, measurements and recorded albums remain intact. Different version names, missing albums and conflicting identities are excluded from suggestions; no automatic joins or metadata lookups occur. See the [track grouping specification](specs/2026-09-09-track-grouping/spec.md).

Analytical views retain same-filter results while updating and show skeletons when
no matching result is available. Failed updates keep previous results with a retry
action. Stories retain their controls and valid timeline selections across
refreshes; new imports and observed archive revisions refresh dependent views.
See the [loading-state follow-up](specs/2026-09-27-analytics-cache/loading-states.md).


Music track and artist details offer **Exclude**. Exclusions apply to past and
future matching listens across analytical views, Activity and new soundtrack
videos, while preserving the original archive. Excluding a grouped entry captures
its current members. **Your data → Exclusions** lists and searches saved rules and
allows each to be removed. Overlapping rules remain effective until removed.
Full and selective backups retain applicable exclusions. See the
[exclusions specification](specs/2026-09-28-listening-exclusions/spec.md).

Analytical responses can reuse an optional private Redis cache while SQLite remains
the authoritative archive. Cold calculations run in a bounded worker; Redis
outages fall back to bounded local caching. Visible clients check archive
revisions every 30 seconds and on focus/reconnect, refresh after owner changes,
and clear private cached data when the session ends. See the
[analytics cache specification](specs/2026-09-27-analytics-cache/spec.md).


The [Music Stats redesign](specs/2026-09-29-music-stats-redesign/spec.md) gives each section a distinct role. Overview provides static summaries, leaders and manual hourly inspection. Rankings contains searchable entity detail; On repeat retains recap cards and weekly favorites. Stories is the dedicated playback page; Explore starts with comparisons and no longer duplicates Stories. Insights and Your data include section indexes; archive tools are grouped into import/backup, library management, connections and access. Browser Back/Forward restores sections and ranking-kind deep links. The generic brand appears in sign-in, metadata and exported cards; provider names identify source formats, integrations and external destinations accurately. Unknown measured time and missing albums remain explicit. Existing storage keys, exports, source records and analytics are unchanged.

The [stats simplification](specs/2026-10-04-stats-simplification/spec.md) replaces the eight sections with four destinations: Home, Favorites, Explore and Your data. Home is a monthly artist timeline served by its own cached endpoint, without loading Stories or the dashboard report. Each month shows its leading artist's event share (counted listens ÷ all counted listens in that local month and selection, with unidentified credits kept in the denominator), labels partial, low-evidence and gap months, and opens month details, entity details limited to that month, and Stories at that month. Overview's leaders move to Favorites → Top lists, and its rhythm and trend move to Explore → Habits. The soundtrack video moves to Favorites → On repeat, and the Coverage calendar to Your data. Filters show a Period picker plus a collapsible More filters panel, and the new Last 12 months period matches the equivalent custom range. Old `?tab=` links are rewritten to their new location without adding history entries. Calculations are unchanged.

The poster-inspired visual direction uses oversized headings and ranks, framed artist artwork and colored metric bands. These decorative accents do not alter the statistics or encode analytical significance. Responsive layouts retain readable titles, keyboard access and manual inspection.

The approved poster theme applies across all sections, every Explore tool, entity dialogs and sign-in: shared heading weights, compact controls, flat card surfaces, framed artwork and colored metrics. Chart identities keep a stable palette index, with lighter inks on charcoal; coverage intensity and warnings retain their meaning. Explore headers wrap on narrow screens, including the rediscovery export action.

The [backlog features](specs/2026-11-18-backlog-features/spec.md) extend the four destinations without changing a counting rule. Top lists pages and searches every ranked entry, shows a labelled track-length estimate where listens have no measured time, and adds Genres and Decades from the saved catalog with explicit coverage and Unknown figures. The Period picker offers any recorded calendar year. Home adds compact On this day and Milestones panels over full counted history, a month share card, and the life chapters and era names covering each month; chapter notes never appear on Home or on cards. Explore → Listening context adds how plays started and places and devices over time from allowlisted extended-export fields. Explore → Sessions estimates listening sessions by time alone and counts album runs from recorded album names. Favorites → Podcasts & audiobooks ranks spoken content by measured time whatever the Content filter says. The server can write the complete archive backup to a folder on a schedule, and the app can be added to a phone home screen without any offline cache.

The **Gallery** redesign supersedes the poster theme above. Saved artist portraits and album covers are the main visual element: square, at most the 640px Spotify serves, with every caption beside or under its picture and never on it. Sections share one grid so their edges line up, and captions reserve their height so card rows end on one line. A slim top bar replaces the sidebar on desktop, sections are underlined tabs, and one control names and opens the period and filters. Home leads with the selected month's leading artist beside its figures, then the month's other leaders and albums as card rows, its top songs, the On this day and Milestones panels, and a timeline of one portrait per month with a named band under each run of months one artist led. Missing artwork shows initials on the artist's colour in the same frame. Images are sized per frame, the hero image loads first and the rest lazily, and every frame reserves its space so nothing moves as images arrive. Counting rules are unchanged.

