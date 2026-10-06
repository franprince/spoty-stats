# Verification

## Initial JavaScript: Home vs. Overview (Task 10)

Measured with `vite build` and gzip level 9 over the startup closure: `index.html` entry scripts, the module preloads and stylesheets, plus the landing route chunk and its static imports. The baseline is `510863e`, the commit this branch started from, where Overview was the landing view.

| Landing view | Startup JS (gzip) | Startup CSS (gzip) | Total |
| --- | --- | --- | --- |
| Overview (`510863e`) | 83.62 kB | 15.34 kB | 98.96 kB |
| Home (this branch) | 83.57 kB | 13.99 kB | 97.55 kB |

Home stays within the Overview budget, so `MonthDetail` and `EntityDetails` don't need further lazy loading. `EntityDetails` is already lazy. The JS margin is small (0.05 kB), so watch Home's eager imports.
