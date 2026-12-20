import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../src/server/database';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createApp } from '../../src/server/http';
import { importHistory } from '../../src/server/importer';

const origin = 'http://127.0.0.1:3005';
const start = Date.UTC(2016, 0, 1);
const span = Date.UTC(2026, 0, 1) - start;
const samples = 30;
const ms = (n: number) => Number(n.toFixed(2));

// Keep the archive span and catalog cardinality fixed as event density grows.
function row(i: number, count: number) {
  const track = (i * 7919) % 10000;
  return {
    ts: new Date(start + Math.floor((i * span) / count)).toISOString(),
    ms_played: 60000 + (i % 180) * 1000,
    master_metadata_track_name: 'Track ' + track,
    master_metadata_album_artist_name: 'Artist ' + (track % 500),
    master_metadata_album_album_name: 'Album ' + (track % 1000),
    spotify_track_uri: 'spotify:track:' + String(track).padStart(22, '0'),
  };
}

async function profile(
  db: ReturnType<typeof openDatabase>,
  databasePath: string,
  count: number,
  path: string,
) {
  const cache = createAnalyticsService(db, { databasePath });
  const app = createApp(db, { publicUrl: origin, analyticsService: cache });
  try {
    async function request() {
      const t = performance.now();
      const response = await app.handle(new Request(origin + path));
      const body = await response.text();
      const elapsed = performance.now() - t;
      if (!response.ok)
        throw new Error(
          path + ' ' + response.status + ' ' + body.slice(0, 160),
        );
      return {
        elapsed,
        body,
        cache: response.headers.get('X-Analytics-Cache'),
      };
    }
    const cold = await request();
    expect(cold.cache).toBe('miss');
    const data = JSON.parse(cold.body);
    expect(data.summary.events).toBe(count);
    const warm: number[] = [];
    for (let i = 0; i < samples; i++) {
      const next = await request();
      expect(next.cache).toBe('hit');
      expect(next.body === cold.body).toBe(true);
      warm.push(next.elapsed);
    }
    expect(cache.stats.computations).toBe(1);
    warm.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        events: count,
        path,
        cold_ms: ms(cold.elapsed),
        warm_p50_ms: ms(warm[Math.ceil(samples * 0.5) - 1]),
        warm_p95_ms: ms(warm[Math.ceil(samples * 0.95) - 1]),
        bytes: Buffer.byteLength(cold.body),
        process_rss_mib: Math.round(process.memoryUsage().rss / 1048576),
      }),
    );
  } finally {
    app.close();
  }
}

for (const count of [25000, 100000, 250000]) {
  test(
    'profiles ' +
      count +
      ' synthetic events with a fresh worker for each report',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'music-stats-profile-'));
      try {
        const path = join(dir, 'archive.db');
        const db = openDatabase(path);
        try {
          for (let offset = 0; offset < count; offset += 25000) {
            const result = importHistory(
              db,
              'synthetic-' + offset + '.json',
              Array.from({ length: Math.min(25000, count - offset) }, (_, i) =>
                row(offset + i, count),
              ),
            );
            expect(result.inserted).toBe(result.records);
          }
          for (const endpoint of [
            '/api/report?insights=0',
            '/api/home-timeline',
            '/api/report',
          ]) {
            await profile(db, path, count, endpoint);
          }
        } finally {
          db.close();
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    600000,
  );
}

test('profiles 100000 synthetic events for warm history search', async () => {
  const count = 100000;
  const dir = mkdtempSync(join(tmpdir(), 'music-stats-history-profile-'));
  try {
    const path = join(dir, 'archive.db');
    const db = openDatabase(path);
    try {
      for (let offset = 0; offset < count; offset += 25000) {
        const result = importHistory(
          db,
          'synthetic-' + offset + '.json',
          Array.from({ length: Math.min(25000, count - offset) }, (_, i) =>
            row(offset + i, count),
          ),
        );
        expect(result.inserted).toBe(result.records);
      }
      const cache = createAnalyticsService(db, { databasePath: path });
      const app = createApp(db, { publicUrl: origin, analyticsService: cache });
      try {
        // Warm the worker snapshot before timing search requests.
        const warmup = await app.handle(
          new Request(origin + '/api/history?limit=50'),
        );
        expect(warmup.ok).toBe(true);
        for (const tz of ['UTC', 'America/New_York']) {
          const firstPath = `/api/history?search=track+42&timezone=${encodeURIComponent(tz)}`;
          const t0 = performance.now();
          const firstRes = await app.handle(new Request(origin + firstPath));
          expect(firstRes.ok).toBe(true);
          const firstData = (await firstRes.json()) as {
            total: number;
            items: { id: string; occurred_at: number }[];
          };
          const firstMs = performance.now() - t0;
          expect(firstData.total).toBeGreaterThan(0);
          expect(firstData.items).toHaveLength(50);
          for (let i = 1; i < firstData.items.length; i++) {
            expect(firstData.items[i - 1].occurred_at).toBeGreaterThanOrEqual(
              firstData.items[i].occurred_at,
            );
          }

          // Paginated offsets reuse cached match indices without rescanning all rows.
          const pageMs: Record<number, number> = {};
          const seenIds = new Set(firstData.items.map((item) => item.id));
          let prevOccurredAt =
            firstData.items[firstData.items.length - 1].occurred_at;
          for (const offset of [50, 100, 150]) {
            const pagePath = `/api/history?search=track+42&offset=${offset}&limit=50&timezone=${encodeURIComponent(tz)}`;
            const tp = performance.now();
            const pageRes = await app.handle(new Request(origin + pagePath));
            expect(pageRes.ok).toBe(true);
            const pageData = (await pageRes.json()) as {
              total: number;
              items: { id: string; occurred_at: number }[];
            };
            pageMs[offset] = ms(performance.now() - tp);
            expect(pageData.total).toBe(firstData.total);
            expect(pageData.items).toHaveLength(50);
            for (const item of pageData.items) {
              expect(seenIds.has(item.id)).toBe(false);
              seenIds.add(item.id);
              expect(prevOccurredAt).toBeGreaterThanOrEqual(item.occurred_at);
              prevOccurredAt = item.occurred_at;
            }
          }

          // Distinct search term exercises the warm deduplicated metadata index on an HTTP cache miss.
          const secondPath = `/api/history?search=track+43&timezone=${encodeURIComponent(tz)}`;
          const t1 = performance.now();
          const secondRes = await app.handle(new Request(origin + secondPath));
          expect(secondRes.ok).toBe(true);
          const secondData = (await secondRes.json()) as {
            total: number;
            items: { occurred_at: number }[];
          };
          const secondMs = performance.now() - t1;
          expect(secondData.total).toBe(firstData.total);
          expect(secondData.items).toHaveLength(50);

          console.log(
            JSON.stringify({
              events: count,
              timezone: tz,
              first_search_ms: ms(firstMs),
              warm_search_ms: ms(secondMs),
              page_ms: pageMs,
              total: firstData.total,
            }),
          );
        }
      } finally {
        app.close();
      }
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 600000);
