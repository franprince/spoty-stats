# Resolve artist metadata and merge artist entries

Status: Done (implemented and verified locally).

Authorization: The user reports that UEDA MARIE has no usable artwork/data controls and requests merging the artist's two profiles. Implement a reusable artist correction and grouping flow; the user then requested configurable options. Implement owner-selected profiles, group members and display names without applying a personal merge.

## Problem

The catalog suppresses automatic name matches when saved artist records or track credits reference multiple Spotify artist IDs. Entity details then hide metadata controls because no exact ID was selected. There is no artist-profile chooser or artist grouping equivalent to track grouping.

Read-only inspection found two Spotify IDs credited as UEDA MARIE in the local catalog, plus separate listening entries for UEDA MARIE and 植田真梨恵. These are distinct decisions: selecting a profile supplies artwork/details, while grouping credited names combines artist statistics. A podcast with a related name must remain separate.

## Acceptance criteria

1. Artist details expose saved candidate profiles, including IDs known only through track/album credits, even when automatic matching is ambiguous. The owner can select a preferred profile or provide an exact Spotify artist link/URI/ID. Selection enables the existing fetch/refresh controls and can be changed or removed. Never silently select the first ambiguous match.
2. Provide an understandable correction path for missing artwork. Keep manually chosen artwork distinct from provider values, validate supported image URLs, and preserve it across metadata refreshes. Represent owner-supplied identity information honestly when a provider lookup has not yet succeeded.
3. Allow the owner to group selected music artist entries as the same performer and choose the displayed name and preferred metadata profile. Show member names and listening counts before saving; support undo. Do not mutate Spotify's profiles or alter raw source records.
4. Grouped artist rankings, distinct/first-observed artist counts, artist detail totals and artist-based Insights consistently use the chosen identity under current filters. Retain original credited names in source/history data. Do not automatically merge track or album identities, and do not group podcast/audiobook credits.
5. Save profile selections, artwork corrections and groups in SQLite. Invalidate affected reports/catalog views after changes. Include these owner decisions in complete and relevant selective JSON backups, restore transactionally, retain support for older backups and reject conflicting group assignments without partially changing the archive.
6. Require the existing session and same-origin checks for every write. Validate Spotify entity kinds, identifiers, group members and image URLs. No automatic catalog fetch on dialog open, arbitrary external URL fetch, or inference that similarly named performers are the same person.
7. Cover ambiguous profile selection, manually supplied IDs, refresh/override behavior, artist aggregation and undo, original-data preservation, filtered/content-type isolation and backup round trips. Pass tests, lint and build, and inspect artist-detail and grouping flows in the browser using fixtures.

## Scope and decisions

- This feature manages a personal archive's display and artist statistics. Spotify's own profiles cannot be merged through this UI.
- Choosing metadata alone never combines listening statistics. Existing same-name credits are already aggregated by the archive; multiple Spotify IDs do not imply additional source events.
- User-supplied selections are explicit owner decisions, not provider-verified matches. Provider metadata stays attached to its original Spotify ID.
- Profile selection and grouping are independent, configurable options in artist details. The owner explicitly saves member entries and a display name; no personal archive decisions are applied during implementation.

## Spec refinement

The optional review was offered. The user directed implementation with “make it a configurable option”; proceed without an additional review round.
