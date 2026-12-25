import {
  createHomePage,
  loadHomeTemplate,
  loadPublicTemplate,
} from './home-page';
import { createPublicPage } from './public-page';
import { renderShareCard, shareCardFingerprint } from './public-page/card';
import { createFetch } from './fetch';
import { dirname, join } from 'node:path';
import { readPreferences } from './preferences';
import { createStaticHandler } from './static';
import { chmodSync } from 'node:fs';
import { openDatabase } from './database';
import { createApp } from './http';
import { createAnalyticsService } from './analytics-cache/service';
import { parseWorkerConcurrency } from './analytics-cache/worker';
import { importPath } from './importer';
import { importLegacyCatalog } from './catalog';
import { createImportJobs } from './import-jobs';
import { createExports } from './exporter';
import { createVideos } from './videos';
import { backupConfig, createBackups } from './backups';
import { parseTrustedProxies } from './auth/client';

const db = openDatabase();
if (process.env.DB_PATH !== ':memory:')
  chmodSync(process.env.DB_PATH || 'data/listening.db', 0o600);
const args = process.argv.slice(2);
if (args[0] === '--import-catalog') {
  if (args.length !== 2)
    throw new Error(
      'Usage: bun src/server/index.ts --import-catalog <legacy database>',
    );
  console.log(JSON.stringify(importLegacyCatalog(db, args[1])));
  db.close();
} else if (args[0] === '--import') {
  if (args.length < 2)
    throw new Error(
      'Usage: bun src/server/index.ts --import <history file or folder> [...]',
    );
  for (const path of args.slice(1))
    for (const result of importPath(db, path))
      console.log(JSON.stringify(result));
  db.close();
} else {
  const port = Number(process.env.PORT || 3005);
  const hostname = process.env.HOST || '127.0.0.1';
  const password = process.env.APP_PASSWORD;
  if (!['127.0.0.1', 'localhost', '::1'].includes(hostname) && !password)
    throw new Error('Set APP_PASSWORD before binding to a network interface.');
  const publicUrl = (
    process.env.PUBLIC_URL || `http://127.0.0.1:${port}`
  ).replace(/\/$/, '');
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(
      new URL(publicUrl).hostname,
    ) &&
    !password
  )
    throw new Error('A public URL requires APP_PASSWORD.');
  // Optional scheduled backups; an unsafe or invalid setting stops startup.
  const backupSettings = backupConfig(process.env, {
    databasePath: process.env.DB_PATH || 'data/listening.db',
    staticRoots: ['dist'],
  });
  const importJobs = await createImportJobs(
    process.env.DB_PATH || 'data/listening.db',
    {
      async beforeStart(signal) {
        const deadline = Date.now() + 120000;
        while (app?.backgroundBusy()) {
          signal.throwIfAborted();
          if (Date.now() > deadline)
            throw new Error(
              'Background activity did not finish. Retry the import shortly.',
            );
          await Bun.sleep(100);
        }
      },
    },
  );
  const exports = await createExports(
    db,
    process.env.DB_PATH || 'data/listening.db',
  );
  const videos = await createVideos(
    db,
    process.env.DB_PATH || 'data/listening.db',
  );
  const backups = await createBackups(
    db,
    process.env.DB_PATH || 'data/listening.db',
    backupSettings,
    // Never snapshot while an import, Spotify update or owner change is writing.
    { busy: () => importJobs.busy() || (app?.backgroundBusy() ?? false) },
  );
  // Unexpected competing writers fail promptly instead of blocking HTTP health checks.
  db.run('PRAGMA busy_timeout=0');
  const configuredZone = process.env.ANALYTICS_WARM_TIMEZONE?.trim();
  const fallbackZone = configuredZone || 'America/Argentina/Buenos_Aires';
  const homeZone = () => readPreferences(db).timezone ?? fallbackZone;
  const analyticsService = createAnalyticsService(db, {
    databasePath: process.env.DB_PATH || 'data/listening.db',
    redisUrl: process.env.REDIS_URL || undefined,
    warmTimezone: homeZone(),
    homeOnly: !configuredZone,
    concurrency: parseWorkerConcurrency(process.env.ANALYTICS_WORKERS),
  });
  const busy = () => app.backgroundBusy() || importJobs.busy();
  const databasePath = process.env.DB_PATH || 'data/listening.db';
  const publicPage =
    databasePath === ':memory:'
      ? undefined
      : await createPublicPage(db, {
          directory: join(dirname(databasePath), 'public-page'),
          analytics: analyticsService,
          rendering: await loadPublicTemplate().then(
            async (loaded) =>
              loaded && {
                ...loaded,
                card: renderShareCard,
                cardFingerprint: await shareCardFingerprint(),
              },
          ),
          origin: publicUrl,
          timezone: homeZone,
          hosts: (url) => app.acceptsHost(url),
          busy,
        });
  const trustedProxies = parseTrustedProxies(process.env.TRUSTED_PROXIES);
  const app: ReturnType<typeof createApp> = createApp(db, {
    analyticsService,
    publicPage,
    password,
    publicUrl,
    trustedProxies,
    clientId:
      process.env.SPOTIFY_CLIENT_ID || process.env.VITE_SPOTIFY_CLIENT_ID,
    intervalMs: Number(process.env.SPOTIFY_POLL_MINUTES || 15) * 60000,
    importJobs,
    exports,
    videos,
    backups,
  });
  const staticFiles = createStaticHandler('dist');
  const template = await loadHomeTemplate();
  const homePage =
    template &&
    createHomePage(db, app, analyticsService, template, fallbackZone);
  const server = Bun.serve({
    port,
    hostname,
    maxRequestBodySize: 512 * 1024 * 1024,
    fetch: createFetch({
      publicPage,
      app,
      homePage,
      staticFiles,
      clientKey: (req, currentServer) => currentServer?.requestIP(req)?.address,
    }),
  });
  const stop = app.spotify.start();
  const stopPublicPage = publicPage?.start();
  void analyticsService.startWarmup(busy);
  analyticsService.watchHome(homeZone, busy);
  const metadataTimer = setInterval(() => {
    if (!importJobs.busy()) void app.metadata.tick().catch(() => {});
  }, 15000);
  const stopBackups = backups.start();
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      stop();
      clearInterval(metadataTimer);
      stopBackups();
      stopPublicPage?.();
      server.stop(true);
      await app.close();
      staticFiles.close();
      await importJobs.close();
      await exports.close();
      await videos.close();
      await backups.close();
      db.close();
      process.exit(0);
    });
  console.log(
    `Spoty Stats listening on ${hostname}:${server.port}. Archive: ${process.env.DB_PATH || 'data/listening.db'}`,
  );
}
