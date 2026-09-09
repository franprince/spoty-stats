# A calmer, brighter listening archive

Status: Done.

Authorization: The user requests a full UI revamp with a white default theme, a dark option, and a modern, colorful but calm feel. Preserve the completed Insights feature and existing archive behavior.

## Acceptance

- Rework the entire visual system: navigation, page hierarchy, overview, Insights, tables, filters, data tools, login and entity dialogs.
- Use white surfaces, soft neutral backgrounds, restrained sage/lavender/peach/blue accents, clear typography and generous spacing.
- Offer an accessible light/dark toggle on authenticated and sign-in screens. Default to light, persist explicit choices when browser storage is available, and apply saved dark mode before React renders.
- Theme every chart, tooltip, heatmap, form, status and dialog; preserve contrast, keyboard focus, artwork presentation and unknown-data labels.
- Support narrow phones, tablets and large screens, with usable navigation and horizontally scrollable dense data where necessary. Respect reduced motion.
- Add a richer overview and ranking presentation using actual report data; no invented trends or new network/account actions.
- Verify theme behavior and existing interactions; pass tests, lint and build. Attempt visual inspection with available browser tools.

## Spec refinement

Declined in this conversation. The user asks to continue directly with the UI implementation; do not repeat the optional checkpoint.

## Verification

- `bun run test`: 62 server and 25 UI tests passed, including seven new tests for theme initialization/persistence, keyboard toggling, blocked storage, sign-in appearance and ranking highlights/search.
- `bun run lint`, `bun run build`, and `git diff --check`: passed.
- Base and pastel text-token contrast audit: minimum 4.65:1 in light mode and 5.04:1 in dark mode for the checked pairs. This is a token audit, not a full accessibility certification.
- Charts use semantic theme colors, and existing detail dialogs, metadata controls, archive actions and Insights interactions retain their behavior.
- Browser discovery returned no available browsers. Visual screenshot QA was unavailable; no browser rendering verification is claimed.
