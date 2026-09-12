# Tasks

- [x] Artist configuration persistence, candidates, provenance and validation
- [x] Consistent analytics and Insights identity resolution
- [x] Full/selective backups and transactional restore
- [x] Artist detail configuration UI and authenticated endpoints
- [x] Regression tests, lint, build and fixture browser verification
- [x] Final review and documentation

## Verification

- Full regression suite: 150 server tests, 94 UI tests and 10 script tests; all pass.
- Deployment harness guard tests: 35 Python tests pass (no Docker or live deployment).
- ESLint, TypeScript/Vite production build, changed-file formatting and whitespace checks pass.
- Headless Chromium fixture: 1440×1100 desktop and 390×844 mobile. Verified ambiguous candidates, selected metadata, artwork override before lookup, explicit group members/counts/name, combined metadata choice, reload persistence, undo restoring per-member preferences, unchanged raw observations, Escape dismissal and no horizontal overflow or page errors.
- Provider lookups are mocked in regression tests. Browser verification uses a temporary synthetic archive and intercepted artwork; no personal database or live Spotify profile was changed.
- Delivery on `feat/artist-profiles`, targeting `main`; PR publication authorized by the user. No deployment or personal merge performed.
