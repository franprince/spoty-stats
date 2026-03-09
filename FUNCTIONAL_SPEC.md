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
- Display exact play counts and total listening time (locally calculated).
- Display artist follower counts.
- Fetch and display genres via Everynoise integration.

### 4. Playback History
- **Persistent Tracking**: Automatically saves recent plays into a local SQLite database.
- **Infinite Scroll**: Explore full playback history beyond Spotify's live limit of 50 items.
- **Date Filtering**: Filter history by specific date ranges.

### 5. Deployment & Persistence
- Optimized for VPS deployment (Coolify).
- Automatic database path configuration for persistent storage volumes.
