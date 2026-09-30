# Tasks

- [x] Add sidebar section, direct route and report loading.
- [x] Implement separate cards, trio, palette selection and PNG exports.
- [x] Move weekly favorites from Overview; update documentation.
- [x] Verify UI behavior, lint and build; record results.

Validation: full UI suite passed (153 tests), followed by nine focused tests after
the final accessibility/mobile changes. ESLint, TypeScript, Vite production build
and Remotion video bundle passed. The video bundler stalled under the sandbox;
stopped that process and completed the bundle outside the sandbox.

Browser checks passed at 1440px, 390px and 320px, including mobile trio summaries,
no page overflow or runtime errors, weekly card removal from Overview, and real
PNG downloads at 1080×1350 (cards) and 1080×840 (trio). Reviewed desktop and mobile
screenshots with fixture data. Changes are local on codex/on-repeat-section;
not deployed or published.
