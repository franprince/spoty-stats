import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { calendar } from '../../src/server/analytics/calendar';
import { getCoverage } from '../../src/server/analytics/coverage';
import { rankSelection } from '../../src/server/analytics/rankings';
import { buildReport } from '../../src/server/analytics/report';
import {
  WEEKLY_FAVORITES_DEFAULT_LIMIT,
  buildWeeklyFavorites,
  weekStart,
} from '../../src/server/analytics/weekly';
import { artistResolver } from '../../src/server/artists';
import { createApp } from '../../src/server/http';
import { trackKey } from '../../src/server/insights';
import { mergeCatalog, setImageOverride } from '../../src/server/catalog';
import type {
  Observation,
  Report,
  WeeklyFavorite,
  WeeklyFavoritesResponse,
} from '../../src/shared/types';

const databases: ReturnType<typeof openDatabase>[] = [];
const apps: ReturnType<typeof createApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const db of databases.splice(0)) db.close();
});
const memory = () => {
  const db = openDatabase(':memory:');
  databases.push(db);
  return db;
};
const event = (ts: string, id = 'a', title = 'Favorite') => ({
  ts,
  ms_played: 60000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${id.repeat(22).slice(0, 22)}`,
});

test('weekly chart uses the winning track, selected timezone, filtered days and explicit ties', () => {
  const db = memory();
  importHistory(db, 'weekly.json', [
    event('2026-09-21T01:00:00Z'), // Sunday in Buenos Aires; excluded.
    event('2026-09-22T01:00:00Z'), // Monday locally.
    event('2026-09-23T01:00:00Z'), // Tuesday locally.
    event('2026-09-23T02:00:00Z', 'b', 'Other'),
    event('2026-09-23T02:10:00Z', 'b', 'Other'),
    event('2026-09-24T12:00:00Z'), // Outside the chosen period.
  ]);
  const report = createAnalytics(db).report(
    parseFilters(
      new URLSearchParams({
        range: 'custom',
        from: '2026-09-21',
        to: '2026-09-23',
        timezone: 'America/Argentina/Buenos_Aires',
      }),
    ),
  );
  expect(report.weekly).toHaveLength(1);
  expect(report.weekly[0]).toMatchObject({
    title: 'Favorite',
    count: 2,
    tied_tracks: 2,
  });
  expect(report.weekly[0].daily).toEqual([
    { date: '2026-09-21', count: 1, in_period: true },
    { date: '2026-09-22', count: 1, in_period: true },
    { date: '2026-09-23', count: 0, in_period: true },
    ...['24', '25', '26', '27'].map((day) => ({
      date: `2026-09-${day}`,
      count: 0,
      in_period: false,
    })),
  ]);
});

test('a weekly winner outside the top 100 gets saved artwork and respects explicit hiding', async () => {
  const db = memory();
  const otherTracks = Array.from({ length: 101 }, (_, i) =>
    [0, 1].map((minute) =>
      event(
        `2026-09-14T12:${String(minute).padStart(2, '0')}:00Z`,
        String(i).padStart(22, '0'),
        `Track ${i}`,
      ),
    ),
  ).flat();
  importHistory(db, 'ranking.json', [
    ...otherTracks,
    event('2026-09-21T12:00:00Z'),
  ]);
  const id = 'a'.repeat(22);
  const image = 'https://i.scdn.co/image/cover';
  mergeCatalog(
    db,
    'track',
    id,
    { name: 'Favorite', artist: 'Artist', image },
    'legacy-cache',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const report = async (): Promise<Report> =>
    (await app.handle(new Request('http://127.0.0.1:3005/api/report'))).json();
  const before = await report();
  expect(before.tracks).toHaveLength(100);
  expect(before.tracks.some((track) => track.name === 'Favorite')).toBe(false);
  expect(before.weekly[0]).toMatchObject({
    title: 'Favorite',
    image,
    image_kind: 'album',
    spotify_url: `https://open.spotify.com/track/${id}`,
  });
  setImageOverride(db, 'track', id, null);
  const after = await report();
  expect(after.weekly[0].image).toBeNull();
  expect(after.weekly[0].daily).toEqual(before.weekly[0].daily);
  expect(after.summary).toEqual(before.summary);
});

test('saved artist portraits are a fallback when the winner has no cover', async () => {
  const db = memory();
  importHistory(db, 'artist.json', [event('2026-09-21T12:00:00Z')]);
  const image = 'https://i.scdn.co/image/portrait';
  mergeCatalog(
    db,
    'artist',
    'c'.repeat(22),
    { name: 'Artist', image },
    'legacy-cache',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const report: Report = await (
    await app.handle(new Request('http://127.0.0.1:3005/api/report'))
  ).json();
  expect(report.weekly[0]).toMatchObject({
    image,
    image_kind: 'artist',
    count: 1,
  });
});

function selectHomeWeeks(weekly: WeeklyFavorite[], limit = 3) {
  const full = weekly.filter((item) =>
    item.daily.every((day) => day.in_period),
  );
  return (full.length ? full : weekly).slice(0, limit);
}

test('/api/weekly-favorites matches /api/report across full weeks, partial fallback, ties, filters, and catalog overrides', async () => {
  const db = memory();
  // Five weeks:
  // - 2026-08-31 (starts Wed 2026-09-02 => partial first week)
  // - 2026-09-07 (full week, tie between Alpha and Beta)
  // - 2026-09-14 (full week, short play filtered out by minimum_ms=30000)
  // - 2026-09-21 (full week, winner with catalog cover)
  // - 2026-09-28 (ends Tue 2026-09-29 => partial latest week)
  importHistory(db, 'multi-week.json', [
    event('2026-09-02T12:00:00Z', '1', 'Earliest'),
    event('2026-09-07T10:00:00Z', '2', 'Beta'),
    event('2026-09-08T10:00:00Z', '2', 'Beta'),
    event('2026-09-09T10:00:00Z', '3', 'Alpha'),
    event('2026-09-10T10:00:00Z', '3', 'Alpha'),
    {
      ...event('2026-09-14T10:00:00Z', '4', 'ShortPlay'),
      ms_played: 10000,
    },
    {
      ...event('2026-09-15T10:00:00Z', '4', 'ShortPlay'),
      ms_played: 10000,
    },
    event('2026-09-16T10:00:00Z', '5', 'LongPlay'),
    event('2026-09-21T12:00:00Z', '6', 'CoverWinner'),
    event('2026-09-22T12:00:00Z', '6', 'CoverWinner'),
    event('2026-09-28T12:00:00Z', '7', 'InProgress'),
    event('2026-09-29T12:00:00Z', '7', 'InProgress'),
  ]);
  const coverId = '6'.repeat(22);
  mergeCatalog(
    db,
    'track',
    coverId,
    {
      name: 'CoverWinner',
      artist: 'Artist',
      image: 'https://i.scdn.co/image/coverwinner',
    },
    'legacy-cache',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const fetchJson = async <T>(path: string): Promise<T> => {
    const res = await app.handle(new Request('http://127.0.0.1:3005' + path));
    expect(res.status).toBe(200);
    return res.json();
  };

  for (const query of [
    'range=all&timezone=UTC',
    'range=all&timezone=America/Argentina/Buenos_Aires',
    'range=all&timezone=UTC&minimum_ms=30000',
    'range=custom&from=2026-09-07&to=2026-09-29&timezone=UTC',
    // Short custom range with only partial weeks => full_first=1 falls back to partial weeks.
    'range=custom&from=2026-09-28&to=2026-09-29&timezone=UTC',
    // Empty selection.
    'range=custom&from=2025-01-01&to=2025-01-07&timezone=UTC',
  ]) {
    const report = await fetchJson<Report>(`/api/report?${query}&insights=0`);
    const allWeekly = await fetchJson<WeeklyFavoritesResponse>(
      `/api/weekly-favorites?${query}`,
    );
    expect(allWeekly.weekly).toEqual(report.weekly);

    const homeWeekly = await fetchJson<WeeklyFavoritesResponse>(
      `/api/weekly-favorites?${query}&limit=3&full_first=1`,
    );
    expect(homeWeekly.weekly).toEqual(selectHomeWeeks(report.weekly, 3));
  }

  // Verify full_first=1 skips the partial 2026-09-28 week and returns the 3 full weeks.
  const home = await fetchJson<WeeklyFavoritesResponse>(
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
  );
  expect(home.weekly.map((w) => [w.week, w.title, w.tied_tracks])).toEqual([
    ['2026-09-21', 'CoverWinner', 1],
    ['2026-09-14', 'ShortPlay', 1],
    ['2026-09-07', 'Alpha', 2],
  ]);
  expect(home.weekly[0]).toMatchObject({
    image: 'https://i.scdn.co/image/coverwinner',
    image_kind: 'album',
    spotify_url: `https://open.spotify.com/track/${coverId}`,
  });

  // Catalog image override invalidates and matches /api/report.
  setImageOverride(db, 'track', coverId, null);
  const reportAfterHide = await fetchJson<Report>(
    '/api/report?range=all&timezone=UTC&insights=0',
  );
  const homeAfterHide = await fetchJson<WeeklyFavoritesResponse>(
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
  );
  expect(homeAfterHide.weekly).toEqual(
    selectHomeWeeks(reportAfterHide.weekly, 3),
  );
  expect(homeAfterHide.weekly[0].image).toBeNull();
});

test('/api/weekly-favorites preserves earliest-row metadata in reverse scan and validates query parameters', async () => {
  const db = memory();
  // Two standard-style events with the same normalized track key but different
  // display casing/album metadata in the same week.
  importHistory(db, 'casing.json', [
    {
      ts: '2026-09-21T10:00:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'First Title',
      master_metadata_album_artist_name: 'Artist',
      master_metadata_album_album_name: 'First Album',
      spotify_track_uri: null,
    },
    {
      ts: '2026-09-22T10:00:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'first title',
      master_metadata_album_artist_name: 'artist',
      master_metadata_album_album_name: 'Second Album',
      spotify_track_uri: null,
    },
  ]);
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const report: Report = await (
    await app.handle(
      new Request('http://127.0.0.1:3005/api/report?range=all&timezone=UTC'),
    )
  ).json();
  const weekly: WeeklyFavoritesResponse = await (
    await app.handle(
      new Request(
        'http://127.0.0.1:3005/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
      ),
    )
  ).json();
  expect(weekly.weekly).toEqual(report.weekly);
  expect(weekly.weekly[0]).toMatchObject({
    title: 'First Title',
    album: 'First Album',
    count: 2,
  });

  // Strict parameter validation returns HTTP 400.
  for (const bad of [
    '/api/weekly-favorites?limit=0',
    '/api/weekly-favorites?limit=13',
    '/api/weekly-favorites?limit=-2',
    '/api/weekly-favorites?limit=1.5',
    '/api/weekly-favorites?limit=nope',
    '/api/weekly-favorites?full_first=2',
    '/api/weekly-favorites?full_first=yes',
  ]) {
    const res = await app.handle(new Request('http://127.0.0.1:3005' + bad));
    expect(res.status).toBe(400);
  }
});

test('buildReport matches buildWeeklyFavorites and only resolves weekly tracks/artists for the latest 12 weeks', () => {
  const db = memory();
  const totalWeeks = 110; // >2 years of history
  const startMs = Date.UTC(2024, 0, 1, 12, 0, 0); // Monday 2024-01-01
  const dayMs = 24 * 60 * 60 * 1000;
  const rawEvents = Array.from({ length: totalWeeks }, (_, weekIndex) => {
    const id = String(weekIndex + 1).padStart(22, '0');
    const title = `Track ${weekIndex + 1}`;
    const weekMs = startMs + weekIndex * 7 * dayMs;
    return [
      event(new Date(weekMs).toISOString(), id, title),
      event(new Date(weekMs + 2 * dayMs).toISOString(), id, title),
    ];
  }).flat();
  importHistory(db, 'multi-year.json', rawEvents);

  const filters = parseFilters(
    new URLSearchParams({ range: 'all', timezone: 'UTC' }),
  );
  const rows = [...createAnalytics(db).statisticalEvents()];
  const local = calendar(filters.timezone);
  const baseResolveArtist = artistResolver(db);
  const rankings = rankSelection({
    rows,
    contentRows: rows,
    local,
    keyForTrack: trackKey,
    resolveArtist: baseResolveArtist,
  });

  const resolvedIds: string[] = [];
  const keyTrackIds: string[] = [];
  const trackedResolveArtist: ReturnType<typeof artistResolver> = (row) => {
    resolvedIds.push(row.id);
    return baseResolveArtist(row);
  };
  const trackedKeyForTrack = (row: Observation) => {
    keyTrackIds.push(row.id);
    return trackKey(row);
  };

  const report = buildReport({
    filters,
    coverage: getCoverage(db),
    rankings,
    rows,
    local,
    from: null,
    to: null,
    keyForTrack: trackedKeyForTrack,
    resolveArtist: trackedResolveArtist,
  });
  const expectedWeekly = buildWeeklyFavorites({
    rows,
    local,
    from: null,
    to: null,
    keyForTrack: trackKey,
    resolveArtist: baseResolveArtist,
  });

  expect(report.weekly).toHaveLength(WEEKLY_FAVORITES_DEFAULT_LIMIT);
  expect(report.weekly).toEqual(expectedWeekly);
  expect(report.summary.events).toBe(rows.length);

  const latestWeeks = new Set(expectedWeekly.map((item) => item.week));
  const expectedRecentIds = rows
    .filter((row) => latestWeeks.has(weekStart(local(row.occurred_at).day)))
    .map((row) => row.id);
  expect(expectedRecentIds).toHaveLength(WEEKLY_FAVORITES_DEFAULT_LIMIT * 2);
  expect(resolvedIds.toSorted()).toEqual(expectedRecentIds.toSorted());
  expect(keyTrackIds.toSorted()).toEqual(expectedRecentIds.toSorted());
});
