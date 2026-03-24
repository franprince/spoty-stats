# Technical Specification: Spoty Stats

## Technology Stack
- **Frontend**: React 19, TypeScript, Vite.
- **Backend/Runtime**: Bun.
- **Database**: SQLite (via `bun:sqlite`).
- **Styling**: Vanilla CSS.
- **Icons**: Lucide React.
- **Animations**: Framer Motion.
- **Data Fetching**: TanStack Query (React Query).
- **Navigation**: React Router DOM.
- **External APIs**: Spotify Web API, Everynoise (Scraping via Playwright).

## Architecture

### 1. Backend Server (`src/server/index.ts`)
- Utilizes `coolify-adapter` for zero-config deployment.
- Deploys as a standard HTTP server on port 3005.
- Provides API endpoints for data synchronization, historical analytics, and artist metadata.
- Implements an hourly background sync job to track recent plays.
- **Security Middleware**: Integrates `src/server/auth.ts` to verify Spotify Access Tokens on every `/api/*` request. The authentication module is refactored to separate scope-based URL generation from Browser-side redirects for improved testability.
- **API Resilience Layer**: Implements a transparent proxy with `spotify_cache` (SQLite) to intercept Spotify API calls, providing daily persistence and local history fallbacks when upstream APIs fail.
- **Persistent Enrichment Queue**: Implements a robust 4-phase worker pipeline (Detection, Tracks, Artists, Albums) that manages metadata enrichment via the `enrichment_queue` table. The system processes items exclusively in batches (up to 50 for tracks/artists, 20 for albums for default fetching, or 100 tracks using the private playlist strategy). Individual entity fetch calls have been completely removed. Includes a 10-minute crash recovery mechanism and database-backed error message storage for failed items.
- **Proxy Artist Enrichment**: To effectively enrich artists missing images or genres without triggering individual `GET /v1/artists/{id}` calls, the system automatically finds a related proxy track and enqueues it, allowing artist metadata to be hydrated as a side effect of track enrichment.
- **Manual Enrichment Extraction**: The `/api/enrich/manual/extract` endpoint provides paginated playlist parsing (chunked by 50 items) with explicit filtering (`market=ES`, focused `fields`). The frontend orchestrates this process with a mandatory 20-second propagation delay ensuring 100% extraction rates, backed by interactive Retry/Cleanup controls for failure recovery.
- **System-Wide Lite Mode**: When enabled, the enrichment detector groups pending tracks by `album_id`, enqueuing only one track per album. Upon successful enrichment of a track, its metadata (images, name, release date) is automatically propagated to all sibling tracks in the same album, significantly reducing API overhead and redundant processing.
- **Diff-Aware Synchronization**: To minimize redundant database operations and terminal log noise, the synchronization process for recent activity and top items now performs an `INSERT OR REPLACE` only if the fetched metadata (specifically popularity and album images) has actually changed.
- **Admin Status Endpoint**: Provides a consolidated `/api/admin/status` endpoint for real-time monitoring of workers, enrichment queue state, database performance, and the latest enrichment error diagnostics.
- **Health Check**: Dedicated `/api/health` endpoint for external monitoring and deployment orchestration (e.g., Coolify).

### 2. Database Layer (`src/server/db.ts`)
- SQLite database stored at `data/spoty.db`.
- WAL (Write-Ahead Logging) mode enabled for concurrency.
- Tables: `play_history`, `tracks`, `artists`, `artist_aliases`, `track_aliases`, `playlists`, `user_settings`, `artist_genres`, `weekly_champions`, `users`, `enrichment_queue` (with `error_message` tracking).
- **Query Performance Instrumentation**: Implements a transparent proxy over the `Database` instance to capture SQL, parameters, and execution latency. Tracks aggregate statistics (total queries, avg latency, slowest query) and maintains a rolling cache of the last 10 queries for real-time visualization. Includes an `_is_wrapped` guard to prevent memory and performance leaks when re-fetching cached prepared statements.
- **Worker Status Tracking**: Exposes internal state flags (`isSyncing`, `isEnriching`) via dedicated helper functions for system-wide status reporting.

### 3. Frontend Architecture
- **Hooks**: Custom hooks in `src/hooks` manage communication with Spotify and the local backend. Includes `useSystemStatus` with automated 5-second polling for live system monitoring.
- **Components**: Modular React components for dashboard features, artists, and playback timeline. Includes skeleton loaders and layout stabilization for infinite scrolling to prevent layout shifts.
- **State**: React Query handles caching and synchronization of remote/local data.

### 4. Deployment Pipeline
- Optimized for Coolify/VPS.
- Uses `coolify-adapter` to automate production hostname/port settings and persistent storage logging.
- Development requests are proxied via Vite config to avoid CORS and port mismatches.

## Environment Variables
- `VITE_SPOTIFY_CLIENT_ID`: Spotify App Client ID.
- `VITE_SPOTIFY_CLIENT_SECRET`: Spotify App Client Secret.
- `DB_PATH`: Custom path for SQLite database (Auto-configured by Coolify adapter if `dataDir` is set).
- `PORT`: Server port (Defaults to 3005).
