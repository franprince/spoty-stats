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
- **Artist Metadata**: Display artist follower counts and popularity scores fetched from Spotify.
- **Smart Aliasing**: Automatically resolves and links legacy name-based artist IDs to canonical Spotify IDs to ensure metadata consistency across refreshes.
- **Genres**: Fetch and display genres via Spotify metadata and Everynoise integration.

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
- **Batch-Only Enrichment**: The background worker strictly uses batch endpoints for all metadata fetching, eliminating individual item requests. This maximizes throughput while strictly adhering to Spotify's rate limits.
- **Missing Artists Proxy Flow**: Identifies artists lacking rich metadata (images or genres) and leverages a "proxy track" to fetch their data through the highly efficient track batching pipeline, avoiding individual artist lookups.
- **Persistent Enrichment Queue**: Implements an idempotent, database-backed state machine (`enrichment_queue`) that ensures 100% data coverage. It automatically detects missing metadata and processes it in 4 distinct phases (Detect → Track → Artist → Album), with automatic recovery for stalled tasks and detailed error tracking for every failed item.
- **System-Wide Lite Mode**: An "optimized experience" toggle that minimizes background API usage. When enabled, the system enqueues only one track per album for enrichment and automatically propagates metadata (images, release dates) to all other tracks in the same album.
- **Diff-Aware Synchronization**: Optimized the recent activity and top item sync processes to perform database writes only when metadata has actually changed, significantly reducing terminal log noise and redundant disk operations.
- **Manual Enrichment Resilience**: The manual playlist extraction pipeline employs a strict 20-second minimum propagation delay, API response pagination (limit 50 items), exact field filtering, and interactive recovery controls (Retry/Cleanup) to guarantee 100% metadata extraction without orphaned processing states.
- **Fail-safe UI**: A global Error Boundary and fallback user profiles ensure the application remains navigable and functional even during partial API outages.

### 7. System Status Dashboard
- **Real-time Pipeline Monitoring**: Visual indicators in the user profile showing whether background sync and metadata enrichment workers are active.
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
