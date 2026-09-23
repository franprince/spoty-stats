# Tasks

- [x] Add display-only measured/estimated time, completion percentage, and inferred skip fields to the history response.
- [x] Derive missing playback time from same-kind neighboring events in the full effective sequence, then clamp and calculate percentage.
- [x] Update Activity labels and precedence for measured values, inferred estimates, duration fallback, and explicit skip reports.
- [x] Run `bun run ci`; tests, deployment checks, lint, build, and persistence harness pass.

- [x] Correct reported timestamp intervals to use the previous older event and recompute historical estimates retroactively.
- [x] Add regression coverage for an uneven recent-activity interval sequence.
