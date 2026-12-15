# Cache the public page with Cloudflare

The public Home at `/share/<token>` works without any CDN setting: every visit
then reaches the server, which answers with a file prepared earlier (no
database read, no calculation). One Cloudflare Cache Rule lets Cloudflare
answer repeat visits instead. The app never talks to Cloudflare and holds no
Cloudflare token.

The page is sent with `Cache-Control: public, max-age=300, s-maxage=3600`, so a
browser keeps it five minutes and a shared cache (Cloudflare) one hour. Cloudflare
does not store HTML pages by default (`cf-cache-status: DYNAMIC` was observed
with `curl -sI` on 2026-12-15, before any Cache Rule), so the rule below makes this one path eligible.

## Sources read

Read on 2026-12-15. This file reports what those pages said on that date; check
them again before relying on a detail, and treat them as reference only.

- https://developers.cloudflare.com/cache/how-to/cache-rules/
- https://developers.cloudflare.com/cache/how-to/cache-rules/create-dashboard/
- https://developers.cloudflare.com/cache/how-to/cache-rules/settings/
- https://developers.cloudflare.com/cache/how-to/cache-keys/
- https://developers.cloudflare.com/cache/concepts/cache-control/
- https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/
- https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/

## The rule

In the Cloudflare dashboard open **Cache Rules**, select **Create rule**, then:

| Setting                      | Value                                                                                                                              | Confirmed from the documentation                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rule name                    | `Public page`                                                                                                                      | n/a                                                                                                                                                                                                                                                                                                                                         |
| When incoming requests match | Custom filter expression: URI Path starts with `/share/` (in **Edit expression**: `starts_with(http.request.uri.path, "/share/")`) | The dashboard steps (custom filter expression, field, operator, value, Edit expression) are confirmed. The fetched pages do not name the URI Path field or the "starts with" operator, so the expression text is not confirmed from them. Check that the dashboard offers it.                                                               |
| Cache eligibility            | **Eligible for cache**                                                                                                             | Confirmed (settings page).                                                                                                                                                                                                                                                                                                                  |
| Edge TTL                     | **Use cache-control header if present, use default Cloudflare caching behavior if not** (`respect_origin`)                         | Confirmed (settings page). The page also offers **Use cache-control header if present, bypass cache if not** (`bypass_by_default`); either works here because the page always carries `Cache-Control`. The third mode, **Ignore cache-control header and use this TTL**, would discard the origin's `s-maxage=3600` and must not be picked. |
| Cache key, Query string      | **Ignore query string**                                                                                                            | See below.                                                                                                                                                                                                                                                                                                                                  |
| Browser TTL                  | **Respect origin** (`browser_ttl.mode: respect_origin`). Set it explicitly: see "Configured on 2026-12-15".                        | Confirmed to exist (settings page); the need to set it was observed, not read.                                                                                                                                                                                                                                                              |

Select **Deploy**. **Save as Draft** keeps it inactive.

Cloudflare's cache-control page says `s-maxage` applies only to shared caches
and overrides `max-age`, and that a response with `Set-Cookie` is not cached
with default settings. The public page never sets a cookie.

### Ignoring the query string

The two Cloudflare pages disagree on the plan. The cache-keys page lists
"Ignore query string" as available on Free, Pro, Business and Enterprise. The
Cache Rules settings page says it is available to Enterprise and Pay-as-you-go
customers, and that the other query-string options (include or exclude named
parameters) are Enterprise only. This could not be settled from the
documentation, so look at the rule form on the owner's plan: if the **Cache
Key** section offers **Ignore query string**, use it.

Without it the rule still works, and the cost is small and bounded. The
default cache key includes the query string, so `/share/<token>?x=1` and
`/share/<token>?x=2` are separate cache entries. Each costs the origin one
prepared response (the app ignores the query string and answers with the
stored bytes), never a calculation. Only someone who already has the link can
do this.

## Configured on 2026-12-15

The rule was created through the Cloudflare API on 2026-12-15 for the zone that serves the live site (Free plan), as the only rule in the zone's `http_request_cache_settings` phase:

- Expression: the live hostname and the path, `http.host eq "<your host>" and starts_with(http.request.uri.path, "/share/")`, so other sites in the same zone are untouched.
- `cache: true`, `edge_ttl.mode: respect_origin`, `browser_ttl.mode: respect_origin`, and a cache key that excludes the whole query string (`cache_key.custom_key.query_string.exclude.all: true`). The Free plan accepted the query-string setting.

Observed with `curl -sI` afterwards, before the feature was deployed (the old build answers `/share/…` with its ordinary page and `Cache-Control: no-cache`):

- `cf-cache-status` changed from `DYNAMIC` to `MISS`, then `EXPIRED`: the rule matches, and Cloudflare asks the server again each time because of `no-cache`.
- The same address with `?x=1` reported the same entry, so the query string is ignored.
- Without the Browser TTL setting, the zone's Browser Cache TTL (4 hours) replaced the server's header with `max-age=14400`. With `browser_ttl.mode: respect_origin` the server's own header reaches the browser, which the five-minute browser lifetime depends on.

After the deploy, on the real link: `MISS`, then `HIT` on the next two requests and on the same link with `?x=1`; an unknown link answered 404 with `cf-cache-status: BYPASS`. Cloudflare's responses carried no `ETag` header.

## After a deploy

A deploy that changes the build changes the hashed build file names. The server
rebuilds the copy at startup after such a deploy and never serves a copy built
for another build, but Cloudflare may
keep the old page for up to an hour, and that page names files that no longer
exist. Purge `/share/` right after each deploy.

## Purge `/share/`

After a deploy, and after switching the page off or replacing the link (the
server stops answering the old address at once, but Cloudflare keeps its copy
until it expires):

1. Dashboard: **Caching**, **Configuration**, **Purge Cache**, **Custom Purge**.
2. Set **Purge by** to **URL** and enter the full link (`https://<your host>/share/<token>`; the path is case-sensitive; no wildcards). Do this for the old link after Replace link, and the current link after a deploy.
3. Or set **Purge by** to **Prefix** and enter `<your host>/share/` (no scheme, no query string, up to 100 prefixes per request). The prefix page did not state which plans have this option, so confirm it is offered on your plan. If it is not, use the single URL, or **Purge Everything**, which empties the whole zone cache and is heavier (not confirmed from the pages read).

Purging only removes Cloudflare's copy. Browsers that loaded the page keep it
for up to five minutes.

## Check it works

Request the link twice and read `cf-cache-status` (use the real token):

```sh
curl -sI https://<your host>/share/<token> | grep -i '^cf-cache-status\|^cache-control\|^set-cookie'
curl -sI https://<your host>/share/<token> | grep -i '^cf-cache-status\|^age'
```

Cloudflare documents these values
(https://developers.cloudflare.com/cache/concepts/cache-responses/, read
2026-12-15): `HIT` (found in cache), `MISS` (eligible for cache but not
cached, so it came from the origin), `REVALIDATED` (origin confirmed the cached
copy is unchanged), `DYNAMIC` (not eligible for cache), plus `EXPIRED`,
`STALE`, `UPDATING`, `BYPASS` and `NONE/UNKNOWN`. The first request after a purge should be `MISS`, the second
`HIT`. `DYNAMIC` on both means the rule is not matching (check the expression
and that the rule is deployed). There must be no `set-cookie` line. Build
files under `/assets/` are `.js`, `.css` and font files, whose extensions are on
Cloudflare's default cached list
(https://developers.cloudflare.com/cache/concepts/default-cache-behavior/, read
2026-12-15; the page says caching goes by file extension). Whether a path
matters, and how the `immutable` header interacts, was not confirmed from the
documentation read.

## Card picture

The preview picture is served at `/share/card/<name>.jpg`, under the same
`/share/` prefix and with the same `Cache-Control` as the page, so the rule
above covers it and Purge by prefix removes it. Check after a deploy that a
crawler is not challenged:

```bash
curl -sI -A Twitterbot https://<your host>/share/<token>
```

Both the link and the `og:image` address in its HTML must answer 200. A
Cloudflare bot rule that challenges `Twitterbot` stops the card.
