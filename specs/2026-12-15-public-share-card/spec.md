# Public page link previews: description, Open Graph tags and a card from the stats

Status: Implemented on `feat/public-seo` (scope authorized 2026-12-15 by the owner's request; the three decisions below were answered the same day); not merged, not deployed; criterion 12 waits for the deploy; see verification.md

On December 15, 2026 the owner asked: "add seo for the public page, with a
card that would show on twitter". The public page is `/share/<token>`
([public Home](../2026-12-15-public-home/spec.md)), shipped the same day as
`noindex, nofollow` at an unguessable link. Asked three questions, the owner
decided:

- **Previews only.** The page stays `noindex, nofollow` and the link stays
  unguessable. "SEO" here means the title, description and card a pasted link
  shows on X, WhatsApp, Slack and similar.
- **The card picture comes from the stats**, rendered once a day with the
  copy, in the poster look.
- **Only the share page** gets the tags. The signed-out front page is
  unchanged.

## How things work today

- `share.html` has a title and a robots meta, and no description, Open Graph
  or Twitter tag. A pasted link shows a bare address.
- The copy is rendered once a day by `src/server/public-page/build.ts` and
  served as stored bytes. It holds no token, so Replace link does not rebuild.
- The copy's build identity is a hash of the Vite manifest only.
- The runtime image already carries Chromium and `@remotion/renderer` for the
  Soundtrack video, and `dist-video` is built with every build.
- Nothing under `/share/` other than the exact link answers 200.

## Goals

1. A pasted link shows a large-image card on X: title, description and a
   1200 × 630 picture.
2. The picture is made from the same All history summary the page shows: the
   measured hours (or the listen count when no time was measured), the first
   year, and the five leading artists with their pictures.
3. The picture is rendered when the copy is built, never per visit. A request
   for it returns stored bytes, as the page does.
4. The picture keeps the poster look: dark ink, coral numerals, large artwork.
5. A failed render never stops the page from being built.

## Non-goals

- No search indexing: robots header and meta stay as they are.
- No `og:url` and no canonical link. Both would put the token in the copy.
- No tags or card for `/` or any signed-in page.
- No `robots.txt`. A `Disallow` there is what stops card crawlers.
- No owner name, account or timezone on the card or in the tags.
- No per-month cards and no choice of palette for the card.

## Design

### Tags

Written into the copy's `<head>` at build time, from the copy's data:

- `<meta name="description">`, `og:title`, `og:description`, `og:type`
  (`website`), `og:site_name` (`Music Stats`), `og:image` with
  `og:image:width`, `og:image:height`, `og:image:type` and `og:image:alt`,
  `twitter:card` (`summary_large_image`), `twitter:title`,
  `twitter:description`, `twitter:image` and `twitter:image:alt`.
- Title: "1,234 hours of music since 2015", or "45,678 listens since 2015"
  when no time was measured.
- Description: "Most played: A, B and C. Every month's leading artists, songs
  and albums on Music Stats." with as many names as exist, up to three.
- Every value is HTML-escaped; artist names come from the archive.
- With no card picture the image tags are left out and `twitter:card` is
  `summary`.
- The `<title>` stays "Music Stats — Shared listening".

### The card picture

- A 1200 × 630 JPEG rendered by a new still in the existing Remotion bundle,
  in a child process like the video export, with a time limit.
- Its input is a small data type built from the public timeline: totals, first
  year and up to five leaders (name and picture address). It publishes nothing
  the page does not already show: a leader the owner shows as initials on Home
  has no picture on the card either.
- A picture that fails to load becomes initials on colour; the render goes on,
  and the degraded card is stored under a non-reusable random 32-hex name so
  the next build retries and CDNs do not pin the fallback to the
  content-addressed address.
- Its address is `<PUBLIC_URL>/share/card/<32 hex characters>.jpg`. The name is
  a deterministic 32-hex hash of the card's content (`ShareCardData`) and the
  packaged card bundle fingerprint, and does not contain the token. When a
  build produces the same hash as the stored card, it reuses the stored picture
  without re-rendering and retires any previous rollover picture.
- When a new card is rendered, the picture of the build before stays answerable
  beside the new one for one build, and is retired on the following build (even
  when the active card is reused unchanged). A CDN can hand out the earlier
  page for an hour, and a crawler that reads it must still find its picture, or
  the post keeps a card with no picture for days.
- If the render fails, the build reuses the previous copy's picture and name
  when there is one, and otherwise builds the page with no picture. A warning
  is logged. The next daily build tries again.

### Serving the picture

- Handled by the same handler as the page, with the same host check, the same
  on/off and build checks, `GET` and `HEAD` only.
- Headers: `Content-Type: image/jpeg`, the page's `Cache-Control`
  (`public, max-age=300, s-maxage=3600`), `ETag` with 304,
  `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, no
  `Set-Cookie`.
- Any name other than the current and the previous one, the page switched off, or a copy from another build: 404
  with `no-store`.
- The Cloudflare rule for `/share/` already covers it.

### Storage and build identity

- The picture is stored beside the copy (`card.jpg`, its name in `copy.json`),
  the previous one as `card-old.jpg`, and both are held in memory. A copy whose metadata names a picture that is missing on
  disk is treated as missing and rebuilt.
- The build identity also hashes `share.html`, so a change to the shell alone
  replaces the day's copy after a deploy.

## Edge cases

- **No Chromium or no video bundle** (plain development): the page is built
  without a picture.
- **Fewer than five leaders, or none with a picture:** the card shows what
  exists; empty frames are not drawn.
- **Very long artist names:** cut with an ellipsis on the card; full in the
  description.
- **Replace link:** the picture's address does not change until the card's
  content or packaged design changes, and a replaced picture stays answerable
  for one build longer. It shows what they already saw.
- **First deploy of this feature:** the CDN may hold the page without tags for
  up to an hour. Purge `/share/` before pasting the link, or the first post
  keeps a card with no picture.
- **Switched off:** the picture answers 404 from the server at once; a CDN may
  keep it for up to an hour, like the page.
- **X keeps its own copy of a card** for days; a new build does not change a
  card already shown in a post.
- **Switching on now waits for the render**, a few seconds more than before,
  bounded by the time limit.

## Acceptance criteria

1. The built copy has exactly one of each tag listed under Tags, with an
   absolute `https` picture address under the configured public URL when a
   picture exists.
2. The copy contains no token, and Replace link still does not rebuild.
3. The robots meta and `X-Robots-Tag` are unchanged, and the copy has no
   `og:url` and no canonical link.
4. An artist name with `"`, `<` and `&` appears escaped in the tags.
5. The picture address from the tags answers 200 `image/jpeg` with the listed
   headers for a request with no cookies; a matching `If-None-Match` gets 304;
   `POST` gets 405; another name gets 404.
6. With the page off, the picture answers 404.
7. Serving the picture touches no database, analytics or renderer (same
   failing-dependency test as the page).
8. A render that throws still produces a served page: with the previous
   picture when there was one, otherwise with `twitter:card` `summary` and no
   image tag.
9. After a restart on the same build, the stored picture is served with no
   render.
10. A change to `share.html` alone changes the build identity.
10a. After the next build, the previous picture address still answers 200; one
    build later it answers 404.
10b. A leader shown as initials on Home has no picture address in the card's
    data.
11. The real renderer produces a 1200 × 630 JPEG under 1 MB from the invented
    archive, checked by eye for the poster look.
12. On the live site after deploy, `curl -A Twitterbot` on the link and on the
    picture both answer 200, the picture address starts with the live `https`
    host, and the link pasted into an X draft shows the card.
13. `bun run ci` passes.

## Decisions for the owner to check

1. **The card names your five most played artists and your total hours.**
   They are on the page already; the card makes them visible wherever the link
   is pasted.
2. **No name on the card**, as on the page.
3. **The picture's address is not under the token**, so Replace link need not
   rebuild. It changes when the card's content or packaged design changes, and
   the one before stays up for one more build.
4. **JPEG, not PNG**, to keep the file small for crawlers.

## Spec refinement

declined (offered 2026-12-15; the owner chose "Continue to planning")
