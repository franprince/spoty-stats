# Public Home: verification

Branch `feat/public-home`, not merged and not deployed. Recorded 2026-12-15.

Server tests: `bun test tests/server/<file>`. UI tests: `bunx vitest run tests/ui/<file>`.

| # | Criterion | Proof |
|---|---|---|
| 1 | Off or wrong token answers 404 | `tests/server/public-page-serve.test.ts`: "off, no token, no copy, or a copy from another build answer 404 no-store", "look-alike paths answer 404 no-store"; `tests/server/public-page.test.ts`: "switching off answers 404; switching on again keeps the same token" |
| 2 | On, the link answers 200 with the public Home, no cookies | `public-page-serve.test.ts`: "the exact link answers 200 with the stored HTML and the listed headers"; `public-page.test.ts`: "switching on creates a 22-character token, builds once and serves the page" |
| 3 | Served with an executor, store and database that fail if touched | `public-page.test.ts`: "a visit calculates nothing and reads nothing" |
| 4 | `/api/` routes still 401 without a session | `tests/server/public-page-http.test.ts`: "every session-only GET route still answers 401 without a session with the public page on" (includes `/api/home-timeline`), "the three owner routes answer 401 without a session" |
| 5 | POST, PUT, PATCH, DELETE on the link answer 405 | `public-page-serve.test.ts`: "POST, PUT, PATCH and DELETE answer 405 with Allow: GET, HEAD" |
| 6 | No session, preference, passkey or revision field; no chapters | `public-page.test.ts`: "the embedded data has no session, preferences, passkeys or revision key", "chapter titles and notes never appear", "only the known timeline fields are embedded" |
| 7 | Cache, robots, referrer, ETag headers; no Set-Cookie; 304 | `public-page-serve.test.ts`: "the exact link answers 200 with the stored HTML and the listed headers", "a matching If-None-Match answers 304 with no body and the same Cache-Control" |
| 8 | Public page renders from the embedded copy with `fetch` failing; months, wall, pause | `tests/ui/public-home.test.tsx`: "renders the deck, the waveform and the record wall from the embedded copy with no request", "a visitor steps to an earlier month and back", "a visitor opens a month from the record wall", "a visitor pauses motion", "never opens the device frame store" |
| 9 | No details trigger, Play story, period control, navigation, frame editor or sign-in form | `public-home.test.tsx`: "no private control is present", "names that open details on the owner's Home are plain text" |
| 10 | Rebuilt when the local day changes, not on archive change; failed build keeps the copy | `public-page.test.ts`: "an archive change during the day does not rebuild; a new local day does", "a failed build keeps the old copy and retries after 60 seconds", "a busy server postpones the build and keeps the old copy" |
| 11 | Same-build restart serves with no calculation; other build never served | `public-page.test.ts`: "a new store on the same directory serves today's copy without calculating", "a copy from another build is not served and is rebuilt on refresh"; `public-page-serve.test.ts` (other build answers 404) |
| 12 | Replace link: old address 404 at once | `public-page.test.ts`: "replaceLink makes the old path 404 and the new one 200 without rebuilding", "replacing the link during a build serves the new path once built" |
| 13 | Owner's Home at `/` renders the same HTML | `tests/server/home-page.test.ts` and the first two tests of `tests/ui/home-ssr.test.tsx` are unchanged since the commit that introduced them (256be2b) and pass after the template refactor; `home-ssr.test.tsx` "renders the public copy as the deck..." covers the public entry |
| 14 | Public page matches the owner's Home on desktop and phone | checked by eye, not with the pixel tool (see "Local browser verification") |
| 15 | Every file the page requests is `immutable` | `tests/server/public-page-assets.test.ts`: "every file the built public page requests is immutable" (reads the built `dist/share.html`; `share.html` now inlines its icon as a data URI and drops the un-hashed apple-touch-icon). The test is skipped when `dist/share.html` does not exist, and `bun run test` runs before the build, so it only runs when a build is present; it was run here after a rebuild, and `bun run ci` now runs it again right after `bun run build` |
| 16 | Export contains neither token nor state | `public-page.test.ts`: "an archive export contains neither the token nor the setting" |
| 17 | Live second request shows `cf-cache-status: HIT` | pending: needs the owner to deploy and add the Cache Rule in `deploy/CDN.md`; then `curl -sI` the link twice and record the second `cf-cache-status` here |
| 18 | `bun run ci` passes | see "CI" below |

Owner panel: `tests/ui/public-page-panel.test.tsx` (switch, link, copy, replace, unavailable, empty, error states); owner routes: `public-page-http.test.ts` (503 unavailable, 400 bad body, 403 cross-site, 409 import running).

## Local browser verification

Local check by the controller on 2026-12-15: production build, one Bun process on 127.0.0.1:3105, scratch database filled by `tests/visual/make_fixture.py` (12,943 invented listens, 49 months).

- The link answered 200 with `Cache-Control: public, max-age=300, s-maxage=3600`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, an ETag and Brotli; POST answered 405; a wrong 22-character token answered 404.
- In the browser the public page made no request to `/api/` (resource timing entries), and every same-origin request was a hashed file under `/assets/`.
- Stepping to a month on the deck, opening January 2026 from the record wall (49 months drawn) and the "Updated December 15, 2026" line worked; the page has no links and no private controls (buttons present: Dark mode, month steps, Replay, Pause motion, Save card).
- At 375 px wide there is no horizontal overflow and the deck keeps the owner's layout.
- Compared with the owner's Home by eye at desktop and phone widths; the `tests/visual` pixel comparison was not run (about 40 minutes), so criterion 14 is "checked by eye".
- Found there and fixed afterwards: switching the page on did not build the copy in the same request, because `PUT /api/public-page` was counted as an archive mutation and the build was postponed about a minute. Fixed in `src/server/http.ts`; test `tests/server/public-page-http.test.ts`: "switching on through the route builds the copy in the same request".

Criterion 17 (live `cf-cache-status: HIT`) stays pending until the owner deploys and adds the Cache Rule.

## Deviations from the spec

- The spec says the copy is built "when the owner switches the page on or replaces the link". Replace link only swaps the token and does not rebuild: the copy contains no token, so a rebuild would produce the same page. The spec sentence, README and TECHNICAL_SPEC now say "when the owner switches the page on".

## Cloudflare

pending (after the owner deploys and adds the Cache Rule): two `curl -sI` requests, expected `cf-cache-status: MISS` then `HIT`. Rule and its documentation sources: `deploy/CDN.md`.

## CI

`bun run ci` in the worktree exited 0: `bun test` 439 pass, 0 fail (45 files); vitest 1027 pass (79 files); deployment unit tests 10 and 35 pass; `bun run build`; production-image persistence test PASS; Redis integration 7 pass. `bun run lint` is not meaningful inside `.worktrees/`, so lint and `format:check` were run on a clean detached checkout of the branch with its working changes copied in: both clean. `tests/deployment/persistence.py` now copies `share.html` into its build context (the production build reads it).
