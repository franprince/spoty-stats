# Implementation plan

1. Add artist profile preferences and explicit music-only artist groups to SQLite, with revision checks, reversible membership and strict restore validation. Keep preferred metadata independent from grouping.
2. Expose artist candidates from saved artist records and embedded credits. Store manually supplied identities with owner-selection provenance so artwork overrides work before a lookup; never use those identities as automatic matches.
3. Resolve music artist identities consistently in rankings, first-observed counts, details and Insights. Preserve observation, track and album identities.
4. Add authenticated artist configuration endpoints and an artist-detail interface for profile selection, exact artist links, group member/count review, display names and undo.
5. Extend full and selective backup version 6 with relevant artist decisions and selected catalog profiles. Preserve version 2–5 import compatibility and atomic conflict handling. Partial exports include complete relevant group definitions but only selected observations.
6. Verify server identity/metadata/backup boundaries, UI interactions, the full existing suite, lint/build and a browser fixture. Do not modify personal archive data.
