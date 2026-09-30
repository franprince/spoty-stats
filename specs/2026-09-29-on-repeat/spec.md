# On repeat

Status: Implemented

Move the approved artist, song and album card designs and the existing weekly
favorites into a dedicated sidebar section named On repeat. The user approved
the preview and explicitly requested implementation on September 29, 2026.

## Acceptance criteria

- On repeat opens directly through `?tab=on-repeat` and uses current report filters.
- Separate artist, song and album cards and a combined trio presentation use real
  recorded rankings, saved artwork and the lavender/lime/peach/sky-blue palette.
- Cards export as PNGs; failed or missing artwork has an intentional fallback.
- Existing weekly favorite cards move out of Overview with their export, ties,
  partial-week labels and daily charts intact.
- Empty album data is described honestly, without substituting tracks as albums.
- The new page is static; broader playback changes remain for the next discussion.
- Navigation, mobile layout, current filters and loading/error behavior still work.

## Spec refinement

Approved design and implementation scope in this conversation; proceed with the
existing visual plan. No additional design/refinement checkpoint required.

## Non-goals

New Spotify calls, statistics algorithms, deployments, or removing playback from
other existing pages.
