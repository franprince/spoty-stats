# Analytics performance baseline

Run `bun --no-env-file test ./tests/performance/analytics.test.ts` from the repository root. Allow a few minutes and at least 2 GiB of free memory and temporary disk space. This opt-in test creates and removes its own SQLite archives, using the normal import path. It needs no Spotify connection, user archive, network listener or Redis instance.

## Method

The fixtures span 2016 through 2025 in UTC. They contain 500 artists, 1,000 albums and 10,000 tracks. Listening times and track order are deterministic. Increasing the event count also increases listening density. These synthetic histories lack real-world gaps, skips, metadata, aliases and listening clusters.

Each endpoint starts with a fresh analytics worker and in-memory result cache. The cold time includes worker startup, calculation, serialization and reading the HTTP body in process. Imports, network transfer and rendering are outside the timer. SQLite and OS file caches may already be warm. The test checks the event total, then measures 30 consecutive visits, requiring one calculation, 30 cache hits and identical bodies. The p95 is the 29th sorted revisit. Timings are observations, not test thresholds.

## Observations

One local run on Linux x86-64 with Bun 1.4.5, starting from `da58c8f`. All timings are milliseconds.

|  Events | View        |     Cold | Warm median | Warm p95 | Body bytes | Process RSS MiB |
| ------: | ----------- | -------: | ----------: | -------: | ---------: | --------------: |
|  25,000 | Dashboard   |    284.8 |         0.9 |     1.49 |     285230 |             304 |
|  25,000 | Home        |   312.88 |        0.97 |     2.09 |     379609 |             299 |
|  25,000 | Full report |   411.01 |        1.03 |     2.01 |     442605 |             348 |
| 100,000 | Dashboard   |    933.7 |         0.7 |     1.74 |     291532 |             487 |
| 100,000 | Home        |  1135.05 |        1.05 |      2.1 |     347711 |             507 |
| 100,000 | Full report |  3936.79 |        0.94 |     2.87 |     449430 |             616 |
| 250,000 | Dashboard   |  2359.37 |        0.75 |     3.02 |     293498 |            1009 |
| 250,000 | Home        |  2874.57 |        1.69 |     2.65 |     363251 |             937 |
| 250,000 | Full report | 13028.77 |        1.38 |     3.67 |     456128 |            1212 |

RSS is a snapshot of the whole Bun process after the sample, including prior allocations from fixture import and other measurements. It cannot establish peak or per-request memory.

At 250,000 events, the full report took about 10.7 seconds longer than the dashboard on a cold worker. Both routes use the same dashboard calculation. The full report also selects rows again and calls `buildInsights`. Profile those two steps separately before changing the cache or storage engine. Revisit latency remained below 4 ms at p95 for all nine measurements.
