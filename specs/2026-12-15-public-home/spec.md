# Public Home: a read-only page to share, served as a daily copy

Status: Implemented (approved 2026-12-15 by the owner: "Approve spec"); built on feat/public-home, not merged and not deployed; see verification.md

On December 15, 2026 the owner asked for "a public view that is read only so I
can share my stats", with "no possibility to change anything or to add load to
the server". Asked what a visitor should see, the owner answered: "We can
start with just the home". Shown three ways to build it, the owner answered:
"we could work a cdn that updates once a day".

The owner decided:

- **A public, read-only view exists**, reachable without signing in.
- **It starts with Home only.**
- **A visitor can change nothing and adds no work to the server.**
- **A CDN that updates once a day** is acceptable freshness.

How that sentence maps onto the build (approach A below, and how long the CDN
keeps its copy) is the builder's reading and needs the owner's confirmation.

Everything else below is the builder's call, listed under Decisions for the
owner to check.

## How things work today

- Every route under `/api/` except health and sign-in needs a session
  (`src/server/http.ts`). Reads and writes pass the same gate.
- Home is drawn from one answer, `/api/home-timeline`. Over All history it
  holds the summary, every month's leaders, songs and albums, and the
  pictures' addresses. Stepping through months and the record wall need no
  further request.
- The server already keeps that answer ready: `watchHome` recalculates it
  when the archive changes, and a signed-in visit to `/` is rendered on the
  server from it (`src/server/home-page.ts`).
- The All history answer does not depend on today's date: the server uses
  the date only to key its memo for rolling periods, and Home's components
  read no clock. A copy stays correct until the archive changes.
- Build files with a hash in their name are served without sign-in as
  `public, max-age=31536000, immutable`, so a CDN keeps them. A request for
  a build file that no longer exists gets `index.html` instead of a 404
  (`src/server/static.ts`).
- Pictures are loaded by the browser from Spotify's image servers, not from
  this server.
- Home also makes requests a visitor must not make: the session and revision
  checks, life chapters and era names, the week's favourite (`/api/report`),
  and the details dialog (`/api/entity`, a new calculation per item).
- The live site is already behind Cloudflare, which does not store its pages
  today (`cf-cache-status: DYNAMIC`).

## Goals

1. The owner can switch on a public page and copy its link from Your data.
2. The page shows Home over All history: the Now playing deck, the month
   waveform, each month's detail and the record wall, with the same look and
   motion as the owner's Home.
3. A visit runs no calculation, reads no database row and opens no session.
   The server answers with bytes prepared earlier.
4. The copy is rebuilt once a day. The CDN keeps the page for an hour and
   the build files for a year, so most visits never reach the server at all.
5. Nothing a visitor sends can change the archive, the catalog, the
   preferences or the copy.
6. The owner can switch the page off or replace its link at any time.

## Non-goals

- No other destination (Moments, Favorites, Explore, Your data) in public.
- No period picker, content filter or timezone choice for visitors. The copy
  is All history, music, in the owner's timezone.
- No details dialog, no Play story, no week's favourite card, no life
  chapters and no era names on the public page (see Decisions).
- No public API route. `/api/` stays fully behind sign-in.
- No Cloudflare API token in the app and no automatic purge.
- No visitor counter or analytics.
- No upload of the copy to a separate static host. The design leaves room
  for it (see Approaches).
- No change to how the owner's Home looks or behaves.

## Anti-goals

- A public route that reaches the analytics service, the worker or SQLite,
  even on a cache miss.
- "No load" that depends on a rate limit holding.
- Any session, preference, passkey or revision field in the public page.
- A response that sets a cookie or varies by cookie, which would stop the CDN
  from storing it.
- A public page that is quieter than Home: smaller pictures, no motion, a
  plain list. It must keep the poster look.
- A control on the public page that looks usable and then fails or asks for
  sign-in.

## Approaches

- **A, prepared page on the same server, CDN in front (picked).** The server
  renders the public Home once a day and keeps the finished page. A visit
  returns those bytes before any sign-in, database or calculation code. The
  page is marked cacheable, so Cloudflare answers repeat visits. Trade-off:
  the first visit per CDN location per day still reaches the server, for one
  small file.
- **B, prepared page pushed to a static host.** Same page, uploaded on each
  rebuild. No visit reaches the server. Trade-off: an outside account, deploy
  credentials on the VPS and a second place to fail. Not picked for now; A's
  copy is a file on disk, so B is later "also write it there".
- **C, open the Home data route read-only with rate limits.** Ruled out:
  visitors reach the calculation code, and the guarantee is only as good as
  the limits.

The builder reads the owner's "a cdn that updates once a day" as A with a
daily rebuild. It could also mean B; see Decisions.

## Design

### The link

- The address is `/share/<token>`. The token is 22 random URL-safe characters
  made by the server. Nothing else on the site links to it.
- The setting is off by default. Switching it on creates a token if there is
  none. "Replace link" makes a new token; the old address stops working on
  the server at once.
- The setting and token are stored in a file beside the copy, under the data
  directory, and not in the archive database. Exports and backups of the
  archive never carry the link, and restoring an archive neither publishes
  nor unpublishes anything. The server keeps both in memory after startup,
  so a visit reads nothing from disk.

### The copy

- Built from the All history `/api/home-timeline` answer in the owner's
  timezone, through the analytics service the owner's Home already uses, and
  rendered with the existing server renderer.
- Built: when the owner switches the page on or replaces the link, at startup
  if the stored copy is missing, from an earlier day or from a different
  build of the app, and once per local day
  after midnight in the owner's timezone. A build waits while an import, a
  Spotify update or another calculation is running, and tries again later.
- If a build fails, the previous copy stays in place and the build is retried
  after a pause.
- Stored under the data directory (HTML plus its compressed forms, an ETag
  and the identity of the app build it points at), then held in memory. A
  restart on the same build serves the stored copy with no calculation.
- The copy names build files by their hashed names. After a redeploy those
  files are gone, so a copy from another build is never served: the server
  rebuilds it first and answers 404 until it has.
- The copy carries its own data type: timezone, timeline and the build date.
  The timezone is needed to draw local months and is visible in the page's
  data. The timeline's `revision` value is left out.
  It does not reuse `HomeBootstrap`, which carries the session and
  preferences. From preferences it takes only the picture frames the owner
  chose for artists shown on Home, so the pictures look the same.
- The page states "Updated <date>" so a visitor knows it is a daily copy.

### Serving

- Handled in `src/server/index.ts` before `/api/` and before the signed-in
  Home page. `GET` and `HEAD` only; any other method gets 405.
- The handler checks the host, compares the token in constant time and
  returns the stored bytes. It calls nothing in `createApp`, the analytics
  service or the database.
- Wrong token, page switched off or no copy yet: 404 with `no-store`.
- Headers on the page:
  - `Cache-Control: public, max-age=300, s-maxage=3600`: browsers keep the
    page five minutes and the CDN one hour (see Decisions)
  - `ETag`, with 304 for a matching `If-None-Match`
  - `X-Robots-Tag: noindex, nofollow` and the matching meta tag
  - `Referrer-Policy: no-referrer`, so the token is not sent to other sites
  - `X-Content-Type-Options: nosniff`
  - no `Set-Cookie`, and `Vary: Accept-Encoding` only
- Scripts, styles and fonts are the hashed build files already served
  without sign-in and cacheable for a year. The public page loads nothing
  from this server that is not either the page itself or such a file.

### The public page in the browser

- A public mode of Home, mounted by its own small entry: no sign-in screen,
  no top navigation to other destinations, no period controls.
- All data comes from the copy embedded in the page. In this mode the page
  makes no request to `/api/`: no session check, no revision poll, no
  chapters, no era names, no report, no entity details.
- Kept: stepping through months, the waveform, the record wall and choosing a
  month from it, the motion and Pause motion, light and dark theme (kept in
  the visitor's browser only).
- Removed, not disabled: the details dialog triggers, Play story, the frame
  editor, "Open your data", the chapters list and its link, the week's
  favourite card. Names that opened a dialog become plain text.
- The footnote keeps the share explanation.

### The owner's controls

- A "Public page" panel in Your data: on/off, the link with a copy button,
  Replace link, and when the copy was last built.
- Three signed-in routes back it: read the state, switch on or off, replace
  the link. They pass the existing sign-in, origin and import-running checks.
- The panel says that after switching off or replacing the link, a CDN may
  show the old page for up to an hour.
- If the server has no server-rendering build (plain `vite` development), the
  panel says the public page is unavailable instead of offering the switch.

### The CDN

- One Cloudflare Cache Rule, set by the owner and described in `deploy/`:
  for paths starting with `/share/`, make the response eligible for cache,
  keep the origin's TTL and ignore the query string.
- Without the rule the feature still works; every visit then reaches the
  server and gets the prepared bytes.

## Edge cases

- **Empty archive:** no copy is built; the address answers 404 and the panel
  says there is nothing to share yet.
- **Query strings added to the link** (cache busting): ignored by the
  handler. They cost one prepared response each, never a calculation.
- **Token in a longer path or with different case:** 404.
- **Owner changes timezone:** the next build uses the new one; the panel's
  "last built" shows the copy is older.
- **Archive restored or imported over:** the link and its on/off state are
  unchanged; the next daily build shows the restored archive.
- **Redeploy during the day:** the server rebuilds the copy at startup. A
  CDN location may serve the old page for up to an hour; its build files are
  already in the CDN and in visitors' browsers in most cases. A visitor who
  gets the old page and a missing file sees a page that does not start until
  they reload after the hour. Purging `/share/` in Cloudflare after a deploy
  avoids it.
- **Archive changes during the day:** the public page keeps the morning's
  copy until the next daily build.
- **Switched off, then on:** the same link works again, with a fresh copy.
- **Several months with no picture saved:** the frames show initials on
  colour, as on the owner's Home.
- **More than 240 months:** the copy shows the same "latest 240 months" note.

## Acceptance criteria

1. With the page off, `/share/<anything>` answers 404, and so does a wrong
   token with the page on.
2. With the page on, the link answers 200 with the public Home for a browser
   that has no cookies.
3. A test serves the public page with an analytics executor, a result store
   and a database that each fail the test if touched. The page is served.
4. Every `/api/` route that needs a session today still answers 401 without
   one, including `/api/home-timeline`.
5. `POST`, `PUT`, `PATCH` and `DELETE` on the link answer 405 and change
   nothing.
6. The public HTML and its embedded data contain no session, preference,
   passkey or revision field (the timeline's own `revision` included), and
   none of the chapter titles or notes of the test archive.
7. The response has the cache, robots, referrer and ETag headers listed
   above, has no `Set-Cookie`, and a matching `If-None-Match` gets 304.
8. A UI test renders the public page from an embedded copy with `fetch`
   replaced by a function that fails the test. A visitor steps through
   months, opens a month from the record wall and pauses motion.
9. The public page has no details dialog trigger, Play story button, period
   control, navigation to another destination, frame editor or sign-in form.
10. The copy is rebuilt when the local day changes and not when the archive
    changes during the day. A failed build keeps the previous copy.
11. After a restart on the same build with a copy from today on disk, the
    first visit is served with no calculation. After a restart on a different
    build, the old copy is never served.
12. Replace link makes the old address answer 404 from the server at once.
13. The owner's Home at `/` renders the same HTML as before for the test
    archive.
14. The public page matches the owner's Home for the deck, waveform, month
    detail and record wall on desktop and phone, apart from the removed
    controls.
15. Every file the public page requests from this server, other than the page
    itself, is answered with `immutable` caching.
16. An archive export contains neither the token nor the on/off state.
17. On the live site with the Cache Rule in place, a second request for the
    link shows `cf-cache-status: HIT`.
18. `bun run ci` passes.

## Decisions for the owner to check

1. **Life chapters and era names are left out.** Chapters hold your own
   titles and notes. Say if you want them public.
2. **The week's favourite card is left out** in this first version, because
   it needs a second calculation baked into the copy.
3. **The link is unguessable and off by default**, not a fixed address like
   `/public`.
4. **The CDN keeps the page for one hour, not a full day.** The data is
   still rebuilt once a day. An hour means switching off or replacing the
   link reaches everyone within the hour, and a redeploy cannot leave a
   broken page up for a day. The cost is at most one prepared file per CDN
   location per hour. Say if you want the full day instead.
5. **"A CDN" is read as Cloudflare in front of this server** (approach A),
   which the site already has, and not a separate static host (approach B).
6. **The rebuild runs after midnight in your timezone**, so the public page
   can be up to a day behind your own Home.
7. **The page shows "Updated <date>"** and no name or account detail. Your
   timezone name is in the page's data, not on screen.
8. **The link is kept out of archive exports and backups**, so a restored
   archive never brings an old link back to life.
9. **Visitors get All history only**, with month browsing but no period
   picker.
10. **The Cloudflare Cache Rule is yours to add**; the app does not talk to
   Cloudflare.

## Left to the builder

- The file format of the stored setting, token and copy.
- The exact Cloudflare Cache Rule settings, checked against Cloudflare's
  current documentation before they are written into `deploy/`.
- The public entry's file layout and how much of the App shell it reuses.
- The exact wording and layout of the panel and of the "Updated" line.
- Whether a Content-Security-Policy header is added to the public page.
- The compressed forms kept (gzip, Brotli) and the retry pause after a
  failed build.

## Spec refinement

declined (offered with the draft on 2026-12-15; the owner approved the spec without taking it up)
