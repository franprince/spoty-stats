# Tasks

Each task ends in one commit. A task needs the tasks named in brackets.

- [x] 0. Verification tools, the invented archive and the "before" set.
- [x] 1. One cascade order: `layers.css` first, every stylesheet in `legacy`; zero-pixel difference. [0]
- [x] 2. One token source: `tokens.css` with the scales and `--line-strong`; zero-pixel difference. [1]
- [x] 3. The shared primitives, shown in the dev gallery. [2]
- [x] 4. Shell and navigation: page heading (D1), Explore order (D2), tab row (D3), control borders (D9). [3]
- [x] 5. Sign-in. [4]
- [x] 6. Home. [4]
- [x] 7. Moments. [4]
- [x] 8. Favorites (page chrome; the cards keep their look). [4]
- [x] 9. Explore, all eight sections. [4]
- [x] 10. Your data, all six sections. [4]
- [x] 11. Entity dialog. [4]
- [x] 12. The kit moves to its own layer. [6, 7, 8, 9, 10, 11]
- [x] 13. Remove the `legacy` layer, `poster-ui.css` and `music-stats.css`; move element defaults to `base.css`; gate every stylesheet. [5 to 12]
- [x] 14. Full "after" set, keyboard and motion walk, documents and report. [13]

Pending sign-off, not scheduled until the owner answers (see spec.md):

- [ ] P1. First-visit colour scheme.
- [ ] P2. Browser support policy.
- [ ] P3. Destinations and section tabs as links.
- [ ] P4. Section tabs drawn by the shell.
- [ ] P5. The line under the new h1.
- [ ] P6. Remove section h2s that repeat the section's name.
- [ ] P7. Display sizes on a named scale.
- [ ] P8. Kit object geometry as listed exceptions.
- [ ] P9. Optional: section cross-fade; `<meta name="color-scheme">`.
- [ ] P10. One shape for the tape-deck keys of On this day, Coverage and Import.
- [ ] P11. Habits figure tiles: a top line on all four, or on none.
- [ ] P12. Compare eras: bring back the leader cards' colour stripe, or leave them plain.
- [ ] P13. Built CSS is 3.1% larger in raw bytes: accept, or shorten the token names.
