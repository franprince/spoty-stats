import { afterEach, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import {
  openDatabase,
  bumpRevision,
  bumpStoriesRevision,
  readState,
  writeState,
} from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { exportBackup, restoreBackup } from '../../src/server/importer/backup';
import { mergeCatalog } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import { createMetadata } from '../../src/server/metadata';
import { createSpotify } from '../../src/server/spotify';
import { getCoverage } from '../../src/server/analytics/coverage';
import { readBackupMarker } from '../../src/server/backups/marker';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import {
  analyticalPaths,
  calculationFor,
} from '../../src/server/analytics-cache/request';
import {
  createResultStore,
  MAX_RESULT_BYTES,
} from '../../src/server/analytics-cache/store';
import {
  AnalyticsError,
  createWorkerExecutor,
  parseWorkerConcurrency,
} from '../../src/server/analytics-cache/worker';
import { MemoryCache } from '../../src/server/analytics-cache/memory';
import { encodeEntry } from '../../src/server/analytics-cache/entry';
import {
  deleteArtistOrigin,
  saveArtistOrigin,
} from '../../src/server/listening-stories-origins';
import {
  deleteEraName,
  saveEraName,
} from '../../src/server/listening-stories-eras';
import { ANALYTICS_VERSION } from '../../src/shared/analytics-cache';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

const base = 'http://127.0.0.1:3005';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanups.splice(0).reverse()) close();
});
afterEach(removeTempDirs);
function database(file = false) {
  const dir = file ? createTempDir('analytics-cache-') : null;
  const path = dir ? join(dir, 'archive.db') : ':memory:';
  const db = openDatabase(path);
  cleanups.push(() => {
    db.close();
  });
  return { db, path };
}
const row = (i: number) => ({
  ts: new Date(Date.UTC(2026, 0, 1) + i * 180000).toISOString(),
  ms_played: 120000,
  master_metadata_track_name: 'Track ' + (i % 5),
  master_metadata_album_artist_name: 'Artist ' + (i % 3),
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + String(i % 5).padStart(22, '0'),
  platform: 'desktop',
  ip_addr: 'must-never-appear',
});
function service(
  db: ReturnType<typeof openDatabase>,
  options: Parameters<typeof createAnalyticsService>[1] = {},
) {
  const result = createAnalyticsService(db, options);
  cleanups.push(() => result.close());
  return result;
}
function get(
  cache: ReturnType<typeof createAnalyticsService>,
  path = '/api/report',
  signal?: AbortSignal,
) {
  const url = new URL(path, base);
  return cache
    .handle(new Request(url, { signal }), url)
    .then((response) => response!);
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('all analytical routes have identical cold/warm bodies and canonical defaults hit', async () => {
  const { db } = database();
  importHistory(
    db,
    'synthetic.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  const cache = service(db);
  const calculate = createCalculator(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  const paths = [
    '/api/report',
    '/api/chapter-summary?range=custom&from=2026-01-01&to=2026-01-31',
    '/api/rankings?kind=artists',
    '/api/on-this-day?day=2026-01-01',
    '/api/milestones',
    '/api/home-timeline',
    '/api/on-repeat',
    '/api/weekly-favorites?limit=3&full_first=1',
    '/api/spoken',
    '/api/spoken/episodes?kind=podcast&show=sample',
    '/api/soundtrack',
    '/api/soundtrack/choices',
    '/api/track-groups',
    '/api/artists',
    '/api/archive/coverage',
    '/api/history?search=Track&offset=1&limit=3',
    '/api/entity?kind=track&key=spotify:track:0000000000000000000000',
    '/api/listening-stories',
    '/api/listening-stories/eras',
    '/api/listening-stories/origins',
    '/api/listening-stories/genre-artists?genre=unknown',
    '/api/listening-stories/favorites?kind=track&metric=hours',
    '/api/artist-origins/artists?q=Track&limit=5',
    '/api/explore/rediscovery',
    '/api/explore/coverage?year=2026',
    '/api/explore/journeys?search=artist',
    '/api/explore/context',
    '/api/explore/habits',
    '/api/explore/daily-trend',
    '/api/explore/sessions',
    '/api/explore/compare?earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-31',
  ];
  expect(paths.map((path) => new URL(path, base).pathname).sort()).toEqual(
    [...analyticalPaths].sort(),
  );
  for (const path of paths) {
    const expected = await calculate(
      calculationFor(new URL(path, base))!,
      Date.now(),
    );
    const cold = await app.handle(new Request(base + path));
    const warm = await app.handle(new Request(base + path));
    expect(cold.status).toBe(expected.status);
    expect(await cold.text()).toBe(new TextDecoder().decode(expected.bytes));
    expect(await warm.text()).toBe(new TextDecoder().decode(expected.bytes));
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(warm.headers.get('Cache-Control')).toBe('no-store');
  }
  const before = cache.stats.computations;
  expect(
    (
      await get(cache, '/api/report?timezone=UTC&content=music&range=all')
    ).headers.get('X-Analytics-Cache'),
  ).toBe('hit');
  expect(cache.stats.computations).toBe(before);
});

test('separate connection commits invalidate, rollback does not, namespaces isolate equal revisions', async () => {
  const { db, path } = database(true);
  const writer = openDatabase(path);
  cleanups.push(() => writer.close());
  const cache = service(db, { databasePath: path });
  expect((await (await get(cache)).json()).summary.events).toBe(0);
  importHistory(writer, 'new.json', [row(1)]);
  expect((await (await get(cache)).json()).summary.events).toBe(1);
  expect(() =>
    writer.transaction(() => {
      bumpRevision(writer);
      throw new Error('rollback');
    })(),
  ).toThrow();
  expect((await get(cache)).headers.get('X-Analytics-Cache')).toBe('hit');
  const other = service(db);
  expect(other.revision('UTC').instance).not.toBe(
    cache.revision('UTC').instance,
  );
});

function sharedStore() {
  const backend = createResultStore();
  cleanups.push(() => backend.close());
  // Outlives each service, like Redis across application restarts.
  return { get: backend.get, set: backend.set, close() {} };
}

test('cached results survive a restart until the archive changes', async () => {
  const { db, path } = database(true);
  importHistory(db, 'one.json', [row(1)]);
  const store = sharedStore();
  const first = service(db, { store });
  expect((await get(first)).headers.get('X-Analytics-Cache')).toBe('miss');
  first.close();
  const restarted = service(db, { store });
  expect((await get(restarted)).headers.get('X-Analytics-Cache')).toBe('hit');
  const writer = openDatabase(path);
  cleanups.push(() => writer.close());
  importHistory(writer, 'two.json', [row(2)]);
  const fresh = await get(restarted);
  expect(fresh.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await fresh.json()).summary.events).toBe(2);
});

test('stored gzip bodies serve both encodings after a restart', async () => {
  const { db } = database();
  importHistory(
    db,
    'synthetic.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  const store = sharedStore();
  const request = (cache: ReturnType<typeof service>, gzip: boolean) => {
    const url = new URL('/api/report', base);
    const headers = gzip ? { 'Accept-Encoding': 'gzip' } : undefined;
    return cache.handle(new Request(url, { headers }), url).then((r) => r!);
  };
  const plain = await (await get(service(db, { store }))).text();
  const restarted = service(db, { store });
  const zipped = await request(restarted, true);
  expect(zipped.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(zipped.headers.get('Content-Encoding')).toBe('gzip');
  expect(zipped.headers.get('X-Analytics-Bytes')).toBe(
    String(new TextEncoder().encode(plain).byteLength),
  );
  expect(
    gunzipSync(new Uint8Array(await zipped.arrayBuffer())).toString(),
  ).toBe(plain);
  const unzipped = await request(restarted, false);
  expect(unzipped.headers.get('Content-Encoding')).toBeNull();
  expect(await unzipped.text()).toBe(plain);
});

test('a restored archive with equal revisions never reuses the replaced results', async () => {
  const { db, path } = database(true);
  importHistory(db, 'one.json', [row(1)]);
  const backup = path + '.restore';
  db.run('VACUUM INTO ' + JSON.stringify(backup).replaceAll('"', "'"));
  importHistory(db, 'two.json', [row(2)]);
  const store = sharedStore();
  const original = service(db, { store });
  expect((await (await get(original)).json()).summary.events).toBe(2);
  const restored = openDatabase(backup);
  cleanups.push(() => restored.close());
  importHistory(restored, 'three.json', [row(3), row(4)]);
  expect(Number(readState(restored, 'revision'))).toBe(
    Number(readState(db, 'revision')),
  );
  const response = await get(service(restored, { store }));
  expect(response.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await response.json()).summary.events).toBe(3);
});

test('revision lineages rotate with committed counter changes only', () => {
  const { db } = database();
  const lineage = () => readState(db, 'revision_lineage');
  const before = lineage();
  expect(before).toMatch(/^[0-9a-f]{32}$/);
  expect(() =>
    db.transaction(() => {
      bumpRevision(db);
      throw new Error('rollback');
    })(),
  ).toThrow();
  expect(lineage()).toBe(before);
  bumpRevision(db);
  expect(lineage()).not.toBe(before);
  const catalog = readState(db, 'catalog_lineage');
  writeState(db, 'catalog_revision', '7');
  expect(readState(db, 'catalog_lineage')).not.toBe(catalog);
});

test('catalog changes invalidate decorated results while numeric Explore hits remain reusable', async () => {
  const { db } = database();
  const cache = service(db);
  await get(cache);
  await get(cache, '/api/explore/coverage?year=2026');
  await get(cache, '/api/explore/coverage?compact=1');
  await get(cache, '/api/explore/coverage');
  writeState(db, 'catalog_revision', '1');
  expect((await get(cache)).headers.get('X-Analytics-Cache')).toBe('miss');
  expect(
    (await get(cache, '/api/explore/coverage?year=2026')).headers.get(
      'X-Analytics-Cache',
    ),
  ).toBe('hit');
  expect(
    (await get(cache, '/api/explore/coverage?compact=1')).headers.get(
      'X-Analytics-Cache',
    ),
  ).toBe('hit');
  expect(
    (await get(cache, '/api/explore/coverage')).headers.get(
      'X-Analytics-Cache',
    ),
  ).toBe('hit');
});

test('coverage cache separates compact=1&year=<N> from year=<N> and compact=1', async () => {
  const { db } = database();
  importHistory(db, 'multi-year.json', [
    { ...row(0), ts: '2024-06-15T12:00:00.000Z' },
    { ...row(1), ts: '2026-01-01T12:00:00.000Z' },
  ]);
  const cache = service(db);

  const compact2024 = await get(
    cache,
    '/api/explore/coverage?compact=1&year=2024',
  );
  expect(compact2024.headers.get('X-Analytics-Cache')).toBe('miss');
  const compact2024Body = await compact2024.json();
  expect(compact2024Body.year).toBe(2024);
  expect(compact2024Body.days).toHaveLength(1);
  expect(compact2024Body.days[0].day).toBe('2024-06-15');
  expect(
    compact2024Body.yearSummaries.map((s: { year: number }) => s.year),
  ).toEqual([2024, 2025, 2026]);

  const yearOnly2024 = await get(cache, '/api/explore/coverage?year=2024');
  expect(yearOnly2024.headers.get('X-Analytics-Cache')).toBe('miss');
  const yearOnly2024Body = await yearOnly2024.json();
  expect(yearOnly2024Body.year).toBe(2024);
  expect(yearOnly2024Body.yearSummaries).toBeUndefined();

  const compactLatest = await get(cache, '/api/explore/coverage?compact=1');
  expect(compactLatest.headers.get('X-Analytics-Cache')).toBe('miss');
  const compactLatestBody = await compactLatest.json();
  expect(compactLatestBody.year).toBe(2026);
  expect(compactLatestBody.days).toHaveLength(1);
  expect(compactLatestBody.days[0].day).toBe('2026-01-01');

  const compact2024Hit = await get(
    cache,
    '/api/explore/coverage?compact=true&year=2024',
  );
  expect(compact2024Hit.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await compact2024Hit.json()).toEqual(compact2024Body);
});

test('a commit during Redis GET discards the old bytes and shares a fresh retry', async () => {
  const { db } = database();
  let reads = 0;
  const cache = service(db, {
    store: {
      async get() {
        if (++reads === 1) {
          bumpRevision(db);
          return encodeEntry(new TextEncoder().encode('{"old":true}'));
        }
        return null;
      },
      async set() {
        return true;
      },
      close() {},
    },
  });
  const [a, b] = await Promise.all([get(cache), get(cache)]);
  expect((await a.json()).old).toBeUndefined();
  expect(b.headers.get('X-Analytics-Revision')).toBe('1');
  expect(cache.stats.discarded).toBe(1);
  expect(cache.stats.computations).toBe(1);
  expect(cache.stats.joined).toBe(1);
});

test('continued revision churn stops after one retry', async () => {
  const { db } = database();
  const cache = service(db, {
    store: {
      async get() {
        bumpRevision(db);
        return null;
      },
      async set() {
        return true;
      },
      close() {},
    },
  });
  await expect(get(cache)).rejects.toThrow('archive changed');
  expect(cache.stats.discarded).toBe(2);
});

test('concurrent misses serialize once, one aborted waiter does not cancel others', async () => {
  const { db } = database();
  const release = deferred<void>();
  const started = deferred<void>();
  const calculate = createCalculator(db);
  let executions = 0;
  const cache = service(db, {
    execute: async (request, now) => {
      executions++;
      started.resolve();
      await release.promise;
      return calculate(request, now);
    },
  });
  const controller = new AbortController();
  const aborted = get(cache, '/api/report', controller.signal).catch(
    (error) => error,
  );
  const waiting = Array.from({ length: 5 }, () => get(cache));
  await started.promise;
  controller.abort();
  release.resolve();
  expect(await aborted).toBeInstanceOf(Error);
  expect(
    (await Promise.all(waiting)).every((response) => response.status === 200),
  ).toBe(true);
  expect(executions).toBe(1);
});

test('last disconnected waiter does not cancel a cache fill', async () => {
  const { db } = database();
  const started = deferred<void>();
  const release = deferred<void>();
  const written = deferred<void>();
  const values = new Map<string, Uint8Array>();
  const calculate = createCalculator(db);
  let executionSignal: AbortSignal | undefined;
  const cache = service(db, {
    store: {
      async get(key) {
        return values.get(key) ?? null;
      },
      async set(key, bytes) {
        values.set(key, new Uint8Array(bytes));
        written.resolve();
        return true;
      },
      close() {},
    },
    execute: async (request, now, signal) => {
      executionSignal = signal;
      started.resolve();
      await release.promise;
      return calculate(request, now);
    },
  });
  const controller = new AbortController();
  const abandoned = get(cache, '/api/report', controller.signal);
  await started.promise;
  controller.abort();
  await expect(abandoned).rejects.toThrow('cancelled');
  expect(executionSignal?.aborted).toBe(false);
  release.resolve();
  await written.promise;
  // The store write precedes single-flight cleanup. A request arriving before
  // cleanup legitimately joins the original miss instead of reading the store.
  for (
    let attempt = 0;
    cache.diagnostics().in_flight && attempt < 100;
    attempt++
  )
    await Bun.sleep(1);
  expect(cache.diagnostics().in_flight).toBe(0);
  const retry = await get(cache);
  expect(retry.headers.get('X-Analytics-Cache')).toBe('hit');
  expect((await retry.json()).summary.events).toBe(0);
  expect(cache.stats.computations).toBe(1);
});

test('distinct work and same-key waiters are bounded, then recover after completion', async () => {
  const { db } = database();
  const release = deferred<void>();
  const calculate = createCalculator(db);
  const cache = service(db, {
    execute: async (request, now) => {
      await release.promise;
      return calculate(request, now);
    },
  });
  const waiting = Array.from({ length: 32 }, () => get(cache));
  await expect(get(cache)).rejects.toThrow('Too many requests');
  const distinct = Array.from({ length: 8 }, (_, i) =>
    get(cache, '/api/history?offset=' + i),
  );
  await expect(get(cache, '/api/history?offset=99')).rejects.toThrow('busy');
  release.resolve();
  await Promise.all([...waiting, ...distinct]);
  expect((await get(cache)).status).toBe(200);
});

test('deadline clears in-flight state and a later request succeeds', async () => {
  const { db } = database();
  const calculate = createCalculator(db);
  let calls = 0;
  const cache = service(db, {
    deadlineMs: 15,
    execute: async (request, now, signal) => {
      if (++calls === 1)
        await new Promise<void>((_, reject) =>
          signal.addEventListener('abort', () => reject(new Error('stopped')), {
            once: true,
          }),
        );
      return calculate(request, now);
    },
  });
  await expect(get(cache)).rejects.toThrow('deadline');
  expect((await get(cache)).status).toBe(200);
});

test('authentication and validation happen before cache lookup', async () => {
  const { db } = database();
  const cache = service(db);
  const app = createApp(db, {
    publicUrl: base,
    password: 'test-only',
    analyticsService: cache,
  });
  expect((await app.handle(new Request(base + '/api/report'))).status).toBe(
    401,
  );
  expect(
    (await app.handle(new Request(base + '/api/analytics/revision'))).status,
  ).toBe(401);
  expect(cache.stats.misses).toBe(0);
  const login = await app.handle(
    new Request(base + '/api/session', {
      method: 'POST',
      body: JSON.stringify({ password: 'test-only' }),
    }),
  );
  const cookie = login.headers.get('Set-Cookie')!.split(';')[0];
  expect(
    (
      await app.handle(
        new Request(base + '/api/history?limit=500', {
          headers: { Cookie: cookie },
        }),
      )
    ).status,
  ).toBe(400);
  expect(cache.stats.misses).toBe(0);
});

test('requested local midnight refreshes relative filters, historical filters remain hits', async () => {
  const { db } = database();
  let now = Date.parse('2026-09-28T02:59:59Z');
  const cache = service(db, { now: () => now });
  const relative =
    '/api/report?timezone=America%2FArgentina%2FBuenos_Aires&range=28d&anchor=today';
  const historical =
    '/api/report?timezone=America%2FArgentina%2FBuenos_Aires&range=all';
  const before = await (await get(cache, relative)).json();
  await get(cache, historical);
  now += 2000;
  const after = await (await get(cache, relative)).json();
  expect(before.period.to).toBe('2026-09-27');
  expect(after.period.to).toBe('2026-09-28');
  expect((await get(cache, historical)).headers.get('X-Analytics-Cache')).toBe(
    'hit',
  );
});

test('LRU byte/entry limits, expiry, and oversized bypass are enforced', async () => {
  let now = 0;
  const memory = new MemoryCache<string>(6, 2, () => now);
  memory.set('a', 'a', 3, 10);
  memory.set('b', 'b', 3, 10);
  memory.get('a');
  memory.set('c', 'c', 3, 10);
  expect(memory.get('b')).toBeUndefined();
  expect(memory.bytes).toBe(6);
  expect(memory.set('huge', 'huge', 7)).toBe(false);
  now = 11;
  expect(memory.get('a')).toBeUndefined();
  const store = createResultStore();
  cleanups.push(() => store.close());
  expect(await store.set('huge', new Uint8Array(MAX_RESULT_BYTES + 1))).toBe(
    false,
  );
  expect(store.memory.bytes).toBe(0);
});

test('origin and era writes roll back when stories_revision publication fails', () => {
  const { db } = database();
  db.run(
    "CREATE TRIGGER fail_stories_revision BEFORE UPDATE ON state WHEN NEW.key='stories_revision' BEGIN SELECT RAISE(ABORT,'test failure'); END;",
  );
  expect(() =>
    saveArtistOrigin(db, {
      artist_key: 'artist',
      countries: ['AR'],
      meaning: 'origin',
      source_url: 'https://example.com/source',
      note: '',
    }),
  ).toThrow();
  expect(() => saveEraName(db, { month: '2026-01', name: 'My era' })).toThrow();
  expect(db.query('SELECT * FROM artist_origins').all()).toHaveLength(0);
  expect(db.query('SELECT * FROM listening_era_names').all()).toHaveLength(0);
});

test('file-backed worker leaves health responsive during a cold Stories calculation', async () => {
  const { db, path } = database(true);
  importHistory(
    db,
    'many.json',
    Array.from({ length: 4000 }, (_, i) => row(i)),
  );
  const cache = service(db, { databasePath: path });
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  const stories = app.handle(new Request(base + '/api/listening-stories'));
  await Bun.sleep(1);
  const health = await Promise.race([
    app.handle(new Request(base + '/api/health')),
    Bun.sleep(1000).then(() => {
      throw new Error('HTTP blocked by analytics');
    }),
  ]);
  expect(health.status).toBe(200);
  const response = await stories;
  expect(response.status).toBe(200);
  expect((await response.text()).includes('must-never-appear')).toBe(false);
});

test('a stuck worker is terminated and replaced for the next calculation', async () => {
  const { path } = database(true);
  const workerPath = join(path, '..', 'stuck.ts');
  writeFileSync(workerPath, 'self.onmessage = () => { while (true) {} };');
  let workers = 0;
  const executor = createWorkerExecutor(
    path,
    () =>
      new Worker(
        ++workers === 1
          ? new URL('file://' + workerPath).href
          : new URL('../../src/server/analytics-worker.ts', import.meta.url)
              .href,
      ),
  );
  cleanups.push(() => executor.close());
  const controller = new AbortController();
  const request = calculationFor(new URL('/api/report', base))!;
  const stuck = executor
    .execute(request, Date.now(), controller.signal)
    .catch((error) => error);
  await Bun.sleep(30);
  controller.abort();
  expect(await stuck).toBeInstanceOf(Error);
  const recovered = await executor.execute(
    request,
    Date.now(),
    new AbortController().signal,
  );
  expect(recovered.status).toBe(200);
  expect(workers).toBe(2);
});

test('latest-anchored nonempty history stays reusable across local midnight', async () => {
  const { db } = database();
  importHistory(db, 'history.json', [row(0)]);
  let now = Date.parse('2026-09-28T02:59:59Z');
  const cache = service(db, { now: () => now });
  const path =
    '/api/report?range=28d&anchor=latest&timezone=America%2FArgentina%2FBuenos_Aires';
  await get(cache, path);
  now += 2000;
  expect((await get(cache, path)).headers.get('X-Analytics-Cache')).toBe('hit');
  expect((await get(cache, path)).headers.get('X-Analytics-Day')).toBe('');
});

test('a commit while a shared hit settles cannot escape the final waiter check', async () => {
  const { db } = database();
  let first = true;
  const cache = service(db, {
    store: {
      async get() {
        if (!first) return null;
        first = false;
        queueMicrotask(() => queueMicrotask(() => bumpRevision(db)));
        return encodeEntry(new TextEncoder().encode('{"old":true}'));
      },
      async set() {
        return true;
      },
      close() {},
    },
  });
  await expect(get(cache)).rejects.toThrow('archive changed');
  expect((await get(cache)).headers.get('X-Analytics-Revision')).toBe('1');
});

for (const file of [false, true]) {
  test(`Explore artwork refreshes after catalog writes (${file ? 'worker' : 'inline'})`, async () => {
    const { db, path } = database(file);
    const trackId = 'A'.repeat(22);
    const artistId = 'B'.repeat(22);
    importHistory(db, 'artwork.json', [
      ...[1, 2, 3].map((day) => ({
        ...row(day),
        ts: `2025-01-0${day}T10:00:00Z`,
        master_metadata_track_name: 'Old song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: `spotify:track:${trackId}`,
      })),
      { ...row(4), ts: '2025-06-01T10:00:00Z' },
    ]);
    const cache = service(db, file ? { databasePath: path } : {});
    const paths = [
      '/api/explore/compare?earlier_from=2025-01-01&earlier_to=2025-01-31&later_from=2025-06-01&later_to=2025-06-30',
      '/api/explore/rediscovery',
      '/api/explore/journeys?key=alpha',
    ];
    for (const url of paths) {
      await get(cache, url);
      expect((await get(cache, url)).headers.get('X-Analytics-Cache')).toBe(
        'hit',
      );
    }
    for (const suffix of ['first', 'updated']) {
      mergeCatalog(
        db,
        'track',
        trackId,
        {
          name: 'Old song',
          artist: 'Alpha',
          image: `https://i.scdn.co/image/cover${suffix}`,
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'artist',
        artistId,
        {
          name: 'Alpha',
          artist: 'Alpha',
          image: `https://i.scdn.co/image/portrait${suffix}`,
        },
        'spotify-api',
      );
      const responses = await Promise.all(paths.map((url) => get(cache, url)));
      for (const response of responses) {
        expect(response.headers.get('X-Analytics-Cache')).toBe('miss');
        expect(
          response.headers.get('X-Analytics-Catalog-Revision'),
        ).not.toBeNull();
      }
      const [comparison, rediscovery, journeys] = await Promise.all(
        responses.map((response) => response.json()),
      );
      expect(
        comparison.leaders.find((item: { key: string }) => item.key === 'alpha')
          .catalog.image,
      ).toBe(`https://i.scdn.co/image/portrait${suffix}`);
      expect(rediscovery.items[0].catalog.image).toBe(
        `https://i.scdn.co/image/cover${suffix}`,
      );
      expect(journeys.journey.catalog.image).toBe(
        `https://i.scdn.co/image/portrait${suffix}`,
      );
      expect(journeys.choices[0].catalog.image).toBe(
        `https://i.scdn.co/image/portrait${suffix}`,
      );
      for (const url of paths)
        expect((await get(cache, url)).headers.get('X-Analytics-Cache')).toBe(
          'hit',
        );
    }
  });
}

test('timezone aliases share one calculation and response', async () => {
  const { db } = database();
  importHistory(db, 'alias.json', [row(0)]);
  const cache = service(db);
  const long = await get(
    cache,
    '/api/report?timezone=America/Argentina/Buenos_Aires',
  );
  const short = await get(cache, '/api/report?timezone=America/Buenos_Aires');
  expect(short.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await short.text()).toBe(await long.text());
  expect(cache.stats.computations).toBe(1);
});

test('compressed analytics retain private headers, raw byte accounting and revision invalidation', async () => {
  const { gunzipSync } = await import('node:zlib');
  const { db } = database();
  importHistory(
    db,
    'compression.json',
    Array.from({ length: 30 }, (_, i) => row(i)),
  );
  const cache = service(db);
  const plain = await get(cache);
  const raw = await plain.text();
  const url = new URL('/api/report', base);
  const compressed = () =>
    cache
      .handle(new Request(url, { headers: { 'Accept-Encoding': 'gzip' } }), url)
      .then((r) => r!);
  const response = await compressed();
  expect(response.headers.get('Content-Encoding')).toBe('gzip');
  expect(response.headers.get('Vary')).toBe('Accept-Encoding');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('X-Analytics-Bytes')).toBe(
    String(new TextEncoder().encode(raw).length),
  );
  expect(response.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(gunzipSync(await response.bytes()).toString()).toBe(raw);
  importHistory(db, 'new-compression.json', [row(31)]);
  const changed = await compressed();
  expect(changed.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(
    JSON.parse(gunzipSync(await changed.bytes()).toString()).summary.events,
  ).toBe(31);
  expect((await get(cache)).headers.get('Content-Encoding')).toBeNull();
});

test('/api/report returns dashboard payload and ignores legacy insights query parameters on a single cache entry', async () => {
  const { db } = database();
  importHistory(
    db,
    'dashboard.json',
    Array.from({ length: 30 }, (_, i) => row(i)),
  );
  const cache = service(db);
  const report = await (await get(cache, '/api/report')).json();
  expect(report.summary.events).toBe(30);
  expect(report.insights).toBeUndefined();
  expect(report.daily).toBeUndefined();
  expect(report.hours).toBeUndefined();
  expect(report.weekly).toBeUndefined();
  const legacyOff = await get(cache, '/api/report?insights=0');
  expect(legacyOff.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await legacyOff.json()).toEqual(report);
  const legacyOn = await get(cache, '/api/report?insights=1');
  expect(legacyOn.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await legacyOn.json()).toEqual(report);
  const legacyOther = await get(cache, '/api/report?insights=maybe');
  expect(legacyOther.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await legacyOther.json()).toEqual(report);
  expect(cache.stats.computations).toBe(1);
});

test('startup warms default views, preserves gzip parity and still invalidates on archive changes', async () => {
  const { gunzipSync } = await import('node:zlib');
  const { db } = database();
  importHistory(
    db,
    'warmup.json',
    Array.from({ length: 30 }, (_, i) => row(i)),
  );
  const cache = service(db, { warmTimezone: 'America/Buenos_Aires' });
  const zone = 'timezone=America/Argentina/Buenos_Aires';
  await cache.startWarmup();
  expect(cache.diagnostics().warmup).toEqual({
    state: 'complete',
    total: 4,
    completed: 4,
    failed: 0,
  });
  expect(cache.stats.computations).toBe(4);
  for (const path of [
    '/api/home-timeline?view=overview',
    '/api/listening-stories',
    '/api/explore/habits',
  ]) {
    const url = new URL(path, base);
    url.searchParams.set('timezone', 'America/Argentina/Buenos_Aires');
    const response = await cache.handle(
      new Request(url, { headers: { 'Accept-Encoding': 'gzip' } }),
      url,
    );
    expect(response!.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(response!.headers.get('Content-Encoding')).toBe('gzip');
    const actual = JSON.parse(gunzipSync(await response!.bytes()).toString());
    expect(actual).toEqual(
      await (await get(cache, url.pathname + url.search)).json(),
    );
  }
  // The warmed favorites timeline is the one Stories opens with, however the
  // viewer's request spells it. This fixture's answer is too small to compress.
  for (const path of [
    '/api/listening-stories/favorites',
    '/api/listening-stories/favorites?metric=events&kind=artist',
  ])
    expect(
      (
        await get(cache, path + (path.includes('?') ? '&' : '?') + zone)
      ).headers.get('X-Analytics-Cache'),
    ).toBe('hit');
  expect(cache.stats.computations).toBe(4);
  expect(
    (
      await get(cache, '/api/listening-stories/favorites?kind=track&' + zone)
    ).headers.get('X-Analytics-Cache'),
  ).toBe('miss');
  importHistory(db, 'warmup-new.json', [row(31)]);
  expect(
    (
      await get(
        cache,
        '/api/home-timeline?view=overview&timezone=America/Buenos_Aires',
      )
    ).headers.get('X-Analytics-Cache'),
  ).toBe('miss');
  const fresh = await get(cache, '/api/report?timezone=America/Buenos_Aires');
  expect(fresh.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await fresh.json()).summary.events).toBe(31);
});

test('a visitor joins an active warm calculation and foreground work precedes the next warm view', async () => {
  const { db } = database();
  const started = deferred<void>(),
    release = deferred<void>();
  const calls: string[] = [];
  const calculate = createCalculator(db);
  const cache = service(db, {
    warmTimezone: 'UTC',
    execute: async (request, now) => {
      calls.push(request.kind);
      if (calls.length === 1) {
        started.resolve();
        await release.promise;
      }
      return calculate(request, now);
    },
  });
  const warming = cache.startWarmup();
  await started.promise;
  const visitor = get(cache, '/api/home-timeline?view=overview');
  const foreground = get(cache, '/api/history');
  release.resolve();
  expect((await visitor).status).toBe(200);
  expect((await foreground).status).toBe(200);
  await warming;
  expect(calls).toEqual([
    '/api/home-timeline',
    '/api/history',
    '/api/listening-stories',
    '/api/explore/habits',
    '/api/listening-stories/favorites',
  ]);
  expect(cache.stats.joined).toBe(1);
  expect(cache.stats.computations).toBe(5);
});

test('file-backed startup warming leaves HTTP health and authentication available', async () => {
  const { db, path } = database(true);
  importHistory(
    db,
    'startup-health.json',
    Array.from({ length: 1500 }, (_, i) => row(i)),
  );
  const cache = service(db, { databasePath: path, warmTimezone: 'UTC' });
  const app = createApp(db, {
    analyticsService: cache,
    password: 'fixture-only-password',
    publicUrl: base,
  });
  const warming = cache.startWarmup();
  const deadline = Date.now() + 3000;
  while (
    cache.diagnostics().warmup.state !== 'running' &&
    Date.now() < deadline
  )
    await Bun.sleep(5);
  expect(cache.diagnostics().warmup.state).toBe('running');
  const started = performance.now();
  const health = await app.handle(new Request(base + '/api/health'));
  expect(health.status).toBe(200);
  expect(performance.now() - started).toBeLessThan(1000);
  await warming;
  const unauthorized = await app.handle(new Request(base + '/api/report'));
  expect(unauthorized.status).toBe(401);
  expect(cache.diagnostics().warmup.state).toBe('complete');
  expect(
    (await get(cache, '/api/home-timeline?view=overview')).headers.get(
      'X-Analytics-Cache',
    ),
  ).toBe('hit');
});

test('the real server startup honors the warm timezone without an owner visit', async () => {
  const { db, path } = database(true);
  importHistory(
    db,
    'startup-runtime.json',
    Array.from({ length: 30 }, (_, i) => row(i)),
  );
  const reserve = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response('fixture'),
  });
  const port = reserve.port;
  reserve.stop(true);
  const address = `http://127.0.0.1:${port}`;
  const child = Bun.spawn(
    [process.execPath, '--no-env-file', 'src/server/index.ts'],
    {
      cwd: process.cwd(),
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: String(port),
        DB_PATH: path,
        PUBLIC_URL: address,
        APP_PASSWORD: 'startup-fixture-password',
        ANALYTICS_WARM_TIMEZONE: 'America/Buenos_Aires',
      },
    },
  );
  try {
    const deadline = Date.now() + 12000;
    let healthy = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null)
        throw new Error(
          'Fixture server exited: ' + (await new Response(child.stderr).text()),
        );
      try {
        healthy = (await fetch(address + '/api/health')).ok;
      } catch {
        /* Wait for listening. */
      }
      if (healthy) break;
      await Bun.sleep(20);
    }
    expect(healthy).toBe(true);
    const login = await fetch(address + '/api/session', {
      method: 'POST',
      headers: { Origin: address, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'startup-fixture-password' }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers
      .getSetCookie()
      .find((value) => value.startsWith('spoty_session='))!
      .split(';')[0];
    let state = '';
    while (Date.now() < deadline) {
      const response = await fetch(address + '/api/analytics/cache-status', {
        headers: { Cookie: cookie },
      });
      const data = await response.json();
      state = data.warmup.state;
      if (['complete', 'partial', 'cancelled'].includes(state)) break;
      await Bun.sleep(20);
    }
    expect(state).toBe('complete');
    for (const endpoint of [
      '/api/home-timeline?view=overview',
      '/api/listening-stories',
      '/api/explore/habits',
      '/api/listening-stories/favorites',
    ]) {
      const url = new URL(endpoint, address);
      url.searchParams.set('timezone', 'America/Argentina/Buenos_Aires');
      const response = await fetch(url, {
        headers: { Cookie: cookie, 'Accept-Encoding': 'gzip' },
      });
      expect(response.headers.get('X-Analytics-Cache')).toBe('hit');
      // Answers under 1 KiB are sent as they are.
      if (Number(response.headers.get('X-Analytics-Bytes')) >= 1024)
        expect(response.headers.get('Content-Encoding')).toBe('gzip');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await response.arrayBuffer();
    }
  } finally {
    child.kill('SIGTERM');
    await child.exited;
  }
}, 20000);

test('the cache version moves with the new answer shapes', () => {
  expect(ANALYTICS_VERSION).toBe('analytics-load-v7');
});

test('Home-only startup and idle refresh follow archive, catalog and timezone changes', async () => {
  const { db } = database();
  importHistory(db, 'home.json', [row(1)]);
  let timezone = 'UTC';
  let busy = true;
  const cache = service(db, { warmTimezone: timezone, homeOnly: true });
  await cache.startWarmup();
  expect(cache.diagnostics().warmup.completed).toBe(1);
  cache.watchHome(
    () => timezone,
    () => busy,
    10,
  );
  const warmed = async (count: number) => {
    const deadline = Date.now() + 2000;
    while (
      (cache.stats.computations < count || cache.diagnostics().in_flight) &&
      Date.now() < deadline
    )
      await Bun.sleep(10);
    const response = await get(
      cache,
      '/api/home-timeline?timezone=' + timezone + '&view=overview',
    );
    expect(response.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(cache.stats.computations).toBe(count);
    return response.json();
  };
  await warmed(1);
  importHistory(db, 'second.json', [row(2)]);
  importHistory(db, 'third.json', [row(3)]);
  await Bun.sleep(45);
  expect(cache.stats.computations).toBe(1);
  busy = false;
  expect((await warmed(2)).summary.events).toBe(3);
  writeState(
    db,
    'catalog_revision',
    String(Number(readState(db, 'catalog_revision')) + 1),
  );
  await warmed(3);
  timezone = 'Asia/Tokyo';
  await warmed(4);
  await Bun.sleep(45);
  expect(cache.stats.computations).toBe(4);
  expect(cache.stats.hits).toBe(4);
});

type PostedMessage = {
  id: number;
  path: string;
  request: ReturnType<typeof calculationFor>;
  now: number;
};

function createFakeWorker() {
  const closeListeners: (() => void)[] = [];
  const posted: PostedMessage[] = [];
  let terminated = false;
  const worker = {
    onmessage: null as
      | ((
          event: MessageEvent<{
            id: number;
            result?: {
              bytes: Uint8Array;
              stamp: { revision: number; catalog_revision: number };
              status: number;
              clock: boolean;
            };
            error?: string;
          }>,
        ) => void)
      | null,
    onerror: null as ((event: { preventDefault(): void }) => void) | null,
    addEventListener(type: string, listener: () => void) {
      if (type === 'close') closeListeners.push(listener);
    },
    postMessage(message: PostedMessage) {
      posted.push(message);
    },
    terminate() {
      terminated = true;
    },
  };
  return {
    worker: worker as unknown as Worker,
    posted,
    isTerminated: () => terminated,
    reply(id: number, payload: string) {
      worker.onmessage?.({
        data: {
          id,
          result: {
            bytes: new TextEncoder().encode(payload),
            stamp: { revision: 1, catalog_revision: 0 },
            status: 200,
            clock: false,
          },
        },
      } as MessageEvent);
    },
    emitError() {
      worker.onerror?.({ preventDefault() {} });
    },
    emitClose() {
      for (const listener of [...closeListeners]) listener();
    },
  };
}

test('bounded worker pool executes distinct analytical requests concurrently', async () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const executor = createWorkerExecutor(
    '/tmp/fake.db',
    () => {
      const fake = createFakeWorker();
      fakes.push(fake);
      return fake.worker;
    },
    { concurrency: 2 },
  );
  cleanups.push(() => executor.close());
  const reportReq = calculationFor(new URL('/api/report?timezone=UTC', base))!;
  const historyReq = calculationFor(new URL('/api/history?limit=50', base))!;
  const slow = executor.execute(
    reportReq,
    Date.now(),
    new AbortController().signal,
  );
  const fast = executor.execute(
    historyReq,
    Date.now(),
    new AbortController().signal,
  );
  // Both requests must be dispatched concurrently before either finishes.
  // Reverting concurrency to 1 leaves the second request queued and fails here.
  expect(fakes).toHaveLength(2);
  expect(fakes[0].posted).toHaveLength(1);
  expect(fakes[1].posted).toHaveLength(1);
  expect(fakes[0].posted[0].request?.kind).toBe('/api/report');
  expect(fakes[1].posted[0].request?.kind).toBe('/api/history');
  // Complete the fast request while the slow report is still running.
  fakes[1].reply(fakes[1].posted[0].id, '{"fast":true}');
  const fastResult = await fast;
  expect(new TextDecoder().decode(fastResult.bytes)).toBe('{"fast":true}');
  fakes[0].reply(fakes[0].posted[0].id, '{"slow":true}');
  const slowResult = await slow;
  expect(new TextDecoder().decode(slowResult.bytes)).toBe('{"slow":true}');
});

test('aborting or crashing one worker slot preserves a healthy sibling worker slot', async () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const executor = createWorkerExecutor(
    '/tmp/fake.db',
    () => {
      const fake = createFakeWorker();
      fakes.push(fake);
      return fake.worker;
    },
    { concurrency: 2 },
  );
  cleanups.push(() => executor.close());
  const reportReq = calculationFor(new URL('/api/report?timezone=UTC', base))!;
  const historyReq = calculationFor(new URL('/api/history?limit=50', base))!;
  // Warm both worker slots concurrently.
  const warmA = executor.execute(
    reportReq,
    Date.now(),
    new AbortController().signal,
  );
  const warmB = executor.execute(
    historyReq,
    Date.now(),
    new AbortController().signal,
  );
  expect(fakes).toHaveLength(2);
  fakes[0].reply(fakes[0].posted[0].id, '{"warm":1}');
  fakes[1].reply(fakes[1].posted[0].id, '{"warm":2}');
  await Promise.all([warmA, warmB]);

  // Abort an active job in slot 0 while slot 1 is also active.
  const abortController = new AbortController();
  const stuck = executor.execute(reportReq, Date.now(), abortController.signal);
  const sibling = executor.execute(
    historyReq,
    Date.now(),
    new AbortController().signal,
  );
  abortController.abort();
  await expect(stuck).rejects.toThrow('deadline');
  expect(fakes[0].isTerminated()).toBe(true);
  expect(fakes[1].isTerminated()).toBe(false);
  fakes[1].reply(fakes[1].posted[1].id, '{"sibling":"ok"}');
  expect(new TextDecoder().decode((await sibling).bytes)).toBe(
    '{"sibling":"ok"}',
  );

  // Next fast request reuses warm slot 1 without respawning slot 0.
  const reuse = executor.execute(
    historyReq,
    Date.now(),
    new AbortController().signal,
  );
  expect(fakes).toHaveLength(2);
  expect(fakes[1].posted).toHaveLength(3);
  fakes[1].reply(fakes[1].posted[2].id, '{"reused":true}');
  expect(new TextDecoder().decode((await reuse).bytes)).toBe('{"reused":true}');

  // Crashing one slot via worker error leaves the sibling active job intact.
  const healthy = executor.execute(
    historyReq,
    Date.now(),
    new AbortController().signal,
  );
  const crashing = executor.execute(
    reportReq,
    Date.now(),
    new AbortController().signal,
  );
  expect(fakes).toHaveLength(3);
  fakes[2].emitError();
  await expect(crashing).rejects.toThrow('stopped');
  expect(fakes[2].isTerminated()).toBe(true);
  expect(fakes[1].isTerminated()).toBe(false);
  fakes[1].reply(fakes[1].posted[3].id, '{"survived":true}');
  expect(new TextDecoder().decode((await healthy).bytes)).toBe(
    '{"survived":true}',
  );
});

test('worker pool enforces bounded queue overflow and close() terminates all workers and rejects all jobs', async () => {
  const fakes: ReturnType<typeof createFakeWorker>[] = [];
  const executor = createWorkerExecutor(
    '/tmp/fake.db',
    () => {
      const fake = createFakeWorker();
      fakes.push(fake);
      return fake.worker;
    },
    { concurrency: 2 },
  );
  expect(executor.concurrency).toBe(2);
  expect(executor.capacity).toBe(10);
  const req = calculationFor(new URL('/api/history?limit=50', base))!;
  const pending = Array.from({ length: 10 }, () =>
    executor.execute(req, Date.now(), new AbortController().signal),
  );
  expect(fakes).toHaveLength(2);
  const overflow = executor
    .execute(req, Date.now(), new AbortController().signal)
    .catch((error) => error);
  const overflowError = await overflow;
  expect(overflowError).toBeInstanceOf(AnalyticsError);
  expect(overflowError.status).toBe(503);
  expect(overflowError.message).toBe('Analytics is busy. Retry shortly.');

  executor.close();
  expect(fakes.every((fake) => fake.isTerminated())).toBe(true);
  const settled = await Promise.all(
    pending.map((promise) => promise.catch((error) => error)),
  );
  for (const error of settled) {
    expect(error).toBeInstanceOf(AnalyticsError);
    expect(error.message).toBe('Analytics stopped.');
  }
});

test('createAnalyticsService aligns in-flight admission cap with configured pool concurrency', async () => {
  const { db } = database();
  const release = deferred<void>();
  const calculate = createCalculator(db);
  const cache = service(db, {
    concurrency: 2,
    execute: async (request, now) => {
      await release.promise;
      return calculate(request, now);
    },
  });
  const flights = Array.from({ length: 10 }, (_, i) =>
    get(cache, '/api/history?offset=' + i),
  );
  await expect(get(cache, '/api/history?offset=99')).rejects.toThrow('busy');
  release.resolve();
  const responses = await Promise.all(flights);
  expect(responses.every((response) => response.status === 200)).toBe(true);
});

test('keeps one analytics worker unless ANALYTICS_WORKERS asks for more', () => {
  const { path } = database(true);
  const executor = createWorkerExecutor(path, () => {
    throw new Error('no worker should start');
  });
  cleanups.push(() => executor.close());
  expect(executor.concurrency).toBe(1);
  expect(executor.capacity).toBe(1 + 8);
});

test('parseWorkerConcurrency validates ANALYTICS_WORKERS and compose.yaml forwards it', () => {
  expect(parseWorkerConcurrency(undefined)).toBeUndefined();
  expect(parseWorkerConcurrency('')).toBeUndefined();
  expect(parseWorkerConcurrency('   ')).toBeUndefined();
  expect(parseWorkerConcurrency('1')).toBe(1);
  expect(parseWorkerConcurrency('2')).toBe(2);
  expect(parseWorkerConcurrency('4')).toBe(4);
  expect(parseWorkerConcurrency('8')).toBe(8);
  for (const invalid of ['0', '-1', '9', '2.5', 'abc']) {
    expect(() => parseWorkerConcurrency(invalid)).toThrow(
      'Invalid ANALYTICS_WORKERS',
    );
  }
  const compose = readFileSync(
    join(import.meta.dir, '../../compose.yaml'),
    'utf8',
  );
  expect(compose).toContain('ANALYTICS_WORKERS: ${ANALYTICS_WORKERS:-}');
});

test('/api/weekly-favorites caches, canonicalizes defaults, invalidates on catalog updates, and rejects invalid params', async () => {
  const { db } = database();
  importHistory(
    db,
    'weekly-cache.json',
    Array.from({ length: 30 }, (_, i) => row(i)),
  );
  const cache = service(db);
  const first = await get(
    cache,
    '/api/weekly-favorites?range=all&timezone=UTC',
  );
  expect(first.headers.get('X-Analytics-Cache')).toBe('miss');
  const firstBody = await first.json();
  const explicitDefaults = await get(
    cache,
    '/api/weekly-favorites?timezone=UTC&range=all&limit=12&full_first=0',
  );
  expect(explicitDefaults.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await explicitDefaults.json()).toEqual(firstBody);
  const home = await get(
    cache,
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
  );
  expect(home.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(
    (
      await get(
        cache,
        '/api/weekly-favorites?full_first=1&limit=3&timezone=UTC&range=all',
      )
    ).headers.get('X-Analytics-Cache'),
  ).toBe('hit');
  expect(cache.stats.computations).toBe(2);
  writeState(
    db,
    'catalog_revision',
    String(Number(readState(db, 'catalog_revision')) + 1),
  );
  const afterCatalog = await get(
    cache,
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
  );
  expect(afterCatalog.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(cache.stats.computations).toBe(3);
  for (const invalid of [
    '/api/weekly-favorites?limit=0',
    '/api/weekly-favorites?limit=13',
    '/api/weekly-favorites?limit=-1',
    '/api/weekly-favorites?limit=3.5',
    '/api/weekly-favorites?limit=abc',
    '/api/weekly-favorites?limit=',
    '/api/weekly-favorites?full_first=2',
    '/api/weekly-favorites?full_first=true',
    '/api/weekly-favorites?full_first=',
  ])
    await expect(get(cache, invalid)).rejects.toThrow();
  expect(cache.stats.computations).toBe(3);
});

test('calculationFor returns canonical query, timezone, catalog, stories, and clock across specialized and ignore-period routes', () => {
  expect(calculationFor(new URL('/api/soundtrack', base))).toEqual({
    kind: '/api/soundtrack',
    query: 'timezone=UTC',
    timezone: 'UTC',
    catalog: false,
    stories: false,
    clock: false,
  });
  expect(
    calculationFor(new URL('/api/soundtrack?timezone=America/New_York', base)),
  ).toEqual({
    kind: '/api/soundtrack',
    query: 'timezone=America%2FNew_York',
    timezone: 'America/New_York',
    catalog: false,
    stories: false,
    clock: false,
  });
  expect(calculationFor(new URL('/api/soundtrack/choices', base))).toEqual({
    kind: '/api/soundtrack/choices',
    query: '',
    timezone: 'UTC',
    catalog: true,
    stories: false,
    clock: false,
  });
  expect(
    calculationFor(
      new URL('/api/soundtrack/choices?timezone=America/New_York', base),
    ),
  ).toEqual({
    kind: '/api/soundtrack/choices',
    query: '',
    timezone: 'UTC',
    catalog: true,
    stories: false,
    clock: false,
  });

  expect(
    calculationFor(
      new URL(
        '/api/track-groups?uri=spotify:track:abc&search=%20Beatles%20&page=2&limit=50&mode=groups',
        base,
      ),
    ),
  ).toEqual({
    kind: '/api/track-groups',
    query:
      'limit=50&mode=groups&page=2&search=beatles&uri=spotify%3Atrack%3Aabc',
    timezone: 'UTC',
    catalog: true,
    stories: false,
    clock: false,
  });

  expect(calculationFor(new URL('/api/artists', base))).toEqual({
    kind: '/api/artists',
    query: '',
    timezone: 'UTC',
    catalog: false,
    stories: false,
    clock: false,
  });
  expect(
    calculationFor(new URL('/api/artists?search=%20Radiohead%20', base)),
  ).toEqual({
    kind: '/api/artists',
    query: 'search=radiohead',
    timezone: 'UTC',
    catalog: false,
    stories: false,
    clock: false,
  });

  expect(
    calculationFor(
      new URL(
        '/api/explore/rediscovery?range=custom&anchor=today&from=2026-01-01&to=2026-01-31&minimum_ms=30000&content=podcast&timezone=Europe/Madrid',
        base,
      ),
    ),
  ).toEqual({
    kind: '/api/explore/rediscovery',
    query: 'timezone=Europe%2FMadrid',
    timezone: 'Europe/Madrid',
    catalog: true,
    stories: false,
    clock: false,
  });
  expect(
    calculationFor(
      new URL(
        '/api/explore/coverage?range=28d&minimum_ms=30000&content=podcast&year=2026&timezone=Europe/Madrid',
        base,
      ),
    ),
  ).toEqual({
    kind: '/api/explore/coverage',
    query: 'timezone=Europe%2FMadrid&year=2026',
    timezone: 'Europe/Madrid',
    catalog: false,
    stories: false,
    clock: false,
  });
  expect(
    calculationFor(
      new URL(
        '/api/explore/compare?earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-31&range=28d&minimum_ms=30000&content=music&timezone=UTC',
        base,
      ),
    ),
  ).toEqual({
    kind: '/api/explore/compare',
    query:
      'content=music&earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-31&minimum_ms=30000&timezone=UTC',
    timezone: 'UTC',
    catalog: true,
    stories: false,
    clock: false,
  });
});

function createFakeRedisServer() {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const values = new Map<string, Uint8Array>();
  const sockets = new Set<Bun.Socket>();
  const outgoing = new Map<
    Bun.Socket,
    { chunks: Uint8Array[]; offset: number }
  >();
  const incoming = new Map<Bun.Socket, Buffer>();
  let hold = false;
  const held: (() => void)[] = [];
  const waiters: { count: number; resolve: () => void }[] = [];

  function notifyWaiters() {
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (held.length >= waiters[i].count) {
        const waiter = waiters.splice(i, 1)[0];
        waiter.resolve();
      }
    }
  }

  function flushSocket(socket: Bun.Socket) {
    const queue = outgoing.get(socket);
    if (!queue) return;
    while (queue.chunks.length > 0) {
      const head = queue.chunks[0];
      const slice = queue.offset ? head.subarray(queue.offset) : head;
      const written = socket.write(slice);
      if (written < slice.byteLength) {
        queue.offset += written;
        return;
      }
      queue.chunks.shift();
      queue.offset = 0;
    }
  }

  function send(socket: Bun.Socket, ...chunks: Uint8Array[]) {
    let queue = outgoing.get(socket);
    if (!queue) {
      queue = { chunks: [], offset: 0 };
      outgoing.set(socket, queue);
    }
    queue.chunks.push(...chunks);
    flushSocket(socket);
  }

  function parseCommand(
    buffer: Buffer,
  ): { args: Uint8Array[]; consumed: number } | null {
    if (buffer.length === 0 || buffer[0] !== 42) return null; // '*'
    const headerEnd = buffer.indexOf('\r\n');
    if (headerEnd === -1) return null;
    const count = Number(buffer.subarray(1, headerEnd).toString('ascii'));
    let offset = headerEnd + 2;
    const args: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
      if (offset >= buffer.length || buffer[offset] !== 36) return null; // '$'
      const lenEnd = buffer.indexOf('\r\n', offset);
      if (lenEnd === -1) return null;
      const length = Number(
        buffer.subarray(offset + 1, lenEnd).toString('ascii'),
      );
      const start = lenEnd + 2;
      const end = start + length;
      if (buffer.length < end + 2) return null;
      args.push(new Uint8Array(buffer.subarray(start, end)));
      offset = end + 2;
    }
    return { args, consumed: offset };
  }

  function handleCommand(socket: Bun.Socket, args: Uint8Array[]) {
    const command = decoder.decode(args[0]).toUpperCase();
    if (command === 'HELLO') {
      send(socket, encoder.encode('%1\r\n$5\r\nproto\r\n:3\r\n'));
      return;
    }
    const reply = () => {
      if (command === 'GET') {
        const key = decoder.decode(args[1]);
        const value = values.get(key);
        if (!value) send(socket, encoder.encode('_\r\n'));
        else
          send(
            socket,
            encoder.encode(`$${value.byteLength}\r\n`),
            value,
            encoder.encode('\r\n'),
          );
      } else if (command === 'SET') {
        const key = decoder.decode(args[1]);
        values.set(key, new Uint8Array(args[2]));
        send(socket, encoder.encode('+OK\r\n'));
      } else {
        send(socket, encoder.encode('+OK\r\n'));
      }
    };
    if (hold) {
      held.push(reply);
      notifyWaiters();
    } else {
      reply();
    }
  }

  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open(socket) {
        sockets.add(socket);
        incoming.set(socket, Buffer.alloc(0));
      },
      data(socket, data) {
        let buffer = Buffer.concat([
          incoming.get(socket) ?? Buffer.alloc(0),
          Buffer.from(data),
        ]);
        while (true) {
          const parsed = parseCommand(buffer);
          if (!parsed) break;
          buffer = buffer.subarray(parsed.consumed);
          handleCommand(socket, parsed.args);
        }
        incoming.set(socket, buffer);
      },
      drain(socket) {
        flushSocket(socket);
      },
      close(socket) {
        sockets.delete(socket);
        incoming.delete(socket);
        outgoing.delete(socket);
      },
    },
  });

  const api = {
    url: `redis://127.0.0.1:${server.port}`,
    values,
    setHold(next: boolean) {
      hold = next;
    },
    waitForHeld(count: number) {
      if (held.length >= count) return Promise.resolve();
      return new Promise<void>((resolve) => {
        waiters.push({ count, resolve });
      });
    },
    releaseAll() {
      for (const reply of held.splice(0)) reply();
    },
    close() {
      for (const socket of sockets) socket.terminate();
      server.stop(true);
    },
  };
  cleanups.push(() => api.close());
  return api;
}

test('3 to 8 concurrent Redis reads for distinct keys complete with zero bypasses and zero redundant DB queries', async () => {
  const { db } = database();
  importHistory(
    db,
    'concurrent-reads.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  const redis = createFakeRedisServer();
  const store = createResultStore({ url: redis.url, timeoutMs: 2000 });
  cleanups.push(() => store.close());
  const cache = service(db, { store });
  const paths = Array.from({ length: 8 }, (_, i) => `/api/history?offset=${i}`);

  for (const path of paths) {
    const cold = await get(cache, path);
    expect(cold.status).toBe(200);
    expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
  }
  expect(cache.stats.computations).toBe(8);
  expect(store.memory.size).toBe(0);

  redis.setHold(true);
  const requests = paths.map((path) => get(cache, path));
  await redis.waitForHeld(8);
  expect(store.diagnostics().pending_commands).toBe(8);
  expect(store.diagnostics().reserved_bytes).toBe(0);
  expect(store.diagnostics().bypasses).toBe(0);
  redis.releaseAll();

  const responses = await Promise.all(requests);
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Analytics-Cache')).toBe('hit');
  }
  expect(cache.stats.computations).toBe(8);
  expect(store.diagnostics().redisHits).toBe(8);
  expect(store.diagnostics().bypasses).toBe(0);
  expect(store.diagnostics().pending_commands).toBe(0);
  expect(store.diagnostics().reserved_bytes).toBe(0);
  expect(store.memory.size).toBe(0);
});

test('a 9th concurrent Redis command bypasses immediately while 8 commands are pending', async () => {
  const redis = createFakeRedisServer();
  for (let i = 0; i < 9; i++)
    redis.values.set(`key:${i}`, new Uint8Array([i + 1]));
  const store = createResultStore({ url: redis.url, timeoutMs: 2000 });
  cleanups.push(() => store.close());

  redis.setHold(true);
  const pendingReads = Array.from({ length: 8 }, (_, i) =>
    store.get(`key:${i}`),
  );
  await redis.waitForHeld(8);
  expect(store.diagnostics().pending_commands).toBe(8);
  expect(store.diagnostics().reserved_bytes).toBe(0);

  expect(await store.get('key:8')).toBeNull();
  expect(store.diagnostics().bypasses).toBe(1);
  expect(store.diagnostics().pending_commands).toBe(8);

  expect(await store.set('fallback:write', new Uint8Array([99]))).toBe(true);
  expect(store.diagnostics().bypasses).toBe(2);
  expect(store.memory.get('fallback:write')).toEqual(new Uint8Array([99]));

  redis.releaseAll();
  const results = await Promise.all(pendingReads);
  for (let i = 0; i < 8; i++)
    expect(results[i]).toEqual(new Uint8Array([i + 1]));
  expect(store.diagnostics().redisHits).toBe(8);
  expect(store.diagnostics().pending_commands).toBe(0);
  expect(store.diagnostics().reserved_bytes).toBe(0);
});

test('concurrent reads hit Redis during an active compressed write within the 32 MiB budget', async () => {
  const redis = createFakeRedisServer();
  for (let i = 0; i < 7; i++)
    redis.values.set(`read:${i}`, new Uint8Array([10 + i]));
  const store = createResultStore({ url: redis.url, timeoutMs: 2000 });
  cleanups.push(() => store.close());
  store.memory.set('write:active', new Uint8Array([0]), 1, 60_000);
  expect(store.memory.size).toBe(1);

  const compressedPayload = new Uint8Array(4 * 1024 * 1024).fill(7);
  redis.setHold(true);
  const writePromise = store.set('write:active', compressedPayload);
  const readPromises = Array.from({ length: 7 }, (_, i) =>
    store.get(`read:${i}`),
  );
  await redis.waitForHeld(8);
  expect(store.diagnostics().pending_commands).toBe(8);
  expect(store.diagnostics().reserved_bytes).toBe(compressedPayload.byteLength);
  expect(store.diagnostics().bypasses).toBe(0);

  redis.releaseAll();
  expect(await writePromise).toBe(true);
  const readResults = await Promise.all(readPromises);
  for (let i = 0; i < 7; i++)
    expect(readResults[i]).toEqual(new Uint8Array([10 + i]));
  expect(store.diagnostics().redisHits).toBe(7);
  expect(store.diagnostics().bypasses).toBe(0);
  expect(store.diagnostics().pending_commands).toBe(0);
  expect(store.diagnostics().reserved_bytes).toBe(0);
  expect(store.memory.get('write:active')).toBeUndefined();
  expect(store.memory.size).toBe(0);
});

test('writes exceeding 32 MiB reserved bytes bypass to local memory without blocking reads under the 8-command cap', async () => {
  const redis = createFakeRedisServer();
  for (let i = 0; i < 6; i++)
    redis.values.set(`read:${i}`, new Uint8Array([20 + i]));
  const store = createResultStore({ url: redis.url, timeoutMs: 5000 });
  cleanups.push(() => store.close());

  const maxWrite = new Uint8Array(MAX_RESULT_BYTES).fill(3);
  const overflowWrite = new Uint8Array(1024).fill(9);
  redis.setHold(true);
  const firstWrite = store.set('write:1', maxWrite);
  const secondWrite = store.set('write:2', maxWrite);
  await redis.waitForHeld(2);
  expect(store.diagnostics().pending_commands).toBe(2);
  expect(store.diagnostics().reserved_bytes).toBe(32 * 1024 * 1024);

  expect(await store.set('write:overflow', overflowWrite)).toBe(true);
  expect(store.diagnostics().bypasses).toBe(1);
  expect(store.memory.get('write:overflow')).toEqual(overflowWrite);

  const readPromises = Array.from({ length: 6 }, (_, i) =>
    store.get(`read:${i}`),
  );
  await redis.waitForHeld(8);
  expect(store.diagnostics().pending_commands).toBe(8);
  expect(store.diagnostics().reserved_bytes).toBe(32 * 1024 * 1024);
  expect(store.diagnostics().bypasses).toBe(1);

  redis.releaseAll();
  expect(await firstWrite).toBe(true);
  expect(await secondWrite).toBe(true);
  const readResults = await Promise.all(readPromises);
  for (let i = 0; i < 6; i++)
    expect(readResults[i]).toEqual(new Uint8Array([20 + i]));
  expect(store.diagnostics().redisHits).toBe(6);
  expect(store.diagnostics().bypasses).toBe(1);
  expect(store.diagnostics().pending_commands).toBe(0);
  expect(store.diagnostics().reserved_bytes).toBe(0);
  expect(store.memory.size).toBe(1);
});

test('fetched Redis entries larger than 16 MiB are ignored and healthy hits never populate local fallback memory', async () => {
  const redis = createFakeRedisServer();
  const valid = new Uint8Array([1, 2, 3, 4]);
  const oversized = new Uint8Array(MAX_RESULT_BYTES + 1).fill(5);
  redis.values.set('valid', valid);
  redis.values.set('oversized', oversized);
  const store = createResultStore({ url: redis.url, timeoutMs: 5000 });
  cleanups.push(() => store.close());

  expect(await store.get('valid')).toEqual(valid);
  expect(store.diagnostics().redisHits).toBe(1);
  expect(store.diagnostics().misses).toBe(0);
  expect(store.memory.size).toBe(0);

  expect(await store.get('oversized')).toBeNull();
  expect(store.diagnostics().redisHits).toBe(1);
  expect(store.diagnostics().misses).toBe(1);
  expect(store.diagnostics().bypasses).toBe(0);
  expect(store.memory.size).toBe(0);
});

function instrumentCatalogQueries(db: ReturnType<typeof openDatabase>) {
  let fullExports = 0;
  let deltaQueries = 0;
  const originalQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((sql: string) => {
    if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id')) {
      fullExports++;
    } else if (sql.includes('FROM catalog WHERE updated_rev > ?')) {
      deltaQueries++;
    }
    return originalQuery(sql);
  }) as typeof db.query;
  return {
    counts: () => ({ fullExports, deltaQueries }),
    reset: () => {
      fullExports = 0;
      deltaQueries = 0;
    },
  };
}

function seedCatalogTracks(db: ReturnType<typeof openDatabase>, count: number) {
  const insert = db.query(
    'INSERT INTO catalog (kind, id, data_json, updated_rev, has_image, has_album_id, has_release_date) VALUES (?, ?, ?, 1, 1, 1, 1)',
  );
  db.transaction(() => {
    for (let i = 0; i < count; i++) {
      const id = String(i).padStart(22, '0');
      insert.run(
        'track',
        id,
        JSON.stringify({
          kind: 'track',
          id,
          name: `Track ${i}`,
          artist: `Artist ${i % 3}`,
          album: 'Album',
          album_id: String(i % 5).padStart(22, '0'),
          image: `https://i.scdn.co/image/initial${i}`,
          release_date: '2024-01-15',
          duration_ms: 180000,
          source: 'spotify-api',
          recovered_at: '2026-01-01T00:00:00.000Z',
        }),
      );
    }
    db.run("UPDATE state SET value = '1' WHERE key = 'catalog_revision'");
  })();
}

test('createCalculator preserves warm catalog across revision bumps and 5-track incremental deltas', async () => {
  const { db } = database();
  importHistory(
    db,
    'warm-catalog.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  seedCatalogTracks(db, 50);

  const spy = instrumentCatalogQueries(db);
  const calculate = createCalculator(db);
  const request = calculationFor(new URL('/api/report', base))!;
  const now = Date.UTC(2026, 2, 1, 12, 0, 0);

  const first = await calculate(request, now);
  expect(spy.counts().fullExports).toBe(1);
  expect(spy.counts().deltaQueries).toBe(0);
  const firstPayload = JSON.parse(new TextDecoder().decode(first.bytes));
  expect(
    firstPayload.tracks.find(
      (t: { uri?: string }) => t.uri === 'spotify:track:0000000000000000000000',
    ).catalog.image,
  ).toBe('https://i.scdn.co/image/initial0');

  // Archive-only revision bump should not reload the catalog.
  spy.reset();
  bumpRevision(db);
  const afterBump = await calculate(request, now);
  expect(spy.counts().fullExports).toBe(0);
  expect(spy.counts().deltaQueries).toBe(0);
  expect(afterBump.stamp.revision).toBe(first.stamp.revision + 1);
  const afterBumpPayload = JSON.parse(
    new TextDecoder().decode(afterBump.bytes),
  );
  expect(afterBumpPayload.coverage.revision).toBe(first.stamp.revision + 1);
  expect(afterBumpPayload.tracks).toEqual(firstPayload.tracks);

  // 5-track catalog delta plus revision bump should use incremental reload, not full export.
  spy.reset();
  for (let i = 0; i < 5; i++) {
    mergeCatalog(
      db,
      'track',
      String(i).padStart(22, '0'),
      {
        name: `Track ${i}`,
        artist: `Artist ${i % 3}`,
        image: `https://i.scdn.co/image/delta${i}`,
      },
      'spotify-api',
    );
  }
  bumpRevision(db);
  const afterDelta = await calculate(request, now);
  expect(spy.counts().fullExports).toBe(0);
  expect(spy.counts().deltaQueries).toBeGreaterThan(0);
  const deltaPayload = JSON.parse(new TextDecoder().decode(afterDelta.bytes));
  expect(
    deltaPayload.tracks.find(
      (t: { uri?: string }) => t.uri === 'spotify:track:0000000000000000000000',
    ).catalog.image,
  ).toBe('https://i.scdn.co/image/delta0');
});

test('createCalculator forces a full catalog reload when catalog_lineage rotates at the same catalog_revision', async () => {
  const { db } = database();
  importHistory(
    db,
    'lineage-reset.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  seedCatalogTracks(db, 20);

  const spy = instrumentCatalogQueries(db);
  const calculate = createCalculator(db);
  const request = calculationFor(new URL('/api/report', base))!;
  const now = Date.UTC(2026, 2, 1, 12, 0, 0);

  await calculate(request, now);
  expect(spy.counts().fullExports).toBe(1);

  // Simulate a restored archive whose catalog_revision matches but catalog_lineage differs.
  spy.reset();
  const trackId = '0'.repeat(22);
  db.query('UPDATE catalog SET data_json = ? WHERE kind = ? AND id = ?').run(
    JSON.stringify({
      kind: 'track',
      id: trackId,
      name: 'Track 0',
      artist: 'Artist 0',
      album: 'Album',
      album_id: '0'.repeat(22),
      image: 'https://i.scdn.co/image/restoredbackup0',
      release_date: '2024-01-15',
      duration_ms: 180000,
      source: 'spotify-api',
      recovered_at: '2026-01-01T00:00:00.000Z',
    }),
    'track',
    trackId,
  );
  writeState(db, 'catalog_lineage', 'restored-catalog-lineage-token');

  const afterRestore = await calculate(request, now);
  expect(spy.counts().fullExports).toBe(1);
  const payload = JSON.parse(new TextDecoder().decode(afterRestore.bytes));
  expect(
    payload.tracks.find(
      (t: { uri?: string }) => t.uri === 'spotify:track:0000000000000000000000',
    ).catalog.image,
  ).toBe('https://i.scdn.co/image/restoredbackup0');
});

test('createCalculator resets catalog and services cleanly after a failed transaction', async () => {
  const { db } = database();
  importHistory(
    db,
    'failed-tx.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  seedCatalogTracks(db, 20);

  const spy = instrumentCatalogQueries(db);
  const calculate = createCalculator(db);
  const reportRequest = calculationFor(new URL('/api/report', base))!;
  const now = Date.UTC(2026, 2, 1, 12, 0, 0);

  await calculate(reportRequest, now);
  expect(spy.counts().fullExports).toBe(1);

  // Trigger a failure inside the calculation transaction.
  spy.reset();
  await expect(
    calculate(
      {
        kind: '/api/unknown' as never,
        query: '',
        timezone: 'UTC',
        catalog: false,
        clock: false,
      },
      now,
    ),
  ).rejects.toThrow('Unknown analytical calculation.');

  // Update a row in place without changing catalog_revision to prove catalog was recreated.
  const trackId = '0'.repeat(22);
  db.query('UPDATE catalog SET data_json = ? WHERE kind = ? AND id = ?').run(
    JSON.stringify({
      kind: 'track',
      id: trackId,
      name: 'Track 0',
      artist: 'Artist 0',
      album: 'Album',
      album_id: '0'.repeat(22),
      image: 'https://i.scdn.co/image/aftertxreset0',
      release_date: '2024-01-15',
      duration_ms: 180000,
      source: 'spotify-api',
      recovered_at: '2026-01-01T00:00:00.000Z',
    }),
    'track',
    trackId,
  );

  const recovered = await calculate(reportRequest, now);
  expect(spy.counts().fullExports).toBe(1);
  const payload = JSON.parse(new TextDecoder().decode(recovered.bytes));
  expect(
    payload.tracks.find(
      (t: { uri?: string }) => t.uri === 'spotify:track:0000000000000000000000',
    ).catalog.image,
  ).toBe('https://i.scdn.co/image/aftertxreset0');
});

test('GET /api/archive offloads coverage to the analytics worker, caches hits, and invalidates on revision bumps', async () => {
  const { db, path } = database(true);
  importHistory(
    db,
    'initial.json',
    Array.from({ length: 10 }, (_, i) => row(i)),
  );
  const store = sharedStore();
  const cache = service(db, { databasePath: path, store });
  const app = createApp(db, { publicUrl: base, analyticsService: cache });

  const first = await app.handle(new Request(base + '/api/archive'));
  expect(first.status).toBe(200);
  // /api/archive remains non-analytical at the HTTP header level because
  // spotify_attempts, spotify, and catalog are live main-thread reads.
  expect(first.headers.get('X-Analytics-Cache')).toBeNull();
  expect(first.headers.get('X-Analytics-Revision')).toBeNull();
  const firstBody = (await first.json()) as {
    coverage: { observations: number; effective: number; revision: number };
    spotify_attempts: unknown[];
    spotify: { connected: boolean };
    catalog: { entities: unknown[] };
  };
  expect(firstBody.coverage.observations).toBe(10);
  expect(firstBody.coverage.effective).toBe(10);
  expect(firstBody.spotify_attempts).toEqual([]);
  expect(firstBody.spotify.connected).toBe(false);
  expect(
    cache.diagnostics().calculations['/api/archive/coverage'].computations,
  ).toBe(1);
  expect(cache.diagnostics().calculations['/api/archive/coverage'].hits).toBe(
    0,
  );

  // Subsequent GET /api/archive on the same revision hits ResultStore without dispatching to the worker.
  const second = await app.handle(new Request(base + '/api/archive'));
  expect(second.status).toBe(200);
  expect(await second.json()).toEqual(firstBody);
  expect(
    cache.diagnostics().calculations['/api/archive/coverage'].computations,
  ).toBe(1);
  expect(cache.diagnostics().calculations['/api/archive/coverage'].hits).toBe(
    1,
  );

  // Cached gzipped entries survive a service restart until the revision changes.
  cache.close();
  const restarted = service(db, { databasePath: path, store });
  const restartedApp = createApp(db, {
    publicUrl: base,
    analyticsService: restarted,
  });
  const afterRestart = await restartedApp.handle(
    new Request(base + '/api/archive'),
  );
  expect(afterRestart.status).toBe(200);
  expect(await afterRestart.json()).toEqual(firstBody);
  expect(
    restarted.diagnostics().calculations['/api/archive/coverage'].computations,
  ).toBe(0);
  expect(
    restarted.diagnostics().calculations['/api/archive/coverage'].hits,
  ).toBe(1);

  // Revision bump invalidates the cached coverage and recomputes on the worker.
  const writer = openDatabase(path);
  cleanups.push(() => writer.close());
  importHistory(writer, 'more.json', [row(10), row(11)]);
  const updated = await restartedApp.handle(new Request(base + '/api/archive'));
  expect(updated.status).toBe(200);
  const updatedBody = (await updated.json()) as {
    coverage: { observations: number; effective: number; revision: number };
  };
  expect(updatedBody.coverage.observations).toBe(12);
  expect(updatedBody.coverage.effective).toBe(12);
  expect(updatedBody.coverage.revision).toBeGreaterThan(
    firstBody.coverage.revision,
  );
  expect(
    restarted.diagnostics().calculations['/api/archive/coverage'].computations,
  ).toBe(1);
});

test('concurrent cold GET /api/archive requests coalesce into one single-flight worker execution', async () => {
  const { db } = database();
  importHistory(
    db,
    'coalesce.json',
    Array.from({ length: 6 }, (_, i) => row(i)),
  );
  const calculate = createCalculator(db);
  const gate = deferred<void>();
  let executions = 0;
  const cache = service(db, {
    async execute(request, now) {
      executions++;
      await gate.promise;
      return calculate(request, now);
    },
  });
  const app = createApp(db, { publicUrl: base, analyticsService: cache });

  const req1 = app.handle(new Request(base + '/api/archive'));
  const req2 = app.handle(new Request(base + '/api/archive'));
  const req3 = app.handle(new Request(base + '/api/archive'));

  // Let all three requests enter single-flight join before releasing the executor.
  await Bun.sleep(10);
  expect(executions).toBe(1);
  gate.resolve();

  const [res1, res2, res3] = await Promise.all([req1, req2, req3]);
  expect(res1.status).toBe(200);
  expect(res2.status).toBe(200);
  expect(res3.status).toBe(200);
  const [body1, body2, body3] = await Promise.all([
    res1.json(),
    res2.json(),
    res3.json(),
  ]);
  expect(body1).toEqual(body2);
  expect(body2).toEqual(body3);
  expect(executions).toBe(1);
  expect(cache.stats.computations).toBe(1);
  expect(cache.stats.joined).toBe(2);
});

test('calculator /api/archive/coverage avoids loading full observations when cold and reuses warm snapshot archiveCoverage', async () => {
  const { db } = database();
  importHistory(
    db,
    'snapshot-reuse.json',
    Array.from({ length: 8 }, (_, i) => row(i)),
  );
  let effectiveEventsFullReads = 0;
  let coverageGroupByScans = 0;
  const originalQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((sql: string) => {
    if (
      sql.includes('FROM effective_events') &&
      sql.includes('GROUP BY source')
    )
      coverageGroupByScans++;
    else if (
      sql.includes('FROM effective_events') ||
      (sql.includes('FROM observations') && sql.includes('ORDER BY'))
    )
      effectiveEventsFullReads++;
    return originalQuery(sql);
  }) as typeof db.query;

  try {
    const calculate = createCalculator(db);
    const coverageReq = calculationFor(new URL('/api/archive/coverage', base))!;
    const reportReq = calculationFor(new URL('/api/report', base))!;
    const now = Date.UTC(2026, 2, 1, 12, 0, 0);

    // Cold calculator: computes coverage via SQLite GROUP BY without loading all Observation rows.
    const coldCoverage = await calculate(coverageReq, now);
    expect(coldCoverage.status).toBe(200);
    expect(effectiveEventsFullReads).toBe(0);
    expect(coverageGroupByScans).toBe(1);
    const coldPayload = JSON.parse(
      new TextDecoder().decode(coldCoverage.bytes),
    );
    expect(coldPayload.effective).toBe(8);

    // Bump revision and warm the analytics snapshot via /api/report.
    bumpRevision(db);
    effectiveEventsFullReads = 0;
    coverageGroupByScans = 0;
    await calculate(reportReq, now);
    expect(effectiveEventsFullReads).toBeGreaterThan(0);
    expect(coverageGroupByScans).toBe(0);

    // Warm calculator: /api/archive/coverage reuses precomputed archiveCoverage without re-scanning SQLite.
    effectiveEventsFullReads = 0;
    coverageGroupByScans = 0;
    const warmCoverage = await calculate(coverageReq, now);
    expect(warmCoverage.status).toBe(200);
    expect(effectiveEventsFullReads).toBe(0);
    expect(coverageGroupByScans).toBe(0);
    const warmPayload = JSON.parse(
      new TextDecoder().decode(warmCoverage.bytes),
    );
    expect(warmPayload.effective).toBe(8);
    expect(warmPayload.revision).toBe(coldPayload.revision + 1);
  } finally {
    (db as unknown as { query: typeof db.query }).query = originalQuery;
  }
});

test('GET /api/archive propagates aborted requests and falls back to local getCoverage when the worker fails or is busy', async () => {
  const { db } = database();
  importHistory(
    db,
    'fallback.json',
    Array.from({ length: 5 }, (_, i) => row(i)),
  );

  // Non-abort worker failure (e.g. busy worker pool) falls back to local getCoverage(db).
  const busyService = service(db, {
    execute: () =>
      Promise.reject(new AnalyticsError('Analytics is busy. Retry shortly.')),
  });
  const busyApp = createApp(db, {
    publicUrl: base,
    analyticsService: busyService,
  });
  const fallbackRes = await busyApp.handle(new Request(base + '/api/archive'));
  expect(fallbackRes.status).toBe(200);
  const fallbackBody = (await fallbackRes.json()) as {
    coverage: { observations: number; effective: number };
  };
  expect(fallbackBody.coverage.observations).toBe(5);
  expect(fallbackBody.coverage.effective).toBe(5);

  // Client abort does not fall back to a synchronous main-thread scan.
  const controller = new AbortController();
  controller.abort();
  const abortedRes = await busyApp.handle(
    new Request(base + '/api/archive', { signal: controller.signal }),
  );
  expect(abortedRes.status).toBe(503);
  expect((await abortedRes.json()) as { error: string }).toEqual({
    error: 'Analytics request cancelled.',
  });
});

test('/api/listening-stories/genre-artists separates cache entries by metric and canonicalizes default share', async () => {
  const { db } = database();
  importHistory(db, 'genre-cache.json', [
    {
      ts: '2026-01-01T10:00:00Z',
      ms_played: 60_000,
      master_metadata_track_name: 'Fast 1',
      master_metadata_album_artist_name: 'Fast Band',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: 'spotify:track:1000000000000000000001',
    },
    {
      ts: '2026-01-01T10:05:00Z',
      ms_played: 60_000,
      master_metadata_track_name: 'Fast 2',
      master_metadata_album_artist_name: 'Fast Band',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: 'spotify:track:1000000000000000000002',
    },
    {
      ts: '2026-01-02T10:00:00Z',
      ms_played: 3_600_000,
      master_metadata_track_name: 'Long 1',
      master_metadata_album_artist_name: 'Long Band',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: 'spotify:track:1000000000000000000003',
    },
  ]);

  const defaultCalc = calculationFor(
    new URL('/api/listening-stories/genre-artists?genre=unknown', base),
  )!;
  const shareCalc = calculationFor(
    new URL(
      '/api/listening-stories/genre-artists?genre=unknown&metric=share',
      base,
    ),
  )!;
  const eventsCalc = calculationFor(
    new URL(
      '/api/listening-stories/genre-artists?genre=unknown&metric=events',
      base,
    ),
  )!;
  const hoursCalc = calculationFor(
    new URL(
      '/api/listening-stories/genre-artists?genre=unknown&metric=hours',
      base,
    ),
  )!;

  expect(defaultCalc.query).toBe(shareCalc.query);
  expect(hoursCalc.query).not.toBe(shareCalc.query);
  expect(eventsCalc.query).not.toBe(shareCalc.query);
  expect(hoursCalc.query).not.toBe(eventsCalc.query);

  const cache = service(db, { useWorker: false });
  const app = createApp(db, { publicUrl: base, analyticsService: cache });

  const defaultRes = await app.handle(
    new Request(base + '/api/listening-stories/genre-artists?genre=unknown'),
  );
  expect(defaultRes.headers.get('X-Analytics-Cache')).toBe('miss');
  const defaultBody = await defaultRes.json();
  expect(
    defaultBody.months['2026-01'].map((a: { name: string }) => a.name),
  ).toEqual(['Fast Band', 'Long Band']);

  const explicitShareRes = await app.handle(
    new Request(
      base + '/api/listening-stories/genre-artists?genre=unknown&metric=share',
    ),
  );
  expect(explicitShareRes.headers.get('X-Analytics-Cache')).toBe('hit');

  const hoursRes = await app.handle(
    new Request(
      base + '/api/listening-stories/genre-artists?genre=unknown&metric=hours',
    ),
  );
  expect(hoursRes.headers.get('X-Analytics-Cache')).toBe('miss');
  const hoursBody = await hoursRes.json();
  expect(
    hoursBody.months['2026-01'].map((a: { name: string }) => a.name),
  ).toEqual(['Long Band', 'Fast Band']);

  const hoursHit = await app.handle(
    new Request(
      base + '/api/listening-stories/genre-artists?genre=unknown&metric=hours',
    ),
  );
  expect(hoursHit.headers.get('X-Analytics-Cache')).toBe('hit');
});

test('era name and artist origin mutations bump only stories_revision, keep unaffected endpoints/worker/metadata warm, and update stories endpoints and backup marker', async () => {
  const { db } = database();
  importHistory(
    db,
    'stories-isolation.json',
    Array.from({ length: 12 }, (_, i) => row(i)),
  );
  const cache = service(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  const metadata = createMetadata(db, createSpotify(db, {}));

  const unaffected = [
    '/api/home-timeline',
    '/api/report',
    '/api/explore/habits',
    '/api/rankings?kind=genres',
    '/api/listening-stories/genre-artists?genre=unknown',
    '/api/listening-stories/favorites?kind=track&metric=hours',
  ];
  const affected = [
    '/api/listening-stories',
    '/api/listening-stories/eras',
    '/api/listening-stories/origins',
    '/api/artist-origins/artists?q=Artist&limit=5',
  ];

  // Warm all endpoints, metadata.status(), and getCoverage().
  for (const path of [...unaffected, ...affected]) {
    const res = await app.handle(new Request(base + path));
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Analytics-Cache')).toBe('miss');
    if (affected.includes(path)) {
      expect(res.headers.get('X-Analytics-Stories-Revision')).toBe('0');
    } else {
      expect(res.headers.get('X-Analytics-Stories-Revision')).toBeNull();
    }
  }
  metadata.status();
  getCoverage(db);

  // Instrument db.query to count full effective_events scans (worker reloads or metadata/coverage rescans).
  let effectiveEventScans = 0;
  const originalQuery = db.query.bind(db);
  db.query = ((sql: string, ...rest: unknown[]) => {
    if (sql.includes('effective_events') && !sql.includes('LIMIT 1'))
      effectiveEventScans++;
    return (originalQuery as (...args: unknown[]) => unknown)(sql, ...rest);
  }) as typeof db.query;

  const revBefore = readState(db, 'revision');
  const storiesRev0 = readState(db, 'stories_revision');
  const storiesLineage0 = readState(db, 'stories_lineage');
  const marker0 = readBackupMarker(db).marker;

  // 1. Save era name: must NOT bump global revision, MUST bump stories_revision & rotate stories_lineage.
  saveEraName(db, { month: '2026-01', name: 'Winter synth' });
  expect(readState(db, 'revision')).toBe(revBefore);
  expect(Number(readState(db, 'stories_revision'))).toBe(
    Number(storiesRev0) + 1,
  );
  expect(readState(db, 'stories_lineage')).not.toBe(storiesLineage0);
  expect(readBackupMarker(db).marker).not.toBe(marker0);
  expect(cache.revision('UTC')).toMatchObject({
    revision: Number(revBefore),
    stories_revision: Number(storiesRev0) + 1,
  });

  // Unaffected endpoints stay cache hits; metadata.status() & getCoverage() do zero effective_events scans.
  for (const path of unaffected) {
    const res = await app.handle(new Request(base + path));
    expect(res.headers.get('X-Analytics-Cache'), path).toBe('hit');
  }
  metadata.status();
  getCoverage(db);
  expect(effectiveEventScans).toBe(0);

  // Affected endpoints miss and return updated era name without reloading observations in calculator.
  const storiesAfterEra = await app.handle(
    new Request(base + '/api/listening-stories'),
  );
  expect(storiesAfterEra.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(storiesAfterEra.headers.get('X-Analytics-Stories-Revision')).toBe('1');
  expect((await storiesAfterEra.json()).era_names).toMatchObject([
    { month: '2026-01', name: 'Winter synth' },
  ]);

  const erasAfterEra = await app.handle(
    new Request(base + '/api/listening-stories/eras'),
  );
  expect(erasAfterEra.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await erasAfterEra.json()).era_names).toMatchObject([
    { month: '2026-01', name: 'Winter synth' },
  ]);
  expect(effectiveEventScans).toBe(0);

  // 2. Save artist origin: still zero global revision bumps and zero effective_events scans.
  const marker1 = readBackupMarker(db).marker;
  saveArtistOrigin(db, {
    artist_key: 'artist 0',
    countries: ['AR'],
    meaning: 'origin',
    source_url: 'https://example.org/artist-0',
    note: '',
  });
  expect(readState(db, 'revision')).toBe(revBefore);
  expect(readState(db, 'stories_revision')).toBe('2');
  expect(readBackupMarker(db).marker).not.toBe(marker1);

  for (const path of unaffected) {
    const res = await app.handle(new Request(base + path));
    expect(res.headers.get('X-Analytics-Cache'), path).toBe('hit');
  }
  const originsAfterSave = await app.handle(
    new Request(base + '/api/listening-stories/origins'),
  );
  expect(originsAfterSave.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(originsAfterSave.headers.get('X-Analytics-Stories-Revision')).toBe(
    '2',
  );
  expect((await originsAfterSave.json()).origins.entries).toMatchObject([
    { artist_key: 'artist 0', countries: ['AR'] },
  ]);

  const searchAfterSave = await app.handle(
    new Request(base + '/api/artist-origins/artists?q=Artist&limit=5'),
  );
  expect(searchAfterSave.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(
    (await searchAfterSave.json()).artists.find(
      (a: { key: string }) => a.key === 'artist 0',
    )?.origin,
  ).toMatchObject({ artist_key: 'artist 0', countries: ['AR'] });
  metadata.status();
  getCoverage(db);
  expect(effectiveEventScans).toBe(0);

  // 3. Delete era name and artist origin: bump stories_revision, keep revision unchanged, update backup marker.
  const marker2 = readBackupMarker(db).marker;
  expect(deleteEraName(db, '2026-01')).toBe(true);
  expect(readState(db, 'revision')).toBe(revBefore);
  expect(readState(db, 'stories_revision')).toBe('3');
  expect(readBackupMarker(db).marker).not.toBe(marker2);

  const marker3 = readBackupMarker(db).marker;
  expect(deleteArtistOrigin(db, 'artist 0')).toBe(true);
  expect(readState(db, 'revision')).toBe(revBefore);
  expect(readState(db, 'stories_revision')).toBe('4');
  expect(readBackupMarker(db).marker).not.toBe(marker3);
});

test('existing v2 trigger upgrades on open, stories_lineage isolates restored archives, and restoreBackup bumps stories_revision', async () => {
  const { db, path } = database(true);
  importHistory(db, 'one.json', [row(1)]);

  // Simulate a pre-upgrade v2 database without stories_revision, stories_lineage, or rotate_stories_lineage.
  db.run(`
    DELETE FROM state WHERE key IN ('stories_revision', 'stories_lineage');
    DROP TRIGGER IF EXISTS rotate_stories_lineage;
    DROP TRIGGER IF EXISTS rotate_revision_lineage;
    CREATE TRIGGER rotate_revision_lineage AFTER UPDATE OF value ON state
      WHEN NEW.key IN ('revision','catalog_revision') AND NEW.value IS NOT OLD.value
      BEGIN
        UPDATE state SET value=lower(hex(randomblob(16)))
          WHERE key=CASE NEW.key WHEN 'revision' THEN 'revision_lineage' ELSE 'catalog_lineage' END;
      END;
  `);
  db.close();

  const upgraded = openDatabase(path);
  cleanups.push(() => upgraded.close());
  expect(readState(upgraded, 'stories_revision')).toBe('0');
  const initialLineage = readState(upgraded, 'stories_lineage');
  expect(initialLineage).toMatch(/^[0-9a-f]{32}$/);

  const backupPath = path + '.stories-restore';
  upgraded.run(
    'VACUUM INTO ' + JSON.stringify(backupPath).replaceAll('"', "'"),
  );

  const store = sharedStore();
  saveEraName(upgraded, { month: '2026-01', name: 'Original Era' });
  expect(readState(upgraded, 'stories_lineage')).not.toBe(initialLineage);
  const originalService = service(upgraded, { store });
  const originalStories = await get(originalService, '/api/listening-stories');
  expect((await originalStories.json()).era_names).toMatchObject([
    { month: '2026-01', name: 'Original Era' },
  ]);

  // Restored archive advances stories_revision to the same number ('1') with a different stories_lineage.
  const restored = openDatabase(backupPath);
  cleanups.push(() => restored.close());
  saveEraName(restored, { month: '2026-01', name: 'Restored Era' });
  expect(readState(restored, 'stories_revision')).toBe(
    readState(upgraded, 'stories_revision'),
  );
  expect(readState(restored, 'stories_lineage')).not.toBe(
    readState(upgraded, 'stories_lineage'),
  );
  const restoredStories = await get(
    service(restored, { store }),
    '/api/listening-stories',
  );
  expect(restoredStories.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await restoredStories.json()).era_names).toMatchObject([
    { month: '2026-01', name: 'Restored Era' },
  ]);

  // restoreBackup inserting only era_names / artist_origins bumps stories_revision and backup marker.
  const backup = exportBackup(upgraded);
  deleteEraName(upgraded, '2026-01');
  const storiesRevBeforeRestore = Number(
    readState(upgraded, 'stories_revision'),
  );
  const markerBeforeRestore = readBackupMarker(upgraded).marker;
  restoreBackup(upgraded, 'restore-eras.json', backup);
  expect(Number(readState(upgraded, 'stories_revision'))).toBe(
    storiesRevBeforeRestore + 1,
  );
  expect(readBackupMarker(upgraded).marker).not.toBe(markerBeforeRestore);
  // bumpStoriesRevision rolls back cleanly on aborted transactions.
  const lineageBeforeRollback = readState(upgraded, 'stories_lineage');
  expect(() =>
    upgraded.transaction(() => {
      bumpStoriesRevision(upgraded);
      throw new Error('rollback');
    })(),
  ).toThrow();
  expect(readState(upgraded, 'stories_lineage')).toBe(lineageBeforeRollback);
});

test('/api/home-timeline separates cache entries by view and month, canonicalizes default full, and rejects invalid params', async () => {
  const { db } = database();
  importHistory(db, 'home-views.json', [row(1), row(2)]);
  const cache = service(db);

  // Default omitted view and explicit view=full share one cache entry.
  const fullDefault = await get(cache, '/api/home-timeline?timezone=UTC');
  expect(fullDefault.status).toBe(200);
  expect(fullDefault.headers.get('X-Analytics-Cache')).toBe('miss');
  const fullExplicit = await get(
    cache,
    '/api/home-timeline?timezone=UTC&view=full',
  );
  expect(fullExplicit.status).toBe(200);
  expect(fullExplicit.headers.get('X-Analytics-Cache')).toBe('hit');
  const fullBody = await fullDefault.json();
  expect(fullBody.view).toBeUndefined();

  // overview, overview+month, wall, and month each have separate cache entries.
  const overview = await get(
    cache,
    '/api/home-timeline?timezone=UTC&view=overview',
  );
  expect(overview.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await overview.json()).view).toBe('overview');

  // Invalid month on overview canonicalizes to plain overview and hits.
  const overviewBadMonth = await get(
    cache,
    '/api/home-timeline?timezone=UTC&view=overview&month=not-a-month',
  );
  expect(overviewBadMonth.headers.get('X-Analytics-Cache')).toBe('hit');

  const overviewMonth = await get(
    cache,
    '/api/home-timeline?timezone=UTC&view=overview&month=2025-01',
  );
  expect(overviewMonth.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await overviewMonth.json()).detail_month).toBe('2025-01');

  const wall = await get(cache, '/api/home-timeline?timezone=UTC&view=wall');
  expect(wall.headers.get('X-Analytics-Cache')).toBe('miss');
  const wallBody = await wall.json();
  expect(wallBody.view).toBe('wall');
  expect(wallBody.summary).toBeUndefined();

  const month = await get(
    cache,
    '/api/home-timeline?timezone=UTC&view=month&month=2025-01',
  );
  expect(month.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await month.json()).view).toBe('month');

  // Invalid view or missing/invalid month on view=month rejects before cache lookup.
  const beforeInvalid = cache.stats.computations;
  await expect(
    get(cache, '/api/home-timeline?timezone=UTC&view=bogus'),
  ).rejects.toThrow('Invalid home timeline view.');
  await expect(
    get(cache, '/api/home-timeline?timezone=UTC&view=month'),
  ).rejects.toThrow('Choose a valid month.');
  await expect(
    get(cache, '/api/home-timeline?timezone=UTC&view=month&month=2025-1'),
  ).rejects.toThrow('Choose a valid month.');
  expect(cache.stats.computations).toBe(beforeInvalid);
});
