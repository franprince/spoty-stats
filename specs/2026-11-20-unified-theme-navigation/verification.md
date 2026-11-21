# Verification

Results are added here task by task. Nothing in this file touches the owner's
archive: every check runs on an invented one.

## Tools

Four standalone Python scripts in `tests/visual/`. They are verification
tools, not ingestion, and are not part of `bun run test`.

| Script            | Purpose                                                                                                   | Needs                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `make_fixture.py` | Writes a deterministic Spotify extended-history export: 12,943 invented listens, seeded, 2022-11 to 2026-11 | Python 3 standard library               |
| `capture.py`      | Drives a headless Chromium over the DevTools protocol and saves one full-page PNG per view, theme and width | The `websockets` package, a local Chromium |
| `compare.py`      | Counts the pixels that differ between two capture folders and writes before, after and difference side by side | The Pillow package                      |
| `measure_css.py`  | Counts stylesheets, lines, tokens, scale values, breakpoints, colour literals, `html` bumps and `!important` | Python 3 standard library               |

How to run a comparison:

```bash
python3 tests/visual/make_fixture.py /tmp/music-stats-fixture
```

```bash
DB_PATH=/tmp/music-stats-scratch/listening.db bun src/server/index.ts --import /tmp/music-stats-fixture
```

```bash
bunx vite build
```

```bash
DB_PATH=/tmp/music-stats-scratch/listening.db PORT=3105 HOST=127.0.0.1 bun src/server/index.ts
```

```bash
python3 tests/visual/capture.py http://127.0.0.1:3105 temp_data/theme-shots/after
```

```bash
python3 tests/visual/compare.py temp_data/theme-shots/before temp_data/theme-shots/after --sheets temp_data/theme-shots/sheets
```

"Before" is the same sequence run in a throwaway worktree of `ad70c80` on
another port. `temp_data/` is git-ignored.

`capture.py` also takes `--signin-url` (a server started with `APP_PASSWORD`,
for the sign-in page) and `--empty-url` (a server on an empty database, for
the first-run screen). One run saves 168 pictures: the 21 views plus the
dialog, the open filters, an empty selection, a loading state, an error
state, sign-in and first run, in two themes at three widths.

## Baseline (`ad70c80`, 2026-11-20)

See the table in [spec.md](spec.md#baseline). Method:

- `measure_css.py` over `git ls-files 'src/**/*.css'`.
- Built sizes from `bunx vite build`.
- The live site links `index-CP4-dafS.css` and `index-DQGI-jVQ.js`, the same
  hashes as the local build of `ad70c80`.
- Per-view measurements were read from computed styles in a browser on the
  local build, at 1440px dark for all 21 views, then at 820, 360 and 320px,
  and in the light theme at 360, 820 and 1440px.

Cascade behaviour checked in real builds of this repository:

- A lazy stylesheet wrapped in `@layer sections { … }` keeps its layer in the
  built chunk.
- With `import './styles/layers.css'` as the first import of `main.tsx`, the
  built startup stylesheet begins with the order statement (byte 0). Placed
  at the top of `index.css` instead, it lands after the CSS that `App`
  imports, which is too late.

## Not verified so far

- The live archive with real data. It stayed behind sign-in during the
  audit; only the sign-in page was checked, in both themes at 320, 360, 820
  and 1440px.
- Contrast of text that sits on pictures or gradients (9 to 35 nodes per
  view).
- A full keyboard walk. The shell's tab order was read and the focus ring
  sampled (2px accent, 3px offset).
- The first-run empty archive and the server-error screens.
