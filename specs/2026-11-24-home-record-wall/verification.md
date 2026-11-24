# Verification

## Before any change

Measured on 2026-11-24 at `a198e98` (the tip of `main` this work was cut
from), before a line of source changed.

| Check | Result |
| --- | --- |
| `bun run test` | 71 UI test files, 974 tests passed; server and script tests passed |
| `bun run lint` | passed (run inside the worktree) |
| `npx tsc -b` | passed |
| `bunx vite build` | passed |

Home's first chunk, from `bunx vite build`:

| File | Raw bytes | Gzipped bytes |
| --- | --- | --- |
| `Home-*.js` (the script that contains `home-deck`) | 21,699 | 8,060 |
| `Home-*.css` (the stylesheet that holds `.home-deck`) | 14,074 | 3,340 |
| Together | 35,773 | 11,400 |

The allowance (D8) is 1,024 gzipped bytes over the two together, so the
ceiling is 12,424.

`bun run lint` fails in the repository's main checkout, because `eslint .`
there also reads the old worktrees kept under it. That is why the work runs
in `.worktrees/home-record-wall`.
