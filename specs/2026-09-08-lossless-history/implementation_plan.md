# Implementation plan

Authorization: approved in conversation; execute all phases locally.

1. Preserve legacy source/data; create independent SQLite schema and protected database path selection. (AC 2, 7)
2. Add pure parsers and transactional import/reconciliation with versioned portable backups. (AC 1–3)
3. Add revision-keyed local reports with shared filters and timezone handling. (AC 4)
4. Build protected Bun HTTP API, local sessions, optional Spotify OAuth/poller and a CLI import entry point. (AC 5–6)
5. Build an offline React dashboard, rankings, activity and data-management view, including accessible errors and coverage. (AC 4–5)
6. Test duplicate multiplicity, source precedence, malformed records, nullable measurements, DST, stale cache, HTTP auth, bounded retries and restart state. Import actual files into the new DB and repeat to verify stable totals. (AC 7–8)
7. Update project documentation and durable checklist; provide result and remaining limitations. (AC 8)

No new standalone processing scripts: import lives in the application server modules. The former Python pipeline is retained under legacy with a warning that it is obsolete and destructive.

Follow-up: add a catalog module and table, read-only CLI recovery from the legacy cache, optional catalog backup fields, and a separate catalog revision. Decorate report/history responses without changing analytics identities. Add filtered entity details and accessible artwork/detail components to rankings and activity. Test with temporary legacy fixtures and mocked images before recovering the user's cache and inspecting desktop/mobile views.

Local updater continuation: add `scripts/update_history.py` as a small operational wrapper around the existing CLI, with one-off and periodic folder modes, explicit path options, change detection and failure reporting. Parsing and database writes stay in the application importer. Add temporary-archive integration checks, document commands and limitations, and run tests, lint and build. This continues the approved import plan and retains its existing refinement choice.
