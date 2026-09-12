# Tasks

- [x] Inspect login, deployment, backup paths and current SimpleWebAuthn documentation; record authorized scope.
- [x] Add credential persistence and shared authentication/session handling.
- [x] Implement bounded, origin/session/browser-bound passkey ceremonies and revocation.
- [x] Implement login and passkey management with recovery and error states.
- [x] Verify real cryptographic ceremonies, isolation, persistence, revocation and UI interactions.
- [x] Exercise the built interface with a virtual authenticator.
- [x] Update user/deployment documentation; run full tests, lint, build and diff checks.

## Verification record

- `bun run test`: passed (142 server + 90 UI + 10 Python). Integration tests require local socket/child-process access; the initial sandbox run could not provide these.
- Existing headerless password clients remain compatible. Passkey requests require JSON and a configured Origin.
- `bunx vitest run tests/ui/passkeys.test.tsx`: nine passed after the browser-discovered session-cache update was fixed; the removal regression now observes the session boundary.
- `bun run build`, `bun run lint`, Prettier on changed source/tests and `git diff --check`: passed.
- Browser QA used a temporary archive and Chromium's virtual resident credential with required user verification. It covered restart persistence and current-session revocation, and visually checked light/dark and mobile states.
- No personal data was opened or changed. No passkey was enrolled on a real deployment; changes remain on `feat/passkey-login` for delivery.
