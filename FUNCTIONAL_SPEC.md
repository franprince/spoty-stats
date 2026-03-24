# Functional Specification: Spoty Stats

## Overview
Spoty Stats is a web application that provides users with detailed insights into their Spotify listening habits, including top tracks, top artists, and persistent playback history analysis.

## Core Features

### 1. User Authentication
- Secure login via Spotify OAuth.
- Persistent session management using authentication tokens.

### 2. Dashboard Analytics
- **Top Tracks**: Display most played tracks across different time ranges (Lifetime, 6 Months, 4 Weeks).
- **Top Artists**: Display most played artists across different time ranges.
- **Recent Activity**: A real-time timeline of recently played songs, merged with historical database records.

### 3. Artist Insights
- Detailed view for each artist.
- **Artist Details**: Display exact play counts and total listening time (locally calculated).
- **Artist Enrichment**:
    - **Direct Batching**: High-speed enrichment for up to 50 artists at a time.
    - **Throttled Individual Fetch**: Slow but reliable individual enrichment using `/v1/artists/{id}` with a user-defined quantity (1-100) and a strict 5-second delay.
    - **Direct Fetch (Zap)**: Immediate individual metadata fetch for a single artist directly from the Missing Metadata table.
    - **Persistent Enrichment Activity Log**: A durable history of all enrichment requests, successes, and failures, visible in the Enrichment Lab and surviving page refreshes.
- **Genres**: Fetch and display genres via Spotify metadata and Everynoise integration. **Genre data is considered optional; artists are only flagged as "Missing Metadata" if they lack an image.**

### 4. Playback History
- **Persistent Tracking**: Automatically saves recent plays into a local SQLite database.
- **Infinite Scroll**: Explore full playback history beyond Spotify's live limit of 50 items.
- **Date Filtering**: Filter history by specific date ranges.

### 5. Data Portability & Monitoring
- **JSON Export**: Export full database (play history, tracks, artists, aliases, playlists, and settings) to a single JSON file.
- **JSON Import**: Restore data from a previous export using database transactions and secure prepared statements to prevent duplication and injection.
- **Query Logging**: Real-time console reporting of SQL query execution, including parameters and latency.

### 6. API Resilience & Caching
- **Daily Caching**: Top tracks and artists are cached for 24 hours to prevent Spotify API rate limiting.
- **Local Fallback**: If the Spotify API is unavailable or rate-limited, the system maintains functionality by calculating top items from the local database.
- **Manual-Only Enrichment Pipeline**: Metadata enrichment is a 100% user-controlled process managed within the Enrichment Lab. The background worker has been removed to ensure data integrity and prevent rate-limiting overhead.
- **Manual Scanning & Enqueueing**:
    - **Scan Now**: Automatically identifies tracks, artists, and albums with missing metadata in the local database and enqueues them.
    - **Manual ID Entry**: Allows users to bulk-paste Spotify IDs or URIs (comma/newline separated) to manually populate the enrichment queue.
- **Unified Harvesting Strategies**:
    - **Tracks**: Uses a private playlist strategy with a mandatory 20-second propagation delay. Automatically chunks large inputs into batches of **100** (for playlist addition) and **50** (for metadata extraction) to ensure 100% reliability.
    - **Artists/Albums**: Uses a high-speed Direct Batching strategy (up to 50 items) for immediate imagery and genre updates without temporary playlists.
- **System-Wide Lite Mode**: An "optimized experience" toggle that minimizes API usage. When enabled, the system enqueues only one track per album for enrichment and automatically propagates metadata (images, release dates) to all other tracks in the same album. **Manual enrichment items always bypass this optimization to ensure 100% data coverage for user-selected tracks.**
- **Manual Priority & Visibility**: Manually enqueued items are prioritized at the top of the processing list and stay visible in the Enrichment Lab even if they are not yet present in the playback history.
- **Diff-Aware Synchronization**: Optimized the recent activity and top item sync processes to perform database writes only when metadata has actually changed, significantly reducing terminal log noise and redundant disk operations.
- **Enrichment Lab Resilience**: Includes interactive Retry/Cleanup controls for failure recovery and detailed logging for every step of the manual harvest.
- **Fail-safe UI**: A global Error Boundary and fallback user profiles ensure the application remains navigable and functional even during partial API outages.

### 7. System Status Dashboard
- **Real-time Pipeline Monitoring**: Visual indicators in the user profile showing whether background sync is active. Enrichment status is managed exclusively via the Lab.
- **Enrichment Queue Metrics**: Detailed breakdown of tracks, artists, and albums in `pending`, `processing`, or `failed` states.
- **Detailed Error Diagnostics**: Captures and displays the exact reason for failures (e.g., Spotify 429 Rate Limit) for every item in the queue. The dashboard provides a scrollable list of the most recent failures for immediate debugging.
- **Database Performance Stats**: Live reporting of total query counts, average query latency, and a historical "activity spark" of the last 10 executed queries.
- **Sync Recency**: Displays the exact timestamp of the last successful activity synchronization.

### 8. Security & Privacy
- **Token Verification**: Every API request is validated against Spotify's servers to ensure the requester is authenticated.
- **Granular Scopes**: Utilizes a combination of read/write permissions for private playback, top items, and playlist management to ensure full functional coverage while respecting user privacy.
- **Data Isolation**: Local data is only exposed to the authenticated user owning the current Spotify session. Export and import actions are protected by the same Spotify authentication.

### 9. Deployment & Persistence
- Optimized for VPS deployment (Coolify).
- Automatic database path configuration for persistent storage volumes.
