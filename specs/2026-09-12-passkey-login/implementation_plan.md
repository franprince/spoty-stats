# Implementation plan

Authorization: proceed with implementation following the user's “go”. Branch: `feat/passkey-login`, based on the fetched `origin/main`.

1. Add SimpleWebAuthn browser/server dependencies and SQLite authentication tables. Separate local session/password handling into `src/server/auth.ts`, then add origin-bound registration and discoverable authentication ceremonies. Keep all archive routes behind the existing authentication check. Use bounded expiring challenge storage and atomic credential updates; revoke sessions when their credential is removed. Covers acceptance 1–5.
2. Add shared session/passkey response types, browser ceremony helpers, a passkey login button, and an accessible Your data panel for named registration/listing/removal. Reuse theme tokens and show recovery and secure-origin guidance. Covers acceptance 1, 2 and 6.
3. Add server tests with locally generated EC keys, CBOR registration data and real signatures for successful and rejected ceremonies, persistence, revocation and backup isolation. Add component interaction tests; exercise the built app with Chromium's virtual authenticator if available. Covers acceptance 3–7.
4. Update README, environment/deployment guidance and the durable task record. Run full tests, lint, build and whitespace checks. No deployment, push or merge is part of this request.

Use only in-memory or unique temporary databases for verification. Retain the archive schema version and backup format because authentication tables are private operational state, excluded from all JSON backup paths.
