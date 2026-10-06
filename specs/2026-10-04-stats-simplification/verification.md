# Verification

## Initial JavaScript: Home vs. Overview (Task 10)

Measured with `vite build` and gzip level 9 over the startup closure: `index.html` entry scripts, the module preloads and stylesheets, plus the landing route chunk and its static imports. The baseline is `510863e`, the commit this branch started from, where Overview was the landing view.

| Landing view | Startup JS (gzip) | Startup CSS (gzip) | Total |
| --- | --- | --- | --- |
| Overview (`510863e`) | 83.62 kB | 15.34 kB | 98.96 kB |
| Home (this branch) | 83.57 kB | 13.99 kB | 97.55 kB |

Home stays within the Overview budget, so `MonthDetail` and `EntityDetails` don't need further lazy loading. `EntityDetails` is already lazy. The JS margin is small (0.05 kB), so watch Home's eager imports.

## Browser verification (Task 11)

Ran the production build (`bun run build`, served by `src/server/index.ts` on 127.0.0.1:3005) against a SQLite backup copy of `data/listening.db`. The original archive was never opened for writing. The password and Spotify client were blanked for the run. Driven with headless Chromium (Playwright) at 1440px, 390px and 320px in light and dark themes.

| # | Criterion | Result |
| --- | --- | --- |
| 1 | A bare URL opens Home with the latest month selected. All months 2015-09 → 2026-09 are reachable, grouped by year. No `/api/listening-stories` or `/api/report` request | Passed. Title "Music Stats — Home", September 2026 selected, 133 tiles in 12 year groups, neither request sent |
| 2 | Home leader shares match the Stories month stage for the same filters | Passed for 2026-09, 2021-03 and 2015-12. The top three leaders match to 0.01% (compared through both APIs with identical filters) |
| 3 | Gap, partial and few-listens labels; keyboard use | Passed. 2015-09 and 2026-09 are labeled as partial months. The archive has no gap months. Both low-evidence months are also partial, and the partial label takes precedence; the few-listens label is covered by `tests/ui/home.test.tsx`. ArrowLeft moved from September to August 2026 and Enter opened the August detail. Tab order and Home/End are covered by unit tests |
| 4 | Entity details from Home are limited to that month | Passed. The artist detail requested `/api/entity?…range=custom&from=2026-08-01&to=2026-08-31…` |
| 5 | Each old `?tab=` value lands on its new location | Passed: `overview`→Home, `rankings&kind=artists`→Favorites/Top lists (kind kept), `on-repeat`→Favorites/On repeat, `insights`→Explore/Habits, `stories`→Explore/Stories, `activity`→Your data/Activity, `data`→Your data/Import & backup, `explore`→Explore/Compare eras, unknown→Home |
| 6 | Period chips and the More filters badge; Last 12 months equals the equivalent custom range | Passed. The chip is pressed after selection, and the badge shows 1 after changing Content. The 12m report (2025-09-12 → 2026-09-12) has the same summary, artists and tracks as the custom range |
| 7 | Soundtrack preview and MP4 export from On repeat; Stories from Explore and from Play as story | Passed. "Update video preview" and "Export MP4" are available, and the export job finished (`status: done`, 5.1 MB). Play as story opened `?tab=explore&section=stories&month=2026-08` at August 2026, and the Stories tab plays from Explore |
| 8 | No horizontal page scroll at 320px | Passed after fix `505446a`. Before it, Explore → Habits measured 595px at 320px and 608px at 390px, because the heatmap's 540px minimum stretched the Explore grid. After the fix, all 17 sections fit at both 320px and 390px |

No page errors or console errors during the run. Screenshots were reviewed for Home (1440px light, 390px dark, 320px light), Favorites (390px light, 320px dark), On repeat, and Stories opened from Home.
