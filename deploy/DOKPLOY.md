# Deploy Spoty Stats with Dokploy

This deployment runs the production Bun server in one container and stores the
SQLite archive in a named Docker volume. The UI, API, Spotify polling worker,
metadata worker, imports and backups are all served by that container.

## 1. Select the deployment path

Dokploy has separate **Application** and **Docker Compose** services. Both can
run this app. Use the Application instructions if your existing Application's
build logs show a Nixpacks failure.

### Existing or new Application: Dockerfile build

Select this repository and a branch containing the deployment changes. In
**Build Type**, save these settings:

| Setting | Value |
| --- | --- |
| Build Type | Dockerfile |
| Dockerfile Path | `Dockerfile` |
| Docker Context Path | `.` |
| Docker Build Stage | `runtime` |

Nixpacks is Dokploy's default; a committed Dockerfile does not select the builder
automatically. These fields are described in [Dokploy's build type reference](https://docs.dokploy.com/docs/core/applications/build-type).

In **Advanced → Volumes**, add a named **Volume Mount** at `/app/data`, for
example `spoty-stats-data`. An Application does not read `compose.yaml`, so you
must configure its persistent volume in Dokploy. Keep an existing archive volume
and its name if one is already in use.

Keep **one replica** on the VPS that owns the volume. In **Advanced → Cluster
Settings → Swarm Settings**, use `stop-first` update and rollback order so old
and new Spotify workers do not overlap. See [Dokploy's advanced settings](https://docs.dokploy.com/docs/core/applications/advanced).

### New Docker Compose service

Create a **Docker Compose** service in the project, select this repository and
branch, and set the Compose file path to `compose.yaml`. Use Compose mode: Stack
mode does not support this file's `build` step. The file configures the image
build and persistent volume. See [Dokploy's Compose reference](https://docs.dokploy.com/docs/core/docker-compose).

For either path, add your domain in **Domains** with path `/`, container port
`3005`, and HTTPS enabled. For Compose, select service `spoty-stats` and redeploy
after changing domains. Dokploy supplies the proxy routing; no public port
mapping is needed. See [Dokploy domains](https://docs.dokploy.com/docs/core/domains).

## 2. Configure environment variables

Save these runtime variables in Dokploy's **Environment** tab, replacing both
example values:

```env
PUBLIC_URL=https://stats.example.com
APP_PASSWORD=generate-a-long-random-password
```

The Dockerfile and Compose configuration supply `NODE_ENV=production`,
`HOST=0.0.0.0`, `PORT=3005` and `DB_PATH=/app/data/listening.db`. Remove stale
overrides, or set them to those values. `/app/data` is the path inside the
container. Keep `PUBLIC_URL` equal to the browser origin, with no subpath.
Leave build arguments and start-command overrides empty; the image runs the
Bun server that serves both the API and built UI.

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
configured domain. Build logs should show `oven/bun:1.3.5-alpine`,
`bun install --frozen-lockfile`, and `bun run build`. The health endpoint is:

```text
https://stats.example.com/api/health
```

The first visit shows the password screen when `APP_PASSWORD` is configured.
Import Spotify JSON exports from **Your data → Import JSON files**, or restore
a backup from the same area.

The image health check connects to the local Bun process with the host from
`PUBLIC_URL`; it does not depend on public DNS, HTTPS certificate availability,
or a login session. Compose inherits this check. If you previously set a custom
Dokploy health check, clear the override or use this command:

```json
["CMD", "bun", "src/server/healthcheck.ts"]
```

Use a 30-second interval, 5-second timeout, 20-second start period and 3 retries.

## Troubleshooting Nixpacks builds

`Node.js 18.x has reached End-Of-Life and has been removed` while executing
`nix-env` means the Nixpacks builder failed before compiling the app. A generated
Dockerfile referencing `.nixpacks/` is not the Dockerfile committed here. The
`UndefinedVar: NIXPACKS_PATH` warning is secondary to that failure.

Save **Build Type → Dockerfile** with the settings above and redeploy. If logs
still contain `nix-env` or end with `Nixpacks build failed`, check the saved build
type and selected repository/branch. A repository PR cannot change the build
type already stored in your Dokploy instance. Changing a Node version alone
does not configure this app's Bun runtime or persistent SQLite volume.

If a built container is unhealthy, inspect its health-check output. Older
images probed localhost without the configured public host and got HTTP 403
when `PUBLIC_URL` was a public domain. Deploy the corrected image and remove
any old custom health-check override. Keep API host validation enabled.

## Persistent data and backups

The volume mounted at `/app/data` contains the SQLite database and its WAL files.
Keep this volume attached across redeploys. Do not copy only
`listening.db` while the app is running; use the in-app archive backup or
SQLite's backup operation.

The application itself runs Spotify polling and metadata completion in the web
process. Keep one running instance and use the built-in worker; a separate
Spotify systemd timer is unnecessary. The supported `spotify:sync` command
authenticates to that same server instead of opening its database. Do not run
an older direct-database sync worker against the archive volume.

After an import, redeploy once and verify the archive is still present. Named
volumes survive container replacement, but deleting a volume or switching to a
different volume name loses access to that archive. Bind-mounted directories
must be writable by the image's `bun` user (UID/GID 1000).

For rollback, redeploy the previous known-good commit with the same volume and
environment. Application login sessions reset on restart; saved archive data
and Spotify connection state persist in SQLite. Archive JSON backups exclude
Spotify credentials, so a JSON restore needs a new connection.

Before changing the domain, `PUBLIC_URL`, or password, download an archive
backup. Changing `PUBLIC_URL` requires updating the Spotify redirect URI too.
