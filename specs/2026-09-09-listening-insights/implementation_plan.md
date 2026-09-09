# Implementation plan

Authorized by the user's request and follow-up “go”.

1. Add a typed, metadata-independent insights aggregator in `src/server/insights.ts`. Reuse the revision-bound observation snapshot and report filter selection. Pass the complete ordered archive so excluded events cannot create adjacency and earlier observations inform rediscovery.
2. Include bounded insights in the existing authenticated report endpoint. Use linear passes and maps; sort only aggregated outputs. Do not touch persistent history.
3. Add an Insights navigation destination and responsive component with summary cards, an interactive local weekday/hour heatmap, daypart favorites, artist pairings, repeat runs, returns, monthly discovery and artist breadth. Provide definitions, denominators and sparse-data messages alongside results. Reuse entity details for drilldowns.
4. Test archive edge cases in memory: filter boundaries, prior history, mixed types, tied timestamps, unknown and zero duration, timezone/DST, deterministic ordering and cache refresh. Test heatmap interaction, monthly selection, sparse displays and navigation in the UI.
5. Run `bun run test`, `bun run lint`, and `bun run build`. Check read-only performance on the real archive and visually inspect desktop/mobile if browser tooling is available. Update product documentation and spec status.

Acceptance coverage: steps 1–2 cover criteria 1–7; step 3 exposes criteria 1–7; steps 4–5 verify criterion 8 and the semantics of criteria 1–7.
