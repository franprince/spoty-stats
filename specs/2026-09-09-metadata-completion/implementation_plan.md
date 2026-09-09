# Implementation plan

Authorized by “do it” on September 9, 2026. Continue on the existing refactor branch and preserve all source data.

1. Extend catalog projections with field provenance, structured artist relationships and reversible overrides; accept both verified CDN hosts. Version portable backups while retaining v2 imports.
2. Add exact-ID public oEmbed and authenticated catalog completion through bounded, deduplicated persistent jobs. Reuse a serialized Spotify transport and coalesced refresh. Capture catalog data from recent-history responses.
3. Add detail-view artwork/player and metadata controls, independent polling controls, and a backlog/status panel. Requests happen only on explicit owner action or opted-in backlog processing.
4. Test richer merges, identity mismatch, overrides, backup round trips, provider errors, budgets, deduplication, restart recovery and UI behavior with mocked external calls.
5. Validate the supplied track through the public oEmbed path, confirm unchanged listening totals/source checksums, inspect desktop/mobile UI, update documentation and hand off.

6. Add a separate display-association table, validated local candidate selection, entity response/UI controls and backup compatibility; test identity preservation and reversible selection.
