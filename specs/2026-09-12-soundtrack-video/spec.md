# Configurable soundtrack videos and artist statistics display

Status: Done locally; not deployed.

Authorization: The user approved the evaluated animated ranking video and requests dynamic configuration, a selectable period bounded by the first and last recorded songs, followed by investigation and correction of merged artists in statistics. Implement locally; do not publish media, alter personal artist decisions or deploy.

## Acceptance criteria

1. Open video controls from Your changing soundtrack. Select full music history or inclusive start/end dates in the report timezone. Bounds derive from the earliest/latest effective music observation, independently of dashboard date/duration filters, and update when history changes. Reject invalid/out-of-bounds/reversed periods; handle empty and single-day archives.
2. Configure rolling 12-month, calendar-year or cumulative rankings; measured listening hours or event counts; 5/7/10 artists; 15–90 seconds; light/dark theme and a custom title. Rolling/year windows are clipped to the selected period, so exports never include listening outside it. Explain this choice in the UI.
3. Build chronological artist rankings from effective music history using explicit artist groups and display names. Never alter source data. Preserve unknown duration semantics and expose partial windows and months with no records. No automatic provider requests.
4. Provide a playable/scrubbable vertical preview and a downloadable 1080×1920, 30fps H.264 MP4. Use identical deterministic frame logic, stable artist colours, readable labels, intro/outro and interpolated ranks. The MP4 is silent for soundtrack selection during publication.
5. Render in a bounded child process with progress, cancellation, failure feedback and private expiring files. Freeze the preview dataset for its export, authenticate all endpoints, apply existing origin checks, cap concurrent jobs, runtime and artifact sizes, and clean up on restart/shutdown. Avoid blocking the server while rendering. No credentials or raw observations in rendering inputs.
6. Package the renderer and browser in the production image and document local setup. Verify a real MP4 and preview using synthetic data, plus data/HTTP/job/UI regressions, lint/build and deployment checks where available.
7. After video delivery, reproduce the artist statistics issue with read-only inspection and fixtures. Correct verified identity, metadata or layout defects; preserve measurements and owner choices. Add a focused regression and inspect desktop/mobile artist rankings.

## Decisions and non-goals

- The evaluated React/Remotion approach is approved. Use an isolated render child within the server deployment, with low rendering concurrency and a Debian runtime, rather than adding a separate network service.
- Period selection uses calendar dates in the selected timezone. Full history ends at the last recorded event, not today.
- First version uses artist names and stable colours; no remote artist images or music downloads are needed to render. No automatic Instagram publishing, genre inference or generated narrative claims.
- Preview snapshots and render jobs are temporary presentation artifacts, excluded from portable archive backups.

## Spec refinement

The user approved the implementation approach from the preceding evaluation with “Do it”. Continue the approved plan without an additional optional refinement round, as allowed by the workflow.

## Delivered and verified

Implemented all seven acceptance criteria. See [validation](validation.md) for checks and the limits of the artist investigation. The screenshot exposed an inline Spotify attribution collision and a white logo on a white surface. Rankings now separate attribution, identify merged entries, and search their original names. Grouped event/time totals and canonical drilldowns passed regression checks; the local personal archive predates the deployed artist settings, so no deployed merge decisions were inspected or changed.
