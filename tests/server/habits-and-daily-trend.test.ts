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
  DailyTrend,
  DashboardReport,
  HabitsReport,
  Report,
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

test('Favorites (/api/report?insights=0), Habits (/api/explore/habits), and Daily Trend (/api/explore/daily-trend) exclude unused fields and match full /api/report', async () => {
  const db = seedArchive();
  try {
    const app = createApp(db, { publicUrl: origin });
    const queries = [
      'range=all&timezone=UTC&content=music',
      'range=custom&from=2026-01-01&to=2026-01-10&timezone=UTC&content=music',
      'range=custom&from=2026-01-01&to=2026-01-10&timezone=America/New_York&minimum_ms=30000&content=all',
      'range=custom&from=2024-01-01&to=2024-01-05&timezone=UTC&content=music',
    ];

    for (const query of queries) {
      const fullRes = await app.handle(
        new Request(`${origin}/api/report?${query}`),
      );
      expect(fullRes.status).toBe(200);
      const full = (await fullRes.json()) as Report;

      const favRes = await app.handle(
        new Request(`${origin}/api/report?${query}&insights=0`),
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
      expect(typedFav.filters).toEqual(full.filters);
      expect(typedFav.period).toEqual(full.period);
      expect(typedFav.coverage).toEqual(full.coverage);
      expect(typedFav.summary).toEqual(full.summary);
      expect(typedFav.tracks).toEqual(full.tracks);
      expect(typedFav.artists).toEqual(full.artists);
      expect(typedFav.albums).toEqual(full.albums);
      expect(Array.isArray(full.weekly)).toBe(true);
      expect(full.weekly.length > 0).toBe(full.summary.events > 0);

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
      expect(typedHabits.filters).toEqual(full.filters);
      expect(typedHabits.period).toEqual(full.period);
      expect(typedHabits.coverage).toEqual(full.coverage);
      expect(typedHabits.summary).toEqual(full.summary);
      expect(typedHabits.hours).toEqual(full.hours);
      expect(typedHabits.insights).toEqual(full.insights);

      const trendRes = await app.handle(
        new Request(`${origin}/api/explore/daily-trend?${query}`),
      );
      expect(trendRes.status).toBe(200);
      const trend = (await trendRes.json()) as Record<string, unknown>;

      // Daily trend must only return filters, period, and daily.
      expect(Object.keys(trend).sort()).toEqual(['daily', 'filters', 'period']);
      const typedTrend = trend as unknown as DailyTrend;
      expect(typedTrend.filters).toEqual(full.filters);
      expect(typedTrend.period).toEqual(full.period);
      expect(typedTrend.daily).toEqual(full.daily);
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
    const full = (await (
      await app.handle(new Request(`${origin}/api/report?${query}`))
    ).json()) as Report;

    expect(habits.summary).toEqual(full.summary);
    expect(habits.hours).toEqual(full.hours);
    expect(habits.insights).toEqual(full.insights);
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

test('analytics.dashboard and /api/report?insights=0 omit weekly and skip weekly decoration', async () => {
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

    const fullReport = analytics.report(filters);
    expect(fullReport.weekly.length).toBeGreaterThan(0);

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
      `${origin}/api/report?range=all&timezone=UTC&content=music&insights=0`,
    );
    const dashRes = routeReports(new Request(dashUrl), dashUrl, services);
    expect(dashRes?.status).toBe(200);
    const dashBody = (await dashRes!.json()) as Record<string, unknown>;
    const dashFindCalls = findCalls;
    expect('weekly' in dashBody).toBe(false);

    findCalls = 0;
    const fullUrl = new URL(
      `${origin}/api/report?range=all&timezone=UTC&content=music`,
    );
    const fullRes = routeReports(new Request(fullUrl), fullUrl, services);
    expect(fullRes?.status).toBe(200);
    const fullBody = (await fullRes!.json()) as Record<string, unknown>;
    const fullFindCalls = findCalls;
    expect(Object.keys(fullBody)).toEqual([
      'filters',
      'period',
      'coverage',
      'summary',
      'tracks',
      'artists',
      'albums',
      'daily',
      'hours',
      'weekly',
      'insights',
    ]);
    expect(fullFindCalls).toBeGreaterThan(dashFindCalls);
  } finally {
    db.close();
  }
});
