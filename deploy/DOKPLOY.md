# Deploy Spoty Stats with Dokploy

This deployment runs the production Bun server in one container and stores the
SQLite archive in a named Docker volume. The UI, API, Spotify polling worker,
metadata worker, imports and backups are all served by that container.

## 1. Create the Dokploy application

1. Create an application in Dokploy from this repository.
2. Select **Docker Compose** as the deployment type.
3. Set the Compose file to `compose.yaml`.
4. Set the exposed service port to `3005`.
5. Attach a domain and enable HTTPS before using Spotify OAuth.

Dokploy builds the image from the included `Dockerfile`; no registry or
separate build server is required.

## 2. Configure environment variables

Create `.env` in the Dokploy environment. At minimum:

```env
PUBLIC_URL=https://stats.example.com
APP_PASSWORD=generate-a-long-random-password
```

The Compose file supplies `HOST=0.0.0.0`, `PORT=3005` and
`DB_PATH=/app/data/listening.db` for the container. Do not replace `DB_PATH`
with a host path; `/app/data` is the persistent volume mount.

For optional Spotify collection, also set:

```env
SPOTIFY_CLIENT_ID=your-spotify-client-id
SPOTIFY_POLL_MINUTES=15
```

Register this exact redirect URI in the Spotify developer dashboard:

```text
https://stats.example.com/api/spotify/callback
```

There is no client secret. Connect Spotify from **Your data** after the first
successful deployment.

## 3. Deploy and verify

Deploy the application, wait for the health check to turn green, then open the
configured domain. The health endpoint is:

```text
https://stats.example.com/api/health
```

The first visit shows the password screen when `APP_PASSWORD` is configured.
Import Spotify JSON exports from **Your data → Import JSON files**, or restore
a backup from the same area.

## Persistent data and backups

The `spoty-stats-data` volume contains the SQLite database and its WAL files.
Keep this volume attached across redeploys. Do not copy only
`listening.db` while the app is running; use the in-app archive backup or
SQLite's backup operation.

Dokploy's container restart policy handles normal crashes and host reboots.
The application itself runs Spotify polling and metadata completion in the web
process, so no second worker service or cron job is needed.

Before changing the domain, `PUBLIC_URL`, or password, download an archive
backup. Changing `PUBLIC_URL` requires updating the Spotify redirect URI too.
