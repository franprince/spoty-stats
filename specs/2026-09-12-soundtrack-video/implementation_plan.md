# Implementation plan

1. Shared video contracts and deterministic timeline builder: validated period/options, archive bounds, explicit music artist identity, clipped ranking windows and sparse/partial coverage. Acceptance 1–3.
2. Shared React composition and Remotion preview: frame-based rank transitions, consistent colours, title/timeline/units, intro/outro and accessible configuration under Insights. Acceptance 2, 4.
3. Private snapshot/render controller, authenticated endpoints and isolated child renderer: progress/cancel/download/expiry, resource limits and reproducible build bundle/browser setup. Acceptance 4–6.
4. Verify video data, HTTP boundaries, resource cleanup, configuration UI and a real encoded MP4; adapt production image and persistence harness for the renderer. Acceptance 1–6.
5. Investigate the screenshot after video verification, correct reproduced merged-artist statistics/display issues, add regression coverage and inspect the actual layout with fixtures. Acceptance 7.
6. Run final gates, review changes and record delivery. Retain personal data unchanged throughout.
