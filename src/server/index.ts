import { resolve, sep } from 'node:path';
import { chmodSync } from 'node:fs';
import { openDatabase } from './database';
import { createApp } from './http';
import { importPath } from './importer';
import { importLegacyCatalog } from './catalog';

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
  const app = createApp(db, {
    password,
    publicUrl,
    clientId:
      process.env.SPOTIFY_CLIENT_ID ||
      process.env.VITE_SPOTIFY_CLIENT_ID,
    intervalMs: Number(process.env.SPOTIFY_POLL_MINUTES || 15) * 60000,
  });
  const staticRoot = resolve('dist');
  const server = Bun.serve({
    port,
    hostname,
    maxRequestBodySize: 512 * 1024 * 1024,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/api/')) return app.handle(req);
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return new Response('Method not allowed', { status: 405 });
      let path: string;
      try {
        path = resolve(staticRoot, '.' + decodeURIComponent(url.pathname));
      } catch {
        return new Response('Bad path', { status: 400 });
      }
      if (path !== staticRoot && !path.startsWith(staticRoot + sep))
        return new Response('Not found', { status: 404 });
      if (path !== staticRoot && (await Bun.file(path).exists()))
        return new Response(Bun.file(path), {
          headers: { 'X-Content-Type-Options': 'nosniff' },
        });
      const index = Bun.file(resolve(staticRoot, 'index.html'));
      return (await index.exists())
        ? new Response(index)
        : new Response(
            'Start Vite on port 5173 for development, or run bun run build.',
            { status: 503 },
          );
    },
  });
  const stop = app.spotify.start();
  const metadataTimer = setInterval(
    () => void app.metadata.tick().catch(() => {}),
    15000,
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => {
      stop();
      clearInterval(metadataTimer);
      server.stop(true);
      db.close();
      process.exit(0);
    });
  console.log(
    `Spoty Stats listening on ${hostname}:${server.port}. Archive: ${process.env.DB_PATH || 'data/listening.db'}`,
  );
}
