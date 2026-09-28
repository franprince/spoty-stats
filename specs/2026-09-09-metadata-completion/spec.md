# Progressive metadata completion

Status: Done

## Scope and authorization

The user requested a strategy for completing missing metadata, using Spotify track `1M9TBUjYiUhtjJWAZtlddn` as an example. The user subsequently approved implementation with “do it”; the delivery below implements this strategy. Continue the existing React/Bun/SQLite architecture. Keep listening facts independent of catalog availability.

## Spec refinement

Skipped: the user approved the proposed strategy and delivery slices with “do it”. Proceed within that authorization.

## Findings from the repository

The example is **AmeKazeSoraNiji — Leo Ieiri**. Its 147 effective observations contain 26,132,395 measured milliseconds. Its existing catalog row has title/artist/album names, but no album ID, image or release date. Those fields are also absent in the legacy database. Leo Ieiri's artist record already has an image and a genre; the legacy history carries artist ID `1XErHyc10VN8bfGKma1Yyc`.

Gaps identified before implementation:

- `restoreCatalog` uses `INSERT OR IGNORE`; an existing partial row can never gain missing fields through recovery. Future refreshes need a distinct field-aware merge path, while backup restore must preserve its documented conflict behavior.
- `CatalogItem.source` only accepts `legacy-cache`. `recovered_at` describes recovery, not when Spotify supplied a value.
- `safeImage` only accepts `https://i.scdn.co/image/...`.
- Track records do not preserve structured artist relationships. Import recovery omits legacy `artist_ids` entirely.
- Recent API observations preserve raw track objects, but ingestion does not project their catalog information into the display cache. There are currently no recent API observations in this archive; passive capture helps future syncs, not the existing gap.
- The Web API client is embedded in the recent-history collector. A second independent enrichment client would create competing retries and quota accounting.

Snapshot on September 9, 2026, considering effective music observations with a Spotify track URI:

| Catalog condition | Distinct track IDs |
| --- | ---: |
| No catalog row | 3,685 |
| Existing row without artwork | 4,824 |
| Existing row with artwork URL | 5,541 |
| Total | 14,050 |

Artwork URLs currently cover 86,718 of 154,888 URI-bearing music events (56.0%). This measures stored URL coverage, not successful image delivery. Standard name-only records are a separate identity-resolution problem; these counts exclude them.

## Verified provider capabilities

**Display:** A public oEmbed request for the example succeeded without account credentials on September 9. It returned the correct title, an iframe targeting the same track ID, and thumbnail `https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e021f5d518976ab831813e350a4`. The initial design probe did not write to the catalog; implementation validation subsequently saved the verified thumbnail. The [documented oEmbed response](https://developer.spotify.com/documentation/embeds/reference/oembed) supplies embedding information and an optional thumbnail. Treat it as a presentation source, not proof of album identity, credits, release date or complete catalog metadata. The additional `iframe_url` observed in this response is not required by the documented schema and must not become a dependency.

**Catalog:** [Get Track](https://developer.spotify.com/documentation/web-api/reference/get-track) exposes album identity, cover images, release date/precision, artist references, duration and external IDs. Artist portraits/genres require the full [Get Artist](https://developer.spotify.com/documentation/web-api/reference/get-an-artist) object or an existing cache. Neither catalog duration nor availability changes measured listening.

For development mode, use individual track/album/artist endpoints: the [February migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide) removes their bulk counterparts and several fields, including `linked_from`. The [March update](https://developer.spotify.com/documentation/web-api/references/changes/march-2026) restores external IDs. Preserve requested and returned IDs separately when they differ; do not rely on `linked_from` being present or rewrite an observation URI.

Development quotas are counted across the developer account, with endpoint buckets whose limits can change. A slower request rate alone cannot fix exhausted quota. This follows the [quota documentation](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) and [July update](https://developer.spotify.com/documentation/web-api/references/changes/july-2026). Honor `Retry-After` for [rate limiting](https://developer.spotify.com/documentation/web-api/concepts/rate-limits); do not infer a published daily allowance or a reset time where none is provided.

## Recommended behavior

### 1. Fill local evidence first

Use saved catalog records, exact ID relationships and catalog fields already present in authorized recent-history responses. Project track and embedded album information once per distinct source object; do not refetch the same artist or album per play. Recover trustworthy legacy artist-ID relationships separately, preserving source provenance and rejecting ambiguous multi-artist mappings. No name splitting by commas as an identity rule.

### 2. Resolve display needs on demand

Add **Load artwork / Spotify player** to a detail view with a known Spotify URI. On activation, request oEmbed for a canonical, validated `open.spotify.com/{kind}/{id}` URL and retain its title/thumbnail as display evidence. Render a click-to-load player from a validated exact-ID embed URL; do not inject returned HTML unchecked. Drop incoming autoplay/tracking query parameters. Loading the player never autoplays or promises full playback access.

Keep an **Open Spotify** link available from the observation URI even if no catalog row exists. Accept known HTTPS image hosts including `i.scdn.co` and the verified `image-cdn-fa.spotifycdn.com`; validate URLs at import and render boundaries, reject credentials and unexpected ports, and do not guess alternate image URLs. Preserve the artwork and attribution rules already used by the app. A CDN failure affects artwork status only.

When a connected catalog lookup has already provided suitable artwork, skip oEmbed unless the user asks for the player. When disconnected, oEmbed can supply the example's display thumbnail independently. This is an embedding feature with its own bounded requests; do not launch an oEmbed catalog crawler or treat it as an unlimited substitute for a blocked Web API operation.

### 3. Complete structured metadata by exact ID

Add **Fetch missing details** for one entity and an optional **Complete metadata** job for a chosen set. Reuse the configured OAuth connection; public catalog endpoints need no extra private-history or playlist scopes. Keep catalog enablement independent of recent-history polling and verify actual endpoint access before scheduling a bulk job.

For the example, the primary catalog request is:

```text
GET https://api.spotify.com/v1/tracks/1M9TBUjYiUhtjJWAZtlddn
Authorization: Bearer <server-side token>
```

Use the connected account's market context. If another authentication mode is later added, configure a real catalog market explicitly; do not infer an account country from the UI timezone or cycle countries to find a replacement.

A successful track response should fill the track and embedded album metadata in one transaction, record artist IDs, and reuse Leo Ieiri's existing artist record. A separate album request is needed only for a field absent from the embedded album. Fetch each missing artist once by ID. A mismatched returned track ID is recorded as a provider relation requiring appropriate evidence, never silently substituted into history.

Do not fetch popularity, followers, audio features, full discographies or playlist contents as completion dependencies. A track is usable with partial metadata. An absent preview URL is a valid state, not a retry condition; media playback uses Spotify's embed/link rather than downloaded audio.

### 4. Run bounded work with visible progress

Use one persistent SQLite job table and the existing Bun process; no Redis, service fleet or separate processing scripts. One Spotify transport owns OAuth refresh single-flight, concurrency, request accounting and cooldowns for both history and metadata. Preserve history capacity before optional catalog work.

Priority: explicitly requested entity, then missing records in visible/recent/frequent listening, then the remaining historical backlog. Only an owner-started job traverses the backlog. Browsing a 100-row ranking must not enqueue 100 requests automatically. Deduplicate jobs by provider/entity/operation/market; coalesce simultaneous requests for the same entity.

Suggested initial application controls: one request in flight and a configurable ceiling of 50 background catalog requests per day, including dependent artist/album calls and retries. This is a conservative product budget, **not a Spotify allowance or a guarantee against 429**. Foreground requests share provider cooldowns and a bounded budget. Report request counts, fields gained, remaining jobs, next eligible attempt and pause reasons.

| Outcome | Job behavior |
| --- | --- |
| Successful partial response | Merge supplied evidence; record unsupported/absent fields; do not retry immediately for nulls |
| 401 | One coalesced token refresh and retry; then require reconnection |
| 403 | Mark access blocked; stop the relevant capability, retaining existing display data |
| 404 / unavailable in context | Record negative result with market; retry only after a configurable long interval or explicit action |
| Ordinary 429 | Persist provider cooldown at least as long as Retry-After; all relevant jobs wait |
| `QUOTA_EXCEEDED` | Pause catalog work visibly; honor Retry-After if supplied; no continuous timer loop or client-ID switching |
| Network / 5xx | Bounded attempts with backoff/jitter, then a delayed retry; never lose last known good values |

Start with no periodic archive-wide refresh. Refresh a successful record when explicitly requested, when an actively viewed field is stale under a documented field policy, or once after an image failure subject to a cooldown. Proposed defaults such as 30-day negative caching and 90-day artist-image refresh are application choices to validate, not provider guarantees. A policy-driven takedown/deletion must override cached display data.

### 5. Make partial completion and matching explicit

Store provider evidence and a selected display projection. Suggested evidence fields: entity kind/ID, requested/returned provider IDs, operation, field values, field presence, provider, fetched-at, original source time when known, market, response version, identity confidence, last error and next eligible attempt. Keep validated catalog payloads free of tokens and account/history fields.

Maintain separate field groups: identity, album association, credits, artwork, release information and optional genre. Distinguish unrequested, supplied, provider-absent, stale, unavailable and failed states. A thumbnail-only response fills artwork without marking the entire track complete. Null or omitted fields from a less capable response must not erase richer data. Successful refreshes update fields they authoritatively supply; explicit provider removals remain distinguishable from missing response fields.

Manual corrections are stored as reversible, source-attributed overrides. Exact-ID provider results take precedence over legacy guesses; manual locks are not silently overwritten. Name-only standard observations can get suggested mappings, but multiple editions/live/remastered versions require review. Completing metadata must not silently merge listening identities or expand album-statistic coverage.

Track → album and track → artists are explicit relations, so a fetched album or artist can serve all linked tracks. Retain the current credited-name grouping for statistics; richer credits do not retroactively reassign plays. Extend backups to retain evidence, relations and overrides while omitting credentials. Use a versioned backup format if compatibility cannot be preserved honestly.

## User-facing result for the example

Before: partial legacy record with no artwork or album ID.

After presentation lookup: the verified cover thumbnail, a loadable Spotify player, and existing local listening details. The UI still identifies album metadata as incomplete.

After a successful authenticated track lookup: album ID, release information, credits and catalog identifiers where returned; existing artist photo/genre reused by ID. The 147 events and 26,132,395 measured milliseconds remain exactly unchanged. This second step is covered by mocked tests, but is not live-verified because no Spotify account is connected.

## Delivery slices and acceptance criteria

1. **Presentation and merges:** provider-aware field updates, CDN handling, exact-ID oEmbed, existing-URI links, manual load controls. The supplied track must gain the verified thumbnail without overwriting names or inventing album IDs. Test unknown/missing/failed artwork and safe iframe construction.
2. **Structured completion:** extract shared Spotify transport, passive catalog capture and exact-ID track/artist/album reads. Test partial-to-richer updates, authoritative field presence, concurrent deduplication, relationship reuse, mismatched IDs and access failures.
3. **Optional backlog:** persistent jobs, budgets, restart recovery and coverage reporting. Pilot the top 100 missing-artwork tracks; they represent 19,165 recorded URI-bearing music events in the current archive. Measure successful improvements per request before expanding. Measure both distinct-entity coverage and listening-event-weighted coverage.

All slices must preserve observations, measured time, effective-event counts and archive revision semantics. Catalog updates increment only catalog revision. Verify transactional backup round trips and unchanged source-file checksums. Network tests use fixtures/mocks; live validation is explicitly scoped. Implementation and verification results are recorded below.

## Limits and deferred options

The 8,509 URI-bearing tracks without a saved image demonstrate that full-catalog completion is a sustained job, not one bulk call. Full success is not guaranteed for delisted content, regional editions, local tracks, missing provider fields or quota restrictions. Show coverage and unresolved reasons instead of promising 100% completeness.

A second catalog provider is deferred until a measured gap justifies the additional matcher and maintenance. If introduced, preserve provider namespaces and require recording/release evidence or user-confirmed mappings; an ISRC alone does not select an album edition. Scraping Spotify page internals, harvesting temporary playlists, changing Client IDs to escape quota, and substituting another artist's image are excluded.


## Delivered behavior and verification

Implemented all three slices. The saved example thumbnail and explicit Spotify player work; authenticated structured completion remains available after connection. The worker is opt-in, queues up to 100 tracks per owner action, prioritizes artwork gaps then listening frequency, and shares serialized transport and provider cooldowns with history polling. Missing artist dependencies wait for enabled background completion. There is no automatic archive-wide or image-failure refresh: the owner explicitly refreshes, with successful results cached for 90 days and negative results for 30 days. Catalog requests default to 50/day and oEmbed to 100/day, separately counted in UTC.

The implemented evidence model stores selected field values, source, fetch time and supplied/absent/stale status, plus durable job outcomes. It does not retain full provider response history or introduce cross-provider identity matching. Authentication uses the connected account market; mismatched returned IDs require review and never change history. Reversible manual overrides currently apply to artwork only. Suggested broader correction and refresh policies remain deferred.

All 59 automated tests pass, along with lint, formatting, TypeScript and production build. Real archive validation preserved 184,733 observations, 165,077 effective events and 29,082,943,771 measured music milliseconds. The example retains 147 events and 26,132,395 measured milliseconds. Source checksums and SQLite integrity checks pass. A version 3 backup restored into a fresh temporary database with identical observations, effective counts and all 13,539 catalog records; version 2 imports remain supported. No live authenticated catalog lookup or backlog pilot was performed because Spotify is disconnected.


## Approved follow-up: ambiguous name-only editions

The user approved a reversible display association for ambiguous tracks with “Yes, do that”. Extend the completed plan to show exact normalized title/artist candidates from the local catalog, including artwork, album and ID. The owner selects an edition explicitly; no automatic choice, network search, play reassignment or statistics changes. Persist the association separately, apply it consistently to name-only history and rankings, and allow removal. Known Spotify URIs always retain their original catalog identity. Backups preserve selections; invalid targets roll back import. Validation covers ambiguous matching, switching/removal, unchanged history, backup round trip and UI controls. Existing approved refinement choice remains in effect.

Follow-up verified: 51 server tests and 12 UI tests pass; lint, formatting, TypeScript and production build pass. Browser selection/removal passes against a temporary archive, including reopening the selected entry before removal (no stale catalog fallback). Real WHAT’s details expose both saved editions. No edition was selected in the user archive. New backups are v4, retaining v2/v3 import support.

Unicode follow-up: サファイア！ versus サファイア! exposed overly strict candidate matching. Candidate comparison now uses NFKC compatibility normalization, while automatic aliases, source names and association keys retain NFC semantics. Selection stays explicit. Empty candidate lists show an explanation instead of hiding the chooser.


## Album artwork follow-up — 2026-09-28

The reported Lost Dogs album has covers on its tracks but no album cover. Local
catalog inspection found two distinct album IDs, so the identity matcher correctly
refuses to select an edition. Display artwork must not depend on that selection.

- Keep catalog matching unchanged and return representative album artwork separately.
- Match saved tracks by exact NFC-normalized album and artist names. Prefer the
  cover supported by the most saved tracks, with an image-URL tie break.
- Prefer a matched album's own image. When its image is missing, restrict fallback
  tracks to its ID. Honor album hide overrides and exclude track-specific overrides.
- Show the fallback in album details, rankings, overview and artist album lists.
  Identify it as representative artwork and render no Spotify link for an unresolved
  album identity. Do not enable exact-ID metadata actions without a catalog match.
- Use the existing catalog revision to invalidate the derived artwork lookup.
  Do not write catalog associations, alter history or issue provider requests.

Verification covers two-edition ambiguity, missing album records, exact-name
isolation, artwork overrides, catalog updates, unchanged backups/statistics and
the unmatched album detail UI.

Verified against the real local Lost Dogs catalog in read-only mode: the album
identity remains null and the representative cover is returned from the dominant
saved edition. The complete server/UI/script test suite, lint, TypeScript and
production build pass. Browser visual verification was not available.
