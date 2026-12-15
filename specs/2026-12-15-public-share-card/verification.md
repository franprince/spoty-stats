# Public share card: verification

Built on `feat/public-seo` in `.worktrees/public-seo`. Recorded 2026-12-15. Not merged, not deployed.

| #   | Criterion | Proof |
| --- | --- | --- |
| 1   | One of each tag, absolute picture address | `tests/server/public-page.test.ts`: "the copy carries one of each preview tag and an absolute card address that is served" |
| 2   | No token in the copy; Replace link does not rebuild | same test (`not.toContain(token)`); "replacing the link keeps the card address and renders nothing" |
| 3   | Robots unchanged, no `og:url`, no canonical | same first test; `public-page-serve.test.ts` and `public-page-assets.test.ts` robots assertions unchanged and passing |
| 4   | Names escaped | `tests/server/public-page-meta.test.ts`: "archive names are escaped in every tag" |
| 5   | Picture 200, headers, 304, 405, 404 | `public-page-serve.test.ts`: the three card tests |
| 6   | Page off: picture 404 | `public-page-serve.test.ts` (off case); `public-page.test.ts` first card test (after `setEnabled(false)`) |
| 7   | Serving the picture touches nothing | `public-page.test.ts`: "serving the card reads nothing and renders nothing" |
| 8   | Failed render still serves a page | `public-page.test.ts`: "a failed render keeps the previous card; with none the page is built without a picture" |
| 9   | Restart serves the stored picture | `public-page.test.ts`: "a new store on the same directory serves the stored card without rendering"; `public-page-store.test.ts`: three card tests |
| 10  | Shell change alone changes the build identity | `public-page-meta.test.ts`: "the build identity changes with the shell alone" |
| 10a | Previous picture answers one build longer | `public-page.test.ts`: "after a new day the previous card address still answers; with the page off neither does"; `public-page-serve.test.ts`: "the previous card stays answerable beside the current one"; `public-page-store.test.ts`: "the previous card round-trips and is dropped when a copy has none" |
| 10b | Initials on Home means no picture on the card | `public-page-meta.test.ts`: "card data takes rounded hours, the first year and five leaders with the pictures the page shows" (the function `buildCopy` calls with the copy's own frames) |
| 11  | Real render | see below |
| 12  | Live `curl -A Twitterbot` | not done: waits for the deploy |
| 13  | `bun run ci` | see "CI" below |

## Real render

On 2026-12-15: production build, scratch database from `tests/visual/make_fixture.py`, one Bun process on 127.0.0.1:3105, no `APP_PASSWORD`.

- Switching on through `PUT /api/public-page` answered in under a second with the copy built and `card.jpg` (72,797 bytes) beside it.
- The served page had each tag once: title "731 hours of music since 2022", the description naming three artists (one in Japanese), `twitter:card` `summary_large_image`, and the picture address under the server's public URL.
- The picture answered 200 `image/jpeg` to a `Twitterbot` user agent with the page's `Cache-Control`, `X-Robots-Tag`, an ETag and no cookie; `POST` answered 405 and another name 404. `file` reports a 1200 × 630 JPEG.
- Looked at by eye: the invented archive has no saved pictures, so every frame showed initials on colour. A separate render of the worker with remote pictures (116 KB) showed the large first picture, the strip of four, a long name cut with an ellipsis, Japanese text, and a picture address that does not resolve replaced by initials without failing the render.

Not checked: the card with real Spotify artwork, and how X draws it (criterion 12 and the live site).

## CI

`bun run ci` passed on 2026-12-15 on the code of this commit: 465 server tests, 1,030 UI tests, the Python suites, lint, the build, the built-page asset test and the persistence and Redis checks. `bun run lint` and `bun run format:check` were also run from a copy outside `.worktrees/` and were clean.
