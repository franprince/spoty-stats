# Inferred listening time and completion

Status: Done

## Problem

Activity shows measured listening time when a source reports it, and otherwise may show the full track duration for recent API events. A timestamp plus the known track length can provide a useful estimate of how much of a track was heard, but the current view does not show that estimate or a completion percentage.

## Goal

For music events with a known track duration, show the percentage listened in Activity. Use source-measured listening time where available; otherwise estimate elapsed time from a neighboring event timestamp. Mark a track as skipped when the resulting percentage is below 65%.

## Limits and assumptions

- Neighbor intervals include pauses, buffering, and other gaps; inferred time and skip classification are estimates, not proof of active listening or a manual skip.
- Export timestamps denote track end time (standard exports have minute precision); recent API timestamps are reported as play times and are provisional. For end timestamps, use the previous older event as the interval boundary. For reported play timestamps, use the next newer event.
- Use `ms_played` where present, including zero; otherwise use the usable neighbor interval. Clamp elapsed time to zero through the known track duration.
- Calculate percent from the selected elapsed time and known duration. A result below 65% is classified as skipped. If the source explicitly reports skip status, that status takes precedence over inferred classification.
- Do not overwrite `ms_played`, `skipped`, reports, or exported source facts.
- Do not infer podcast/audiobook progress. If a usable neighboring event or valid positive duration is missing, retain the current display behavior.

## Acceptance criteria

1. Activity shows measured listen time when `ms_played` exists, including zero, and computes its percent against known track duration.
2. When measured time is absent, eligible music events show a neighbor-derived elapsed estimate and estimated percentage, distinct from source-measured time and full-duration fallbacks.
3. Completion below 65% is classified as skipped; at or above 65% it is not. Explicit source skip information takes precedence.
4. Estimated time never exceeds known track duration or becomes negative. Unknown/unusable duration or interval remains unknown.
5. Estimation accounts for timestamp kind, is based on the unfiltered event sequence, and works across pagination and search without treating a filtered-away event as the true neighbor.

## Scope

Activity presentation and the history data path needed to provide correctly adjacent events. No persisted schema changes or changes to listening statistics.

## Spec refinement

Completed 2026-09-23. The user chose neighbor-based estimates and confirmed the 65% skip threshold. Timestamp gaps may contain pauses; inferred elapsed time and skip classification will be labeled as estimates. Explicit source skip status takes precedence.
