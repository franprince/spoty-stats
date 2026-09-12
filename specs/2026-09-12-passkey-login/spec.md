# Passkey login for the personal archive

Status: Done.

Authorization: The user requested implementation of passkey login. The scope below keeps the existing single-owner archive and password recovery flow.

## Problem and scope

Opening the protected archive currently requires its shared `APP_PASSWORD`. Let the owner use a device or password-manager passkey for routine sign-in, without connecting Spotify or adding an external identity service.

The archive remains a single account. `APP_PASSWORD` remains required for network exposure and is the bootstrap/recovery method. Passkeys are unavailable when password protection is disabled. Multi-user accounts, password removal, automatic enrollment, and deployment are outside this feature.

## Acceptance criteria

1. After password sign-in, the owner can add a named passkey from Your data. Adding or removing credentials requires an authenticated session and the archive password again. Multiple passkeys are supported; registration requests exclude existing credentials.
2. The login screen offers passkey sign-in when configured, while preserving password sign-in. Successful signature verification creates the same seven-day, HttpOnly, SameSite session as password login. Sign-out invalidates it.
3. Require discoverable credentials and user verification for registration and authentication. Verify challenges, ceremony type, configured origin, relying-party ID, credential ownership, signature and counters using SimpleWebAuthn. Never trust forwarded headers for these settings.
4. Bind short-lived, single-use challenges to their browser and ceremony. Bind enrollment to its authenticated session. Expired, replayed, cross-browser, cross-origin, unauthenticated and malformed requests cannot add credentials or grant sessions. Bound attempts, challenge storage, body sizes and credential count.
5. Persist public credential material, stable random owner handle, names, creation/last-use timestamps and counters in SQLite. Exclude authentication data from portable JSON archive exports/imports. Credentials survive server restart; sessions and pending ceremonies do not. Removing a passkey revokes sessions created with it.
6. Derive the relying-party hostname and production origin from `PUBLIC_URL`. Passkeys require HTTPS, except local development. Explicitly support the existing loopback Vite proxy without accepting production origin overrides. Show useful setup, unsupported-browser, cancellation and failure messages without blocking password login.
7. Document enrollment, recovery, HTTPS/domain requirements and backup behavior. Add security-focused server tests with real generated WebAuthn signatures, UI coverage for login and management, and pass the existing tests, lint and build.

## Inputs, outputs and edge cases

- Public session status includes passkey availability; unauthenticated options disclose no credential IDs.
- Credential listing returns credential IDs, names, hostnames and timestamps only to authenticated users, without public-key bytes; private keys and biometrics never reach the server.
- Last-passkey removal is allowed because password recovery remains available. Lost passkeys can be removed with the password. Changing domains requires enrollment on the new hostname.
- Local archives with no password retain their current open behavior. Public HTTP deployments retain password login but cannot enroll or authenticate passkeys until HTTPS is configured.
- Unsuccessful verification consumes its pending ceremony. Cancellation never creates a credential or session; abandoned challenges expire or are replaced on retry. A failed attempt can start a fresh ceremony.

## Spec refinement

Declined: the user said “go” after the scope and optional review choice were presented. Implementation is authorized.

## Verification

- Full suite passed: 142 Bun server tests, 90 Vitest UI tests and 10 Python script tests. This includes 32 new server security/lifecycle cases and nine UI cases. The final session-cache fix was rechecked with the affected UI tests and the browser flow.
- Production build, ESLint, formatting of changed source/test files and whitespace checks passed.
- Chromium with a CTAP2 virtual authenticator completed password bootstrap, discoverable passkey registration, sign-out/sign-in, server restart and passkey sign-in, revocation of the current session and password recovery. All activity used a temporary database and synthetic credentials. No browser JavaScript errors occurred.
- Inspected light/dark management and mobile sign-in. Hardware authenticators and Safari/Firefox were not exercised; the virtual authenticator verifies the full browser/server protocol, not platform-specific biometric UI.
- Production origin rejection, local Vite handling, signature/counter verification, concurrent assertions, removal during in-flight verification, one-use/expired challenges, password re-confirmation, credential limits and JSON export/import isolation have automated coverage.
