# UI test cleanup

- [x] Record a serial baseline for all three groups.
- [x] Simplify repeated assertion and setup code and check the affected behaviors.
- [x] Consolidate stylesheet checks and verify the remaining checks catch regressions.
- [x] Optimize fixtures and interactions and repeat the serial benchmark.

## Verification

Three runs of the same nine files with Vitest file parallelism disabled gave these medians, comparing main at `293572e` with the combined changes.

| Measure | Before | After |
| --- | ---: | ---: |
| Vitest duration | 29.33 s | 22.57 s |
| Test execution | 21.12 s | 15.01 s |
| Home wall execution | 11.46 s | 7.45 s |
| Kit gallery execution | 3.76 s | 1.60 s |
| Test cases | 373 | 338 |

Consolidating the stylesheet rules removed 36 repeated cases. Separating the partial and out-of-range month scenarios added one case. The motion checks now exercise rendered styles, which added a small cost to the first group.

In a temporary copy, the style tests rejected a color literal, a large literal radius, a small clamp floor, a nonstandard breakpoint, an unlayered rule, a foreign class, a missing reduced-motion override, a broken animation pause and a stale exception. The unmodified suite passed.
