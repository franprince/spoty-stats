# Tasks

- [x] Add measured/estimated time and use internal skip classification for history and statistics.
- [x] Derive missing playback time from same-kind neighboring events in the full effective sequence, then clamp and calculate percentage.
- [x] Display measured/estimated time for visible events without completion or skip labels.
- [x] Run `bun run ci`; tests, deployment checks, lint, build, and persistence harness pass.

- [x] Correct reported timestamp intervals to use the previous older event and recompute historical estimates retroactively.
- [x] Add regression coverage for an uneven recent-activity interval sequence.

- [x] Keep completion percentage internal, hide skipped songs from Activity pagination, and exclude them from statistics.
- [x] Remove skip-rate and completion labels from presentation; preserve raw archive evidence.
- [x] Apply skip filtering to artist, track-group, and soundtrack aggregates.
