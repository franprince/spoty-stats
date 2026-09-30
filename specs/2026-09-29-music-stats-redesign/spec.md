# Music Stats redesign

Status: Implemented

## Authorization

The owner requested a full UX/UI redesign, clearer sections, performance improvements and a generic Music Stats brand. The approved On repeat cards and weekly favorites remain part of the redesign. Publication and merging are separate from this implementation request.

## Goals and acceptance criteria

- Use Music Stats throughout the product identity, sign-in, page metadata and exported cards. Provider names remain only where needed to explain connections, source data or external destinations accurately.
- Organize navigation into library analysis, exploration and archive management. Mobile navigation must expose every section without a scrolling strip of eight destinations.
- Make Overview a concise static dashboard with measured time, events, artist/song/album leaders and hourly patterns. Reserve playback for Stories and video previews; other analytical tools use manual inspection. Keep detailed analytics accessible with clear purpose and progressive disclosure.
- Remove duplicate Stories from Explore while preserving comparisons, chapters, rediscovery, journeys, coverage and context. Load exploration tools on demand and preserve drafts when switching tools.
- Keep the approved four On repeat palettes, separate/trio exports and weekly rankings together.
- Improve first-load JavaScript by splitting archive management, authentication tools, detail dialogs and chart tools from the shell and Overview; measure the production build before and after.
- Support light/dark themes, keyboard access, mobile widths down to 320px, and browser Back/Forward navigation. Preserve old tab URLs and saved appearance preferences.
- Preserve measured/estimated/unknown distinctions, source records, filters, privacy and optional connections. No new live-provider requests, database migration, ingestion changes or fabricated statistics.
- Validate with existing server/UI/script suites, lint, type checking, production build and browser inspection using synthetic data.

## Spec refinement

Declined: owner selected “Continue to planning”. The implementation request authorizes this plan and scope.

## Visual direction refinement

The owner reviewed the first local preview and requested a bolder direction like the approved posters. Apply expressive editorial typography, charcoal framing, oversized ranks and lavender/lime/peach/blue color blocks across the interface. Retain the verified navigation, static analytical controls and load boundaries. This is an authorized refinement of the same redesign.

## Theme consistency follow-up

The owner approved the bolder design and requested a uniform theme across all sections. Use the same poster palette, flat surfaces, framed artwork, heading weights, compact corner radii and control states in every route, Explore tool, Stories, archive tools, entity dialogs and sign-in. Keep chart identities distinguishable, warnings semantic and recap/video output designs intact. Verify light/dark desktop/mobile and lazy stylesheet arrival order without changing analytical behavior or adding dependencies.
