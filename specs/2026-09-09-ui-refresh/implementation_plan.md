# Plan

1. Replace the existing dark green stylesheet with shared semantic tokens for light and dark themes and responsive component layouts.
2. Add resilient theme preference handling and a pre-render initialization script; expose the toggle in the shell and login screen.
3. Redesign the shell, overview hero, metric cards, top-artist summary, ranking highlights and filter presentation. Apply the design to existing Insights, archive tools and dialogs.
4. Replace hardcoded chart colors with theme variables. Keep every number derived from existing report fields.
5. Add theme and navigation regression coverage; run tests, lint, build, and a styling audit. Record browser availability and verification results.
