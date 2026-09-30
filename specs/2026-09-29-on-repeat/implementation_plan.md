# Implementation plan

1. Add the lazy OnRepeat page, sidebar route and report-query enablement in App.
2. Render SVG ranking cards and a trio from the existing filtered report. Share
   the PNG exporter, allow dimensions for the landscape trio, and offer the four
   approved accent palettes. No new data endpoint is needed.
3. Move WeeklyFavorites from Overview to OnRepeat and update README references.
4. Verify navigation, filtered content, layout switching, empty albums, artwork
   fallback and export failure recovery. Run UI tests, lint and the build.

The current checkout contains the latest local implementation work. Preserve it
on a topic branch. Remote freshness is unverified: sandbox denied FETCH_HEAD writes.
