# Deployment cache warm-up

Status: Implemented locally; production activation pending. The user requested calculating results on deployment to
populate the cache on 2026-09-28, continuing the authorized performance work.
The previous refinement choice remains declined.

Run once after the application starts and its archive volume is available. A
Docker image build cannot access that archive or the new process cache namespace.
Set ANALYTICS_WARM_TIMEZONE to the owner browser timezone to opt in; the known
production selection uses America/Argentina/Buenos_Aires. Leave it unset to
disable. Preserve public health checks and normal session authentication.

Warm three all-time music views, latest anchor, no minimum duration: dashboard,
Stories, then full Insights report. Reuse the normal cache keys, shared flights,
revision checks, worker and memory/Redis limits, and prepare gzip representations.
Run one at a time, waiting for foreground analytics and background writes between
views. An active warm calculation can finish while a foreground request waits;
matching requests join it. Do not enumerate every filter, date range or timezone.

A five-minute pass deadline stops scheduling and detaches its own waiter; any
existing shared fill keeps its normal two-minute deadline. Shutdown cancels the
scheduler and service work. Failed views do not prevent later views or startup.
Expose only aggregate progress through the authenticated cache-status endpoint.
Revisions still invalidate warm entries; later filters and later data changes use
the existing on-demand path. No recurring warming or cross-restart persistence.

Plan and acceptance:

- [x] Add a bounded, cancellable warm-up scheduler and normal-cache integration.
- [x] Start it after listening; expose configuration through Compose and docs.
- [x] Verify warm hits/output parity, shared requests, foreground priority,
      failure recovery, invalidation, shutdown and live health responsiveness.
- [x] Run test, lint and build; prepare delivery through the required pre-push CI.

## Validation

The full server/UI/script suite, lint and production build passed. Regression
tests cover disabled and invalid configuration, the three canonical default keys,
sequential execution and busy waiting, idempotent start, failed/oversized retention
results, deadlines and shutdown. Service tests verify cache hits, gzip parity,
shared foreground requests, revision invalidation and authentication.

A real temporary server process started with ANALYTICS_WARM_TIMEZONE and a
synthetic archive. Health became available, warm-up reached complete without any
analytical page visit, and the first authenticated request to each of the three
views returned X-Analytics-Cache: hit with gzip and Cache-Control: no-store. A
file-backed worker test also checked health while warming was actively running.
No live archive or Spotify connection was used.

Deployment requires the new application build plus the documented runtime
timezone variable. No production environment settings have been changed. The
repository pre-push hook additionally runs Docker persistence and real Redis
integration checks before publishing the branch.
