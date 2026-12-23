import { afterAll, expect, test } from 'bun:test';
import { RedisClient } from 'bun';
import { randomUUID } from 'node:crypto';
import {
  createResultStore,
  MAX_RESULT_BYTES,
} from '../../src/server/analytics-cache/store';

const url = process.env.SPOTY_STATS_TEST_REDIS_URL;
if (!url || !process.env.SPOTY_STATS_TEST_REDIS_CONTAINER)
  throw new Error('Use the isolated Redis test harness.');
const prefix = 'spoty-stats:analytics:' + randomUUID() + ':';
const client = new RedisClient(url, {
  enableOfflineQueue: false,
  autoReconnect: false,
});
await client.connect();
const stores: ReturnType<typeof createResultStore>[] = [];
afterAll(() => {
  client.close();
  for (const store of stores) store.close();
});
function store(options: Parameters<typeof createResultStore>[0] = {}) {
  const value = createResultStore({
    url,
    timeoutMs: 1000,
    cooldownMs: 20,
    ...options,
  });
  stores.push(value);
  return value;
}
async function docker(action: string) {
  const process_ = Bun.spawn(
    ['docker', action, process.env.SPOTY_STATS_TEST_REDIS_CONTAINER!],
    { stdout: 'ignore', stderr: 'pipe' },
  );
  if (await process_.exited)
    throw new Error('Isolated Redis lifecycle operation failed.');
}

test('Bun 1.3.5 writes expiring binary values and reads them from Redis without a local duplicate', async () => {
  const cache = store({ ttlSeconds: 1 });
  const key = prefix + 'binary';
  const bytes = new Uint8Array([0, 1, 127, 128, 255]);
  expect(await cache.set(key, bytes)).toBe(true);
  expect(cache.memory.size).toBe(0);
  expect(await cache.get(key)).toEqual(bytes);
  expect(cache.stats.redisHits).toBe(1);
  await Bun.sleep(1100);
  expect(await cache.get(key)).toBeNull();
});

test('ACL requires authentication and denies other namespaces and administrative commands', async () => {
  await expect(client.get('another-app:key')).rejects.toThrow();
  await expect(client.strlen('another-app:key')).rejects.toThrow();
  await expect(client.send('FLUSHALL', [])).rejects.toThrow();
  await expect(client.send('CONFIG', ['GET', '*'])).rejects.toThrow();
  const address = new URL(url!);
  address.username = '';
  address.password = '';
  const anonymous = new RedisClient(address.href, {
    autoReconnect: false,
    enableOfflineQueue: false,
  });
  try {
    await expect(
      (async () => {
        await anonymous.connect();
        await anonymous.get(prefix + 'binary');
      })(),
    ).rejects.toThrow();
  } finally {
    anonymous.close();
  }
});

test('eight MiB JSON payload round trips without serialization on a hit', async () => {
  const cache = store();
  const bytes = new TextEncoder().encode(
    JSON.stringify({ data: 'x'.repeat(8 * 1024 * 1024) }),
  );
  await cache.set(prefix + 'stories', bytes);
  const received = await cache.get(prefix + 'stories');
  expect(received?.byteLength).toBe(bytes.byteLength);
  expect(Buffer.compare(Buffer.from(received!), Buffer.from(bytes))).toBe(0);
  expect(cache.stats.failures).toBe(0);
});

test('memory pressure evicts old keys and remains writable', async () => {
  const bytes = new Uint8Array(2 * 1024 * 1024).fill(65);
  for (let i = 0; i < 90; i++)
    await client.set(prefix + 'pressure:' + i, bytes, 'EX', 30);
  let retained = 0;
  for (let i = 0; i < 90; i++)
    if (await client.getBuffer(prefix + 'pressure:' + i)) retained++;
  expect(retained).toBeLessThan(90);
  expect(retained).toBeGreaterThan(0);
  expect(await client.set(prefix + 'after-pressure', 'ok', 'EX', 30)).toBe(
    'OK',
  );
});

test('Redis shutdown uses local fallback, then reconnects and resumes Redis admission', async () => {
  const cache = store({ timeoutMs: 100, cooldownMs: 30 });
  await cache.set(prefix + 'before-stop', new Uint8Array([1]));
  await docker('stop');
  expect(await cache.get(prefix + 'missing')).toBeNull();
  expect(await cache.set(prefix + 'offline', new Uint8Array([2]))).toBe(true);
  expect(await cache.get(prefix + 'offline')).toEqual(new Uint8Array([2]));
  expect(cache.memory.size).toBe(1);
  await docker('start');
  let healthy = false;
  for (let i = 0; i < 50; i++) {
    await Bun.sleep(50);
    await cache.set(prefix + 'recovered', new Uint8Array([3]));
    if (cache.memory.get(prefix + 'recovered') === undefined) {
      healthy = true;
      break;
    }
  }
  expect(healthy).toBe(true);
  expect(await cache.get(prefix + 'recovered')).toEqual(new Uint8Array([3]));
}, 20000);

test('a stalled connection has a deadline, clears pending operations, and opens a cooldown', async () => {
  const sockets = new Set<Bun.Socket>();
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open(socket) {
        sockets.add(socket);
      },
      data() {},
      close(socket) {
        sockets.delete(socket);
      },
    },
  });
  const cache = store({
    url: 'redis://127.0.0.1:' + server.port,
    timeoutMs: 30,
    cooldownMs: 1000,
  });
  try {
    const started = performance.now();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => cache.get(prefix + 'stalled:' + i)),
    );
    expect(performance.now() - started).toBeLessThan(1000);
    const failures = cache.stats.failures;
    expect(failures).toBeGreaterThan(0);
    await cache.set(prefix + 'fallback', new Uint8Array([4]));
    expect(cache.stats.failures).toBe(failures);
    expect(await cache.get(prefix + 'fallback')).toEqual(new Uint8Array([4]));
  } finally {
    cache.close();
    for (const socket of sockets) socket.terminate();
    server.stop(true);
  }
});

test('HTTP analytics use Redis with a real SQLite worker and measure warm revisits', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { openDatabase } = await import('../../src/server/database');
  const { importHistory } = await import('../../src/server/importer');
  const { createAnalyticsService } =
    await import('../../src/server/analytics-cache/service');
  const { createApp } = await import('../../src/server/http');
  const dir = mkdtempSync(join(tmpdir(), 'redis-worker-'));
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  const backend = store();
  const cache = createAnalyticsService(db, {
    databasePath: path,
    store: backend,
  });
  const app = createApp(db, {
    publicUrl: 'http://127.0.0.1:3005',
    analyticsService: cache,
  });
  try {
    importHistory(
      db,
      'synthetic.json',
      Array.from({ length: 6000 }, (_, i) => ({
        ts: new Date(Date.UTC(2025, 0, 1) + i * 3600000).toISOString(),
        ms_played: 120000,
        master_metadata_track_name: 'Track ' + (i % 100),
        master_metadata_album_artist_name: 'Artist ' + (i % 20),
        spotify_track_uri: 'spotify:track:' + String(i % 100).padStart(22, '0'),
      })),
    );
    const request = () =>
      app.handle(new Request('http://127.0.0.1:3005/api/report'));
    const started = performance.now();
    const cold = await request();
    const coldMs = performance.now() - started;
    const expected = await cold.text();
    const warm: number[] = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      const response = await request();
      warm.push(performance.now() - start);
      expect(response.headers.get('X-Analytics-Cache')).toBe('hit');
      expect(await response.text()).toBe(expected);
    }
    expect(backend.stats.redisHits).toBe(30);
    expect(cache.stats.computations).toBe(1);
    expect(backend.memory.size).toBe(0);
    warm.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        fixture_events: 6000,
        cold_ms: Math.round(coldMs),
        warm_p95_ms: Number(warm[28].toFixed(2)),
        response_bytes: new TextEncoder().encode(expected).byteLength,
        rss_mib: Math.round(process.memoryUsage().rss / 1048576),
      }),
    );
  } finally {
    app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);

test('8 concurrent distinct reads hit Redis with zero bypasses and oversized entries are ignored', async () => {
  const cache = store();
  const keys = Array.from({ length: 8 }, (_, i) => prefix + 'concurrent:' + i);
  const payloads = keys.map((_, i) => new Uint8Array(64).fill(i + 1));
  for (let i = 0; i < keys.length; i++) {
    expect(await cache.set(keys[i], payloads[i])).toBe(true);
  }
  expect(cache.memory.size).toBe(0);

  const results = await Promise.all(keys.map((key) => cache.get(key)));
  for (let i = 0; i < keys.length; i++) {
    expect(results[i]).toEqual(payloads[i]);
  }
  expect(cache.diagnostics().redisHits).toBe(8);
  expect(cache.diagnostics().bypasses).toBe(0);
  expect(cache.diagnostics().pending_commands).toBe(0);
  expect(cache.diagnostics().reserved_bytes).toBe(0);
  expect(cache.memory.size).toBe(0);

  const oversizedKey = prefix + 'oversized';
  const raw = new RedisClient(url!, {
    enableOfflineQueue: false,
    autoReconnect: false,
  });
  try {
    await raw.connect();
    await raw.set(
      oversizedKey,
      new Uint8Array(MAX_RESULT_BYTES + 1).fill(9),
      'EX',
      30,
    );
  } finally {
    raw.close();
  }
  expect(await cache.get(oversizedKey)).toBeNull();
  expect(cache.diagnostics().redisHits).toBe(8);
  expect(cache.diagnostics().misses).toBe(1);
  expect(cache.memory.size).toBe(0);
});
