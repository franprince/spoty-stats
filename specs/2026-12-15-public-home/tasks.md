# Public Home

Steps and tests for each task are in `implementation_plan.md`.

- [ ] 1. Store for the setting, token and copy under `<data>/public-page/`.
- [ ] 2. Serve the prepared bytes at `/share/<token>` with the cache, robots and referrer headers. Needs 1.
- [ ] 3. Build the copy once a day from the All history timeline, with nothing private in it. Needs 1 and 2.
- [ ] 4. Wire the handler before `/api/` and add the signed-in owner routes. Needs 3.
- [ ] 5. Public browser entry and read-only mode of Home. Needs 1 (types); can run beside 2 to 4.
- [ ] 6. "Public page" panel in Your data. Needs 4.
- [ ] 7. CDN rule, documentation, `bun run ci`, local and visual verification. Needs 1 to 6.
- [ ] 8. After deployment: confirm `cf-cache-status: HIT` and record it in `verification.md`.
