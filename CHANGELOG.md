# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.1] - 2026-03-11

### Added
- **Mobile Responsiveness**: Complete mobile responsive refactor of the global layout, preserving the desktop experience while optimizing all views (Dashboard, UserCard, ArtistPage, ActivityPage) for devices under 768px width.

## [0.3.0] - 2026-03-09

### Added
- **Database Export/Import**: Functionality to export local database records to JSON and import them back, supporting data portability.
- **Query Logging**: Implemented a database wrapper to log all SQL queries, their parameters, and execution duration for better observability.
- **Security Layer**: Integrated Spotify Token Verification for all API endpoints to ensure data privacy and authorized access only.

### Changed
- **API Architecture**: Restructured API endpoints to enforce authentication and provide better routing for new features.
- **Frontend Security**: Updated dashboard and data hooks to securely pass Spotify Access Tokens in all requests.

## [0.2.1] - 2026-03-09

### Fixed
- **Unused Imports**: Removed unused `motion` import in `Dashboard.tsx` that was causing deployment failures.

## [0.2.0] - 2026-03-09

### Added
- **Full Playback History**: Dashboard now merges live Spotify data with historical database records.
- **Infinite Scroll**: Automatic background loading of history when scrolling to the bottom of the Recent Activity list.
- **Date Range Filtering**: Interactive calendar selector on Dashboard to filter playback by custom date intervals.
- **Artist Follower Counts**: Displayed artist followers on Dashboard and Artist Page.
- **Persistent Storage (Coolify)**: Support for persistent volumes in `coolify-adapter` to ensure database persistence across deployments.
- **Vite Proxy**: Configured development proxy to resolve API requests to the backend server.

### Fixed
- **Database Initialization**: Refactored `db.ts` to support late initialization, ensuring the correct `DB_PATH` is picked up from environment variables.
- **API URL Configurations**: Replaced hardcoded localhost URLs with relative paths for better environmental compatibility.
- **Layout shifts**: Stabilized bottom loading area in infinite scroll to prevent screen jumping.
- **Build Errors**: Resolved TypeScript type mismatches in test setup and adapter types.

### Changed
- **Server Scripts**: Updated `package.json` with production-ready `start` and `server` commands, and added `server:dev` for development watch mode.
