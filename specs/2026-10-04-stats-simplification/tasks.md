# Tasks

- [x] 1. Last 12 months period, shared rolling-range list.
- [x] 2. Extract story values and saved-artwork lookup (snapshot-guarded refactor).
- [x] 3. Cached `/api/home-timeline` endpoint, warmed first.
- [x] 4. Four-destination navigation model with sections and legacy links.
- [x] 5. Period picker and More filters.
- [x] 6. Section tabs and Favorites (Top lists, On repeat with soundtrack video, Weekly favorites).
- [x] 7. Explore with Habits and Stories tabs; Stories opens at a given month.
- [x] 8. Your data tabs, including Activity and Coverage calendar.
- [x] 9. Home monthly timeline and month detail.
- [x] 10. App shell rewire, Overview removal, bundle-size check.
- [x] 11. Browser verification against the acceptance criteria; documentation.

Validation: `bun run test` passed with 255 server tests, 190 UI tests and 10 script tests. ESLint, TypeScript, the Vite production build and the video bundle passed. The UI suite was green in three consecutive full runs after the shared timeout setup (`tests/ui/setup.ts`). See [verification.md](verification.md) for the bundle measurement and browser results. Changes are local on `codex/stats-simplification` and not deployed.
