# Functional specification — Spoty Stats 2

Spoty Stats is a single-owner local listening archive. The active specification is [lossless history](specs/2026-09-08-lossless-history/spec.md); operational behavior is documented in [README](README.md).

The app works without Spotify. Users import original extended or standard streaming-history JSON, inspect coverage and excluded ambiguities, and browse an overview, rankings and activity. Every source row is retained, even when invalid for statistics. Filters never delete records. Measured time, estimated track length and unknown data are distinct.

Local password sessions protect network deployments. Optional server-side Spotify OAuth/polling provides provisional recent activity, with bounded retries, persistent cooldowns and explicit export precedence. It does not guarantee complete history.

Rankings and activity display saved artwork. Track, artist and album names in rankings open a detail view with statistics for the current filters, recorded tracks/albums and saved catalog data. The owner can recover the legacy catalog read-only. Catalog matches and image availability never change listening facts; ambiguous matches and unknown metadata remain unknown. Saved metadata includes provenance and is preserved in portable backups. Image URLs require connectivity to Spotify's image CDN.

Previous requirements for completion-only ingestion, playlist harvesting, fuzzy destructive enrichment, popularity statistics and browser-held Spotify credentials are retired. Their implementation remains in `legacy/` for reference and is not part of the active app.

Metadata completion is optional: explicit detail actions load public artwork/player information or authenticated catalog fields. Owner-started batches process missing metadata under a daily request budget and visible pause/error states. Manual artwork overrides are reversible. History polling can be paused independently. See the [completion specification](specs/2026-09-09-metadata-completion/spec.md).

The Insights view explores listening variety, artist concentration, local weekly rhythms, daypart favorites, adjacent artist pairings, repeat runs, rediscoveries, monthly discovery and artist breadth. All views share existing filters, expose their evidence and denominators, and link to entity details. Prior archive records inform first appearances and returns; excluded events never create false adjacency. See the [listening insights specification](specs/2026-09-09-listening-insights/spec.md).

The interface defaults to a white theme with restrained pastel accents and provides a persistent dark-mode switch on both the app and sign-in screen. Overview and rankings highlight real report data and saved artwork; mobile navigation stays at the bottom of the screen. Forms, charts, Insights, archive tools and dialogs share the same themes. See the [UI refresh specification](specs/2026-09-09-ui-refresh/spec.md).
