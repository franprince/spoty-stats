# Tasks

- [x] Inspect latest main, preserve owner work, record scope/refinement choice.
- [x] Establish parallel ownership and shared API/storage contracts.
- [x] A: implement arrival tracking and scoped confirmed export checkpoints.
- [x] A: implement selective frozen artifacts and export controls.
- [x] A: verify filtered restore, late arrivals, empty/bad dates and confirmation.
- [x] B: implement private bounded upload spool and durable job lifecycle.
- [x] B: implement real child importer, progress and safe interruption/retry.
- [x] B: integrate protected HTTP routes, writer coordination and import UI.
- [x] B: verify health responsiveness, auth, queue limits and recovery.
- [x] C: implement fixture-only container replacement regression harness/CI.
- [x] C: run harness unit tests and actual Docker persistence check (35 unit tests; exact archive preservation and idempotent reimport; five owned resources removed, zero remaining).
- [x] Integrate and review all three tracks, update user/deployment docs.
- [x] Run full test/lint/build gates and resolve failures (201 suite tests + 35 harness unit tests).
- [x] Fix and regress real HTTP upload cleanup and full-backup read-snapshot consistency found during integration.
- [x] Create Conventional Commits, publish PR, inspect remote checks/mergeability ([PR #18](https://github.com/franprince/spoty-stats/pull/18), no conflicts; GitHub CI running at publication).

## CI runtime follow-up

- [x] Check harness units, lint and build. Confirm all four public page asset tests execute as part of the 914 server tests.
- [x] Run all 1,889 UI and ten updater tests alongside the container checks. All eight Redis checks passed and the persistence test confirmed replacement and idempotent reimport with no remaining resources.
- [x] Exercise failure in each position of the parallel command. Bun waited for the other script and returned the failing exit status.
- [x] Compare the single-runner experiment with the median of three successful PRs. Contention left total time unchanged (365 s vs 361 s). Separate the two groups on public runners and keep both in the private job.
