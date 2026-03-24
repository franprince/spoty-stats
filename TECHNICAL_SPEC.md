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
- **Manual Enrichment Pipeline**: Replaced the background worker with a 100% manual, user-triggered workflow via the Enrichment Lab.
    - **Scanning & Enqueueing**:
        - **Scanning (`/api/enrich/scan`)**: Manually repopulate the `enrichment_queue` with artists missing an image.
        - **Manual Enqueue (`/api/enrich/manual/enqueue`)**: Allows direct insertion of track/artist/album IDs or URIs into the pending queue. Sets `is_manual = 1` for immediate prioritization.
    - **Playlist Harvesting (`/api/enrich/manual/extract`)**: Paginated playlist parsing with a mandatory 20-second propagation delay. The frontend automatically chunks large inputs into sets of **100** for addition and **50** for extraction. Manually harvested tracks propagate their `is_manual` priority to associated artists.
    - [NEW] **Direct Batching (`/api/enrich/manual/process-batch`)**: High-speed enrichment for Artists and Albums (up to 50 items) using direct Spotify API calls.
        - [NEW] **Throttled Individual Fetch (`/api/enrich/manual/process-artist-individual`)**: Individually fetches a user-defined quantity of artists using the `/v1/artists/{id}` endpoint with a mandatory **5-second delay** between each request to strictly respect rate limits.
        - [NEW] **Audit Logs (`/api/admin/audit-logs`)**: Provides a persistent history of enrichment actions (successes, failures, and requests) using the `audit_logs` database table.
- **System-Wide Lite Mode**: When enabled, the enrichment detector groups pending tracks by `album_id`, enqueuing only one track per album. Metadata is automatically propagated to sibling tracks upon successful harvest.
- **Diff-Aware Synchronization**: Minimizes redundant database operations by only updating `tracks` or `artists` if fetched metadata (images, popularity) has changed.
- **Admin Status Endpoint**: Provides a consolidated `/api/admin/status` endpoint for real-time monitoring of workers, enrichment queue state, database performance, and the latest enrichment error diagnostics.
- **Health Check**: Dedicated `/api/health` endpoint for external monitoring and deployment orchestration (e.g., Coolify).

### 2. Database Layer (`src/server/db.ts`)
- SQLite database stored at `data/spoty.db`.
- WAL (Write-Ahead Logging) mode enabled for concurrency.
- Tables: `play_history`, `tracks`, `artists`, `artist_aliases`, `track_aliases`, `playlists`, `user_settings`, `artist_genres`, `weekly_champions`, `users`, `enrichment_queue` (with `is_manual` and `error_message` tracking), and `audit_logs` (persistent enrichment history).
- **Instrumentation**: Implements a transparent proxy over the `Database` instance to capture SQL, parameters, and execution latency for real-time visualization.
- **Worker Status Tracking**: Exposes internal state flags (e.g., `isSyncing`) for system-wide status reporting. The `isEnriching` worker flag has been retired.

### 3. Frontend Architecture
- **Hooks**: Custom hooks in `src/hooks` manage communication with Spotify and the local backend. Includes `useScanEnrichment`, `useProcessDirectBatch`, and `useEnqueueManualIds` for manual metadata management.
- **Components**: Modular React components for dashboard features, artists, and playback timeline. `EnrichmentLab` serves as the central hub for all metadata lifecycle management.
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
