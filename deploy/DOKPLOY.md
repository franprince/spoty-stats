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
After signing in, open **Your data → Passkeys** to add a passkey. Confirm the
archive password and complete the request on your device. The configured
`PUBLIC_URL` must be your exact HTTPS browser origin. Keep `APP_PASSWORD` for
recovery and adding/removing passkeys; it remains required for public hosting.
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

## Optional Redis analytics cache

See the [Redis deployment guide](REDIS.md) for a private, authenticated cache
service, resource budgets, verification and rollback. Existing Applications need
a separate Redis service; they do not consume the root Compose overlay.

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
and Spotify connection state persist in SQLite. Registered passkeys also persist
in the same volume. Archive JSON backups exclude Spotify and passkey credentials,
so a JSON restore needs a new Spotify connection and passkey enrollment.

Before changing the domain, `PUBLIC_URL`, or password, download an archive
backup. Changing `PUBLIC_URL` requires updating the Spotify redirect URI too.
Passkeys belong to their hostname. After moving domains, sign in with the archive
password and register a passkey on the new hostname. Changing `APP_PASSWORD`
restarts sessions but does not revoke saved passkeys; remove lost or unwanted
passkeys in Your data.

### Scheduled backups

To have the server write a complete archive backup on a schedule, point
`BACKUP_DIR` at a folder on a persistent volume. The simplest choice is a
subfolder of the existing data volume, which the container user (`bun`)
already owns:

```env
BACKUP_DIR=/app/data/backups
BACKUP_INTERVAL_HOURS=24
BACKUP_KEEP=7
```

Set these in `.env` (Compose) or in the environment settings (Dokploy
Application), then redeploy; the folder is created on first start with mode
0700. To keep backups on a separate volume or host path, mount it (for example
`- /srv/music-stats-backups:/backups`) and set `BACKUP_DIR=/backups`. The mount
must be writable by the container user, UID 1000
(`chown 1000:1000 /srv/music-stats-backups`); a freshly created named volume
mounted outside `/app` is owned by root and startup stops with
"BACKUP_DIR … cannot be used for backups". An invalid `BACKUP_*` value or an
unsafe folder also stops the server at startup with a message naming the
setting.

Backups on the same disk do not protect against losing the VPS. Sync the folder
off the machine on a schedule, for example
`rclone copy /srv/music-stats-backups remote:music-stats --exclude ".*.tmp"`.

## Local deployment persistence regression

Run the standard-library Python harness from the repository root with Python 3
and a running local Docker daemon (Unix socket, including rootless Docker):

```sh
python3 -B tests/deployment/persistence.py
python3 -B -m unittest discover -s tests/python -p 'test_deployment_persistence.py' -v
```

The harness builds the production Dockerfile's `runtime` stage from a temporary
context containing only build configuration, `src/` and `public/`. It never
copies `.env*`, `data/`, databases or symlink targets. The build may download
the base image and dependencies. To reuse an already built local production
image, pass `--image your-local-image:tag`; that image is never pulled or removed.

Each run generates names and an ownership label for its image, dedicated Docker
network, named volume and containers. HTTP is published on a dynamically assigned
loopback port. A generated password and `http://persistence.test:3005` public
origin exercise session/host validation; Spotify client IDs are empty. Only
synthetic fixtures are used. Container DNS points to loopback and the Spotify
API, accounts, open and image hosts are explicitly mapped to loopback. Proxy
settings from the host or Docker client configuration are explicitly cleared
for the build and fixture containers.

Docker [does not publish ports for containers attached only to an `--internal`
network](https://github.com/moby/moby/issues/36174), so the harness uses its own
bridge network. These DNS/host guards keep
the fixture's provider requests offline; they are not a general outbound firewall
for arbitrary IP traffic. The harness does not modify host firewall rules.

The test checks the actual image health check, `HOST=0.0.0.0`, production port,
and `DB_PATH=/app/data/listening.db` inside the expected read/write named volume.
It imports zero/partial listens, a recent observation with unknown listened time
and known track duration, and a rejected source row. It then stops/removes the
first container, starts a replacement on the same volume and exact image,
authenticates again, compares every exported archive array, and checks idempotent
reimport. The replacement comparison is exact, including all metadata. The
subsequent reimport comparison permits refreshed catalog fetch/field provenance,
which recent-API ingestion deliberately updates; history, decisions, catalog
identities and display values must remain unchanged. Unit tests also reject
missing, incorrect and read-only mounts.

Cleanup runs on success, failure and ordinary interruption, removing only exact
resources recorded by this run after verifying their ownership labels. There is
no prune or name-pattern deletion. Failures produce bounded, filtered diagnostics;
passwords, sessions and archive payloads are not logged. The final line reports
cleanup counts. A daemon outage or forced kill can leave resources behind: use
the printed run prefix to inspect exact names and verify the
`io.spoty-stats.persistence-test` label before any manual removal. Base images
and shared build cache remain; a supplied `--image` always remains.

The `Deployment persistence` GitHub Actions workflow runs on pull requests and
pushes to `main`, alongside full tests, lint and build. This checks the repository
image contract and container replacement on one local daemon. It does not inspect
live Dokploy mount/domain settings, exercise a real Spotify account, simulate
power loss, or protect against deleting a volume or losing the VPS.
