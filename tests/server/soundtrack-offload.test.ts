import { afterEach, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { mergeCatalog } from '../../src/server/catalog';
import { addExclusion } from '../../src/server/exclusions';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import {
  buildSoundtrackPreviewSnapshot,
  soundtrackBounds,
  soundtrackChoices,
} from '../../src/server/soundtrack';
import { createVideos, VideoError } from '../../src/server/videos';
import type { SoundtrackOptions } from '../../src/shared/soundtrack';
import { soundtrackEvent as makeEvent } from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

const base = 'http://127.0.0.1:3005';
const cleanups: (() => void | Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
afterEach(removeTempDirs);

const baseOptions: SoundtrackOptions = {
  period: 'full',
  from: '',
  to: '',
  timezone: 'UTC',
  mode: 'cumulative',
  metric: 'events',
  top: 5,
  seconds: 15,
  theme: 'mixtape',
  title: 'My soundtrack',
  language: 'en',
  exclude_genres: [],
  exclude_artists: [],
};

function createFixture(file = false) {
  const dir = file ? createTempDir('soundtrack-offload-') : null;
  const path = dir ? join(dir, 'archive.db') : ':memory:';
  const db = openDatabase(path);
  cleanups.push(() => {
    db.close();
  });
  importHistory(db, 'seed.json', [
    makeEvent('2023-01-01', 'Alpha', 3600000),
    makeEvent('2023-06-12', 'Beta', 1800000),
    makeEvent('2024-03-15', 'Beta', 3600000),
    makeEvent('2024-03-16T01:00:00Z', 'Gamma', 2400000),
  ]);
  mergeCatalog(
    db,
    'artist',
    'b'.repeat(22),
    { name: 'Beta', genres: ['Rock', 'Indie'] },
    'spotify-api',
  );
  return { db, path, dir };
}

test('GET /api/soundtrack returns bounds-only JSON independent of catalog changes, while GET /api/soundtrack/choices caches timezone-independently and invalidates on catalog changes', async () => {
  const { db, path } = createFixture(true);
  const analyticsService = createAnalyticsService(db, { databasePath: path });
  cleanups.push(() => analyticsService.close());
  const app = createApp(db, { publicUrl: base, analyticsService });

  for (const tz of ['UTC', 'America/Argentina/Buenos_Aires']) {
    const expected = JSON.stringify(soundtrackBounds(db, tz));
    const cold = await app.handle(
      new Request(`${base}/api/soundtrack?timezone=${encodeURIComponent(tz)}`),
    );
    expect(cold.status).toBe(200);
    expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
    expect(cold.headers.get('X-Analytics-Catalog-Revision')).toBeNull();
    expect(await cold.text()).toBe(expected);

    // Warm poll with extra ignored dashboard query params hits the same cache entry.
    const warm = await app.handle(
      new Request(
        `${base}/api/soundtrack?timezone=${encodeURIComponent(tz)}&from=2024-01-01&range=custom`,
      ),
    );
    expect(warm.status).toBe(200);
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(await warm.text()).toBe(expected);
  }

  // /api/soundtrack/choices returns genres and artists and shares one cache entry across timezones.
  const expectedChoices = JSON.stringify(soundtrackChoices(db));
  const coldChoices = await app.handle(
    new Request(`${base}/api/soundtrack/choices`),
  );
  expect(coldChoices.status).toBe(200);
  expect(coldChoices.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(coldChoices.headers.get('X-Analytics-Catalog-Revision')).toBeTruthy();
  expect(await coldChoices.text()).toBe(expectedChoices);

  const warmChoices = await app.handle(
    new Request(
      `${base}/api/soundtrack/choices?timezone=America%2FArgentina%2FBuenos_Aires`,
    ),
  );
  expect(warmChoices.status).toBe(200);
  expect(warmChoices.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(await warmChoices.text()).toBe(expectedChoices);

  // Catalog change does NOT invalidate cached /api/soundtrack bounds, but DOES invalidate /api/soundtrack/choices.
  mergeCatalog(
    db,
    'artist',
    'g'.repeat(22),
    { name: 'Gamma', genres: ['Jazz'] },
    'spotify-api',
  );
  const stillCachedBounds = await app.handle(
    new Request(`${base}/api/soundtrack?timezone=UTC`),
  );
  expect(stillCachedBounds.status).toBe(200);
  expect(stillCachedBounds.headers.get('X-Analytics-Cache')).toBe('hit');

  const refreshedChoices = await app.handle(
    new Request(`${base}/api/soundtrack/choices`),
  );
  expect(refreshedChoices.status).toBe(200);
  expect(refreshedChoices.headers.get('X-Analytics-Cache')).toBe('miss');
  expect((await refreshedChoices.json()).genres).toEqual([
    'indie',
    'jazz',
    'rock',
  ]);

  // Invalid timezone returns HTTP 400 with the exact error message before cache lookup.
  const invalid = await app.handle(
    new Request(`${base}/api/soundtrack?timezone=Not/AZone`),
  );
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: 'Choose a valid timezone.' });
});

test('soundtrackBounds, soundtrackChoices, and buildSoundtrackPreviewSnapshot each scan events only once per cold computation', () => {
  const { db } = createFixture(false);
  const queries = instrumentQueries(db, {
    predicates: {
      eventScans: (sql) =>
        sql.includes('FROM effective_events') ||
        sql.includes('FROM observations'),
      effectiveScans: (sql) => sql.includes('FROM effective_events'),
    },
  });

  try {
    queries.reset();
    const bounds = soundtrackBounds(db, 'UTC');
    expect(bounds.from).toBe('2023-01-01');
    expect(queries.counts.eventScans).toBe(1);
    expect(queries.counts.effectiveScans).toBe(0);

    queries.reset();
    const choices = soundtrackChoices(db);
    expect(choices.genres).toEqual(['indie', 'rock']);
    expect(queries.counts.eventScans).toBe(1);
    expect(queries.counts.effectiveScans).toBe(0);

    queries.reset();
    const { data } = buildSoundtrackPreviewSnapshot(db, baseOptions);
    expect(data.events).toBe(4);
    expect(queries.counts.eventScans).toBe(1);
    expect(queries.counts.effectiveScans).toBe(0);
  } finally {
    queries.restore();
  }
});

test('POST /api/soundtrack/previews matches buildSoundtrackPreviewSnapshot across modes, metrics, exclusions, and timezones', async () => {
  const { db, path } = createFixture(true);
  const videos = await createVideos(db, path);
  cleanups.push(() => videos.close());

  const cases: Partial<SoundtrackOptions>[] = [
    { mode: 'cumulative', metric: 'events', timezone: 'UTC' },
    { mode: 'year', metric: 'hours', timezone: 'UTC' },
    {
      mode: 'rolling',
      metric: 'hours',
      timezone: 'America/Argentina/Buenos_Aires',
    },
    { exclude_genres: ['rock'], metric: 'events' },
    { exclude_artists: ['alpha'], metric: 'hours' },
  ];

  for (const patch of cases) {
    const input = { ...baseOptions, ...patch };
    const expected = buildSoundtrackPreviewSnapshot(db, input).data;
    const preview = await videos.preview(input);
    expect(preview.data).toEqual(expected);
  }

  // Stale exclusion check in start() still rejects previews created before an exclusion change.
  const before = await videos.preview(baseOptions);
  addExclusion(db, { kind: 'artist', key: 'alpha' });
  await expect(videos.start(before.id)).rejects.toThrow('Exclusions changed');
});

test('preview worker classifies validation errors as HTTP 400 and crashes/timeouts as HTTP 503 with clean recovery', async () => {
  const { db, path, dir } = createFixture(true);
  const stuckPath = join(dir!, 'stuck-preview-worker.ts');
  writeFileSync(stuckPath, 'self.onmessage = () => { while (true) {} };');

  let spawns = 0;
  const videos = await createVideos(db, path, {
    previewTimeout: 500,
    makePreviewWorker: () => {
      spawns++;
      return new Worker(
        spawns === 1
          ? new URL('file://' + stuckPath).href
          : new URL(
              '../../src/server/soundtrack-preview-worker.ts',
              import.meta.url,
            ).href,
      );
    },
  });
  cleanups.push(() => videos.close());
  const app = createApp(db, { publicUrl: base, videos });

  // First request hits stuck worker -> 503 timeout.
  const timedOut = await app.handle(
    new Request(`${base}/api/soundtrack/previews`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify(baseOptions),
    }),
  );
  expect(timedOut.status).toBe(503);
  expect((await timedOut.json()).error).toContain('timed out');

  // Next request recovers on the real worker.
  const recovered = await app.handle(
    new Request(`${base}/api/soundtrack/previews`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify(baseOptions),
    }),
  );
  expect(recovered.status).toBe(200);
  expect(spawns).toBe(2);

  // Validation errors return HTTP 400 and do not kill the healthy worker.
  const badTz = await app.handle(
    new Request(`${base}/api/soundtrack/previews`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseOptions, timezone: 'Not/AZone' }),
    }),
  );
  expect(badTz.status).toBe(400);
  expect(await badTz.json()).toEqual({ error: 'Choose a valid timezone.' });
  expect(spawns).toBe(2);

  const badOpt = await app.handle(
    new Request(`${base}/api/soundtrack/previews`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseOptions, unexpected: true }),
    }),
  );
  expect(badOpt.status).toBe(400);
  expect(await badOpt.json()).toEqual({ error: 'Unknown video option.' });
  expect(spawns).toBe(2);

  // Subsequent valid request still reuses the same healthy worker.
  const afterError = await videos.preview(baseOptions);
  expect(afterError.data.events).toBe(4);
  expect(spawns).toBe(2);

  // Closing terminates worker and rejects new previews with 503.
  await videos.close();
  try {
    await videos.preview(baseOptions);
    throw new Error('Expected close error');
  } catch (error) {
    expect(error).toBeInstanceOf(VideoError);
    expect((error as VideoError).status).toBe(503);
  }
});

test('file-backed GET /api/soundtrack and POST /api/soundtrack/previews leave /api/health responsive', async () => {
  const dir = createTempDir('soundtrack-health-');
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  cleanups.push(() => {
    db.close();
  });
  const baseTs = Date.UTC(2023, 0, 1);
  importHistory(
    db,
    'bulk.json',
    Array.from({ length: 5000 }, (_, i) => ({
      ts: new Date(baseTs + i * 300_000).toISOString(),
      ms_played: 180_000,
      master_metadata_track_name: `Track ${i % 100}`,
      master_metadata_album_artist_name: `Artist ${i % 50}`,
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${String(i % 100).padStart(22, '0')}`,
    })),
  );
  const analyticsService = createAnalyticsService(db, { databasePath: path });
  const videos = await createVideos(db, path);
  cleanups.push(async () => {
    analyticsService.close();
    await videos.close();
  });
  const app = createApp(db, { publicUrl: base, analyticsService, videos });

  const setupReq = app.handle(
    new Request(`${base}/api/soundtrack?timezone=UTC`),
  );
  await Bun.sleep(1);
  const health1 = await Promise.race([
    app.handle(new Request(`${base}/api/health`)),
    Bun.sleep(500).then(() => {
      throw new Error('HTTP blocked by GET /api/soundtrack');
    }),
  ]);
  expect(health1.status).toBe(200);
  expect((await setupReq).status).toBe(200);

  const previewReq = app.handle(
    new Request(`${base}/api/soundtrack/previews`, {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify(baseOptions),
    }),
  );
  await Bun.sleep(1);
  const health2 = await Promise.race([
    app.handle(new Request(`${base}/api/health`)),
    Bun.sleep(500).then(() => {
      throw new Error('HTTP blocked by POST /api/soundtrack/previews');
    }),
  ]);
  expect(health2.status).toBe(200);
  expect((await previewReq).status).toBe(200);
});
