# Verification

Verified locally on 2026-09-30. No live provider calls or user database changes.

## Required checks

- `bun run test`: 247 server tests, 157 UI tests and 10 Python script tests pass.
- The full 157-test UI suite was rerun after the bold visual refinement; the final navigation adjustment also passes all four redesign behavioral tests.
- `bun run lint`: passes.
- `bun run build`: TypeScript, production Vite frontend and soundtrack video bundle pass.
- `git diff --check`: passes.

## Production browser checks

Chromium opened both production builds using synthetic API fixtures, including sample artwork. Checked desktop light/dark, mobile 390px/320px, all eight sections, mobile More visibility/Escape dismissal, browser Back, artist ranking deep links, deferred chart loading, and a song PNG export with the generic filename and 1080 × 1350 dimensions. The revised poster-inspired layouts were inspected with long artist names and unknown duration at 320px, aligned card footers, keyboard month selection in Explore and navigation scroll reset. No runtime errors or horizontal document overflow. The existing On repeat tests retain separate/trio palettes, weekly placement, overrides, filters and export failure recovery.

New behavioral tests cover unknown duration/missing albums, peak-hour default/manual inspection without playback, section restoration, invalid route fallback, More dismissal/focus and chapter draft retention across lazy tool switches. Explore journey coverage verifies a manual month selector without playback.

## Initial Overview JavaScript

Compared the prior committed frontend (`4681128`) with the redesign in fresh Chromium pages at the same viewport and fixture. Recorded loaded JS resources, summed their on-disk bytes and independently gzipped each file.

| Metric | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| Loaded JavaScript | 686,966 bytes | 268,720 bytes | 60.9% |
| Sum of gzip sizes | 209,539 bytes | 85,520 bytes | 59.2% |

Overview's initial resources exclude Recharts/ListeningTrend, archive management, passkeys, entity dialogs and the video player. Opening the trend disclosure loads ListeningTrend. These are asset-size measurements, not network timing or field performance claims; APIs, image connectivity and hardware also affect perceived loading.

## Delivery

Implementation is on `codex/music-stats-redesign`. On repeat PR #47 was merged separately into main while this redesign was in progress. This redesign has not been published or deployed.
