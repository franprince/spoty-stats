# Track grouping implementation plan

The owner confirmed the scope and authorized proceeding. Implement on `feat/track-grouping`, created from current `origin/main`, retaining all pre-existing working-tree changes.

1. Add separate group membership storage and a server module for conservative suggestions, transactional bulk joins, member removal and whole-group undo. Use the lexically first member URI as representative; resolve any member to it. Exclude IDs with conflicting recorded identity tuples. Validate stale selections and reject overlapping candidates rather than silently expanding groups. Existing groups never absorb new IDs automatically.
2. Supply the same cached resolver to analytics and Insights. Preserve observations, filters and album selection. Resolve detail requests through any member URI; keep representative display metadata tied to that exact URI. Invalidate reports on membership changes.
3. Add authenticated, same-origin grouping endpoints under existing HTTP controls. Include groups in version 5 backups, accepting v2–v4 backups; validate membership and conflicts inside the restore transaction.
4. Add an Archive bulk-review panel and a track-detail entry point, showing original IDs, artwork, names and full-archive counts. Offer search, bounded pages, explicit selection, apply, group undo and member removal. Invalidate affected UI queries after mutation; surface errors without reporting success.
5. Verify matching boundaries, conservation of events/time/raw records, filtered rankings and Insights, old/member links, cache refresh, transactional failure, backup compatibility/conflicts, authentication and UI select/apply/undo/error flows. Run required test, lint, build gates. Document behavior and mark tasks complete.

Acceptance mapping: storage/restore covers AC 2/6; resolver integration covers AC 1–4; suggestion validation covers AC 5; UI/API cover AC 1/8; regression checks and project gates cover AC 7 and cross-cutting invariants.

Routine decisions: persist groups globally across filters; review counts explicitly cover the whole archive. New imports can add suggestions but do not change an approved group's membership. Metadata edits never join or split tracks. No user-data joins are executed as part of implementation: the owner reviews and selects groups in the delivered UI.
