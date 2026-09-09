# Track grouping tasks

- [x] Confirm refined scope and inspect existing identity, HTTP, UI and backup paths.
- [x] Create topic branch and review implementation plan against acceptance criteria.
- [x] Implement membership storage, conservative suggestions and atomic join/undo operations.
- [x] Integrate one identity resolver into reports, details and Insights.
- [x] Implement authenticated API and backup/restore compatibility.
- [x] Implement bulk review, detail access, visible members and undo.
- [x] Add and run meaningful server/UI regressions, then full test/lint/build gates.
- [x] Document behavior and complete spec/index/task status.

## Verification

- `bun run test`: 69 server tests and 29 UI tests passed (98 total).
- `bun run lint`: passed.
- `bun run build`: passed.
- `git diff --check`: passed.
- Regressions cover the 150 + 65 Fatal example, event/time conservation, partial/zero/unknown duration, album and date filters, grouped Insights, stale/overlapping bulk actions, member removal, v5/older backups, rollback conflicts, authentication and UI selection/apply/undo/error flows.
- Browser visual inspection was attempted against an isolated in-memory sample server, but Computer Use reported that no browser is available. No visual verification is claimed. The sample server was stopped.
- No grouping actions were applied to the owner's archive; the delivered review UI requires explicit selections. Existing unrelated working-tree changes were preserved. Delivery: commit this feature on `feat/track-grouping`, stacked after the separately verified listening-insights and UI-refresh commits; retain the Vercel draft locally.
