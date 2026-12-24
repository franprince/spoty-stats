import { expect, test } from 'bun:test';
import { openDatabase, writeState } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createArtists } from '../../src/server/artists';
import { createCatalog } from '../../src/server/catalog';
import { createMetadataRankings } from '../../src/server/metadata-rankings';
import { routeReports } from '../../src/server/routes/reports';
import { createTrackGroups } from '../../src/server/track-groups';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { calculationFor } from '../../src/server/analytics-cache/request';
import type {
  DailyPoint,
  DailyTrend,
  DashboardReport,
  HabitsReport,
  HourlyPoint,
} from '../../src/shared/types';
import { event } from './fixtures/database';

const origin = 'http://127.0.0.1:3005';

function makeEvent(
  ts: string,
  artist: string,
  track: string,
  ms_played: number | null = 180000,
) {
  return event(ts, track, artist, {
    ms_played,
    master_metadata_album_album_name: `${artist} Album`,
    spotify_track_uri: `spotify:track:${artist.toLowerCase()}_${track.toLowerCase().replace(/\s+/g, '_')}`,
  });
}

function seedArchive() {
  const db = openDatabase(':memory:');
  importHistory(db, 'split-report.json', [
    makeEvent('2025-12-20T09:15:00Z', 'Alpha', 'Morning Light', 210000),
    makeEvent('2025-12-20T21:30:00Z', 'Beta', 'Night Drive', 180000),
    makeEvent('2025-12-22T21:45:00Z', 'Alpha', 'Morning Light', 200000),
    makeEvent('2026-01-03T14:00:00Z', 'Gamma', 'New Year', 240000),
    makeEvent('2026-01-04T14:15:00Z', 'Gamma', 'New Year', 240000),
    makeEvent('2026-01-05T21:00:00Z', 'Alpha', 'Morning Light', 190000),
  ]);
  return db;
}

function expectedHours(counts: Record<number, number>): HourlyPoint[] {
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    count: counts[hour] ?? 0,
  }));
}

function expectedDaily(
  from: string,
  to: string,
  days: Record<string, { count: number; measured_ms: number }>,
): DailyPoint[] {
  const result: DailyPoint[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    const date = cursor.toISOString().slice(0, 10);
    const entry = days[date];
    result.push({
      date,
      count: entry?.count ?? 0,
      measured_ms: entry?.measured_ms ?? 0,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

test('Favorites (/api/report), Habits (/api/explore/habits), and Daily Trend (/api/explore/daily-trend) exclude unused fields and agree across filters', async () => {
  const db = seedArchive();
  try {
    const app = createApp(db, { publicUrl: origin });
    const cases: Array<{
      query: string;
      hours: HourlyPoint[];
      daily: DailyPoint[];
    }> = [
      {
        query: 'range=all&timezone=UTC&content=music',
        hours: expectedHours({ 9: 1, 14: 2, 21: 3 }),
        daily: expectedDaily('2025-12-20', '2026-01-05', {
          '2025-12-20': { count: 2, measured_ms: 390000 },
          '2025-12-22': { count: 1, measured_ms: 200000 },
          '2026-01-03': { count: 1, measured_ms: 240000 },
          '2026-01-04': { count: 1, measured_ms: 240000 },
          '2026-01-05': { count: 1, measured_ms: 190000 },
        }),
      },
      {
        query:
          'range=custom&from=2026-01-01&to=2026-01-10&timezone=UTC&content=music',
        hours: expectedHours({ 14: 2, 21: 1 }),
        daily: expectedDaily('2026-01-01', '2026-01-10', {
          '2026-01-03': { count: 1, measured_ms: 240000 },
          '2026-01-04': { count: 1, measured_ms: 240000 },
          '2026-01-05': { count: 1, measured_ms: 190000 },
        }),
      },
      {
        query:
          'range=custom&from=2026-01-01&to=2026-01-10&timezone=America/New_York&minimum_ms=30000&content=all',
        hours: expectedHours({ 9: 2, 16: 1 }),
        daily: expectedDaily('2026-01-01', '2026-01-10', {
          '2026-01-03': { count: 1, measured_ms: 240000 },
          '2026-01-04': { count: 1, measured_ms: 240000 },
          '2026-01-05': { count: 1, measured_ms: 190000 },
        }),
      },
      {
        query:
          'range=custom&from=2024-01-01&to=2024-01-05&timezone=UTC&content=music',
        hours: expectedHours({}),
        daily: [],
      },
    ];

    for (const { query, hours, daily } of cases) {
      const favRes = await app.handle(
        new Request(`${origin}/api/report?${query}`),
      );
      expect(favRes.status).toBe(200);
      const fav = (await favRes.json()) as Record<string, unknown>;

      // Favorites must omit daily, hours, weekly, and insights.
      expect('daily' in fav).toBe(false);
      expect('hours' in fav).toBe(false);
      expect('weekly' in fav).toBe(false);
      expect('insights' in fav).toBe(false);
      expect(Object.keys(fav).sort()).toEqual([
        'albums',
        'artists',
        'coverage',
        'filters',
        'period',
        'summary',
        'tracks',
      ]);
      const typedFav = fav as unknown as DashboardReport;

      // Legacy insights=0 query parameter returns the exact same dashboard payload.
      const legacyRes = await app.handle(
        new Request(`${origin}/api/report?${query}&insights=0`),
      );
      expect(legacyRes.status).toBe(200);
      expect(await legacyRes.json()).toEqual(fav);

      const habitsRes = await app.handle(
        new Request(`${origin}/api/explore/habits?${query}`),
      );
      expect(habitsRes.status).toBe(200);
      const habits = (await habitsRes.json()) as Record<string, unknown>;

      // Habits must omit tracks, artists, albums, weekly, and daily.
      expect('tracks' in habits).toBe(false);
      expect('artists' in habits).toBe(false);
      expect('albums' in habits).toBe(false);
      expect('weekly' in habits).toBe(false);
      expect('daily' in habits).toBe(false);
      expect(Object.keys(habits).sort()).toEqual([
        'coverage',
        'filters',
        'hours',
        'insights',
        'period',
        'summary',
      ]);
      const typedHabits = habits as unknown as HabitsReport;
      expect(typedHabits.filters).toEqual(typedFav.filters);
      expect(typedHabits.period).toEqual(typedFav.period);
      expect(typedHabits.coverage).toEqual(typedFav.coverage);
      expect(typedHabits.summary).toEqual(typedFav.summary);
      expect(typedHabits.hours).toEqual(hours);
      expect(typedHabits.insights.totals.events).toBe(typedFav.summary.events);

      const trendRes = await app.handle(
        new Request(`${origin}/api/explore/daily-trend?${query}`),
      );
      expect(trendRes.status).toBe(200);
      const trend = (await trendRes.json()) as Record<string, unknown>;

      // Daily trend must only return filters, period, and daily.
      expect(Object.keys(trend).sort()).toEqual(['daily', 'filters', 'period']);
      const typedTrend = trend as unknown as DailyTrend;
      expect(typedTrend.filters).toEqual(typedFav.filters);
      expect(typedTrend.period).toEqual(typedFav.period);
      expect(typedTrend.daily).toEqual(daily);
    }
  } finally {
    db.close();
  }
});

test('Habits produces identical summary on cold rankedCache (before /api/report runs)', async () => {
  const db = seedArchive();
  try {
    const app = createApp(db, { publicUrl: origin });
    const query =
      'range=custom&from=2026-01-01&to=2026-01-10&timezone=UTC&content=music';
    // Call habits FIRST while rankedCache is cold.
    const habits = (await (
      await app.handle(new Request(`${origin}/api/explore/habits?${query}`))
    ).json()) as HabitsReport;
    const dashboard = (await (
      await app.handle(new Request(`${origin}/api/report?${query}`))
    ).json()) as DashboardReport;

    expect(habits.summary).toEqual(dashboard.summary);
    expect(habits.hours).toEqual(expectedHours({ 14: 2, 21: 1 }));
    // Gamma was first observed in Jan 2026; Alpha was first observed in Dec 2025.
    expect(habits.summary.first_observed_artists).toBe(1);
    expect(habits.summary.unique_artists).toBe(2);
    expect(habits.summary.unique_tracks).toBe(2);
    expect(habits.summary.unique_albums).toBe(2);
  } finally {
    db.close();
  }
});

test('/api/explore/habits and /api/explore/daily-trend set catalog: false and stay cached across catalog_revision bumps', async () => {
  const db = seedArchive();
  const cache = createAnalyticsService(db, { databasePath: ':memory:' });
  let catalogRev = 100;
  let archiveRev = 100;
  try {
    for (const path of ['/api/explore/habits', '/api/explore/daily-trend']) {
      const calc = calculationFor(
        new URL(`${path}?range=all&timezone=UTC`, origin),
      );
      expect(calc).not.toBeNull();
      expect(calc!.catalog).toBe(false);

      const url = new URL(`${path}?range=all&timezone=UTC`, origin);
      const first = await cache.handle(new Request(url), url);
      expect(first!.headers.get('X-Analytics-Cache')).toBe('miss');

      // Bump catalog_revision only; non-catalog endpoints must remain cache hits.
      writeState(db, 'catalog_revision', String(++catalogRev));
      const afterCatalog = await cache.handle(new Request(url), url);
      expect(afterCatalog!.headers.get('X-Analytics-Cache')).toBe('hit');

      // Bump archive revision; endpoints must invalidate and recompute.
      writeState(db, 'revision', String(++archiveRev));
      const afterArchive = await cache.handle(new Request(url), url);
      expect(afterArchive!.headers.get('X-Analytics-Cache')).toBe('miss');
    }
  } finally {
    cache.close();
    db.close();
  }
});

test('analytics.dashboard and /api/report omit weekly and skip weekly decoration', async () => {
  const db = seedArchive();
  try {
    const analytics = createAnalytics(db);
    const catalog = createCatalog(db);
    const artists = createArtists(db);
    const trackGroups = createTrackGroups(db);
    const metadataRankings = createMetadataRankings(db, analytics);
    const filters = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=music'),
    );

    const dashboard = analytics.dashboard(filters);
    expect('weekly' in dashboard).toBe(false);
    expect(dashboard.summary.events).toBe(6);

    const weekly = analytics.weeklyFavorites(filters);
    expect(weekly.length).toBeGreaterThan(0);

    let findCalls = 0;
    const trackedCatalog = {
      ...catalog,
      snapshot: () => {
        const snap = catalog.snapshot();
        return {
          ...snap,
          find: (...args: Parameters<typeof snap.find>) => {
            findCalls++;
            return snap.find(...args);
          },
        };
      },
    };
    const services = {
      analytics,
      catalog: trackedCatalog,
      artists,
      trackGroups,
      decorateGroup: (
        group: Parameters<typeof trackGroups.findGroup>[0] extends never
          ? never
          : ReturnType<typeof trackGroups.findGroup> & {},
      ) => group,
      metadataRankings,
    };

    const dashUrl = new URL(
      `${origin}/api/report?range=all&timezone=UTC&content=music`,
    );
    const dashRes = routeReports(new Request(dashUrl), dashUrl, services);
    expect(dashRes?.status).toBe(200);
    const dashBody = (await dashRes!.json()) as Record<string, unknown>;
    const dashFindCalls = findCalls;
    expect(Object.keys(dashBody)).toEqual([
      'filters',
      'period',
      'coverage',
      'summary',
      'tracks',
      'artists',
      'albums',
    ]);
    expect(dashFindCalls).toBeGreaterThan(0);

    // Weekly decoration runs only on /api/weekly-favorites.
    findCalls = 0;
    const weeklyUrl = new URL(
      `${origin}/api/weekly-favorites?range=all&timezone=UTC&content=music`,
    );
    const weeklyRes = routeReports(new Request(weeklyUrl), weeklyUrl, services);
    expect(weeklyRes?.status).toBe(200);
    expect(findCalls).toBeGreaterThan(0);
  } finally {
    db.close();
  }
});
