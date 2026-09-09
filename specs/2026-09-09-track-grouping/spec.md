# Track grouping across Spotify IDs

Status: Done

## Request and evidence

The owner asked to join songs that appear under different Spotify IDs, illustrated by Pearl Jam's “Fatal” in the Lost Dogs album detail.

A read-only check of the local archive confirms two IDs with the same recorded title, artist and album, and the same saved catalog album ID:

- `spotify:track:5Shomlv04XvV1uKIvNGceS`: 150 events, 25,235,666 measured milliseconds.
- `spotify:track:5HeBXKvt8Kc9wY7rrkm43X`: 65 events, 12,789,640 measured milliseconds.

Joining these produces 215 events and 38,025,306 measured milliseconds (about 10.6 hours) within this album, under the all-history filters. Another 13 name-only events lack an album and Spotify ID; they remain separate in this iteration. Saved metadata has no recording code or duration for these IDs, so matching names alone is not proof of recording equivalence.

## Goals and behavior

Provide reversible, owner-confirmed track groups that combine statistics across selected Spotify IDs while preserving the original observations and catalog records.

Provide a bulk review view of suggested track groups, with access from a track detail to its relevant suggestions. Show each member's title, artist, album, Spotify ID, event count, and saved artwork so the owner can distinguish releases. The owner can inspect and select multiple suggested groups and apply the selected joins together. Unselected candidates remain separate; nothing joins automatically.

Following the owner's suggestion to check album names too, candidate matching requires the same normalized artist, track title, and nonempty recorded album name across different Spotify track IDs. Use the archive's existing normalization (Unicode NFC, trimming, and case normalization); preserve punctuation and version qualifiers. An unknown album is not a wildcard. Show the matching album name as evidence in bulk review. Matching album IDs can be shown as additional saved evidence, but differing or unavailable album IDs do not prevent suggestions: the owner asked to compare album names.

Approved first-version boundary: retain exact normalized title and album matching, so a “Remastered” or “Deluxe” qualifier produces a separate candidate set. Defer broader remaster equivalence and cross-album matching instead of guessing. Identically named versions still require owner review; equal names do not prove the same performance.

Show the resulting group members in the detail view and allow the owner to undo a join by removing a member. Do not require Spotify connectivity, fetch metadata, or make listening statistics depend on catalog availability.

Use one group identity consistently in track rankings, unique-track counts, weekly favorites, album/artist track lists, track details, and track-based Insights. Track details reached through any member ID resolve to the group. Display an explanation that its statistics include multiple IDs and retain access to each original Spotify link.

Album selection continues to use each observation's recorded album: joining recordings across releases does not move plays into a different album. Activity continues to show the original individual listening events. All date, content, timezone and duration filters retain their current meaning.

## Storage and boundaries

- Persist owner decisions separately from immutable observations, import reconciliation and catalog associations. Catalog associations select display metadata and must not silently become statistical merges.
- Use deterministic group identity and representative display metadata. A representative Spotify ID identifies one member release, not an invented catalog entry.
- Invalidate report/group caches after membership changes; metadata updates alone must not change grouping.
- Include groups in portable backup/restore, accepting older backups without groups. Validate memberships and reject malformed or conflicting imports transactionally.
- Restrict joins to observed music tracks with exact Spotify track IDs for this first iteration. Unknown-ID observations, podcasts and audiobooks retain existing behavior.
- Preserve unrelated work already present in the working tree.

## Non-goals

Automatic fuzzy matching, automatic merges based on names or catalog fields, rewriting raw Spotify IDs, deleting listening events, changing source reconciliation, combining albums, and supporting arbitrary cross-title manual searches in the first iteration. Cross-album suggestions and qualifier stripping are deferred.

## Acceptance criteria

1. An owner can join the two observed Fatal IDs, see one 215-event row in Lost Dogs under all-history filters, open the combined detail, and undo the join.
2. Joining and undoing preserve archive event totals, measured milliseconds, partial/zero-duration events, unknown measurements, source records and original IDs.
3. Rankings, unique-track metrics, weekly favorites and track-based Insights use the same grouping, including first appearances and repeat sequences across member IDs.
4. Filtered reports combine only eligible events; album details include only events recorded for that album.
5. Candidates require matching normalized artist, title and nonempty recorded album name and remain separate until selected. Different or missing album names do not produce suggestions. Other artists, nonmusic content and name-only records are never implicitly joined. Differently qualified titles or albums stay separate.
6. Group membership survives restart and backup/restore, older backups remain valid, and all member detail links work after joining or undoing.
7. Tests use in-memory databases or unique temporary directories and mocked external requests. Run `bun run test`, `bun run lint`, and `bun run build` before claiming implementation complete.
8. The owner can review several suggested groups and apply selected groups in one action. Unselected groups remain unchanged, and each applied join remains reversible.

## Authorization

The owner confirmed the revised scope and requested proceeding. Planning and implementation are authorized; no further refinement or stage approval is outstanding.

## Spec refinement

Status: completed. The owner confirmed exact artist + title + album matching, bulk review, reversible joins, and keeping differently named versions and albums separate for this iteration.

### Settled decisions and evidence

- Suggestions require matching normalized, nonempty artist, title and recorded album names. No automatic joins or qualifier stripping.
- Review and apply multiple selected groups in one action. Joining remains reversible.
- Name-only observations, cross-album matching and broader remaster equivalence are deferred.
- Read-only surveys found 1,201 artist/title candidate sets and 725 artist/title/album sets. These are potential matches, not confirmed recordings. IDs with conflicting recorded identities are excluded from suggestions to avoid joining different albums through a shared ID.
- The saved catalog contains 10,438 tracks and no populated ISRC or catalog-duration fields. Grouping does not depend on these fields.
