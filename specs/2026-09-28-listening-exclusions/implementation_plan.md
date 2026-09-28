# Implementation plan

1. Add typed SQLite exclusion rules, exact identity capture, idempotent add/remove,
   member-set validation, and transactional analytics revision changes.
2. Apply a shared matcher to all analytical event selection while preserving raw
   interval evidence and excluded adjacency barriers. Add protected API routes.
3. Add Exclude controls to music details and a searchable Your data review panel.
   Invalidate affected queries, close removed details, and expose mutation errors.
4. Carry rules through version 9 full/selective backups and old-version restore.
5. Cover analytical surfaces, identity/group edges, overlap, persistence,
   portability and UI lifecycle in tests; run tests/lint/build and delivery CI.
