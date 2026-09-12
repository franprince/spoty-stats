# Vercel hosting and scheduled Spotify collection

Status: Approved scope; implementation planning pending refinement choice.

## Authorization

The user authorized implementation with “go” and explicitly selected “Vercel with a hosted database and scheduled sync.” Preserve the existing archive behavior and unrelated UI work.

## Problem and outcome

The app uses a permanent Bun process, a local SQLite database, process-local sessions and background timers. Vercel instances cannot rely on permanent local storage or timers. Deploy the existing application with a hosted SQL database and a protected scheduled request every three hours, including when the browser is closed.

## Scope

- Keep the existing React interface and lossless archive semantics.
- Support hosted SQLite through Turso/libSQL, with durable archive records, Spotify credentials, sessions, OAuth state, cooldowns and job coordination.
- Keep local SQLite development and tests available.
- Adapt database calls and transactions to asynchronous remote execution; preserve import atomicity and repeated-import deduplication.
- Configure Vercel's Bun runtime and static frontend/API routing.
- Run bounded history sync and metadata work through authenticated cron requests; prevent overlapping workers and honor pause/disconnect/cooldown settings.
- Configure the production callback URL and server-side secrets. Use native Vercel cron on Pro; document an external scheduler option for Hobby.
- Document migration, environment configuration, deployment, reconnection and rollback.

## Non-goals

- No fabricated listening duration or skips, guaranteed lifetime backfill, or broader Spotify scopes.
- No UI redesign, public multi-user service, Next.js rewrite or destructive migration of local data.
- No live Spotify calls during tests. Actual Spotify connection remains a user action.

## Acceptance criteria

1. Local tests and hosted-database adapter tests verify identical import, reconciliation, report and backup behavior.
2. Sessions and OAuth callbacks work across independent instances; expired/revoked state is rejected.
3. Unauthorized cron requests cannot collect data. Authorized requests respect disabled polling, cooldown and cross-instance exclusion, and return observable results.
4. A three-hour schedule is declared and the Vercel entrypoint does not start background timers.
5. Credentials and operational state remain excluded from archive backups.
6. Import/backup limitations imposed by Vercel are documented with a local CLI migration path.
7. Build, lint and all project tests pass. A live deployment is verified if a deployment account and database credentials are available; otherwise record the precise missing setup.

## Spec refinement

Pending: optional spec roast before implementation planning, required offer by the project's Chōwa workflow.
