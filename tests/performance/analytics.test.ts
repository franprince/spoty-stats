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
