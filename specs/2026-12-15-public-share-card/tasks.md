# Public share card: tasks

- [x] 1. `ShareCardData` and `shareCardData` with tests
- [x] 2. `shareHead` with escaping tests
- [x] 3. Template head injection and build identity (depends on 2)
- [x] 4. Copy, store and build carry the card, with fallback (depends on 1, 3)
- [x] 5. Serve `/share/card/<id>.jpg` (depends on 4)
- [x] 6. Still composition, worker and `renderShareCard` (depends on 1)
- [x] 7. Wire `publicUrl` and the renderer in `src/server/index.ts` (depends on 4, 6)
- [x] 8. Real render checked by eye on the invented archive (depends on 7)
- [x] 9. README, TECHNICAL_SPEC, deploy/CDN.md, verification.md
- [x] 10. Lint and format from an outside copy, `bun run ci`
- [ ] 11. Live check with `curl -A Twitterbot` after deploy
