# Public Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only Home at `/share/<token>`, served as bytes prepared once a day, with no public API route and no calculation, database read or session per visit.

**Architecture:** A new `src/server/public-page/` module owns a small file store (setting, token, copy) under the data directory, a daily builder that renders the All history timeline through the existing analytics service and server renderer, and a request handler that returns the stored bytes. `src/server/index.ts` calls that handler before `/api/` and before the signed-in Home. In the browser, a second Vite entry (`share.html` → `src/public.tsx`) mounts Home inside a `ReadOnly` context that removes every control needing the API.

**Tech Stack:** Bun server and `bun:test`, React 19, TanStack Query, Vite multi-page build, Vitest with Testing Library and `userEvent`.

**Spec:** `specs/2026-12-15-public-home/spec.md`. Read it first; this plan does not repeat its reasons.

## Global Constraints

- No route under `/api/` becomes reachable without a session.
- The public handler imports nothing from `http.ts`, `auth`, `analytics-cache` or `bun:sqlite`. It works on values handed to it.
- Link shape: `/share/<token>`, token = 22 URL-safe characters (`randomBytes(16).toString('base64url')`).
- Page headers, verbatim: `Cache-Control: public, max-age=300, s-maxage=3600`; `X-Robots-Tag: noindex, nofollow`; `Referrer-Policy: no-referrer`; `X-Content-Type-Options: nosniff`; `Vary: Accept-Encoding`; an `ETag`. Never `Set-Cookie`.
- 404 responses carry `Cache-Control: no-store`.
- The copy is All history, `content=music`, `minimum_ms=0`, in the owner's timezone (`readPreferences(db).timezone`, else the server's fallback zone).
- The setting, token and copy live in `<directory of DB_PATH>/public-page/`, never in SQLite.
- The embedded data has no `session`, `preferences`, `passkeys` or `revision` key at any depth.
- The owner's Home at `/` must render byte-identical HTML for the existing SSR test fixture.
- UI tests use `userEvent` (project rule). No code comments beyond non-obvious correctness constraints.
- Keep the poster look: the public page uses Home's own components and styles, not a reduced variant.
- Work in this worktree (`.worktrees/public-home`, branch `feat/public-home`). `bun run lint` fails inside `.worktrees/` (known); run lint from a clean clone or in CI.

## Review Focus

1. **Redeploy with a copy from the old build on disk.** Expected: 404 until rebuilt, never the old HTML. (Task 3)
2. **Build requested while an import or Spotify update is writing.** Expected: the previous copy keeps being served and the build retries. (Task 3)
3. **`HEAD`, `If-None-Match` and clients without gzip or Brotli.** Expected: correct status, no body for `HEAD` and 304, identity bytes when no encoding is accepted. (Task 2)
4. **Token look-alikes:** trailing slash, extra path segment, different case, percent-encoding, query string. Expected: only the exact path matches; a query string is ignored. (Task 2)
5. **Data directory not writable.** Expected: switching on fails with a clear error in the panel; the server keeps running and the page stays off. (Tasks 1 and 6)

---

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/public-page.ts` (new) | `PublicHomeBootstrap`, `PublicPageState` types |
| `src/server/public-page/store.ts` (new) | Read and write the setting, token and copy files |
| `src/server/public-page/serve.ts` (new) | Turn a request plus in-memory state into a response |
| `src/server/public-page/build.ts` (new) | Fetch the timeline, strip it, render and compress the copy |
| `src/server/public-page/index.ts` (new) | Compose store, builder, daily timer and owner actions |
| `src/server/routes/public-page.ts` (new) | Signed-in owner routes |
| `src/server/home-page.ts` | Export the template builder for a second entry |
| `src/server/http.ts`, `src/server/index.ts` | Wiring |
| `share.html`, `src/public.tsx` (new) | Public browser entry |
| `src/read-only.ts` (new) | `ReadOnly` context |
| `src/components/public/PublicHome.tsx`, `public-home.css` (new) | Public shell around Home |
| `src/entry-server.tsx` | `renderPublicHome` |
| `src/components/home/*.tsx`, `src/components/artwork/frames.ts` | Honour `ReadOnly` |
| `src/components/archive/PublicPagePanel.tsx` (new), `src/components/YourData.tsx` | Owner panel |
| `vite.config.ts` | Second HTML input |
| `deploy/CDN.md` (new), `deploy/DOKPLOY.md`, `TECHNICAL_SPEC.md`, `FUNCTIONAL_SPEC.md`, `README.md` | Documentation |

---

### Task 1: Store for the setting, token and copy

**Files:**
- Create: `src/shared/public-page.ts`, `src/server/public-page/store.ts`
- Test: `tests/server/public-page-store.test.ts`

**Interfaces:**
- Produces:

```ts
// src/shared/public-page.ts
export interface PublicHomeBootstrap {
  timezone: string;
  built_at: string; // ISO instant
  timeline: Omit<HomeTimeline, 'revision'>;
  frames: { defaultFrame?: Preferences['defaultFrame']; frames: NonNullable<Preferences['frames']> };
}
export interface PublicPageState {
  available: boolean; // false when no server-rendering build is loaded
  enabled: boolean;
  path: string | null; // '/share/<token>' when a token exists
  built_at: string | null;
  empty: boolean; // archive has no counted listen
}

// src/server/public-page/store.ts
export interface Copy {
  day: string; // local YYYY-MM-DD the copy was built for
  build: string; // app build identity
  built_at: string;
  etag: string; // quoted strong ETag
  html: Uint8Array;
  gzip: Uint8Array;
  br: Uint8Array;
}
export interface Setting { enabled: boolean; token: string | null }
export function createPublicStore(directory: string): {
  readSetting(): Promise<Setting>; // { enabled: false, token: null } when missing or malformed
  writeSetting(setting: Setting): Promise<void>; // atomic: temp file then rename, mode 0o600
  readCopy(): Promise<Copy | null>; // null when any part is missing or malformed
  writeCopy(copy: Copy): Promise<void>; // atomic per file, meta written last
  clearCopy(): Promise<void>;
};
```

- [ ] **Step 1: Write failing tests** in `tests/server/public-page-store.test.ts`, each on a fresh `mkdtemp` directory:
  - `missing files read as off with no token and no copy`
  - `a setting survives a new store on the same directory`
  - `a copy round-trips byte for byte, with day, build, built_at and etag`
  - `a truncated meta file reads as no copy`
  - `writeSetting rejects when the directory is read-only` (chmod `0o500`, expect rejection)
- [ ] **Step 2:** Run `bun test tests/server/public-page-store.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the two files. Files in the directory: `setting.json`, `copy.json` (meta), `copy.html`, `copy.html.gz`, `copy.html.br`. Create the directory with mode `0o700` on first write.
- [ ] **Step 4:** Run the test file. Expected: PASS.
- [ ] **Step 5:** Commit `feat(public): store the public page setting and copy on disk`.

### Task 2: Serving prepared bytes

**Files:**
- Create: `src/server/public-page/serve.ts`
- Test: `tests/server/public-page-serve.test.ts`

**Interfaces:**
- Consumes: `Copy`, `Setting` from Task 1.
- Produces:

```ts
export interface Served { setting: Setting; copy: Copy | null; build: string; hosts: (url: URL) => boolean }
/** null when the path is not under /share/. Never throws. */
export function servePublicPage(req: Request, url: URL, served: Served): Response | null;
```

- [ ] **Step 1: Write failing tests.** A helper builds `Served` with token `'A'.repeat(22)`, a copy whose `build` matches, and `hosts: () => true`.
  - `the exact link answers 200 with the stored HTML and the listed headers` — assert each header from Global Constraints verbatim, `Content-Type: text/html; charset=utf-8`, and `headers.getSetCookie()` is empty.
  - `Brotli is preferred, then gzip, then identity` — three `Accept-Encoding` values, assert `Content-Encoding` and the body bytes.
  - `HEAD answers 200 with no body`; `a matching If-None-Match answers 304 with no body and the same Cache-Control`
  - `POST, PUT, PATCH and DELETE answer 405 with Allow: GET, HEAD`
  - `a query string is ignored`
  - `look-alike paths answer 404 no-store` — `/share/`, `/share/<token>/`, `/share/<token>/x`, lower-cased token, `/share/%41…`, a token of another length
  - `off, no token, no copy, or a copy from another build answer 404 no-store`
  - `an unexpected host answers 404`
  - `paths outside /share/ return null` — `/`, `/shared`, `/api/session`
- [ ] **Step 2:** Run `bun test tests/server/public-page-serve.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Compare the token with `timingSafeEqual` on equal-length buffers; reject other lengths first. Match on `url.pathname` only.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(public): serve the prepared public page`.

### Task 3: Building the copy once a day

**Files:**
- Create: `src/server/public-page/build.ts`, `src/server/public-page/index.ts`
- Modify: `src/server/home-page.ts` (export a template builder that takes the manifest entry key and the root HTML)
- Test: `tests/server/public-page.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2; `createAnalyticsService(...).handle(req, url)`; `readPreferences(db)`; `calendar(timezone)(timestamp).day` from `src/server/analytics`.
- Produces:

```ts
// src/server/home-page.ts — homeTemplate keeps its behaviour for Home
export function pageTemplate<T>(html: string, manifest: Manifest, entry: string, scriptId: string, render: (initial: T) => string): (initial: T) => string;
export async function loadPublicTemplate(): Promise<{ template: (initial: PublicHomeBootstrap) => string; build: string } | undefined>;
// build = first 16 hex chars of sha256(dist/.vite/manifest.json)

// src/server/public-page/index.ts
export function createPublicPage(db: Database, options: {
  directory: string;
  analytics: Pick<ReturnType<typeof createAnalyticsService>, 'handle'>;
  rendering?: { template: (initial: PublicHomeBootstrap) => string; build: string };
  timezone: () => string;
  hosts: (url: URL) => boolean;
  busy: () => boolean;
  now?: () => number;
}): Promise<{
  handle(req: Request, url: URL): Response | null;
  state(): PublicPageState;
  setEnabled(enabled: boolean): Promise<PublicPageState>; // on: token if none, then build
  replaceLink(): Promise<PublicPageState>;
  refresh(): Promise<void>; // one pass of the daily check; start() calls it on a timer
  start(intervalMs?: number): () => void; // default 60000; returns stop
}>;
```

- [ ] **Step 1: Write failing tests** in `tests/server/public-page.test.ts`. Fixture: in-memory database with one imported listen (as in `tests/server/home-page.test.ts`), a real analytics service with a counting executor, a stub template `({ timeline }) => '<p>' + timeline.summary.events + '</p>'`, a temp directory and a settable `now`.
  - `switching on creates a 22-character token, builds once and serves the page`
  - `a visit calculates nothing and reads nothing` — after the build, replace the executor with one that throws and call `db.close()`; `handle` still answers 200 (spec criterion 3)
  - `the embedded data has no session, preferences, passkeys or revision key` — parse the `<script id="public-home">` JSON and walk it
  - `chapter titles and notes never appear` — insert a chapter titled `Private chapter` with note `Private note`; neither string is in the HTML
  - `only frames of artists on Home are included` — save preferences with frames for `artist:<leader key>` and `artist:unrelated`; only the first is embedded
  - `an archive change during the day does not rebuild; a new local day does` — import another listen and `refresh()`: executor count unchanged; advance `now` past local midnight and `refresh()`: count is one higher and the page shows the new total
  - `a busy server postpones the build and keeps the old copy`
  - `a failed build keeps the old copy and retries after 60 seconds`
  - `a new store on the same directory serves today's copy without calculating`
  - `a copy from another build is not served and is rebuilt on refresh`
  - `replaceLink makes the old path 404 and the new one 200 without rebuilding`
  - `switching off answers 404; switching on again keeps the same token`
  - `an empty archive builds nothing and reports empty`
  - `without rendering, state is unavailable and setEnabled rejects`
  - `an archive export contains neither the token nor the setting` — run the exporter used by `tests/server/exporter.test.ts` and search its output for the token
- [ ] **Step 2:** Run `bun test tests/server/public-page.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `build.ts`: request `/api/home-timeline?timezone=<zone>` through `analytics.handle`, drop `revision`, collect artist keys from `summary.leaders` and every month's `leaders`, pick matching `frames` plus `defaultFrame` from `readPreferences(db)`, render with the template, compress (gzip level 9, Brotli quality 11), ETag = `"` + first 32 hex of sha256(html) + `"`. No copy when `summary.events === 0`.
- [ ] **Step 4:** Implement `index.ts`. Load setting and copy once at creation. `refresh()` builds when enabled, rendering exists, not busy, no build in flight, and the copy is missing, has another `build`, or `day !== calendar(timezone())(now()).day`. One build at a time; after a failure wait 60 seconds.
- [ ] **Step 5:** Refactor `homeTemplate` onto `pageTemplate` (entry `src/components/home/Home.tsx`, script id `home-bootstrap`). `loadPublicTemplate` reads `dist/share.html`, entry `src/public.tsx`, script id `public-home`, and adds `<meta name="robots" content="noindex, nofollow">`.
- [ ] **Step 6:** Run `bun test tests/server/public-page.test.ts tests/server/home-page.test.ts`. Expected: PASS, Home tests unchanged.
- [ ] **Step 7:** Commit `feat(public): build the public copy once a day`.

### Task 4: Wiring and owner routes

**Files:**
- Create: `src/server/routes/public-page.ts`
- Modify: `src/server/http.ts` (new `publicPage?` option; route after the import-busy check so changes get 409 during an import; expose `acceptsHost`), `src/server/index.ts`
- Test: `tests/server/public-page-http.test.ts`; extend `tests/server/http.test.ts`

**Interfaces:**
- Consumes: `createPublicPage` result from Task 3.
- Produces: signed-in routes
  - `GET /api/public-page` → `PublicPageState`
  - `PUT /api/public-page` with `{ "enabled": boolean }` and no other key → `PublicPageState`
  - `POST /api/public-page/link` → `PublicPageState`
  - 503 with `{ error: 'The public page needs a production build.' }` when unavailable

- [ ] **Step 1: Write failing tests.**
  - `the three owner routes answer 401 without a session`
  - `every session-only GET route still answers 401 without a session with the public page on` — at least `/api/home-timeline`, `/api/report`, `/api/entity`, `/api/chapters`, `/api/preferences`, `/api/public-page`
  - `PUT with an extra key or a non-boolean answers 400`
  - `a cross-site PUT is rejected with 403` (existing origin guard)
  - `owner changes answer 409 while an import is running`
  - `the page is answered before the API and before signed-in Home` — compose the fetch function as `index.ts` does (extract it as `createFetch({ publicPage, app, homePage, staticFiles })` in `src/server/index.ts` or a small `src/server/fetch.ts`) and assert `/share/<token>` never calls `app.handle`
- [ ] **Step 2:** Run `bun test tests/server/public-page-http.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. In `index.ts`: directory = `join(dirname(DB_PATH), 'public-page')` (skip the feature when `DB_PATH` is `:memory:`), `busy` = the existing `busy()`, `timezone` = `homeZone`, `rendering` = `await loadPublicTemplate()`; call `publicPage.handle` first in `fetch`; `start()` after the server listens and stop it on shutdown.
- [ ] **Step 4:** Run `bun test tests/server`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(public): wire the public page and its owner routes`.

### Task 5: Public mode in the browser

**Files:**
- Create: `share.html`, `src/public.tsx`, `src/read-only.ts`, `src/components/public/PublicHome.tsx`, `src/components/public/public-home.css`
- Modify: `vite.config.ts`, `src/entry-server.tsx`, `src/components/home/Home.tsx`, `MonthDetail.tsx`, `LeaderDetail.tsx`, `NowPlayingDeck.tsx`, `src/components/artwork/frames.ts`
- Test: `tests/ui/public-home.test.tsx`; extend `tests/ui/home-ssr.test.tsx`

**Interfaces:**
- Consumes: `PublicHomeBootstrap` from Task 1.
- Produces:

```ts
// src/read-only.ts
export const ReadOnlyContext = createContext<PublicHomeBootstrap['frames'] | null>(null);
export const useReadOnly = () => useContext(ReadOnlyContext); // null on the owner's site

// src/components/public/PublicHome.tsx
export function PublicHome({ initial }: { initial: PublicHomeBootstrap }): JSX.Element;
export function createPublicClient(initial: PublicHomeBootstrap): QueryClient;

// src/entry-server.tsx
export function renderPublicHome(initial: PublicHomeBootstrap): string;
```

- [ ] **Step 1: Write failing tests** in `tests/ui/public-home.test.tsx`. Stub `fetch` with a function that fails the test when called. Fixture: a three-month timeline from `tests/ui/fixtures/home-panels`.
  - `renders the deck, the waveform and the record wall from the embedded copy with no request`
  - `a visitor steps to an earlier month and back` (userEvent on the deck's step buttons)
  - `a visitor opens a month from the record wall`
  - `a visitor pauses motion`
  - `the theme switch changes the theme and stores it in this browser only`
  - `no private control is present` — no button named `Play as story`, no period control, no navigation landmark with other destinations, no sign-in form, no frame editor toggle, no "Open your data", no week's favourite region, no chapters list
  - `names that open details on the owner's Home are plain text` — the leader's name is not inside a button
  - `shows "Updated" with the build date`
  - `an owner frame from the copy is applied to the leader's picture`
  - `server and client markup agree` — `renderPublicHome(initial)` then `hydrateRoot` with no hydration warning (pattern in `home-ssr.test.tsx`)
- [ ] **Step 2:** Run `bunx vitest run tests/ui/public-home.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** `createPublicClient`: `staleTime: Infinity`, `retry: false`, a default `queryFn` that throws `Error('The public page makes no requests.')`, seeded with `['home-timeline', filterQuery(defaultFilters(timezone))]`.
- [ ] **Step 4:** `PublicHome`: wraps in `ReadOnlyContext.Provider` and `PreferenceContext.Provider value={null}`; header with `Brand` and `ThemeToggle`; `<Home query=… timezone=… />` with no callbacks; a line `Updated <date>` formatted in `initial.timezone` with a fixed `en` locale so server and client agree.
- [ ] **Step 5:** Make Home honour read-only, each as a minimal branch on `useReadOnly()`:
  - `Home.tsx`: `onPlayStory` becomes optional; skip `useTimelineNames` (pass `false`), the `WeekFavorite` block and the "Open your data" button.
  - `MonthDetail.tsx`: render "Play as story" only when `onPlayStory` is given. "Save card" stays (it runs in the browser only).
  - `LeaderDetail.tsx`, `NowPlayingDeck.tsx`: render names as text instead of dialog buttons, and omit `EntityDialog`, `FrameToggle` and `FrameEditor`.
  - `frames.ts`: when read-only, take `frames` and `defaultFrame` from the context, disable both `useStored` queries and return a control that cannot edit.
- [ ] **Step 6:** `src/public.tsx` imports the same base styles as `main.tsx`, reads `#public-home`, and hydrates `PublicHome`. `share.html` copies `index.html`'s head (theme script, preconnect, font preload) without the manifest link, with the robots meta and title `Music Stats — Shared listening`. Add `build.rollupOptions.input = { main: 'index.html', share: 'share.html' }`.
- [ ] **Step 7:** Run `bunx vitest run tests/ui/public-home.test.tsx tests/ui/home-ssr.test.tsx tests/ui/home.test.tsx tests/ui/home-wall.test.tsx tests/ui/style-contract.test.ts`. Expected: PASS. The owner's SSR markup assertion is unchanged.
- [ ] **Step 8:** Run `bun run build`. Expected: `dist/share.html` exists and `dist/.vite/manifest.json` has a `src/public.tsx` entry.
- [ ] **Step 9:** Commit `feat(public): add the read-only Home entry`.

### Task 6: The owner's panel

**Files:**
- Create: `src/components/archive/PublicPagePanel.tsx`
- Modify: `src/components/YourData.tsx`, `src/navigation.ts` only if Your data lists its panels there
- Test: `tests/ui/public-page-panel.test.tsx`

**Interfaces:**
- Consumes: the three owner routes from Task 4 through `api()`; query key `['public-page']`.

- [ ] **Step 1: Write failing tests** (fetch stubbed per route, `userEvent`):
  - `off: shows the switch and no link`
  - `switching on shows the full link and when it was built` — link text is `location.origin + path`
  - `Copy link writes the link to the clipboard`
  - `Replace link asks for confirmation, then shows the new link`
  - `says a CDN may show the old page for up to an hour after switching off or replacing`
  - `unavailable: explains that a production build is needed and offers no switch`
  - `empty archive: says there is nothing to share yet`
  - `a failed change shows the server's message and leaves the switch as it was`
- [ ] **Step 2:** Run `bunx vitest run tests/ui/public-page-panel.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implement with the existing `src/components/ui` primitives and archive panel styles, following `ScheduledBackups.tsx` for layout. Mutations must not count as archive changes: keep them out of the analytics invalidation by adding `/api/public-page` beside `/api/preferences` in the display-only check in `src/api.ts`.
- [ ] **Step 4:** Run the panel test and `tests/ui/your-data.test.tsx`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(public): add the public page panel to Your data`.

### Task 7: CDN, documentation and whole-feature verification

**Files:**
- Create: `deploy/CDN.md`
- Modify: `deploy/DOKPLOY.md`, `TECHNICAL_SPEC.md`, `FUNCTIONAL_SPEC.md`, `README.md`, `specs/INDEX.md`, `specs/2026-12-15-public-home/spec.md` (status), `specs/2026-12-15-public-home/verification.md` (new)
- Test: `tests/server/public-page-assets.test.ts`

- [ ] **Step 1: Write a failing test** `every file the built public page requests is immutable`: skip when `dist/share.html` is absent; otherwise parse its `src` and `href` values that start with `/`, request each through `createStaticHandler('dist')` and assert `Cache-Control: public, max-age=31536000, immutable`. Fix `share.html` (for example the favicon) until it passes.
- [ ] **Step 2:** Read Cloudflare's current Cache Rules documentation and write `deploy/CDN.md`: one rule for URI paths starting with `/share/` (eligible for cache, use the origin's cache-control, ignore the query string in the cache key), how to purge `/share/` after a deploy or after switching off, and how to check `cf-cache-status`. State which settings were confirmed from the documentation and on what date.
- [ ] **Step 3:** Update the specs and README with the route, the files under `public-page/`, the daily schedule and the owner routes. Note in `deploy/DOKPLOY.md` that `public-page/` lives in the same volume.
- [ ] **Step 4:** Run `bun run ci`. Expected: PASS (run lint outside `.worktrees/`).
- [ ] **Step 5:** Verify locally with the scratch database and one Bun process on port 3105 (project's local verification setup): switch on, open the link in a browser with no cookies, check the network panel shows no `/api/` request, step through months, open a month from the wall. Compare the deck, waveform, month detail and wall with the owner's Home at desktop and phone widths using `tests/visual`. Record the results in `verification.md`.
- [ ] **Step 6:** After the owner deploys and adds the Cache Rule: request the link twice with `curl -sI` and record `cf-cache-status: HIT` in `verification.md`. Until then mark spec criterion 17 as pending there.
- [ ] **Step 7:** Commit `docs(public): describe the public page and its CDN rule`.

---

## Acceptance criteria coverage

| Spec criterion | Task |
|---|---|
| 1, 2, 5, 7 | 2 |
| 3, 6, 10, 11, 12, 16 | 3 |
| 4 | 4 |
| 8, 9 | 5 |
| 13 | 3 (template refactor), 5 (SSR test) |
| 14 | 7 step 5 |
| 15 | 7 step 1 |
| 17 | 7 step 6 |
| 18 | 7 step 4 |
| Owner controls (Goals 1 and 6) | 4, 6 |
