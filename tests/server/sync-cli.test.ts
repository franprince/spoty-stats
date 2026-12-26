import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, readState, writeState } from '../../src/server/database';
import { createApp } from '../../src/server/http';

const root = fileURLToPath(new URL('../..', import.meta.url));
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function setup(
  fetcher: typeof fetch,
  expired = false,
  password = 'test-only-password',
) {
  const dir = mkdtempSync(join(tmpdir(), 'spotystats-sync-cli-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const db = openDatabase(':memory:');
  cleanups.push(() => db.close());
  writeState(db, 'spotify_enabled', 'true');
  writeState(
    db,
    'spotify_tokens',
    JSON.stringify({
      access_token: 'test-only-access',
      refresh_token: 'test-only-refresh',
      expires_at: expired ? 0 : Date.now() + 3600000,
    }),
  );
  const publicUrl = 'https://stats.example.invalid';
  const app = createApp(db, {
    publicUrl,
    password,
    clientId: 'test-only-id',
    spotifyFetch: fetcher,
  });
  const requests: { path: string; method: string }[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      requests.push({ path: new URL(req.url).pathname, method: req.method });
      return app.handle(req);
    },
  });
  cleanups.push(() => server.stop(true));
  const cliDb = join(dir, 'must-not-open.db');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(server.port),
    PUBLIC_URL: publicUrl,
    APP_PASSWORD: password,
    SPOTY_STATS_SERVER_URL: '',
    DB_PATH: cliDb,
    SPOTY_STATS_DB_PATH: cliDb,
  };
  function run(overrides: Record<string, string> = {}) {
    const child = Bun.spawn(
      [process.execPath, 'scripts/sync_spotify_history.ts'],
      {
        cwd: root,
        env: { ...env, ...overrides },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    return Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]).then(([code, stdout, stderr]) => ({ code, stdout, stderr }));
  }
  return { run, db, app, requests, cliDb, server };
}

test('CLI uses the authenticated server, logs out, and never opens SQLite', async () => {
  let calls = 0;
  const f = setup((async () => {
    calls++;
    return Response.json({ items: [], next: null });
  }) as typeof fetch);
  const result = await f.run();
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).inserted).toBe(0);
  expect(calls).toBe(1);
  expect(existsSync(f.cliDb)).toBe(false);
  expect(f.requests).toEqual([
    { path: '/api/session', method: 'GET' },
    { path: '/api/session', method: 'POST' },
    { path: '/api/spotify/sync', method: 'POST' },
    { path: '/api/session', method: 'DELETE' },
  ]);
});

test('scheduled sync cannot restore credentials after the UI disconnects during refresh', async () => {
  let release!: (res: Response) => void;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const f = setup(
    (async () => {
      calls++;
      started();
      return held;
    }) as typeof fetch,
    true,
  );
  const resultPromise = f.run();
  await ready;
  f.app.spotify.disconnect();
  release(
    Response.json({
      access_token: 'new-test-token',
      refresh_token: 'new-test-refresh',
      expires_in: 3600,
    }),
  );
  const result = await resultPromise;
  expect(result.code).toBe(1);
  expect(result.stderr).toContain('disconnected');
  expect(readState(f.db, 'spotify_tokens')).toBeNull();
  expect(readState(f.db, 'spotify_last_success')).toBeNull();
  expect(calls).toBe(1);
});

test('CLI shares the web worker single-flight guard', async () => {
  let release!: (res: Response) => void;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const f = setup((async () => {
    calls++;
    started();
    return held;
  }) as typeof fetch);
  const webSync = f.app.spotify.sync();
  await ready;
  const scheduled = await f.run();
  expect(scheduled.code).toBe(0);
  expect(JSON.parse(scheduled.stdout).message).toBe('Sync already running.');
  expect(calls).toBe(1);
  release(Response.json({ items: [], next: null }));
  await webSync;
});

test('CLI rejects absent/wrong passwords, disabled polling and redirects without external work', async () => {
  let calls = 0;
  const f = setup((async () => {
    calls++;
    throw new Error('No provider request expected');
  }) as typeof fetch);
  expect((await f.run({ APP_PASSWORD: '' })).code).toBe(1);
  expect((await f.run({ APP_PASSWORD: 'wrong' })).code).toBe(1);
  f.app.spotify.setPolling(false);
  expect((await f.run()).stderr).toContain('disabled');
  f.server.reload({
    fetch: () => Response.redirect('https://example.invalid'),
  });
  expect((await f.run()).code).toBe(1);
  expect(calls).toBe(0);
  expect(existsSync(f.cliDb)).toBe(false);
});
