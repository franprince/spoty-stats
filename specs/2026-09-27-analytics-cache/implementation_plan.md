# Redis implementation plan

Status: Done locally. The user confirmed VPS and requested implementation on
2026-09-28, selecting execution after the optional refinement offer. All steps
below are complete; see [verification](validation.md). Live deployment is pending.

1. Add bounded serialized memory/Redis stores, an app-scoped namespace, atomic
   expiry, connection deadlines, circuit recovery, and safe aggregate metrics.
2. Separate row selection from report aggregation. Execute authenticated analytical
   reads and serialization in one worker with a read-only SQLite connection,
   coherent read transactions, bounded queue/waiters, cancellation, and deadlines.
   Keep an injected inline executor for existing in-memory tests.
3. Route the report, entity, Activity, Stories, and Explore reads through validated
   canonical keys. Check SQLite revision stamps after cache reads and computation;
   share one retry after concurrent changes. Make origin, era, and artwork writes
   atomic with their revision updates. Preserve listening exclusions.
4. Add an authenticated lightweight revision endpoint and coordinated browser
   invalidation on polling, focus, reconnect, and mutations. Reject late responses
   from superseded revisions, retain existing refresh UI, and bound inactive data.
5. Add optional private Redis Compose configuration, secret-backed ACL setup,
   liveness checks, and Dokploy Application instructions with rollout/rollback.
6. Verify output parity, invalidation races, queue bounds, worker responsiveness,
   Redis outage/recovery and TTLs using temporary databases and disposable Redis.
   Run server/UI/script tests, lint, build, and deployment persistence checks.

The base specification's acceptance criteria map to steps 2–4 (correctness,
freshness, isolation), 1–2 (capacity/failure), 5 (private VPS operation), and 6
(evidence). Deployment requires actual server access and measured resource
headroom; this implementation prepares the repository for that deployment.
