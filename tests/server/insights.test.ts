import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createApp } from '../../src/server/http';

const dbs: ReturnType<typeof openDatabase>[] = [];
const database = () => {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
};
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
const filters = (query = '') => parseFilters(new URLSearchParams(query));
const event = (ts: string, title = 'A', artist = 'Alpha', ms = 60000) => ({
  ts,
  ms_played: ms,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  spotify_track_uri: `spotify:track:${title}`,
});

test('insight denominators keep zeros and unknown durations separate; empty data is finite', () => {
  const db = database();
  const analytics = createAnalytics(db);
  const empty = analytics.report(filters()).insights;
  expect(empty.totals.average_measured_ms).toBeNull();
  expect(empty.totals.events_per_active_day).toBeNull();
  expect(empty.heatmap).toHaveLength(168);
  importHistory(db, 'extended', [
    event('2026-01-01T12:00:00Z', 'A', 'Alpha', 0),
    event('2026-01-01T12:05:00Z', 'A', 'Alpha', 120000),
  ]);
  importHistory(db, 'recent', [
    {
      played_at: '2026-01-02T12:00:00Z',
      track: {
        name: 'B',
        uri: 'spotify:track:B',
        duration_ms: 999000,
        artists: [{ name: 'Beta' }],
      },
    },
  ]);
  const insight = analytics.report(filters()).insights;
  expect(insight.totals).toMatchObject({
    events: 3,
    unique_tracks: 2,
    repeat_events: 1,
    single_play_tracks: 1,
    measured_events: 2,
    average_measured_ms: 60000,
    events_per_active_day: 1.5,
    first_observed_tracks: 2,
  });
  expect(insight.heatmap.reduce((sum, cell) => sum + cell.count, 0)).toBe(3);
  expect(insight.months[0]).toMatchObject({
    count: 3,
    first_observed_tracks: 2,
    first_observed_artists: 2,
  });
  expect(analytics.report(filters()).insights).toBe(insight);
});

test('connections count both directions and repeats stop at excluded events and 30-minute gaps', () => {
  const db = database();
  importHistory(db, 'history', [
    event('2026-01-01T12:00:00Z'),
    event('2026-01-01T12:05:00Z', 'B', 'Beta'),
    event('2026-01-01T12:10:00Z'),
    event('2026-01-01T12:15:00Z'),
    event('2026-01-01T12:20:00Z'),
    event('2026-01-01T13:00:00Z', 'C', 'Gamma'),
    event('2026-01-01T13:05:00Z', 'B', 'Beta', 0),
    event('2026-01-01T13:10:00Z', 'C', 'Gamma'),
    event('2026-01-02T13:00:00Z'),
    event('2026-01-02T13:30:00Z', 'B', 'Beta'),
  ]);
  const analytics = createAnalytics(db);
  const all = analytics.report(filters()).insights;
  expect(all.connections[0]).toMatchObject({
    count: 3,
    days: 2,
    left: { name: 'Alpha' },
    right: { name: 'Beta' },
  });
  expect(all.repeat_runs).toHaveLength(1);
  expect(all.repeat_runs[0].count).toBe(3);
  const measured = analytics.report(filters('minimum_ms=30000')).insights;
  expect(measured.connected_transitions).toBe(3);
  expect(measured.connections).toHaveLength(1);
  expect(measured.repeat_runs).toHaveLength(1);
  expect(measured.repeat_runs[0].entity.name).toBe('A');
});

test('mixed content, tied timestamp groups and timestamp conventions cannot invent ordered connections', () => {
  const db = database();
  importHistory(db, 'extended', [
    event('2026-01-01T12:00:00Z'),
    {
      ts: '2026-01-01T12:05:00Z',
      ms_played: 60000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
    },
    event('2026-01-01T12:10:00Z', 'B', 'Beta'),
    event('2026-01-02T12:00:00Z'),
    event('2026-01-02T12:05:00Z', 'B', 'Beta'),
    event('2026-01-02T12:05:00Z', 'C', 'Gamma'),
    event('2026-01-02T12:10:00Z'),
    event('2026-01-03T12:00:00Z'),
  ]);
  importHistory(db, 'recent', [
    {
      played_at: '2026-01-03T12:05:00Z',
      track: { name: 'B', uri: 'spotify:track:B', artists: [{ name: 'Beta' }] },
    },
  ]);
  const analytics = createAnalytics(db);
  expect(analytics.report(filters()).insights.connections).toEqual([]);
  expect(analytics.report(filters('content=all')).insights.connections).toEqual(
    [],
  );
  expect(analytics.report(filters()).insights.repeat_runs).toEqual([]);
});

test('rediscoveries and first appearances use earlier full history even when duration and date filters exclude it', () => {
  const db = database();
  importHistory(db, 'history', [
    event('2025-01-01T12:00:00Z'),
    event('2026-01-01T12:00:00Z', 'B', 'Beta', 0),
    event('2026-01-31T12:00:00Z', 'B', 'Beta'),
    event('2026-01-31T13:00:00Z', 'C', 'Gamma'),
    event('2026-02-01T12:00:00Z'),
    event('2026-02-01T12:05:00Z'),
  ]);
  const analytics = createAnalytics(db);
  const insight = analytics.report(
    filters('range=custom&from=2026-01-31&to=2026-02-01&minimum_ms=30000'),
  ).insights;
  expect(insight.rediscoveries.map((r) => [r.entity.name, r.gap_days])).toEqual(
    [
      ['A', 396],
      ['B', 30],
    ],
  );
  expect(insight.totals.first_observed_tracks).toBe(1);
  expect(
    insight.months.map((m) => [
      m.first_observed_tracks,
      m.first_observed_artists,
    ]),
  ).toEqual([
    [1, 1],
    [0, 0],
  ]);
  const singleDay = analytics.report(
    filters('range=custom&from=2026-02-01&to=2026-02-01'),
  ).insights;
  expect(singleDay.repeat_runs[0].count).toBe(2);
  expect(singleDay.connections).toEqual([]);
});

test('local weekday and hours honor DST and quarter-hour timezone offsets', () => {
  const db = database();
  importHistory(db, 'history', [
    event('2026-03-08T04:30:00Z'),
    event('2026-03-08T07:30:00Z'),
    event('2026-03-08T18:20:00Z'),
  ]);
  const analytics = createAnalytics(db);
  const ny = analytics.report(filters('timezone=America/New_York')).insights;
  expect(ny.heatmap.find((c) => c.weekday === 5 && c.hour === 23)?.count).toBe(
    1,
  );
  expect(ny.heatmap.find((c) => c.weekday === 6 && c.hour === 3)?.count).toBe(
    1,
  );
  expect(ny.heatmap.find((c) => c.weekday === 6 && c.hour === 2)?.count).toBe(
    0,
  );
  const ktm = analytics.report(
    filters(
      'timezone=Asia/Kathmandu&range=custom&from=2026-03-09&to=2026-03-09',
    ),
  ).insights;
  expect(ktm.heatmap.find((c) => c.weekday === 0 && c.hour === 0)?.count).toBe(
    1,
  );
  expect(ktm.totals.night_events).toBe(1);
});

test('artist breadth and concentration use complete aggregates and exclude unidentified credits', () => {
  const db = database();
  const rows = Array.from({ length: 6 }, (_, i) =>
    event(`2026-01-0${i + 1}T12:00:00Z`, i < 3 ? 'A' : `A${i}`, 'Alpha'),
  );
  importHistory(db, 'history', [
    ...rows,
    event('2026-02-01T12:00:00Z', 'A', 'Alpha'),
    {
      ...event('2026-02-02T12:00:00Z', 'Unknown'),
      master_metadata_album_artist_name: null,
    },
  ]);
  const insights = createAnalytics(db).report(filters()).insights;
  expect(insights.totals.known_artist_events).toBe(7);
  expect(insights.artist_depth[0]).toMatchObject({
    count: 7,
    unique_tracks: 4,
    active_months: 2,
    top_track_count: 4,
    top_track: { name: 'A' },
  });
  expect(insights.totals.top_five_artist_events).toBe(7);
});

test('insights share the authenticated offline report endpoint and never request metadata', async () => {
  const db = database();
  importHistory(db, 'history', [event('2026-01-01T12:00:00Z')]);
  const publicUrl = 'http://127.0.0.1:3005';
  let requests = 0;
  const external = (async () => {
    requests++;
    throw new Error('Offline');
  }) as typeof fetch;
  const app = createApp(db, {
    publicUrl,
    password: 'test',
    spotifyFetch: external,
    metadataFetch: external,
  });
  expect(
    (await app.handle(new Request(publicUrl + '/api/report'))).status,
  ).toBe(401);
  const login = await app.handle(
    new Request(publicUrl + '/api/session', {
      method: 'POST',
      body: JSON.stringify({ password: 'test' }),
    }),
  );
  const response = await app.handle(
    new Request(publicUrl + '/api/report', {
      headers: { Cookie: login.headers.get('Set-Cookie')! },
    }),
  );
  expect(response.status).toBe(200);
  expect((await response.json()).insights.totals.events).toBe(1);
  expect(requests).toBe(0);
});

test('full-archive breadth is independent of top-100 rankings and ties are stable across import order', () => {
  const rows = Array.from({ length: 120 }, (_, index) =>
    event(
      new Date(
        Date.parse('2026-01-01T12:00:00Z') + index * 60000,
      ).toISOString(),
      `Track ${String(index).padStart(3, '0')}`,
      'Alpha',
    ),
  );
  const db = database();
  const reversed = database();
  importHistory(db, 'history', rows);
  importHistory(reversed, 'history', rows.toReversed());
  const report = createAnalytics(db).report(filters());
  expect(report.tracks).toHaveLength(100);
  expect(report.insights.artist_depth[0].unique_tracks).toBe(120);
  expect(report.insights.artist_depth[0].top_track.name).toBe('Track 000');
  expect(report.insights).toEqual(
    createAnalytics(reversed).report(filters()).insights,
  );
});

test('name-only identity normalization retains Unicode equivalence without merging different credits', () => {
  const db = database();
  importHistory(db, 'standard', [
    {
      endTime: '2026-01-01 12:00',
      msPlayed: 60000,
      trackName: 'Café',
      artistName: ' Björk ',
    },
    {
      endTime: '2026-01-01 12:05',
      msPlayed: 60000,
      trackName: 'CAFE\u0301',
      artistName: 'BJÖRK',
    },
    {
      endTime: '2026-01-01 12:10',
      msPlayed: 60000,
      trackName: 'Café',
      artistName: 'Other artist',
    },
  ]);
  const report = createAnalytics(db).report(filters());
  expect(report.insights.totals.unique_tracks).toBe(
    report.summary.unique_tracks,
  );
  expect(report.insights.totals.unique_tracks).toBe(2);
  expect(report.insights.repeat_runs[0].count).toBe(2);
  expect(report.insights.repeat_runs[0].entity.key).toBe(
    'local:music:björk:café',
  );
});

test('pair identities combine both directions even when credited spelling varies', () => {
  const db = database();
  importHistory(db, 'history', [
    event('2026-01-01T12:00:00Z', 'A', 'Alpha'),
    event('2026-01-01T12:05:00Z', 'Z', 'Zeta'),
    event('2026-01-01T12:10:00Z', 'A', 'ALPHA'),
    event('2026-01-01T12:15:00Z', 'Z', ' Zeta'),
  ]);
  const insights = createAnalytics(db).report(filters()).insights;
  expect(insights.connections).toHaveLength(1);
  expect(insights.connections[0].count).toBe(3);
});
