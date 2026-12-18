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
# Optional, recommended behind Dokploy/Traefik so per-client auth rate limits
# distinguish visitors instead of sharing the reverse proxy's address:
TRUSTED_PROXIES=172.16.0.0/12
```

The Dockerfile and Compose configuration supply `NODE_ENV=production`,
`HOST=0.0.0.0`, `PORT=3005` and `DB_PATH=/app/data/listening.db`. Remove stale
overrides, or set them to those values. `/app/data` is the path inside the
container. Keep `PUBLIC_URL` equal to the browser origin, with no subpath.
Leave build arguments and start-command overrides empty; the image runs the
Bun server that serves both the API and built UI.

`TRUSTED_PROXIES` is a comma-separated list of reverse-proxy IP addresses, CIDRs,
or `loopback` whose `X-Forwarded-For` header the server trusts when partitioning
login and passkey authentication rate limits per client (using the right-most
untrusted hop). Without it, every request behind Dokploy's Traefik proxy shares
the proxy's internal address for rate limiting, so one visitor's failed sign-ins
can temporarily throttle the owner. Restrict `TRUSTED_PROXIES` to the actual
proxy IP or internal Docker/Swarm network CIDR used by Traefik (for example
`172.16.0.0/12` or `10.0.0.0/8`, or the exact Traefik container IP); never trust
public internet ranges. If you also proxy through a CDN such as Cloudflare, add
its proxy CIDRs only if Traefik preserves the chain and direct origin access is
blocked. Leave `TRUSTED_PROXIES` unset if the container is exposed directly
without a reverse proxy.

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
configured domain. Build logs should show `oven/bun:1.4.5-alpine`,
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
process. Keep one running instance per archive volume and use the built-in
worker; a separate Spotify systemd timer is unnecessary. The supported
`spotify:sync` command authenticates to that same server instead of opening its
database. Do not run an older direct-database sync worker against the archive
volume. To host someone else's archive, see
[Another person's archive](#another-persons-archive).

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

The public page (Your data, **Public page**) keeps its setting, link and prepared
copy in a `public-page/` folder beside the database file, so it is inside the
same volume and needs no extra mount. It is not part of archive backups: after
restoring a volume the link and its on/off state are whatever that volume held.
The copy is rebuilt at startup after a deploy that changes the build. To have Cloudflare cache it
and to purge it after each deploy, see [CDN.md](CDN.md).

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

## Another person's archive

Each deployment holds exactly one person's archive: one database, one archive
password, one set of passkeys and one Spotify connection. There are no user
accounts and no sign-up page. To host someone else's listening history, run a
second, fully separate instance of the same app for them. It needs no code
changes, and the two archives never see each other.

Every step below follows one rule: **one running process per archive volume,
and one archive volume per person.** Two instances must never mount the same
volume. That would put two servers and two Spotify workers on one SQLite file,
and the new person would see your listening history.

### 1. Create the service

Create a new Application or Docker Compose service from this repository and
branch, configured as in [section 1](#1-select-the-deployment-path). These
settings must differ from your own instance:

| Setting | Your instance | New instance |
| --- | --- | --- |
| Volume at `/app/data` | your existing volume | a new volume, e.g. `spoty-stats-data-alex` |
| Domain | `stats.example.com` | its own hostname, e.g. `alex.stats.example.com` |
| `PUBLIC_URL` | `https://stats.example.com` | `https://alex.stats.example.com` |
| `APP_PASSWORD` | your password | a new long random password |

- For an Application, type the new volume name yourself in **Advanced →
  Volumes**. Never reuse your instance's volume name.
- For a Compose service, `compose.yaml` always declares a volume called
  `spoty-stats-data`. Right after the first deploy, before signing in, confirm
  in Dokploy (or with `docker volume ls` on the VPS) that the new service's
  volume is a different volume from your instance's. If it isn't, stop the
  service at once: its Spotify worker starts at boot with whatever connection
  the mounted archive holds.
- Give the instance its own hostname, not a subpath: `PUBLIC_URL` must be an
  origin with no path. Session cookies and passkeys belong to one hostname, so
  separate hostnames also keep the two sign-ins apart.
- Point the new hostname's DNS record at the VPS, as you did for your own
  domain. A wildcard record covers every subdomain at once.

### 2. Configure its environment

```env
PUBLIC_URL=https://alex.stats.example.com
APP_PASSWORD=generate-another-long-random-password
```

The optional variables work as on your own instance, with these notes:

- `TRUSTED_PROXIES`: use the same Dokploy/Traefik proxy IP or internal Docker
  network CIDR as your own instance so per-client login rate limits work behind
  the proxy.
- `SPOTIFY_CLIENT_ID`: see [Spotify](#3-connect-spotify-optional) below.
- `REDIS_URL`: leave it unset. The bounded memory cache is enough for one
  person, and your Redis budget stays yours. Sharing your Redis is possible,
  since cache keys carry tokens unique to each archive and results never mix.
  But both instances then split one 128 MiB budget, and the new service must
  reach the `spoty-stats-redis` alias on its network (see
  [REDIS.md](REDIS.md#existing-dokploy-application)).
- `ANALYTICS_WARM_TIMEZONE`: the new person's timezone, or unset.
- `BACKUP_DIR`: `/app/data/backups` is already separate, because it lives on
  the new volume. If you back up to a host folder instead, give each instance
  its own folder. Backup file names don't record which archive wrote them, and
  each instance deletes the oldest backups in its folder beyond `BACKUP_KEEP`,
  so instances sharing a folder would delete each other's backups.

### 3. Connect Spotify (optional)

Without Spotify, the person can still import their Spotify JSON exports and see
every report. Catalog completion, which fetches catalog details from Spotify's
API, waits for a connection, so the archive looks sparser without it.
Read the README's note on Spotify's Developer Policy under
[Optional Spotify collection](../README.md#optional-spotify-collection) before
enabling API collection for someone else.

There are two ways to give them a connection:

- **Share your Spotify app.** Set the same `SPOTIFY_CLIENT_ID` and add
  `https://alex.stats.example.com/api/spotify/callback` as another redirect URI
  in the Spotify developer dashboard. A development-mode app only lets in
  Spotify accounts listed under **User Management**, so add the person there
  with the email of their Spotify account. The dashboard shows how many users
  it allows. Spotify counts its rate limit per app, so the instances share it:
  a large catalog completion on one can briefly pause the other.
- **Use their own Spotify app.** The person registers an app in their own
  developer dashboard with the redirect URI above and gives you its client ID.
  Nothing is shared with your app or your user list.

Either way, they connect from **Your data** after signing in, using their own
Spotify account.

### 4. Deploy, verify and hand over

Deploy and wait for the health check, as in [section 3](#3-deploy-and-verify).
Then, before sharing anything:

1. Open the new hostname and sign in with the new password. **The archive must
   be empty.** If it shows your listening history, the new service is using
   your volume: stop it at once and fix the volume before anything else.
2. Sign in to your own instance and check that your archive and passkeys are
   unchanged.
3. Send the person the address and password through a private channel. They
   import their exports from **Your data → Import JSON files** and add a
   passkey in **Your data → Passkeys**. The password stays for recovery and
   passkey changes.

Only you can change an instance's `APP_PASSWORD`, in Dokploy. Changing it signs
everyone out of that instance but keeps its passkeys. Tell the person what you
can reach: their archive lives on your server, and you hold its password and
its database file.

### Running several instances

- **Updates.** Each instance deploys on its own. If auto-deploy is on for every
  service, a push to the branch redeploys all of them; otherwise redeploy each
  one. A restart signs everyone out of that instance.
- **Resources.** Every instance runs its own server, analytics worker, Spotify
  and metadata workers, imports and video rendering. Check the VPS's free memory
  (for example with `docker stats`) before adding one, and again after the
  person's first import.
- **Removing an instance.** Download an archive backup and give it to the
  person. Remove their redirect URI and **User Management** entry in Spotify,
  then delete the service. Deleting the volume deletes their archive for good,
  so keep it until they have their backup.

These steps were written from the app's configuration and code. They have not
been tested against a live Dokploy setup.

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
