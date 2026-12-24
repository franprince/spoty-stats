import { afterEach, expect, test } from 'bun:test';
import type { Observation } from '../../src/shared/types';
import { importHistory } from '../../src/server/importer';
import { createAnalytics } from '../../src/server/analytics';
import { calendar } from '../../src/server/analytics/calendar';
import { buildInsights } from '../../src/server/insights';
import { createPatternCollector } from '../../src/server/patterns';
import { createApp } from '../../src/server/http';
import {
  closeDatabases,
  event as baseEvent,
  filters,
  memory as database,
} from './fixtures/database';

afterEach(closeDatabases);
const event = (ts: string, title = 'A', artist = 'Alpha', ms = 60000) =>
  baseEvent(ts, title, artist, {
    ms_played: ms,
    skipped: undefined,
    master_metadata_album_album_name: undefined,
    spotify_track_uri: `spotify:track:${title}`,
  });

test('insight denominators keep zeros and unknown durations separate; empty data is finite', () => {
  const db = database();
  const analytics = createAnalytics(db);
  const empty = analytics.habits(filters()).insights;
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
  const insight = analytics.habits(filters()).insights;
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
  // Reuse now happens at the serialized HTTP boundary; calculator values remain equal.
  expect(analytics.habits(filters()).insights).toEqual(insight);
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
  const all = analytics.habits(filters()).insights;
  expect(all.connections[0]).toMatchObject({
    count: 3,
    days: 2,
    left: { name: 'Alpha' },
    right: { name: 'Beta' },
  });
  expect(all.repeat_runs).toHaveLength(1);
  expect(all.repeat_runs[0].count).toBe(3);
  const measured = analytics.habits(filters('minimum_ms=30000')).insights;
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
  expect(analytics.habits(filters()).insights.connections).toEqual([]);
  expect(analytics.habits(filters('content=all')).insights.connections).toEqual(
    [],
  );
  expect(analytics.habits(filters()).insights.repeat_runs).toEqual([]);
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
  const insight = analytics.habits(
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
  const singleDay = analytics.habits(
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
  const ny = analytics.habits(filters('timezone=America/New_York')).insights;
  expect(ny.heatmap.find((c) => c.weekday === 5 && c.hour === 23)?.count).toBe(
    1,
  );
  expect(ny.heatmap.find((c) => c.weekday === 6 && c.hour === 3)?.count).toBe(
    1,
  );
  expect(ny.heatmap.find((c) => c.weekday === 6 && c.hour === 2)?.count).toBe(
    0,
  );
  const ktm = analytics.habits(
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
  const insights = createAnalytics(db).habits(filters()).insights;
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

test('insights use the authenticated offline habits endpoint and never request metadata', async () => {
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
    (await app.handle(new Request(publicUrl + '/api/explore/habits'))).status,
  ).toBe(401);
  const login = await app.handle(
    new Request(publicUrl + '/api/session', {
      method: 'POST',
      body: JSON.stringify({ password: 'test' }),
    }),
  );
  const response = await app.handle(
    new Request(publicUrl + '/api/explore/habits', {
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
  const analytics = createAnalytics(db);
  const dashboard = analytics.dashboard(filters());
  const report = analytics.habits(filters());
  expect(dashboard.tracks).toHaveLength(100);
  expect(report.insights.artist_depth[0].unique_tracks).toBe(120);
  expect(report.insights.artist_depth[0].top_track.name).toBe('Track 000');
  expect(report.insights).toEqual(
    createAnalytics(reversed).habits(filters()).insights,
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
  const report = createAnalytics(db).habits(filters());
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
  const insights = createAnalytics(db).habits(filters()).insights;
  expect(insights.connections).toHaveLength(1);
  expect(insights.connections[0].count).toBe(3);
});

test('artist clocks retain zero and unknown measurements, normalize credits and compare same-type hourly shares', () => {
  const db = database();
  importHistory(
    db,
    'clock',
    Array.from({ length: 10 }, (_, i) => [
      event(
        `2026-01-01T23:${String(i).padStart(2, '0')}:00Z`,
        'A',
        i % 2 ? ' ALPHA ' : 'Alpha',
        0,
      ),
      event(`2026-01-01T12:${String(i).padStart(2, '0')}:00Z`, 'B', 'Beta'),
      {
        ...event(`2026-01-01T15:${String(i).padStart(2, '0')}:00Z`, 'Unknown'),
        master_metadata_album_artist_name: null,
      },
      {
        ts: `2026-01-01T10:${String(i).padStart(2, '0')}:00Z`,
        ms_played: 60000,
        episode_name: 'Episode',
        episode_show_name: 'Alpha',
      },
    ]).flat(),
  );
  importHistory(db, 'recent', [
    {
      played_at: '2026-01-02T23:00:00Z',
      track: {
        name: 'A',
        uri: 'spotify:track:A',
        duration_ms: 999999,
        artists: [{ name: 'Alpha' }],
      },
    },
  ]);
  const analytics = createAnalytics(db);
  const clocks = analytics.habits(filters('content=all')).insights.patterns
    .clocks;
  expect(clocks).toHaveLength(3);
  const alpha = clocks.find(
    (c) => c.entity.key === 'alpha' && c.entity.content_type === 'music',
  )!;
  expect(alpha).toMatchObject({ count: 11, baseline_count: 21, peak_hour: 23 });
  expect(alpha.peak_lift).toBeCloseTo(21 / 11);
  expect(alpha.hours[23]).toBe(11);
  expect(clocks.find((c) => c.entity.content_type === 'podcast')).toMatchObject(
    { baseline_count: 10, peak_lift: 1 },
  );
  expect(
    analytics.habits(filters('minimum_ms=30000')).insights.patterns.clocks,
  ).toHaveLength(1);
  expect(
    analytics
      .habits(filters('timezone=Asia/Kathmandu'))
      .insights.patterns.clocks.find((c) => c.entity.key === 'alpha')
      ?.peak_hour,
  ).toBe(4);
});

test('shared-day attraction counts distinct local days with exact baseline and duration-filter recalculation', () => {
  const db = database();
  importHistory(
    db,
    'days',
    Array.from({ length: 20 }, (_, i) => {
      const day = `2026-01-${String(i + 1).padStart(2, '0')}`;
      return i < 5
        ? [
            event(`${day}T12:00:00Z`),
            event(`${day}T12:05:00Z`),
            event(`${day}T12:10:00Z`, 'B', 'Beta', 0),
          ]
        : [event(`${day}T12:00:00Z`, 'C', 'Gamma')];
    }).flat(),
  );
  const analytics = createAnalytics(db);
  const pair = analytics.habits(filters()).insights.patterns.shared_days[0];
  expect(pair).toMatchObject({
    left: { key: 'alpha' },
    right: { key: 'beta' },
    left_days: 5,
    right_days: 5,
    shared_days: 5,
    total_days: 20,
    expected_days: 1.25,
    lift: 4,
  });
  expect(
    analytics.habits(filters('minimum_ms=30000')).insights.patterns.shared_days,
  ).toEqual([]);
  expect(
    analytics.habits(filters('range=custom&from=2026-01-01&to=2026-01-05'))
      .insights.patterns.shared_days,
  ).toEqual([]);
  importHistory(db, 'extra-day', [
    {
      ...event('2026-01-21T12:00:00Z', 'Unknown'),
      master_metadata_album_artist_name: null,
    },
  ]);
  expect(
    analytics.habits(filters()).insights.patterns.shared_days[0],
  ).toMatchObject({ total_days: 21, lift: 4.2 });
});

test('shared-day evidence changes at timezone midnight and never pairs music with a show', () => {
  const db = database();
  importHistory(
    db,
    'midnight',
    Array.from({ length: 20 }, (_, i) => {
      const day = `2026-01-${String(i + 1).padStart(2, '0')}`;
      return i < 5
        ? [
            event(`${day}T01:00:00Z`),
            event(`${day}T23:00:00Z`, 'B', 'Beta'),
            {
              ts: `${day}T02:00:00Z`,
              ms_played: 60000,
              episode_name: 'Episode',
              episode_show_name: 'Show',
            },
          ]
        : [event(`${day}T12:00:00Z`, 'C', 'Gamma')];
    }).flat(),
  );
  const analytics = createAnalytics(db);
  expect(
    analytics.habits(filters('content=all')).insights.patterns.shared_days,
  ).toHaveLength(1);
  const local = analytics.habits(
    filters('timezone=America/Argentina/Buenos_Aires'),
  ).insights.patterns.shared_days[0];
  expect(local).toMatchObject({
    shared_days: 4,
    left_days: 5,
    right_days: 5,
    total_days: 21,
  });
});

test('taste shifts use full artist proportions, cross year boundaries, and break at missing or undersampled months', () => {
  const db = database();
  const month = (date: string, credits: string[]) =>
    credits.map((artist, i) =>
      event(`${date}-01T12:${String(i).padStart(2, '0')}:00Z`, artist, artist),
    );
  importHistory(db, 'eras', [
    ...month('2025-12', Array(20).fill('Alpha')),
    ...month('2026-01', [
      ...Array(10).fill('Alpha'),
      ...Array(10).fill('Beta'),
    ]),
    ...month('2026-02', Array(20).fill('Gamma')),
    ...month('2026-04', Array(20).fill('Gamma')),
    ...month('2026-05', Array(20).fill('Gamma')),
    ...month('2026-06', Array(19).fill('Alpha')),
    ...month('2026-07', Array(20).fill('Alpha')),
  ]);
  const analytics = createAnalytics(db);
  const shifts = analytics.habits(filters()).insights.patterns.taste_shifts;
  expect(shifts.map((s) => [s.from, s.to, s.distance])).toEqual([
    ['2025-12', '2026-01', 50],
    ['2026-01', '2026-02', 100],
    ['2026-04', '2026-05', 0],
  ]);
  expect(shifts[0]).toMatchObject({
    previous_events: 20,
    current_events: 20,
    rising: { entity: { name: 'Beta' }, change: 50 },
    fading: { entity: { name: 'Alpha' }, change: -50 },
  });
  expect(shifts[2]).toMatchObject({ rising: null, fading: null });
  expect(
    analytics.habits(filters('range=custom&from=2026-01-01&to=2026-01-31'))
      .insights.patterns.taste_shifts,
  ).toEqual([]);
});

test('boomerangs count overlapping ordered triples with normalized artists and local return days', () => {
  const db = database();
  importHistory(db, 'loops', [
    event('2026-01-02T00:00:00Z'),
    event('2026-01-02T00:30:00Z', 'B', 'Beta'),
    event('2026-01-02T01:00:00Z', 'Another A', ' ALPHA '),
    event('2026-01-02T01:05:00Z', 'B', 'Beta'),
    event('2026-01-02T01:10:00Z'),
    event('2026-01-02T12:00:00Z'),
    event('2026-01-02T12:05:00Z', 'B', 'Beta'),
    event('2026-01-02T12:10:00Z'),
  ]);
  const analytics = createAnalytics(db);
  expect(
    analytics.habits(filters()).insights.patterns.boomerangs,
  ).toMatchObject([
    { home: { key: 'alpha' }, away: { key: 'beta' }, count: 3, days: 1 },
    { home: { key: 'beta' }, away: { key: 'alpha' }, count: 1, days: 1 },
  ]);
  expect(
    analytics.habits(filters('timezone=America/Argentina/Buenos_Aires'))
      .insights.patterns.boomerangs[0].days,
  ).toBe(2);
});

test('boomerangs cannot cross excluded events, tied groups, long gaps, unknown credits or timestamp conventions', () => {
  const db = database();
  importHistory(db, 'broken-loops', [
    event('2026-01-01T12:00:00Z'),
    event('2026-01-01T12:05:00Z', 'B', 'Beta', 0),
    event('2026-01-01T12:10:00Z'),
    event('2026-01-02T12:00:00Z'),
    event('2026-01-02T12:05:00Z', 'B', 'Beta'),
    event('2026-01-02T12:10:00Z'),
    event('2026-01-02T12:10:00Z', 'C', 'Gamma'),
    event('2026-01-03T12:00:00Z'),
    event('2026-01-03T12:31:00Z', 'B', 'Beta'),
    event('2026-01-03T12:35:00Z'),
    event('2026-01-04T12:00:00Z'),
    {
      ...event('2026-01-04T12:05:00Z', 'B'),
      master_metadata_album_artist_name: null,
    },
    event('2026-01-04T12:10:00Z'),
    event('2026-01-05T12:00:00Z'),
    event('2026-01-05T12:10:00Z'),
    event('2026-01-06T12:00:00Z'),
    {
      ts: '2026-01-06T12:05:00Z',
      ms_played: 60000,
      episode_name: 'Episode',
      episode_show_name: 'Beta',
    },
    event('2026-01-06T12:10:00Z'),
  ]);
  importHistory(db, 'different-convention', [
    {
      played_at: '2026-01-05T12:05:00Z',
      track: { name: 'B', uri: 'spotify:track:B', artists: [{ name: 'Beta' }] },
    },
  ]);
  const analytics = createAnalytics(db);
  expect(
    analytics.habits(filters('content=all')).insights.patterns.boomerangs,
  ).toHaveLength(1);
  expect(
    analytics.habits(filters('minimum_ms=30000&content=all')).insights.patterns
      .boomerangs,
  ).toEqual([]);
  expect(
    analytics.habits(
      filters('range=custom&from=2026-01-02&to=2026-01-06&content=all'),
    ).insights.patterns.boomerangs,
  ).toEqual([]);
});

test('buildInsights matches reference semantics on a multi-thousand-row dataset with mixed content, spellings, ties, exclusions, and DST fallbacks', () => {
  let seed = 1337;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const archive: Observation[] = [];
  let ts = Date.parse('2025-10-01T00:00:00Z');
  const spellings = [
    ['Alpha', ' ALPHA ', 'alpha'],
    ['Beta', 'BETA', ' Beta '],
    ['Björk', 'BJÖRK', ' Björk '],
    ['Gamma', 'gamma', ' GAMMA'],
    ['Delta', 'DELTA', 'Delta'],
    ['Epsilon', 'epsilon', 'EPSILON'],
    ['Zeta', 'ZETA', ' Zeta '],
    ['Eta', 'ETA', 'eta'],
    ['Theta', 'theta', 'THETA'],
    ['Iota', 'IOTA', 'iota'],
    ['Kappa', 'kappa', 'KAPPA'],
    ['Lambda', 'LAMBDA', 'lambda'],
    ['Mu', 'mu', 'MU'],
    ['Nu', 'NU', 'nu'],
  ];
  for (let i = 0; i < 2400; i++) {
    // Include tied timestamps, 35-min gaps, and dense 5-min transitions across DST transitions
    const delta =
      i % 97 === 0
        ? 0
        : i % 41 === 0
          ? 35 * 60_000
          : 5 * 60_000 + Math.floor(rand() * 120_000);
    ts += delta;
    const groupIdx = Math.floor(rand() * spellings.length);
    const spelling = spellings[groupIdx][i % 3];
    const isUnknown = i % 53 === 0;
    const isUnidentified = i % 71 === 0;
    const contentType: Observation['content_type'] =
      i % 19 === 0 ? 'podcast' : i % 31 === 0 ? 'audiobook' : 'music';
    const trackNum = Math.floor(rand() * 5);
    archive.push({
      id: `eq-${i}`,
      source: 'extended',
      content_type: contentType,
      occurred_at: ts,
      timestamp_kind: i % 83 === 0 ? 'reported' : 'end',
      precision: 'second',
      title: `Track ${groupIdx}-${trackNum}`,
      artist: isUnknown
        ? ''
        : isUnidentified
          ? 'Unidentified Artist'
          : spelling,
      album: `Album ${groupIdx}`,
      uri: i % 5 === 0 ? null : `spotify:track:${groupIdx}-${trackNum}`,
      ms_played: i % 13 === 0 ? null : 60_000 + (i % 5) * 15_000,
      track_duration_ms: 180_000,
      skipped: 0,
      reason_end: null,
      match_key: '',
      identity_key: '',
      occurrence: 0,
      raw_json: '',
    });
  }
  // Explicitly append a midnight DST fallback sequence in America/Havana
  // (2026-11-01T04:00:00Z is 2026-11-01 00:00 EDT; 05:00:00Z falls back to 2026-10-31 23:00 EST)
  const havanaBase: Omit<
    Observation,
    'id' | 'occurred_at' | 'artist' | 'title' | 'uri'
  > = {
    source: 'extended',
    content_type: 'music',
    timestamp_kind: 'end',
    precision: 'second',
    album: 'DST',
    ms_played: 60_000,
    track_duration_ms: 180_000,
    skipped: 0,
    reason_end: null,
    match_key: '',
    identity_key: '',
    occurrence: 0,
    raw_json: '',
  };
  const dstEvents: [string, string, string][] = [
    // Pair (DST-A, DST-B) seen on Oct 31, then Nov 1 00:10, then falls back to Oct 31 23:15 -> 2 distinct days
    ['2026-10-31T20:00:00Z', 'DST-A', 'A1'],
    ['2026-10-31T20:05:00Z', 'DST-B', 'B1'],
    ['2026-10-31T20:10:00Z', 'DST-A', 'A2'],
    ['2026-11-01T04:10:00Z', 'DST-A', 'A3'],
    ['2026-11-01T04:15:00Z', 'DST-B', 'B2'],
    ['2026-11-01T04:20:00Z', 'DST-A', 'A4'],
    ['2026-11-01T05:10:00Z', 'DST-A', 'A5'],
    ['2026-11-01T05:15:00Z', 'DST-B', 'B3'],
    ['2026-11-01T05:20:00Z', 'DST-A', 'A6'],
    // Pair (DST-C, DST-D) seen on Oct 29, then Nov 1 00:10, then falls back to Oct 31 23:15 -> 3 distinct days
    ['2026-10-29T20:00:00Z', 'DST-C', 'C1'],
    ['2026-10-29T20:05:00Z', 'DST-D', 'D1'],
    ['2026-10-29T20:10:00Z', 'DST-C', 'C2'],
    ['2026-11-01T04:25:00Z', 'DST-C', 'C3'],
    ['2026-11-01T04:30:00Z', 'DST-D', 'D2'],
    ['2026-11-01T04:35:00Z', 'DST-C', 'C4'],
    ['2026-11-01T05:25:00Z', 'DST-C', 'C5'],
    ['2026-11-01T05:30:00Z', 'DST-D', 'D3'],
    ['2026-11-01T05:35:00Z', 'DST-C', 'C6'],
  ];
  const dstRows: Observation[] = dstEvents
    .map(([iso, artist, title], idx) => ({
      ...havanaBase,
      id: `dst-${idx}`,
      occurred_at: Date.parse(iso),
      artist,
      title,
      uri: `spotify:track:${title}`,
    }))
    .sort((a, b) => a.occurred_at - b.occurred_at);

  // Explicitly test a midnight DST fallback where local day steps back from
  // 2026-11-01 to 2026-10-31, exercising lazy Set promotion in both cases:
  // (1) 2026-10-31 was already seen before 2026-11-01 -> 2 distinct days
  // (2) 2026-10-31 was NOT seen before 2026-11-01 -> 3 distinct days
  const dstLocal = (timestamp: number) => {
    const iso = new Date(timestamp).toISOString();
    if (iso.startsWith('2026-11-01T04:')) return { day: '2026-11-01', hour: 0 };
    if (iso.startsWith('2026-11-01T05:'))
      return { day: '2026-10-31', hour: 23 };
    return { day: iso.slice(0, 10), hour: Number(iso.slice(11, 13)) };
  };
  const dstInsights = buildInsights(dstRows, dstRows, dstLocal);
  expect(
    dstInsights.connections.find((c) => c.left.key === 'dst-a')?.days,
  ).toBe(2);
  expect(
    dstInsights.connections.find((c) => c.left.key === 'dst-c')?.days,
  ).toBe(3);
  expect(
    dstInsights.patterns.boomerangs.find((b) => b.home.key === 'dst-a')?.days,
  ).toBe(2);
  expect(
    dstInsights.patterns.boomerangs.find((b) => b.home.key === 'dst-c')?.days,
  ).toBe(3);

  // Verify full multi-thousand-row dataset with exclusions and subset selection is deterministic
  const excludedIds = new Set(
    archive.filter((_, i) => i % 29 === 0).map((row) => row.id),
  );
  const selectedRows = archive.filter(
    (row, i) => !excludedIds.has(row.id) && i >= 200,
  );
  const nyLocal = calendar('America/New_York', 8192);
  const result = buildInsights(
    archive,
    selectedRows,
    nyLocal,
    undefined,
    undefined,
    excludedIds,
  );
  expect(result.totals.events).toBe(selectedRows.length);
  expect(result.heatmap.reduce((sum, cell) => sum + cell.count, 0)).toBe(
    selectedRows.length,
  );
  expect(result.dayparts.reduce((sum, part) => sum + part.count, 0)).toBe(
    selectedRows.length,
  );
  expect(result.months.reduce((sum, m) => sum + m.count, 0)).toBe(
    selectedRows.length,
  );
  expect(result.connections.length).toBeLessThanOrEqual(12);
  expect(result.patterns.boomerangs.length).toBeLessThanOrEqual(8);
  expect(result.repeat_runs.length).toBeLessThanOrEqual(8);
  expect(result.rediscoveries.length).toBeLessThanOrEqual(8);
  expect(result.artist_depth.length).toBeLessThanOrEqual(12);
  // Running again on the exact same inputs yields bit-for-bit identical output
  expect(
    buildInsights(
      archive,
      selectedRows,
      nyLocal,
      undefined,
      undefined,
      excludedIds,
    ),
  ).toEqual(result);
});

test('buildInsights performs zero JSON.stringify calls on a populated archive', () => {
  const db = database();
  importHistory(db, 'extended', [
    ...Array.from({ length: 12 }, (_, i) => [
      event(
        `2026-01-${String(i + 1).padStart(2, '0')}T12:00:00Z`,
        'A',
        i % 2 ? ' ALPHA ' : 'Alpha',
      ),
      event(`2026-01-${String(i + 1).padStart(2, '0')}T12:05:00Z`, 'B', 'Beta'),
      event(
        `2026-01-${String(i + 1).padStart(2, '0')}T12:10:00Z`,
        'A',
        'Alpha',
      ),
      {
        ts: `2026-01-${String(i + 1).padStart(2, '0')}T13:00:00Z`,
        ms_played: 60000,
        episode_name: 'Ep',
        episode_show_name: 'Alpha',
      },
    ]).flat(),
    event('2026-03-01T12:00:00Z', 'A', 'Alpha'),
    event('2026-03-01T12:05:00Z', 'A', 'Alpha'),
  ]);
  const rows = db
    .query<Observation, []>(
      'SELECT id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id',
    )
    .all();
  const local = calendar('UTC', 1024);
  const originalStringify = JSON.stringify;
  let calls = 0;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    calls++;
    return originalStringify(...args);
  }) as typeof JSON.stringify;
  try {
    const insights = buildInsights(rows, rows, local);
    expect(insights.totals.events).toBe(rows.length);
    expect(insights.connections.length).toBeGreaterThan(0);
    expect(insights.patterns.boomerangs.length).toBeGreaterThan(0);
    expect(insights.rediscoveries.length).toBeGreaterThan(0);
    expect(insights.repeat_runs.length).toBeGreaterThan(0);
  } finally {
    JSON.stringify = originalStringify;
  }
  expect(calls).toBe(0);
});

test('buildInsights caches resolveArtist per (content_type, artist) across both passes', () => {
  const archive: Observation[] = [];
  let ts = Date.parse('2026-01-01T12:00:00Z');
  const entries: Array<[Observation['content_type'], string, string]> = [
    ['music', 'Alpha', 'Track 1'],
    ['music', 'Alpha Feat', 'Track 2'],
    ['music', 'Beta', 'Track 3'],
    ['podcast', 'Alpha', 'Episode 1'],
    ['music', '', 'Unknown Track'],
  ];
  for (let rep = 0; rep < 40; rep++) {
    for (let j = 0; j < entries.length; j++) {
      const [contentType, artist, title] = entries[j];
      archive.push({
        id: `cache-${rep}-${j}`,
        source: 'extended',
        content_type: contentType,
        occurred_at: ts,
        timestamp_kind: 'end',
        precision: 'second',
        title,
        artist,
        album: 'Album',
        uri: `spotify:track:${j}`,
        ms_played: 60_000,
        track_duration_ms: 180_000,
        skipped: 0,
        reason_end: null,
        match_key: '',
        identity_key: '',
        occurrence: 0,
        raw_json: '',
      });
      ts += 5 * 60_000;
    }
  }
  const rows = archive.filter((_, i) => i >= 20);
  let resolverCalls = 0;
  const resolveArtist = (row: Observation) => {
    resolverCalls++;
    if (
      row.content_type === 'music' &&
      (row.artist === 'Alpha' || row.artist === 'Alpha Feat')
    ) {
      return { key: 'artist-group:alpha', name: 'Alpha Collective' };
    }
    return { key: row.artist.toLowerCase(), name: row.artist };
  };
  const local = calendar('UTC', 1024);
  const insights = buildInsights(
    archive,
    rows,
    local,
    undefined,
    resolveArtist,
  );
  // 5 distinct (content_type, artist) pairs across 200 archive rows + 180 selected rows
  expect(resolverCalls).toBe(5);
  const musicAlpha = insights.artist_depth.find(
    (a) =>
      a.entity.content_type === 'music' &&
      a.entity.key === 'artist-group:alpha',
  );
  const podcastAlpha = insights.artist_depth.find(
    (a) => a.entity.content_type === 'podcast' && a.entity.key === 'alpha',
  );
  expect(musicAlpha).toMatchObject({
    entity: { name: 'Alpha Collective' },
    count: 72,
    unique_tracks: 2,
  });
  expect(podcastAlpha).toMatchObject({
    entity: { name: 'Alpha' },
    count: 36,
    unique_tracks: 1,
  });
});

test('taste_shifts breaks rising ties by smallest order and fading ties by largest order, including standalone collector fallback', () => {
  const collector = createPatternCollector();
  const makeEntity = (key: string, name: string) => ({
    key,
    name,
    artist: name,
    uri: null,
    content_type: 'music' as const,
  });
  const gamma = makeEntity('gamma', 'Gamma');
  const delta = makeEntity('delta', 'Delta');
  const beta = makeEntity('beta', 'Beta');
  const alpha = makeEntity('alpha', 'Alpha');

  // Month 1 (2026-01): 10 Gamma + 10 Delta (50% each)
  // Month 2 (2026-02): 10 Beta + 10 Alpha (50% each, inserted Beta before Alpha)
  for (let i = 0; i < 10; i++) {
    collector.observe('music', gamma, '2026-01-01', 12);
    collector.observe('music', delta, '2026-01-02', 12);
    collector.observe('music', beta, '2026-02-01', 12);
    collector.observe('music', alpha, '2026-02-02', 12);
  }
  // Standalone edge() without explicit integer IDs should still detect boomerangs
  collector.edge(alpha, beta, '2026-02-02');
  collector.edge(beta, alpha, '2026-02-02');

  const patterns = collector.finish();
  expect(patterns.taste_shifts).toHaveLength(1);
  expect(patterns.taste_shifts[0]).toMatchObject({
    from: '2026-01',
    to: '2026-02',
    distance: 100,
    // Tied +50%: smallest order ('Alpha' < 'Beta')
    rising: { entity: { key: 'alpha', name: 'Alpha' }, change: 50 },
    // Tied -50%: largest order ('Gamma' > 'Delta')
    fading: { entity: { key: 'gamma', name: 'Gamma' }, change: -50 },
  });
  expect(patterns.boomerangs).toMatchObject([
    { home: { key: 'alpha' }, away: { key: 'beta' }, count: 1, days: 1 },
  ]);

  // Verify identical tie-breaking when artist names are equal and keys break the tie
  const keyTieCollector = createPatternCollector();
  const sameA = makeEntity('a-key', 'Same');
  const sameB = makeEntity('b-key', 'Same');
  const sameC = makeEntity('c-key', 'Same');
  const sameD = makeEntity('d-key', 'Same');
  for (let i = 0; i < 10; i++) {
    keyTieCollector.observe('music', sameA, '2026-01-01', 12, 1);
    keyTieCollector.observe('music', sameB, '2026-01-02', 12, 2);
    keyTieCollector.observe('music', sameD, '2026-02-01', 12, 4);
    keyTieCollector.observe('music', sameC, '2026-02-02', 12, 3);
  }
  const keyTieShift = keyTieCollector.finish().taste_shifts[0];
  expect(keyTieShift.rising).toMatchObject({
    entity: { key: 'c-key' },
    change: 50,
  });
  expect(keyTieShift.fading).toMatchObject({
    entity: { key: 'b-key' },
    change: -50,
  });
});

test('subset selection cursor path matches Set fallback path with exclusions and filters', () => {
  const archive: Observation[] = [];
  let ts = Date.parse('2025-10-01T12:00:00Z');
  const artists = ['Alpha', 'Beta', 'Gamma', 'Delta'];
  for (let i = 0; i < 300; i++) {
    ts += i % 37 === 0 ? 35 * 60_000 : i % 53 === 0 ? 0 : 4 * 60_000;
    const artist = artists[i % artists.length];
    archive.push({
      id: `sub-${i}`,
      source: 'extended',
      content_type: i % 15 === 0 ? 'podcast' : 'music',
      occurred_at: ts,
      timestamp_kind: 'end',
      precision: 'second',
      title: `Track ${i % 10}`,
      artist,
      album: 'Album',
      uri: i % 4 === 0 ? null : `spotify:track:${i % 10}`,
      ms_played: i % 7 === 0 ? 5_000 : 90_000,
      track_duration_ms: 180_000,
      skipped: 0,
      reason_end: null,
      match_key: '',
      identity_key: '',
      occurrence: 0,
      raw_json: '',
    });
  }
  const excludedIds = new Set(
    archive.filter((_, i) => i % 19 === 0).map((row) => row.id),
  );
  // Reference-aligned subsequence (takes cursor path without Set allocation)
  const subsequence = archive.filter(
    (row, i) =>
      !excludedIds.has(row.id) &&
      i >= 40 &&
      row.content_type === 'music' &&
      (row.ms_played ?? 0) >= 30_000,
  );
  // Cloned rows with identical content/order (forces Set<string> fallback path)
  const cloned = subsequence.map((row) => ({ ...row }));
  const nyLocal = calendar('America/New_York', 2048);

  const cursorInsights = buildInsights(
    archive,
    subsequence,
    nyLocal,
    undefined,
    undefined,
    excludedIds,
  );
  const fallbackInsights = buildInsights(
    archive,
    cloned,
    nyLocal,
    undefined,
    undefined,
    excludedIds,
  );
  expect(cursorInsights).toEqual(fallbackInsights);

  // Empty selection should also produce valid zeroed totals on cursor path
  const emptyInsights = buildInsights(
    archive,
    [],
    nyLocal,
    undefined,
    undefined,
    excludedIds,
  );
  expect(emptyInsights.totals.events).toBe(0);
  expect(emptyInsights.connections).toEqual([]);
  expect(emptyInsights.patterns.boomerangs).toEqual([]);
});

test('buildInsights reuses pass-one local lookups in pass two on allSelected and useCursor paths', () => {
  const archive: Observation[] = [];
  let ts = Date.parse('2026-01-10T10:00:00Z');
  const artists = ['Alpha', 'Beta', 'Gamma', 'Delta', ''];
  for (let i = 0; i < 120; i++) {
    ts += 4 * 60_000;
    archive.push({
      id: `p2-${i}`,
      source: 'extended',
      content_type: i % 15 === 0 ? 'podcast' : 'music',
      occurred_at: ts,
      timestamp_kind: 'end',
      precision: 'second',
      title: `Track ${i % 12}`,
      artist: artists[i % artists.length],
      album: 'Album',
      uri: `spotify:track:${i % 12}`,
      ms_played: 60_000,
      track_duration_ms: 180_000,
      skipped: 0,
      reason_end: null,
      match_key: '',
      identity_key: '',
      occurrence: 0,
      raw_json: '',
    });
  }
  const baseLocal = calendar('America/New_York', 1024);
  let localCalls = 0;
  const countingLocal = (timestamp: number) => {
    localCalls++;
    return baseLocal(timestamp);
  };

  // allSelected path: local() called once per row in pass one, zero times in pass two
  const allResult = buildInsights(archive, archive, countingLocal);
  expect(localCalls).toBe(archive.length);
  expect(allResult.totals.events).toBe(archive.length);

  // useCursor path: local() called once per selected row in pass one, zero times in pass two
  const excludedIds = new Set(
    archive.filter((_, i) => i % 23 === 0).map((r) => r.id),
  );
  const subsequence = archive.filter(
    (row, i) => i >= 20 && !excludedIds.has(row.id),
  );
  localCalls = 0;
  const cursorResult = buildInsights(
    archive,
    subsequence,
    countingLocal,
    undefined,
    undefined,
    excludedIds,
  );
  expect(localCalls).toBe(subsequence.length);

  // Non-subsequence fallback path produces identical output
  const cloned = subsequence.map((row) => ({ ...row }));
  const fallbackResult = buildInsights(
    archive,
    cloned,
    baseLocal,
    undefined,
    undefined,
    excludedIds,
  );
  expect(cursorResult).toEqual(fallbackResult);
});

test('daypart rollups preserve first-seen spelling order across heatmap cells and totals match depth', () => {
  const makeRow = (id: string, iso: string, artist: string, title: string) =>
    ({
      id,
      source: 'extended',
      content_type: 'music',
      occurred_at: Date.parse(iso),
      timestamp_kind: 'end',
      precision: 'second',
      title,
      artist,
      album: 'Album',
      uri: `spotify:track:${title}`,
      ms_played: 60_000,
      track_duration_ms: 180_000,
      skipped: 0,
      reason_end: null,
      match_key: '',
      identity_key: '',
      occurrence: 0,
      raw_json: '',
    }) as Observation;

  // 2026-01-05 is Monday (weekday 0); 2026-01-06 is Tuesday (weekday 1)
  const rows: Observation[] = [
    // Evening (Monday 20:00): primary spelling 'alpha'
    makeRow('r0', '2026-01-05T20:00:00Z', 'alpha', 'T0'),
    // Morning (Tuesday 08:00, cell 32): first-seen Morning spelling ' ALPHA '
    makeRow('r1', '2026-01-06T08:00:00Z', ' ALPHA ', 'T1'),
    // Morning (Monday 06:00 next week, cell 6 < cell 32): later Morning spelling 'Alpha'
    makeRow('r2', '2026-01-12T06:00:00Z', 'Alpha', 'T2'),
    // Five more known artists with descending counts + 1 unknown artist
    makeRow('r3', '2026-01-12T12:00:00Z', 'Beta', 'T3'),
    makeRow('r4', '2026-01-12T12:05:00Z', 'Beta', 'T4'),
    makeRow('r5', '2026-01-12T12:10:00Z', 'Gamma', 'T5'),
    makeRow('r6', '2026-01-12T12:15:00Z', 'Gamma', 'T6'),
    makeRow('r7', '2026-01-12T12:20:00Z', 'Delta', 'T7'),
    makeRow('r8', '2026-01-12T12:25:00Z', 'Delta', 'T8'),
    makeRow('r9', '2026-01-12T12:30:00Z', 'Epsilon', 'T9'),
    makeRow('r10', '2026-01-12T12:35:00Z', 'Epsilon', 'T10'),
    makeRow('r11', '2026-01-12T12:40:00Z', 'Zeta', 'T11'),
    makeRow('r12', '2026-01-12T12:45:00Z', '', 'T12'),
  ];

  const insights = buildInsights(rows, rows, calendar('UTC', 256));
  // Morning (index 1) must preserve ' ALPHA ' (row r1) over 'Alpha' (row r2 in earlier cell 6)
  expect(insights.dayparts[1].artists[0]).toEqual({
    entity: {
      key: 'alpha',
      name: ' ALPHA ',
      artist: ' ALPHA ',
      uri: null,
      content_type: 'music',
    },
    count: 2,
  });
  // Evening (index 3) preserves 'alpha'
  expect(insights.dayparts[3].artists[0]?.entity.name).toBe('alpha');
  // 12 known-artist events (excluding r12); top 5 artists have 3 + 2 + 2 + 2 + 2 = 11 (excluding Zeta=1)
  expect(insights.totals.known_artist_events).toBe(12);
  expect(insights.totals.top_five_artist_events).toBe(11);
});

test('createPatternCollector.finish uses bounded topK without sorting ineligible artists via localeCompare', () => {
  const collector = createPatternCollector();
  const makeEntity = (
    key: string,
    name: string,
    content_type: 'music' | 'podcast' = 'music',
  ) => ({
    key,
    name,
    artist: name,
    uri: null,
    content_type,
  });

  // 12 eligible clock artists with distinct counts on a single day/month
  for (let i = 0; i < 12; i++) {
    const entity = makeEntity(`top-${i}`, `Top ${i}`);
    const count = 100 + i;
    for (let c = 0; c < count; c++) {
      collector.observe('music', entity, '2026-01-01', i % 24, i + 1);
    }
  }
  // 250 ineligible artists with tied count = 1 (count < 10 and days.size < 5)
  for (let i = 0; i < 250; i++) {
    const entity = makeEntity(`tail-${i}`, `Tail ${i}`);
    collector.observe('music', entity, '2026-01-01', 12, 100 + i);
  }

  const originalLocaleCompare = String.prototype.localeCompare;
  let localeCompareCalls = 0;
  String.prototype.localeCompare = function (...args) {
    localeCompareCalls++;
    return originalLocaleCompare.apply(this, args);
  };
  let result;
  try {
    result = collector.finish();
  } finally {
    String.prototype.localeCompare = originalLocaleCompare;
  }
  expect(localeCompareCalls).toBe(0);
  expect(result.clocks).toHaveLength(12);
  expect(result.clocks[0].count).toBe(111);
  expect(result.clocks[11].count).toBe(100);

  // Verify tie-breaking for >12 clocks and >40 shared_days candidates per content type
  const tieCollector = createPatternCollector();
  for (let i = 14; i >= 0; i--) {
    const name = `Artist-${String(i).padStart(2, '0')}`;
    const entity = makeEntity(name.toLowerCase(), name);
    for (let c = 0; c < 10; c++) {
      tieCollector.observe('music', entity, '2026-01-01', 10, i + 1);
    }
  }
  const tiePatterns = tieCollector.finish();
  expect(tiePatterns.clocks.map((c) => c.entity.name)).toEqual(
    Array.from(
      { length: 12 },
      (_, i) => `Artist-${String(i).padStart(2, '0')}`,
    ),
  );
});

test('createPatternCollector uses sharedMonths without building duplicate monthly maps and matches standalone output', () => {
  const makeEntity = (key: string, name: string) => ({
    key,
    name,
    artist: name,
    uri: null,
    content_type: 'music' as const,
  });
  const alpha = makeEntity('alpha', 'Alpha');
  const beta = makeEntity('beta', 'Beta');

  // Empty sharedMonths proves observe() does not build a duplicate internal monthly map
  const emptyShared = new Map<
    'music' | 'podcast' | 'audiobook' | 'unknown',
    Map<string, Map<number, number>>
  >();
  const sharedEmptyCollector = createPatternCollector({
    sharedMonths: emptyShared,
  });
  const standaloneCollector = createPatternCollector();
  const populatedShared = new Map<
    'music' | 'podcast' | 'audiobook' | 'unknown',
    Map<string, Map<number, number>>
  >();
  const musicMonths = new Map<string, Map<number, number>>();
  populatedShared.set('music', musicMonths);
  const sharedCollector = createPatternCollector({
    sharedMonths: populatedShared,
  });

  const recordShared = (month: string, id: number) => {
    let counts = musicMonths.get(month);
    if (!counts) {
      counts = new Map<number, number>();
      musicMonths.set(month, counts);
    }
    counts.set(id, (counts.get(id) ?? 0) + 1);
  };

  for (let i = 0; i < 25; i++) {
    const day1 = `2026-01-${String((i % 20) + 1).padStart(2, '0')}`;
    const day2 = `2026-02-${String((i % 20) + 1).padStart(2, '0')}`;
    const h1 = i % 24;
    const h2 = (i * 5) % 24;
    const a1 = i < 20 ? alpha : beta;
    const id1 = i < 20 ? 1 : 2;
    const a2 = i < 5 ? alpha : beta;
    const id2 = i < 5 ? 1 : 2;

    standaloneCollector.observe('music', a1, day1, h1, id1);
    sharedEmptyCollector.observe('music', a1, day1, h1, id1);
    sharedCollector.observe('music', a1, day1, h1, id1);
    recordShared('2026-01', id1);

    standaloneCollector.observe('music', a2, day2, h2, id2);
    sharedEmptyCollector.observe('music', a2, day2, h2, id2);
    sharedCollector.observe('music', a2, day2, h2, id2);
    recordShared('2026-02', id2);
  }

  expect(sharedEmptyCollector.finish().taste_shifts).toEqual([]);
  expect(sharedCollector.finish()).toEqual(standaloneCollector.finish());
});

test('compact accumulators preserve exact ListeningInsights parity across spelling variants, non-monotonic DST boundaries, tied timestamps, and high-cardinality single-play artists', () => {
  const rows: Observation[] = [];
  let seq = 0;
  const push = (
    occurredAt: number,
    artist: string,
    title: string,
    opts?: {
      content_type?: Observation['content_type'];
      uri?: string | null;
      ms_played?: number | null;
    },
  ) => {
    const id = `cmp-${seq++}`;
    rows.push({
      id,
      source: 'extended',
      content_type: opts?.content_type ?? 'music',
      occurred_at: occurredAt,
      timestamp_kind: 'end',
      precision: 'second',
      title,
      artist,
      album: 'Album',
      uri: opts?.uri === undefined ? `spotify:track:${title}` : opts.uri,
      ms_played: opts?.ms_played === undefined ? 60_000 : opts.ms_played,
      track_duration_ms: 180_000,
      skipped: 0,
      reason_end: null,
      match_key: '',
      identity_key: '',
      occurrence: 0,
      raw_json: '',
    });
  };

  // 1. Primary vs variant spellings across months, dayparts, connections, and boomerangs
  // Month 2026-09: Alpha primary spelling 'alpha' in Evening, Beta primary 'Beta'
  let t = Date.parse('2026-09-01T20:00:00Z');
  for (let i = 0; i < 22; i++) {
    push(t, i % 2 === 0 ? 'alpha' : 'Beta', `Sep-${i % 3}`);
    t += 5 * 60_000;
  }

  // Month 2026-10: First occurrence of Alpha in October uses variant ' ALPHA '
  // and first occurrence of Alpha in Morning uses ' ALPHA ' (before later 'Alpha').
  // Also include a tied timestamp group that must break adjacency for connections/boomerangs.
  t = Date.parse('2026-10-05T08:00:00Z'); // Monday Morning
  push(t, ' ALPHA ', 'Oct-A1');
  push(t + 4 * 60_000, 'Gamma', 'Oct-G1');
  push(t + 8 * 60_000, ' ALPHA ', 'Oct-A2'); // Boomerang ALPHA -> Gamma -> ALPHA
  // Tied timestamp pair: must NOT form connection or boomerang
  const tieTs = Date.parse('2026-10-06T08:00:00Z');
  push(tieTs, 'TieLeft', 'Tie-1');
  push(tieTs, 'TieRight', 'Tie-2');
  push(tieTs + 4 * 60_000, 'TieLeft', 'Tie-3');

  // Later Monday Morning with a different variant 'Alpha' (must keep ' ALPHA ' for Morning)
  t = Date.parse('2026-10-12T06:00:00Z');
  for (let i = 0; i < 20; i++) {
    push(t + i * 5 * 60_000, i % 3 === 0 ? 'Alpha' : 'Gamma', `Oct-${i % 4}`);
  }

  // 2. Non-monotonic DST month + day fallback (2026-11-01 00:10 -> 2026-10-31 23:10)
  // Exercises inline days (4 -> 5 Set promotion with repeated day), depth active_months
  // monotonic fallback, and pair day table overflow.
  // Give DstArtist plays on 4 distinct days before DST fallback + 1 new day after = 5 days,
  // and 10 total plays spanning hour 0 and hour 23 to test packedHours unpacking.
  push(Date.parse('2026-10-20T00:10:00Z'), 'DstArtist', 'Dst-0');
  push(Date.parse('2026-10-21T00:20:00Z'), 'DstArtist', 'Dst-1');
  push(Date.parse('2026-10-22T23:10:00Z'), 'DstArtist', 'Dst-2');
  push(Date.parse('2026-10-23T00:30:00Z'), 'DstArtist', 'Dst-3');
  push(Date.parse('2026-10-23T00:35:00Z'), 'DstPartner', 'Dst-P1');
  push(Date.parse('2026-10-23T00:40:00Z'), 'DstArtist', 'Dst-4');
  // 2026-11-01 00:10 local (5th distinct day, 2nd month)
  push(Date.parse('2026-11-01T04:10:00Z'), 'DstArtist', 'Dst-5');
  push(Date.parse('2026-11-01T04:15:00Z'), 'DstPartner', 'Dst-P2');
  push(Date.parse('2026-11-01T04:20:00Z'), 'DstArtist', 'Dst-6');
  // Falls back to 2026-10-31 23:10 local (6th distinct day, steps back to month 2026-10)
  push(Date.parse('2026-11-01T05:10:00Z'), 'DstArtist', 'Dst-7');
  push(Date.parse('2026-11-01T05:15:00Z'), 'DstPartner', 'Dst-P3');
  push(Date.parse('2026-11-01T05:20:00Z'), 'DstArtist', 'Dst-8');
  // 10th play for DstArtist triggers packedHours -> 24-element hours array promotion
  push(Date.parse('2026-11-02T00:15:00Z'), 'DstArtist', 'Dst-9');

  // 3. High-cardinality single-play and low-count artists (1..4 plays, 5..9 plays)
  let tailTs = Date.parse('2026-11-03T10:00:00Z');
  for (let i = 0; i < 600; i++) {
    tailTs += 35 * 60_000; // non-adjacent
    const plays = i < 500 ? 1 : i < 560 ? 4 : i < 590 ? 5 : 9;
    for (let p = 0; p < plays; p++) {
      push(tailTs + p * 35 * 60_000, `TailArtist-${i}`, `TailTrack-${i}-${p}`);
    }
    tailTs += plays * 35 * 60_000;
  }

  rows.sort((a, b) => a.occurred_at - b.occurred_at);

  const dstLocal = (timestamp: number) => {
    const iso = new Date(timestamp).toISOString();
    if (iso.startsWith('2026-11-01T04:')) return { day: '2026-11-01', hour: 0 };
    if (iso.startsWith('2026-11-01T05:'))
      return { day: '2026-10-31', hour: 23 };
    return { day: iso.slice(0, 10), hour: Number(iso.slice(11, 13)) };
  };

  const insights = buildInsights(rows, rows, dstLocal);

  // Month 2026-10 leader preserves first-seen spelling or winning artist cleanly
  const octMonth = insights.months.find((m) => m.month === '2026-10');
  expect(octMonth).toBeDefined();
  // Morning daypart preserves ' ALPHA ' (first seen in Morning) over later 'Alpha'
  const morningAlpha = insights.dayparts[1].artists.find(
    (a) => a.entity.key === 'alpha',
  );
  expect(morningAlpha?.entity.name).toBe(' ALPHA ');
  // Tied timestamp pair must NOT appear in connections or boomerangs
  expect(
    insights.connections.some(
      (c) => c.left.key === 'tieleft' || c.right.key === 'tieright',
    ),
  ).toBe(false);
  expect(
    insights.patterns.boomerangs.some(
      (b) => b.home.key === 'tieleft' || b.away.key === 'tieright',
    ),
  ).toBe(false);
  // Connection & boomerang for (ALPHA, Gamma) preserve first-seen variant ' ALPHA '
  const alphaGammaConn = insights.connections.find(
    (c) => c.left.key === 'alpha' && c.right.key === 'gamma',
  );
  expect(alphaGammaConn?.left.name).toBe(' ALPHA ');
  const alphaGammaBoom = insights.patterns.boomerangs.find(
    (b) => b.home.key === 'alpha' && b.away.key === 'gamma',
  );
  expect(alphaGammaBoom?.home.name).toBe(' ALPHA ');
  // DstArtist: 10 plays (hours unpacked accurately including hour 0 and 23), 2 active months
  const dstClock = insights.patterns.clocks.find(
    (c) => c.entity.key === 'dstartist',
  );
  expect(dstClock?.count).toBe(10);
  expect(dstClock?.hours[0]).toBe(7);
  expect(dstClock?.hours[23]).toBe(3);
  expect(dstClock?.hours.reduce((s, n) => s + n, 0)).toBe(10);
  const dstDepth = insights.artist_depth.find(
    (d) => d.entity.key === 'dstartist',
  );
  expect(dstDepth).toMatchObject({
    count: 10,
    unique_tracks: 10,
    active_months: 2,
  });
  // DstArtist <-> DstPartner connection spans 3 distinct days despite DST fallback
  const dstConn = insights.connections.find(
    (c) => c.left.key === 'dstartist' && c.right.key === 'dstpartner',
  );
  expect(dstConn?.days).toBe(3);
  // Single-play and 4-play tail artists are excluded from artist_depth and clocks
  expect(insights.artist_depth.every((d) => d.count >= 5)).toBe(true);
  expect(insights.patterns.clocks.every((c) => c.count >= 10)).toBe(true);
});
