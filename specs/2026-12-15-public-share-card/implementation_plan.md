# Public share card: implementation plan

Spec: [spec.md](spec.md). Workplace: `.worktrees/public-seo`, branch `feat/public-seo` from `origin/main`.

## Files

| File | Change |
| --- | --- |
| `src/shared/share-card.ts` | New. `ShareCardData` (hours, events, months, since, leaders with name and image), `shareCardWidth/Height`, and `shareCardData(timeline)` |
| `src/video/ShareCard.tsx` | New. The 1200 × 630 still: brand, headline number, since line, top-three list, large #1 picture and a strip of the next four; initials on colour when a picture fails |
| `src/video/index.tsx` | Register the still as `ShareCard` |
| `src/server/share-card-worker.ts` | New. Child process: `openBrowser`, `selectComposition`, `renderStill` to a JPEG |
| `src/server/public-page/card.ts` | New. `renderShareCard(data)`: writes the input to a temp folder, spawns the worker with a 60 s limit, returns the bytes |
| `src/server/public-page/meta.ts` | New. `shareHead(card data, image address or null)`: the escaped tag block |
| `src/server/public-page/build.ts` | Build the card data, render (fall back to the previous card, then none), build the head, pass it to the template; `Copy.card` |
| `src/server/public-page/store.ts` | `card.jpg` and its name in `copy.json`; missing file means no copy |
| `src/server/public-page/serve.ts` | `/share/card/<32 hex>.jpg` |
| `src/server/public-page/index.ts` | Options `origin` and `rendering.card`; pass the previous card to the build |
| `src/server/home-page.ts` | `pageTemplate` returns `(initial, head?)`; the build identity also hashes `share.html` |
| `src/server/index.ts` | Pass `publicUrl` and the real renderer |
| `tests/server/public-page*.test.ts`, new `public-page-meta.test.ts`, `share-card.test.ts` | Criteria 1 to 10 |
| `README.md`, `TECHNICAL_SPEC.md`, `deploy/CDN.md`, `verification.md` | Document and record |

## Verification

- `bun test tests/server`, `bunx vitest run`, then lint and `format:check` from a copy outside `.worktrees/`, then `bun run ci`.
- Real render: production build, scratch archive from `tests/visual/make_fixture.py`, server on 127.0.0.1:3105, switch on, fetch the page and the card, look at the JPEG.
- Criterion 12 waits for the deploy.
