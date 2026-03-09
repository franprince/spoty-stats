# Spoty Stats 🎵

Spoty Stats is a powerful, self-hosted web application that provides deep insights into your Spotify listening history. Unlike standard Spotify Wrapped, it maintains a persistent local database, allowing you to track your habits over years with zero data loss.

## 🚀 Features

- **Full Playback History**: Persistent tracking that goes beyond Spotify's 50-item limit.
- **Advanced Dashboard**: Real-time stats for top tracks, artists, and recent activity.
- **Artist Deep Dives**: Locally calculated play counts, total listening time, and genre discovery.
- **Data Portability**: Built-in JSON Export and Import for easy backups and migrations.
- **Privacy First**: Secure local storage with an SQLite database and Spotify token-based authentication.
- **Developer Friendly**: Real-time DB query logging and performance monitoring.

## 🛠️ Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Vanilla CSS.
- **Backend**: Bun (High-performance JS runtime).
- **Database**: SQLite (via `bun:sqlite`).
- **Telemetry**: Playwright (for metadata scraping) and custom query logging.
- **Deployment**: Zero-config VPS deployment via `coolify-adapter`.

## ⚙️ Setup & Development

### Prerequisites
- [Bun](https://bun.sh) installed.
- A Spotify Developer Application for Client ID/Secret.

### Installation
```bash
bun install
```

### Environment Variables
Create a `.env` file:
```env
VITE_SPOTIFY_CLIENT_ID=your_client_id
VITE_SPOTIFY_CLIENT_SECRET=your_client_secret
DB_PATH=data/spoty.db
```

### Running Locally
```bash
# Start development server (frontend + backend proxy)
bun run dev
```

### Production Build
```bash
bun run build
bun run server
```

## 🔐 Security

All API endpoints are protected by a Spotify Token Verification layer. Only users with a valid Spotify session and the correct permissions can access the underlying data.

---
Built with ❤️ by [franprince](https://github.com/franprince)
