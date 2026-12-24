import { afterEach, expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, readState, writeState } from '../../src/server/database';
import { exportBackup, importHistory } from '../../src/server/importer';
import {
  createAnalytics,
  getCoverage,
  parseFilters,
} from '../../src/server/analytics';
import {
  createTrackGroups,
  exportTrackGroups,
  restoreTrackGroups,
} from '../../src/server/track-groups';
import { createApp } from '../../src/server/http';
import * as catalogModule from '../../src/server/catalog';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { addExclusion } from '../../src/server/exclusions';
import { createLibrary, routeLibrary } from '../../src/server/routes/library';
import { routeReports } from '../../src/server/routes/reports';
import { createMetadataRankings } from '../../src/server/metadata-rankings';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createResultStore } from '../../src/server/analytics-cache/store';
import { AnalyticsError } from '../../src/server/analytics-cache/worker';
import {
  closeDatabases,
  event as baseEvent,
  memory,
} from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';

afterEach(closeDatabases);
const uri = (id: string) => `spotify:track:${id.repeat(22)}`;
const event = (
  id: string,
  minute: number,
  patch: Record<string, unknown> = {},
) =>
  baseEvent(Date.UTC(2026, 0, 1, 12, minute), 'Fatal', 'Pearl Jam', {
    ms_played: 60000,
    skipped: undefined,
    master_metadata_album_album_name: 'Lost Dogs',
    spotify_track_uri: uri(id),
    ...patch,
  });
const filters = parseFilters(new URLSearchParams());
const selection = (
  groups: ReturnType<typeof createTrackGroups>,
  indexes?: number[],
) => {
  const review = groups.review();
  return {
    revision: review.revision,
    groups: review.suggestions
      .filter((_, i) => !indexes || indexes.includes(i))
      .map((group) => ({
        key: group.key,
        members: group.members.map((m) => m.key),
      })),
  };
};

test('Fatal joins 150 + 65 events without changing observations, album totals or activity; undo restores identities', () => {
  const db = memory();
  const rows = [
    [150, 25235666, 'a'],
    [65, 12789640, 'b'],
  ].flatMap(([count, total, id]) =>
    Array.from({ length: Number(count) }, (_, i) =>
      event(String(id), (id === 'a' ? 0 : 150) + i, {
        ms_played:
          Math.floor(Number(total) / Number(count)) +
          (i === 0 ? Number(total) % Number(count) : 0),
      }),
    ),
  );
  importHistory(db, 'fatal.json', rows);
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db);
  const before = exportBackup(db);
  const beforeSummary = analytics.dashboard(filters).summary;
  expect(groups.review().suggestions).toHaveLength(1);
  expect(
    analytics.details(filters, 'album', 'pearl jam:lost dogs')!.tracks,
  ).toHaveLength(2);
  groups.join(selection(groups));
  const report = analytics.dashboard(filters);
  const habits = analytics.habits(filters);
  expect(report.summary).toEqual({ ...beforeSummary, unique_tracks: 1 });
  expect(report.tracks).toHaveLength(1);
  expect(report.tracks[0]).toMatchObject({
    key: uri('a'),
    uri: uri('a'),
    count: 215,
    measured_ms: 38025306,
  });
  expect(analytics.weeklyFavorites(filters)[0].count).toBe(215);
  expect(habits.insights.totals.unique_tracks).toBe(1);
  expect(habits.insights.totals.first_observed_tracks).toBe(1);
  expect(habits.insights.repeat_runs[0].count).toBe(215);
  expect(habits.insights.artist_depth[0].top_track_count).toBe(215);
  expect(analytics.details(filters, 'track', uri('b'))).toMatchObject({
    key: uri('a'),
    events: 215,
  });
  expect(
    analytics.details(filters, 'album', 'pearl jam:lost dogs')!.tracks[0].count,
  ).toBe(215);
  expect(
    analytics.details(filters, 'artist', 'pearl jam')!.tracks,
  ).toHaveLength(1);
  expect(
    analytics
      .history(filters, 0, 300)
      .items.filter((row) => row.uri === uri('b')),
  ).toHaveLength(65);
  expect(exportBackup(db).observations).toEqual(before.observations);
  expect(exportBackup(db).source_records).toEqual(before.source_records);
  groups.undo({ revision: groups.review().revision, key: uri('a') });
  expect(analytics.dashboard(filters).summary).toEqual(beforeSummary);
  expect(analytics.details(filters, 'track', uri('b'))!.events).toBe(65);
});

test('suggestions require exact nonempty artist/title/album names, preserve qualifiers, and reject conflicting ID evidence', () => {
  const db = memory();
  importHistory(db, 'names.json', [
    event('a', 0),
    event('b', 1, {
      master_metadata_track_name: ' fatal ',
      master_metadata_album_artist_name: 'PEARL JAM',
      master_metadata_album_album_name: ' LOST DOGS ',
    }),
    event('c', 2, { master_metadata_album_album_name: 'Lost Dogs - Deluxe' }),
    event('d', 3, { master_metadata_track_name: 'Fatal - Remastered' }),
    event('e', 4, { master_metadata_album_artist_name: 'Other Artist' }),
    event('f', 5, { master_metadata_album_album_name: null }),
    event('g', 6, { master_metadata_album_album_name: '' }),
    event('h', 7),
    event('h', 8, { master_metadata_album_album_name: 'Other album' }),
    event('i', 9, { spotify_track_uri: null }),
    event('j', 10, {
      master_metadata_track_name: null,
      episode_name: 'Fatal',
      episode_show_name: 'Pearl Jam',
    }),
    event('k', 11, { spotify_track_uri: 'spotify:track:invalid' }),
    event('l', 12, { master_metadata_album_artist_name: null }),
    event('m', 13, { master_metadata_album_artist_name: null }),
  ]);
  // Recent activity can retain an ID even when its title is missing.
  importHistory(
    db,
    'missing-titles.json',
    ['x', 'y'].map((id, i) => ({
      played_at: `2027-01-01T12:0${i}:00Z`,
      track: {
        uri: uri(id),
        artists: [{ name: 'Pearl Jam' }],
        album: { name: 'Lost Dogs' },
      },
    })),
  );
  const groups = createTrackGroups(db);
  expect(
    groups.review().suggestions.map((group) => group.members.map((m) => m.uri)),
  ).toEqual([[uri('a'), uri('b')]]);
  groups.join(selection(groups));
  expect(groups.review().suggestions).toHaveLength(0);
  expect(getCoverage(db).effective).toBe(16);
});

test('filters preserve unknown/zero/partial time; grouped discovery uses earlier members outside the selected range', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('a', 0, { ms_played: 0 }),
    event('b', 1, { ms_played: 1000 }),
    event('b', 2),
  ]);
  importHistory(db, 'later.json', [
    {
      played_at: '2026-03-01T12:00:00Z',
      track: {
        uri: uri('b'),
        name: 'Fatal',
        artists: [{ name: 'Pearl Jam' }],
        album: { name: 'Lost Dogs' },
        duration_ms: 200000,
      },
    },
  ]);
  const groups = createTrackGroups(db);
  const analytics = createAnalytics(db);
  groups.join(selection(groups));
  expect(analytics.dashboard(filters).summary).toMatchObject({
    events: 4,
    measured_events: 3,
    measured_ms: 61000,
  });
  expect(
    analytics.dashboard({ ...filters, minimum_ms: 30000 }).tracks[0].count,
  ).toBe(1);
  const march = {
    ...filters,
    range: 'custom' as const,
    from: '2026-03-01',
    to: '2026-03-01',
  };
  expect(analytics.details(march, 'track', uri('a'))).toMatchObject({
    events: 1,
    measured_events: 0,
    measured_ms: 0,
  });
  expect(analytics.habits(march).insights.totals.first_observed_tracks).toBe(0);
  expect(analytics.habits(march).insights.rediscoveries[0].entity.key).toBe(
    uri('a'),
  );
  // A later import never expands the group or assigns its album to older events.
  importHistory(db, 'other.json', [
    event('b', 10, { master_metadata_album_album_name: 'Compilation' }),
  ]);
  expect(
    analytics.details(filters, 'album', 'pearl jam:lost dogs')!.events,
  ).toBe(4);
  expect(
    analytics.details(filters, 'album', 'pearl jam:compilation')!.events,
  ).toBe(1);
});

test('bulk validation is atomic, stale selections fail, and removing a representative keeps remaining links valid', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2),
    event('d', 3, { master_metadata_track_name: 'Other' }),
    event('e', 4, { master_metadata_track_name: 'Other' }),
  ]);
  const groups = createTrackGroups(db);
  const input = selection(groups);
  expect(() =>
    groups.join({ ...input, groups: [...input.groups, input.groups[0]] }),
  ).toThrow('Overlapping');
  expect(exportTrackGroups(db)).toHaveLength(0);
  expect(() =>
    groups.join({
      ...input,
      groups: [...input.groups, { key: 'bad', members: [] }],
    }),
  ).toThrow();
  expect(exportTrackGroups(db)).toHaveLength(0);
  groups.join(input);
  expect(exportTrackGroups(db)).toHaveLength(2);
  expect(() => groups.join(input)).toThrow('archive changed');
  groups.undo({
    revision: groups.review().revision,
    key: uri('a'),
    uri: uri('a'),
  });
  expect(createAnalytics(db).details(filters, 'track', uri('c'))).toMatchObject(
    { key: uri('b'), events: 2 },
  );
  expect(createAnalytics(db).details(filters, 'track', uri('a'))!.events).toBe(
    1,
  );
  // The separated member becomes a suggestion; applying it remains explicit.
  expect(groups.review().suggestions[0].members).toHaveLength(3);
});

test('new matching IDs are suggested but never absorbed automatically; metadata never changes grouping', () => {
  const db = memory();
  importHistory(db, 'first.json', [event('a', 0), event('b', 1)]);
  const groups = createTrackGroups(db);
  groups.join(selection(groups));
  const before = JSON.stringify(createAnalytics(db).dashboard(filters));
  mergeCatalog(
    db,
    'track',
    'a'.repeat(22),
    { name: 'Different', album: 'Different album' },
    'spotify-api',
  );
  expect(JSON.stringify(createAnalytics(db).dashboard(filters))).toBe(before);
  importHistory(db, 'new.json', [event('c', 2)]);
  expect(exportTrackGroups(db)[0].members).toHaveLength(2);
  expect(groups.review().suggestions[0].members).toHaveLength(3);
  groups.join(selection(groups));
  expect(exportTrackGroups(db)[0].members).toHaveLength(3);
});

test('version 7 backups preserve grouping and raw data; old backups work; conflicts/malformed groups roll back', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2),
  ]);
  const groups = createTrackGroups(db);
  groups.join(selection(groups));
  const backup = exportBackup(db);
  expect(backup.version).toBe(9);
  const restored = memory();
  importHistory(restored, 'backup.json', backup);
  expect(exportTrackGroups(restored)).toEqual(backup.track_groups);
  expect(importHistory(restored, 'again.json', backup).already_imported).toBe(
    true,
  );
  expect(exportBackup(restored).observations).toEqual(backup.observations);
  const old = memory();
  importHistory(old, 'v4.json', {
    ...backup,
    version: 4,
    track_groups: undefined,
  });
  expect(exportTrackGroups(old)).toEqual([]);
  for (const track_groups of [
    undefined,
    [{ ...backup.track_groups[0], members: [uri('a'), uri('z')] }],
    [backup.track_groups[0], backup.track_groups[0]],
    [{ ...backup.track_groups[0], key: uri('b') }],
  ]) {
    const target = memory();
    expect(() =>
      importHistory(target, 'invalid.json', { ...backup, track_groups }),
    ).toThrow();
    expect(getCoverage(target).observations).toBe(0);
    expect(exportTrackGroups(target)).toEqual([]);
  }
  groups.undo({
    revision: groups.review().revision,
    key: uri('a'),
    uri: uri('c'),
  });
  const before = exportTrackGroups(db);
  const revision = readState(db, 'revision');
  expect(() => restoreTrackGroups(db, backup.track_groups)).toThrow('conflict');
  expect(exportTrackGroups(db)).toEqual(before);
  expect(readState(db, 'revision')).toBe(revision);
});

test('HTTP grouping is authenticated, rejects cross-origin writes, resolves member details and decorates original IDs', async () => {
  const db = memory();
  importHistory(db, 'tracks.json', [event('a', 0), event('b', 1)]);
  const base = 'http://127.0.0.1:3005';
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    headers?: Record<string, string>,
  ) =>
    new Request(base + path, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const protectedApp = createApp(db, { password: 'test', publicUrl: base });
  for (const method of ['GET', 'POST', 'DELETE'])
    expect(
      (await protectedApp.handle(request('/api/track-groups', method))).status,
    ).toBe(401);
  const app = createApp(db, { publicUrl: base });
  const input = selection(createTrackGroups(db));
  expect(
    (
      await app.handle(
        request('/api/track-groups', 'POST', input, {
          Origin: 'https://elsewhere.test',
        }),
      )
    ).status,
  ).toBe(403);
  expect(
    (await app.handle(request('/api/track-groups', 'POST', input))).status,
  ).toBe(200);
  const detail = await (
    await app.handle(
      request('/api/entity?kind=track&key=' + encodeURIComponent(uri('b'))),
    )
  ).json();
  expect(detail).toMatchObject({ key: uri('a'), events: 2 });
  expect(
    detail.grouping.members.map((member: { uri: string }) => member.uri),
  ).toEqual([uri('a'), uri('b')]);
  const unrelated = await (
    await app.handle(
      request('/api/track-groups?uri=' + encodeURIComponent(uri('c'))),
    )
  ).json();
  expect(unrelated.groups).toHaveLength(0);
  const review = await (await app.handle(request('/api/track-groups'))).json();
  expect(
    (
      await app.handle(
        request('/api/track-groups', 'DELETE', {
          revision: review.revision,
          key: uri('a'),
        }),
      )
    ).status,
  ).toBe(200);
});

test('findGroup returns null for ungrouped tracks without scanning, matches review() for grouped tracks, and uses fallback for excluded-only members', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0, { ms_played: 60000 }),
    event('a', 1, {
      ms_played: 90000,
      master_metadata_album_album_name: 'Lost Dogs',
    }),
    event('b', 2, { ms_played: 45000 }),
    event('c', 3, {
      master_metadata_track_name: 'Ungrouped',
      master_metadata_album_artist_name: 'Other Artist',
    }),
  ]);
  let providerCalls = 0;
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db, {
    statisticalEvents: () => {
      providerCalls++;
      return analytics.statisticalEvents();
    },
  });

  // Ungrouped track returns null immediately without reading statisticalEvents.
  expect(groups.findGroup(uri('c'))).toBeNull();
  expect(groups.findGroup('local:music:other artist:ungrouped')).toBeNull();
  expect(providerCalls).toBe(0);

  // Join a + b, then verify findGroup matches review().groups identically.
  groups.join(selection(groups));
  providerCalls = 0;
  const direct = groups.findGroup(uri('a'));
  expect(providerCalls).toBe(1);
  expect(direct).toEqual(
    groups.review().groups.find((group) => group.key === uri('a')) ?? null,
  );
  expect(direct).toMatchObject({
    key: uri('a'),
    name: 'Fatal',
    artist: 'Pearl Jam',
    album: 'Lost Dogs',
  });
  expect(direct!.members).toHaveLength(2);
  expect(direct!.members[0]).toMatchObject({
    uri: uri('a'),
    count: 2,
    measured_ms: 150000,
    measured_events: 2,
  });
  expect(direct!.members[1]).toMatchObject({
    uri: uri('b'),
    count: 1,
    measured_ms: 45000,
    measured_events: 1,
  });

  // Excluding member b's only play exercises fallback(uri) and matches review().
  addExclusion(db, { kind: 'track', key: uri('b') });
  const freshAnalytics = createAnalytics(db);
  const freshGroups = createTrackGroups(db, {
    statisticalEvents: freshAnalytics.statisticalEvents,
  });
  const withFallback = freshGroups.findGroup(uri('a'));
  expect(withFallback).toEqual(
    freshGroups.review().groups.find((group) => group.key === uri('a')) ?? null,
  );
  expect(withFallback!.members[1]).toMatchObject({
    key: uri('b'),
    uri: uri('b'),
    name: 'Fatal',
    artist: 'Pearl Jam',
    album: 'Lost Dogs',
    count: 0,
    measured_ms: 0,
    measured_events: 0,
    first_observed: '',
  });
});

test('GET /api/entity?kind=track uses findGroup without calling trackGroups.review()', async () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2, { master_metadata_track_name: 'Solo' }),
  ]);
  const setupGroups = createTrackGroups(db);
  setupGroups.join(selection(setupGroups));

  const analytics = createAnalytics(db);
  const catalog = createCatalog(db);
  const library = createLibrary(db, catalog, {
    statisticalEvents: analytics.statisticalEvents,
  });
  let reviewCalls = 0;
  let findGroupCalls = 0;
  const spiedTrackGroups = {
    ...library.trackGroups,
    review: () => {
      reviewCalls++;
      return library.trackGroups.review();
    },
    findGroup: (groupKey: string) => {
      findGroupCalls++;
      return library.trackGroups.findGroup(groupKey);
    },
  };
  const services = {
    analytics,
    catalog,
    artists: library.artists,
    trackGroups: spiedTrackGroups,
    decorateGroup: library.decorateGroup,
    metadataRankings: createMetadataRankings(db, analytics),
  };

  const base = 'http://127.0.0.1:3005';
  const ungroupedUrl = new URL(
    '/api/entity?kind=track&key=' + encodeURIComponent(uri('c')),
    base,
  );
  const ungroupedRes = routeReports(
    new Request(ungroupedUrl),
    ungroupedUrl,
    services,
  )!;
  expect((await ungroupedRes.json()).grouping).toBeNull();

  const groupedUrl = new URL(
    '/api/entity?kind=track&key=' + encodeURIComponent(uri('b')),
    base,
  );
  const groupedRes = routeReports(
    new Request(groupedUrl),
    groupedUrl,
    services,
  )!;
  const groupedBody = await groupedRes.json();
  expect(groupedBody.grouping.key).toBe(uri('a'));
  expect(
    groupedBody.grouping.members.map((m: { uri: string }) => m.uri),
  ).toEqual([uri('a'), uri('b')]);

  expect(reviewCalls).toBe(0);
  expect(findGroupCalls).toBe(2);
});

test('createCalculator shares analytics.statisticalEvents with createTrackGroups for zero redundant effective_events scans', async () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2, { master_metadata_track_name: 'Other' }),
    event('d', 3, { master_metadata_track_name: 'Other' }),
  ]);
  const tg = createTrackGroups(db);
  tg.join(selection(tg, [0]));

  const calculate = createCalculator(db);
  const base = 'http://127.0.0.1:3005';

  // Warm the calculator's analytics snapshot with /api/report.
  await calculate(calculationFor(new URL('/api/report', base))!, Date.now());

  const queries = instrumentQueries(db, {
    predicates: {
      effectiveScans: (sql) => sql.includes('FROM effective_events'),
    },
  });

  try {
    const entityRes = await calculate(
      calculationFor(
        new URL(
          '/api/entity?kind=track&key=' + encodeURIComponent(uri('b')),
          base,
        ),
      )!,
      Date.now(),
    );
    expect(entityRes.status).toBe(200);
    expect(queries.counts.effectiveScans).toBe(0);

    const groupsRes = await calculate(
      calculationFor(new URL('/api/track-groups', base))!,
      Date.now(),
    );
    expect(groupsRes.status).toBe(200);
    expect(queries.counts.effectiveScans).toBe(0);
    const body = JSON.parse(new TextDecoder().decode(groupsRes.bytes));
    expect(body.groups).toHaveLength(1);
    expect(body.suggestions).toHaveLength(1);
  } finally {
    queries.restore();
  }
});

test('GET /api/track-groups routes through analytics cache, canonicalizes uri, invalidates on mutations and catalog updates, and runs off-thread', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'track-groups-worker-'));
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  const analyticsService = createAnalyticsService(db, { databasePath: path });
  try {
    importHistory(db, 'tracks.json', [
      event('a', 0),
      event('b', 1),
      event('c', 2, { master_metadata_track_name: 'Other' }),
      event('d', 3, { master_metadata_track_name: 'Other' }),
    ]);
    const base = 'http://127.0.0.1:3005';
    const app = createApp(db, { publicUrl: base, analyticsService });

    const cold = await app.handle(new Request(`${base}/api/track-groups`));
    expect(cold.status).toBe(200);
    expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
    const coldText = await cold.text();

    // Extra ignored dashboard params hit the same canonical cache entry.
    const warm = await app.handle(
      new Request(
        `${base}/api/track-groups?timezone=America/New_York&range=30d&content=all`,
      ),
    );
    expect(warm.status).toBe(200);
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(await warm.text()).toBe(coldText);

    // Filtered ?uri= caches separately and returns only matching suggestions/groups.
    const filteredCold = await app.handle(
      new Request(
        `${base}/api/track-groups?uri=${encodeURIComponent(uri('a'))}`,
      ),
    );
    expect(filteredCold.headers.get('X-Analytics-Cache')).toBe('miss');
    const filteredBody = await filteredCold.json();
    expect(filteredBody.suggestions).toHaveLength(1);
    expect(filteredBody.suggestions[0].members[0].uri).toBe(uri('a'));

    const filteredWarm = await app.handle(
      new Request(
        `${base}/api/track-groups?uri=${encodeURIComponent(uri('a'))}`,
      ),
    );
    expect(filteredWarm.headers.get('X-Analytics-Cache')).toBe('hit');

    // Catalog updates invalidate cached /api/track-groups responses.
    mergeCatalog(
      db,
      'track',
      'a'.repeat(22),
      { name: 'Fatal', image: 'https://i.scdn.co/image/cover' },
      'spotify-api',
    );
    const afterCatalog = await app.handle(
      new Request(
        `${base}/api/track-groups?uri=${encodeURIComponent(uri('a'))}`,
      ),
    );
    expect(afterCatalog.headers.get('X-Analytics-Cache')).toBe('miss');
    const afterCatalogBody = await afterCatalog.json();
    expect(afterCatalogBody.suggestions[0].members[0].catalog.image).toBe(
      'https://i.scdn.co/image/cover',
    );

    // POST /api/track-groups invalidates the cache via revision bump.
    const parsed = JSON.parse(coldText);
    const postRes = await app.handle(
      new Request(`${base}/api/track-groups`, {
        method: 'POST',
        body: JSON.stringify({
          revision: parsed.revision,
          groups: [
            {
              key: parsed.suggestions[0].key,
              members: parsed.suggestions[0].members.map(
                (m: { key: string }) => m.key,
              ),
            },
          ],
        }),
      }),
    );
    expect(postRes.status).toBe(200);

    const afterJoin = await app.handle(new Request(`${base}/api/track-groups`));
    expect(afterJoin.headers.get('X-Analytics-Cache')).toBe('miss');
    const afterJoinBody = await afterJoin.json();
    expect(afterJoinBody.groups).toHaveLength(1);
    expect(afterJoinBody.suggestions).toHaveLength(1);

    // File-backed worker keeps /api/health responsive during /api/track-groups.
    const reviewReq = app.handle(new Request(`${base}/api/track-groups`));
    const healthRes = await Promise.race([
      app.handle(new Request(`${base}/api/health`)),
      Bun.sleep(500).then(() => {
        throw new Error('HTTP blocked by GET /api/track-groups');
      }),
    ]);
    expect(healthRes.status).toBe(200);
    expect((await reviewReq).status).toBe(200);
  } finally {
    analyticsService.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/track-groups reuses cached snapshot off-thread without scanning effective_events on the main thread', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'track-groups-preload-'));
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  const analyticsService = createAnalyticsService(db, { databasePath: path });
  try {
    importHistory(db, 'tracks.json', [
      event('a', 0),
      event('b', 1),
      event('c', 2, { master_metadata_track_name: 'Other' }),
      event('d', 3, { master_metadata_track_name: 'Other' }),
    ]);
    const base = 'http://127.0.0.1:3005';
    const app = createApp(db, { publicUrl: base, analyticsService });

    const queries = instrumentQueries(db, {
      predicates: {
        mainThreadEffectiveEventQueries: (sql) =>
          sql.includes('FROM effective_events'),
      },
    });

    try {
      // Warm GET /api/track-groups and internal trackGroupReview() populate the analytics cache off-thread.
      const reviewRes = await app.handle(
        new Request(`${base}/api/track-groups`),
      );
      expect(reviewRes.status).toBe(200);
      expect(reviewRes.headers.get('X-Analytics-Cache')).toBe('miss');
      expect(queries.counts.mainThreadEffectiveEventQueries).toBe(0);
      const reviewBody = await reviewRes.json();
      expect(reviewBody.suggestions).toHaveLength(2);

      // Preload internal all=1 snapshot off-thread; catalog updates do not invalidate it.
      const preloaded = await analyticsService.trackGroupReview();
      expect(preloaded.suggestions).toHaveLength(2);
      expect(queries.counts.mainThreadEffectiveEventQueries).toBe(0);
      mergeCatalog(
        db,
        'track',
        'a'.repeat(22),
        { name: 'Fatal', image: 'https://i.scdn.co/image/cover' },
        'spotify-api',
      );
      const computationsAfterPreload = analyticsService.stats.computations;
      const hitsAfterPreload = analyticsService.stats.hits;

      // Warm POST /api/track-groups reuses the cached all=1 snapshot: 0 new computations, 0 main-thread scans.
      const first = reviewBody.suggestions[0];
      const warmPost = await app.handle(
        new Request(`${base}/api/track-groups`, {
          method: 'POST',
          body: JSON.stringify({
            revision: reviewBody.revision,
            groups: [
              {
                key: first.key,
                members: first.members.map((m: { key: string }) => m.key),
              },
            ],
          }),
        }),
      );
      expect(warmPost.status).toBe(200);
      expect(await warmPost.json()).toEqual({ joined: 1 });
      expect(queries.counts.mainThreadEffectiveEventQueries).toBe(0);
      expect(analyticsService.stats.computations).toBe(
        computationsAfterPreload,
      );
      expect(analyticsService.stats.hits).toBe(hitsAfterPreload + 1);

      // Cold POST /api/track-groups (after revision bump, without intervening GET)
      // still preloads off-thread in the worker with 0 main-thread effective_events scans.
      const second = reviewBody.suggestions[1];
      const coldPost = await app.handle(
        new Request(`${base}/api/track-groups`, {
          method: 'POST',
          body: JSON.stringify({
            revision: Number(readState(db, 'revision')),
            groups: [
              {
                key: second.key,
                members: second.members.map((m: { key: string }) => m.key),
              },
            ],
          }),
        }),
      );
      expect(coldPost.status).toBe(200);
      expect(await coldPost.json()).toEqual({ joined: 1 });
      expect(queries.counts.mainThreadEffectiveEventQueries).toBe(0);
      expect(exportTrackGroups(db)).toHaveLength(2);
    } finally {
      queries.restore();
    }
  } finally {
    analyticsService.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('trackGroups.join() uses matching preloaded snapshot without statisticalEvents and ignores stale revision or lineage', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2, { master_metadata_track_name: 'Other' }),
    event('d', 3, { master_metadata_track_name: 'Other' }),
  ]);
  const initialReview = createTrackGroups(db).review();
  const currentLineage = readState(db, 'revision_lineage') ?? undefined;

  let providerCalls = 0;
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db, {
    statisticalEvents: () => {
      providerCalls++;
      return analytics.statisticalEvents();
    },
  });

  // 1. Mismatched revision_lineage is ignored inside db.transaction() and cannot commit outdated suggestions.
  const bogusSuggestion = {
    key: 'bogus-suggestion-key',
    name: 'Bogus',
    artist: 'Pearl Jam',
    album: 'Lost Dogs',
    members: [
      {
        key: uri('a'),
        uri: uri('a'),
        name: 'Fatal',
        artist: 'Pearl Jam',
        album: 'Lost Dogs',
        count: 1,
        measured_ms: 60000,
        measured_events: 1,
        first_observed: '2026-01-01T12:00:00.000Z',
      },
      {
        key: uri('c'),
        uri: uri('c'),
        name: 'Other',
        artist: 'Pearl Jam',
        album: 'Lost Dogs',
        count: 1,
        measured_ms: 60000,
        measured_events: 1,
        first_observed: '2026-01-01T12:02:00.000Z',
      },
    ],
  };
  expect(() =>
    groups.join(
      {
        revision: initialReview.revision,
        groups: [{ key: bogusSuggestion.key, members: [uri('a'), uri('c')] }],
      },
      {
        revision: initialReview.revision,
        revision_lineage: 'wrong-lineage',
        suggestions: [bogusSuggestion],
      },
    ),
  ).toThrow('This suggestion changed');
  expect(providerCalls).toBe(1);
  expect(exportTrackGroups(db)).toHaveLength(0);

  // 2. Mismatched revision on preloaded snapshot is also ignored and cannot commit outdated suggestions.
  expect(() =>
    groups.join(
      {
        revision: initialReview.revision,
        groups: [{ key: bogusSuggestion.key, members: [uri('a'), uri('c')] }],
      },
      {
        revision: initialReview.revision - 1,
        revision_lineage: currentLineage,
        suggestions: [bogusSuggestion],
      },
    ),
  ).toThrow('This suggestion changed');
  expect(exportTrackGroups(db)).toHaveLength(0);

  // 3. Matching revision and revision_lineage commits without calling statisticalEvents.
  const freshGroups = createTrackGroups(db, {
    statisticalEvents: () => {
      providerCalls++;
      return analytics.statisticalEvents();
    },
  });
  providerCalls = 0;
  const first = initialReview.suggestions[0];
  const result = freshGroups.join(
    {
      revision: initialReview.revision,
      groups: [{ key: first.key, members: first.members.map((m) => m.key) }],
    },
    {
      revision: initialReview.revision,
      revision_lineage: currentLineage,
      suggestions: initialReview.suggestions,
    },
  );
  expect(result).toEqual({ joined: 1 });
  expect(providerCalls).toBe(0);
  expect(exportTrackGroups(db)).toHaveLength(1);

  // 4. Rotating revision_lineage without bumping revision rejects a snapshot from the old lineage.
  const secondReview = createTrackGroups(db).review();
  const beforeRotateLineage = readState(db, 'revision_lineage') ?? undefined;
  writeState(db, 'revision_lineage', 'rotated-lineage-token');
  let afterRotateCalls = 0;
  const rotatedGroups = createTrackGroups(db, {
    statisticalEvents: () => {
      afterRotateCalls++;
      return createAnalytics(db).statisticalEvents();
    },
  });
  expect(() =>
    rotatedGroups.join(
      {
        revision: secondReview.revision,
        groups: [{ key: bogusSuggestion.key, members: [uri('a'), uri('c')] }],
      },
      {
        revision: secondReview.revision,
        revision_lineage: beforeRotateLineage,
        suggestions: [bogusSuggestion],
      },
    ),
  ).toThrow('This suggestion changed');
  expect(afterRotateCalls).toBe(1);
});

test('POST /api/track-groups falls back to main-thread review on worker failure, stops on abort, and validates before preloading', async () => {
  const db = memory();
  importHistory(db, 'tracks.json', [event('a', 0), event('b', 1)]);
  const library = createLibrary(db, createCatalog(db));
  const input = selection(library.trackGroups);
  const base = 'http://127.0.0.1:3005';

  // 1. Invalid payload and stale revision fail before invoking the preloader.
  let preloadCalls = 0;
  const countingPreload = async () => {
    preloadCalls++;
    throw new Error('should not be called');
  };
  await expect(
    routeLibrary(
      new Request(base + '/api/track-groups', {
        method: 'POST',
        body: JSON.stringify({ revision: input.revision, groups: [] }),
      }),
      new URL(base + '/api/track-groups'),
      library,
      undefined,
      countingPreload,
    ),
  ).rejects.toThrow('Select between 1 and 1000 suggested groups.');
  await expect(
    routeLibrary(
      new Request(base + '/api/track-groups', {
        method: 'POST',
        body: JSON.stringify({ ...input, revision: input.revision + 99 }),
      }),
      new URL(base + '/api/track-groups'),
      library,
      undefined,
      countingPreload,
    ),
  ).rejects.toThrow('The archive changed');
  expect(preloadCalls).toBe(0);

  // 2. Aborted request stops without writing to the database.
  const controller = new AbortController();
  const abortedPreload = async (signal: AbortSignal) => {
    controller.abort();
    expect(signal.aborted).toBe(true);
    throw new AnalyticsError('Analytics request cancelled.');
  };
  await expect(
    routeLibrary(
      new Request(base + '/api/track-groups', {
        method: 'POST',
        body: JSON.stringify(input),
        signal: controller.signal,
      }),
      new URL(base + '/api/track-groups'),
      library,
      undefined,
      abortedPreload,
    ),
  ).rejects.toThrow('cancelled');
  expect(exportTrackGroups(db)).toHaveLength(0);

  // 3. Revision change during a failed preload re-validates before falling back to join().
  let joinCalls = 0;
  const originalJoin = library.trackGroups.join;
  const spiedLibrary = {
    ...library,
    trackGroups: {
      ...library.trackGroups,
      join: (...args: Parameters<typeof originalJoin>) => {
        joinCalls++;
        return originalJoin(...args);
      },
    },
  };
  const staleAfterPreload = async () => {
    writeState(db, 'revision', String(input.revision + 1));
    throw new AnalyticsError('Analytics is busy. Retry shortly.');
  };
  await expect(
    routeLibrary(
      new Request(base + '/api/track-groups', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
      new URL(base + '/api/track-groups'),
      spiedLibrary,
      undefined,
      staleAfterPreload,
    ),
  ).rejects.toThrow('The archive changed');
  expect(joinCalls).toBe(0);
  expect(exportTrackGroups(db)).toHaveLength(0);
  writeState(db, 'revision', String(input.revision));

  // 4. Busy/failed worker falls back cleanly to main-thread review() and succeeds.
  const busy = async () => {
    throw new AnalyticsError('Analytics is busy. Retry shortly.');
  };
  const response = await routeLibrary(
    new Request(base + '/api/track-groups', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
    new URL(base + '/api/track-groups'),
    library,
    undefined,
    busy,
  );
  expect(response!.status).toBe(200);
  expect(await response!.json()).toEqual({ joined: 1 });
  expect(exportTrackGroups(db)).toHaveLength(1);
});

test('analyticsService.trackGroupReview decodes gzipped cached entries across service restarts', async () => {
  const db = memory();
  importHistory(db, 'tracks.json', [event('a', 0), event('b', 1)]);
  const backend = createResultStore();
  const sharedStore = {
    get: backend.get,
    set: backend.set,
    close() {},
  };
  const first = createAnalyticsService(db, { store: sharedStore });
  const warmSnapshot = await first.trackGroupReview();
  expect(warmSnapshot.suggestions).toHaveLength(1);
  first.close();

  const restarted = createAnalyticsService(db, { store: sharedStore });
  try {
    const snapshot = await restarted.trackGroupReview();
    expect(snapshot.revision).toBe(Number(readState(db, 'revision')));
    expect(snapshot.revision_lineage).toBe(
      readState(db, 'revision_lineage') ?? undefined,
    );
    expect(snapshot.suggestions).toHaveLength(1);
    expect(restarted.stats.hits).toBe(1);
    expect(restarted.stats.computations).toBe(0);
  } finally {
    restarted.close();
    backend.close();
  }
});

test('GET /api/track-groups paginates, filters with exact NFC semantics, validates/clamps params, and keeps all=1 private', async () => {
  const db = memory();
  const trackId = (index: number, suffix: string) =>
    `${suffix}${String(index).padStart(21, '0')}`;
  const events: Record<string, unknown>[] = [];
  for (let i = 0; i < 25; i++) {
    const title =
      i === 0 ? 'Café Del Mar' : `Track ${String(i).padStart(2, '0')}`;
    const artist = i === 1 ? 'Björk' : 'Pearl Jam';
    const album = i === 2 ? 'Special Album' : 'Lost Dogs';
    // Give lower indices higher play counts so ordering is deterministic.
    const repeats = i === 0 ? 5 : i === 1 ? 4 : i === 2 ? 3 : 1;
    for (let r = 0; r < repeats; r++) {
      events.push({
        ts: new Date(Date.UTC(2026, 0, 1, 0, i * 10 + r * 2)).toISOString(),
        ms_played: 60000,
        master_metadata_track_name: title,
        master_metadata_album_artist_name: artist,
        master_metadata_album_album_name: album,
        spotify_track_uri: `spotify:track:${trackId(i, 'a')}`,
      });
      events.push({
        ts: new Date(Date.UTC(2026, 0, 1, 0, i * 10 + r * 2 + 1)).toISOString(),
        ms_played: 60000,
        master_metadata_track_name: title,
        master_metadata_album_artist_name: artist,
        master_metadata_album_album_name: album,
        spotify_track_uri: `spotify:track:${trackId(i, 'b')}`,
      });
    }
  }
  importHistory(db, 'tracks.json', events);
  // Join group 0 so we have 1 joined group and 24 suggestions.
  const tg = createTrackGroups(db);
  const initial = tg.review();
  const firstSuggestion = initial.suggestions[0];
  tg.join({
    revision: initial.revision,
    groups: [
      {
        key: firstSuggestion.key,
        members: firstSuggestion.members.map((m) => m.key),
      },
    ],
  });

  const analyticsService = createAnalyticsService(db);
  const base = 'http://127.0.0.1:3005';
  const app = createApp(db, { publicUrl: base, analyticsService });
  try {
    // Page 0 of suggestions returns 20 items, empty groups, and accurate totals.
    const page0Res = await app.handle(
      new Request(`${base}/api/track-groups?mode=suggestions&page=0&limit=20`),
    );
    expect(page0Res.status).toBe(200);
    const page0 = await page0Res.json();
    expect(page0.suggestions).toHaveLength(20);
    expect(page0.groups).toHaveLength(0);
    expect(page0.suggestions_total).toBe(24);
    expect(page0.groups_total).toBe(1);
    expect(page0.filtered_total).toBe(24);
    expect(page0.page).toBe(0);
    expect(page0.limit).toBe(20);

    // Page 1 returns remaining 4 items.
    const page1Res = await app.handle(
      new Request(`${base}/api/track-groups?mode=suggestions&page=1&limit=20`),
    );
    const page1 = await page1Res.json();
    expect(page1.suggestions).toHaveLength(4);
    expect(page1.page).toBe(1);

    // Out-of-range page clamps safely to last valid page.
    const clampedPageRes = await app.handle(
      new Request(`${base}/api/track-groups?mode=suggestions&page=99&limit=20`),
    );
    const clampedPage = await clampedPageRes.json();
    expect(clampedPage.page).toBe(1);
    expect(clampedPage.suggestions).toHaveLength(4);

    // Joined groups tab returns only joined groups and accurate totals.
    const groupsRes = await app.handle(
      new Request(`${base}/api/track-groups?mode=groups&page=0&limit=20`),
    );
    const groupsBody = await groupsRes.json();
    expect(groupsBody.suggestions).toHaveLength(0);
    expect(groupsBody.groups).toHaveLength(1);
    expect(groupsBody.groups[0].name).toBe('Café Del Mar');
    expect(groupsBody.suggestions_total).toBe(24);
    expect(groupsBody.groups_total).toBe(1);
    expect(groupsBody.filtered_total).toBe(1);

    // NFC/NFD search matches title, artist, album, and member URI; canonicalizes cache key.
    const nfdSearch = encodeURIComponent('  CAFE\u0301  ');
    const nfdRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=groups&search=${nfdSearch}&page=0&limit=20`,
      ),
    );
    expect(nfdRes.headers.get('X-Analytics-Cache')).toBe('miss');
    const nfdBody = await nfdRes.json();
    expect(nfdBody.groups).toHaveLength(1);
    expect(nfdBody.filtered_total).toBe(1);

    const nfcRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=groups&search=${encodeURIComponent('café')}&page=0&limit=20`,
      ),
    );
    expect(nfcRes.headers.get('X-Analytics-Cache')).toBe('hit');

    const uriSearchRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=suggestions&search=${encodeURIComponent(trackId(2, 'b'))}&page=0&limit=20`,
      ),
    );
    const uriSearch = await uriSearchRes.json();
    expect(uriSearch.suggestions).toHaveLength(1);
    expect(uriSearch.suggestions[0].album).toBe('Special Album');
    expect(Object.keys(uriSearch.suggestions[0]).sort()).toEqual([
      'album',
      'artist',
      'key',
      'members',
      'name',
    ]);
    expect(Object.keys(nfdBody.groups[0]).sort()).toEqual([
      'album',
      'artist',
      'key',
      'members',
      'name',
    ]);

    // Combined uri + search preserves URI-filtered totals and filters accurately.
    const combinedMatchRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=suggestions&uri=${encodeURIComponent(`spotify:track:${trackId(2, 'a')}`)}&search=special&page=0&limit=20`,
      ),
    );
    const combinedMatch = await combinedMatchRes.json();
    expect(combinedMatch.suggestions).toHaveLength(1);
    expect(combinedMatch.suggestions[0].album).toBe('Special Album');
    expect(combinedMatch.suggestions_total).toBe(1);
    expect(combinedMatch.groups_total).toBe(0);
    expect(combinedMatch.filtered_total).toBe(1);

    const combinedMissRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=suggestions&uri=${encodeURIComponent(`spotify:track:${trackId(2, 'a')}`)}&search=${encodeURIComponent('björk')}&page=0&limit=20`,
      ),
    );
    const combinedMiss = await combinedMissRes.json();
    expect(combinedMiss.suggestions).toHaveLength(0);
    expect(combinedMiss.suggestions_total).toBe(1);
    expect(combinedMiss.groups_total).toBe(0);
    expect(combinedMiss.filtered_total).toBe(0);

    const combinedGroupRes = await app.handle(
      new Request(
        `${base}/api/track-groups?mode=groups&uri=${encodeURIComponent(`spotify:track:${trackId(0, 'a')}`)}&search=${encodeURIComponent('café')}&page=0&limit=20`,
      ),
    );
    const combinedGroup = await combinedGroupRes.json();
    expect(combinedGroup.groups).toHaveLength(1);
    expect(combinedGroup.groups[0].name).toBe('Café Del Mar');
    expect(combinedGroup.suggestions_total).toBe(0);
    expect(combinedGroup.groups_total).toBe(1);
    expect(combinedGroup.filtered_total).toBe(1);

    // Limit clamping: 0 -> 1, 500 -> 100.
    const minLimitRes = await app.handle(
      new Request(`${base}/api/track-groups?mode=suggestions&limit=0`),
    );
    const minLimit = await minLimitRes.json();
    expect(minLimit.limit).toBe(1);
    expect(minLimit.suggestions).toHaveLength(1);

    const maxLimitRes = await app.handle(
      new Request(`${base}/api/track-groups?mode=suggestions&limit=500`),
    );
    const maxLimit = await maxLimitRes.json();
    expect(maxLimit.limit).toBe(100);
    expect(maxLimit.suggestions).toHaveLength(24);

    // Invalid mode, page, limit return 400.
    for (const bad of [
      '/api/track-groups?mode=invalid',
      '/api/track-groups?page=-1',
      '/api/track-groups?page=abc',
      '/api/track-groups?limit=1.5',
      '/api/track-groups?limit=abc',
    ]) {
      const res = await app.handle(new Request(base + bad));
      expect(res.status).toBe(400);
    }

    // External ?all=1 is ignored and hits the same canonical cache entry as unpaginated GET.
    const unpaginated = await app.handle(
      new Request(`${base}/api/track-groups`),
    );
    expect(unpaginated.headers.get('X-Analytics-Cache')).toBe('miss');
    const externalAll = await app.handle(
      new Request(`${base}/api/track-groups?all=1`),
    );
    expect(externalAll.headers.get('X-Analytics-Cache')).toBe('hit');
    const externalAllBody = await externalAll.json();
    expect(externalAllBody.groups).toHaveLength(1);
    expect(externalAllBody.suggestions).toHaveLength(24);
  } finally {
    analyticsService.close();
  }
});

test('GET /api/track-groups slices before decorating so catalog.find and payload size stay bounded to one page', async () => {
  const db = memory();
  const trackId = (index: number, suffix: string) =>
    `${suffix}${String(index).padStart(21, '0')}`;
  const events: Record<string, unknown>[] = [];
  for (let i = 0; i < 60; i++) {
    for (const suffix of ['a', 'b']) {
      const id = trackId(i, suffix);
      events.push({
        ts: new Date(
          Date.UTC(2026, 0, 1, 0, i * 2 + (suffix === 'b' ? 1 : 0)),
        ).toISOString(),
        ms_played: 60000,
        master_metadata_track_name: `Duplicate Song ${i}`,
        master_metadata_album_artist_name: `Artist ${i}`,
        master_metadata_album_album_name: `Album ${i}`,
        spotify_track_uri: `spotify:track:${id}`,
      });
      mergeCatalog(
        db,
        'track',
        id,
        {
          name: `Duplicate Song ${i}`,
          artist: `Artist ${i}`,
          album: `Album ${i}`,
          image: `https://i.scdn.co/image/${id}`,
        },
        'spotify-api',
      );
    }
  }
  importHistory(db, 'tracks.json', events);

  let catalogFindCalls = 0;
  const originalCreateCatalog = catalogModule.createCatalog;
  const catalogSpy = spyOn(catalogModule, 'createCatalog').mockImplementation(
    (database) => {
      const catalog = originalCreateCatalog(database);
      return {
        ...catalog,
        find(...args: Parameters<typeof catalog.find>) {
          catalogFindCalls++;
          return catalog.find(...args);
        },
        snapshot() {
          const snap = catalog.snapshot();
          return {
            ...snap,
            find(...args: Parameters<typeof snap.find>) {
              catalogFindCalls++;
              return snap.find(...args);
            },
          };
        },
      };
    },
  );
  try {
    const calculate = createCalculator(db);
    const base = 'http://127.0.0.1:3005';

    // Paginated request: 20 groups * 2 members = 40 catalog.find calls.
    catalogFindCalls = 0;
    const paged = await calculate(
      calculationFor(
        new URL('/api/track-groups?mode=suggestions&page=0&limit=20', base),
      )!,
      Date.now(),
    );
    expect(paged.status).toBe(200);
    expect(catalogFindCalls).toBe(40);

    // Internal all=1 snapshot: 0 catalog.find calls.
    catalogFindCalls = 0;
    const snapshot = await calculate(
      {
        kind: '/api/track-groups',
        query: 'all=1',
        timezone: 'UTC',
        catalog: false,
        clock: false,
      },
      Date.now(),
    );
    expect(snapshot.status).toBe(200);
    expect(catalogFindCalls).toBe(0);

    // Unpaginated request decorates all 60 groups (120 members) and produces a much larger payload.
    catalogFindCalls = 0;
    const full = await calculate(
      calculationFor(new URL('/api/track-groups', base))!,
      Date.now(),
    );
    expect(full.status).toBe(200);
    expect(catalogFindCalls).toBe(120);
    expect(paged.bytes.byteLength).toBeLessThan(full.bytes.byteLength / 2);
  } finally {
    catalogSpy.mockRestore();
  }
});

test('createCalculator lazily precomputes and reuses track group search text per revision and mode', async () => {
  const db = memory();
  const trackId = (index: number, suffix: string) =>
    `${suffix}${String(index).padStart(21, '0')}`;
  const events: Record<string, unknown>[] = [];
  for (let i = 0; i < 12; i++) {
    const title =
      i === 0 ? 'Café Del Mar' : `Track ${String(i).padStart(2, '0')}`;
    const artist = i === 1 ? 'Björk' : 'Pearl Jam';
    const album = i === 2 ? 'Special Album' : 'Lost Dogs';
    const repeats = i === 0 ? 5 : i === 1 ? 4 : i === 2 ? 3 : 1;
    for (let r = 0; r < repeats; r++) {
      for (const suffix of ['a', 'b']) {
        events.push({
          ts: new Date(
            Date.UTC(2026, 0, 1, 0, i * 10 + r * 2 + (suffix === 'b' ? 1 : 0)),
          ).toISOString(),
          ms_played: 60000,
          master_metadata_track_name: title,
          master_metadata_album_artist_name: artist,
          master_metadata_album_album_name: album,
          spotify_track_uri: `spotify:track:${trackId(i, suffix)}`,
        });
      }
    }
  }
  importHistory(db, 'tracks.json', events);
  const tg = createTrackGroups(db);
  const initial = tg.review();
  const cafeSuggestion = initial.suggestions.find(
    (s) => s.name === 'Café Del Mar',
  )!;
  tg.join({
    revision: initial.revision,
    groups: [
      {
        key: cafeSuggestion.key,
        members: cafeSuggestion.members.map((m) => m.key),
      },
    ],
  });

  const calculate = createCalculator(db);
  const base = 'http://127.0.0.1:3005';
  const decode = (bytes: Uint8Array) =>
    JSON.parse(new TextDecoder().decode(bytes));
  const query = async (path: string) => {
    const result = await calculate(
      calculationFor(new URL(path, base))!,
      Date.now(),
    );
    expect(result.status).toBe(200);
    return decode(result.bytes);
  };

  // Warm review() cache with a non-search paginated request.
  const warm = await query(
    '/api/track-groups?mode=suggestions&page=0&limit=20',
  );
  expect(warm.suggestions_total).toBe(11);
  expect(warm.groups_total).toBe(1);

  const originalNormalize = String.prototype.normalize;
  let normalizeCalls = 0;
  const normalizeSpy = spyOn(String.prototype, 'normalize').mockImplementation(
    function (this: string, form?: string) {
      normalizeCalls++;
      return originalNormalize.call(this, form);
    },
  );
  const measuredQuery = async (path: string) => {
    const req = calculationFor(new URL(path, base))!;
    normalizeCalls = 0;
    const result = await calculate(req, Date.now());
    expect(result.status).toBe(200);
    return { body: decode(result.bytes), calls: normalizeCalls };
  };
  try {
    // Non-search paginated requests do not build the search index (only parseTrackGroupsRequest normalizes '').
    const noSearch = await measuredQuery(
      '/api/track-groups?mode=suggestions&page=0&limit=5',
    );
    expect(noSearch.calls).toBe(1);

    // First search in suggestions builds the suggestions index once (1 query + 11 suggestions).
    const { body: firstSearch, calls: firstSearchCalls } = await measuredQuery(
      '/api/track-groups?mode=suggestions&search=special&page=0&limit=20',
    );
    expect(firstSearch.suggestions).toHaveLength(1);
    expect(firstSearch.suggestions[0].album).toBe('Special Album');
    expect(Object.keys(firstSearch.suggestions[0]).sort()).toEqual([
      'album',
      'artist',
      'key',
      'members',
      'name',
    ]);
    expect(firstSearchCalls).toBe(12);

    // Subsequent searches in suggestions on the same revision reuse the cached index (only 1 query normalize).
    const { body: secondSearch, calls: secondSearchCalls } =
      await measuredQuery(
        `/api/track-groups?mode=suggestions&search=${encodeURIComponent('BJÖRK')}&page=0&limit=20`,
      );
    expect(secondSearch.suggestions).toHaveLength(1);
    expect(secondSearch.suggestions[0].artist).toBe('Björk');
    expect(secondSearchCalls).toBe(1);

    // Combined uri + search reuses the cached index without index misalignment.
    const { body: combined, calls: combinedCalls } = await measuredQuery(
      `/api/track-groups?mode=suggestions&uri=${encodeURIComponent(`spotify:track:${trackId(1, 'a')}`)}&search=${encodeURIComponent('björk')}&page=0&limit=20`,
    );
    expect(combined.suggestions).toHaveLength(1);
    expect(combined.suggestions_total).toBe(1);
    expect(combined.groups_total).toBe(0);
    expect(combined.filtered_total).toBe(1);
    expect(combinedCalls).toBe(1);

    // First search in groups lazily builds the groups index (1 query + 1 group), then reuses it.
    const { body: groupSearch1, calls: groupSearch1Calls } =
      await measuredQuery(
        `/api/track-groups?mode=groups&search=${encodeURIComponent('CAFE\u0301')}&page=0&limit=20`,
      );
    expect(groupSearch1.groups).toHaveLength(1);
    expect(groupSearch1.groups[0].name).toBe('Café Del Mar');
    expect(Object.keys(groupSearch1.groups[0]).sort()).toEqual([
      'album',
      'artist',
      'key',
      'members',
      'name',
    ]);
    expect(groupSearch1Calls).toBe(2);

    const { body: groupSearch2, calls: groupSearch2Calls } =
      await measuredQuery(
        '/api/track-groups?mode=groups&search=pearl&page=0&limit=20',
      );
    expect(groupSearch2.groups).toHaveLength(1);
    expect(groupSearch2Calls).toBe(1);

    // Joining another suggestion advances the revision and invalidates both cached search arrays.
    const bjorkSuggestion = tg
      .review()
      .suggestions.find((s) => s.artist === 'Björk')!;
    tg.join({
      revision: Number(readState(db, 'revision')),
      groups: [
        {
          key: bjorkSuggestion.key,
          members: bjorkSuggestion.members.map((m) => m.key),
        },
      ],
    });
    // Warm review() for the new revision before measuring search index builds.
    await query('/api/track-groups?mode=suggestions&page=0&limit=20');

    const { body: afterJoinGroups, calls: afterJoinGroupsCalls } =
      await measuredQuery(
        `/api/track-groups?mode=groups&search=${encodeURIComponent('björk')}&page=0&limit=20`,
      );
    expect(afterJoinGroups.groups).toHaveLength(1);
    expect(afterJoinGroups.groups_total).toBe(2);
    expect(afterJoinGroups.filtered_total).toBe(1);
    expect(afterJoinGroupsCalls).toBe(3);

    const { body: afterJoinSuggestions, calls: afterJoinSuggestionsCalls } =
      await measuredQuery(
        `/api/track-groups?mode=suggestions&search=${encodeURIComponent('björk')}&page=0&limit=20`,
      );
    expect(afterJoinSuggestions.suggestions).toHaveLength(0);
    expect(afterJoinSuggestions.suggestions_total).toBe(10);
    expect(afterJoinSuggestionsCalls).toBe(11);

    // Undoing the joined group invalidates the search index again.
    tg.undo({
      revision: Number(readState(db, 'revision')),
      key: bjorkSuggestion.members[0].key,
    });
    await query('/api/track-groups?mode=suggestions&page=0&limit=20');

    const { body: afterUndoGroups, calls: afterUndoGroupsCalls } =
      await measuredQuery(
        `/api/track-groups?mode=groups&search=${encodeURIComponent('björk')}&page=0&limit=20`,
      );
    expect(afterUndoGroups.groups).toHaveLength(0);
    expect(afterUndoGroups.groups_total).toBe(1);
    expect(afterUndoGroupsCalls).toBe(2);

    const { body: afterUndoSuggestions, calls: afterUndoSuggestionsCalls } =
      await measuredQuery(
        `/api/track-groups?mode=suggestions&search=${encodeURIComponent('björk')}&page=0&limit=20`,
      );
    expect(afterUndoSuggestions.suggestions).toHaveLength(1);
    expect(afterUndoSuggestions.suggestions_total).toBe(11);
    expect(afterUndoSuggestionsCalls).toBe(12);

    // Rotating revision_lineage without changing revision invalidates via review reference change.
    writeState(db, 'revision_lineage', 'rotated-lineage-for-search-index');
    await query('/api/track-groups?mode=suggestions&page=0&limit=20');

    const { body: afterLineage, calls: afterLineageCalls } =
      await measuredQuery(
        `/api/track-groups?mode=groups&search=${encodeURIComponent('café')}&page=0&limit=20`,
      );
    expect(afterLineage.groups).toHaveLength(1);
    expect(afterLineageCalls).toBe(2);
  } finally {
    normalizeSpy.mockRestore();
  }
});

test('multi-tuple URIs break ties by title then artist with first-seen fallback and match between review() and findGroup()', () => {
  const db = memory();
  const baseTs = Date.UTC(2026, 0, 1, 12, 0, 0);
  const titleTie = ['Fatal', 'fatal'].sort((a, b) => a.localeCompare(b))[0];
  const artistTie = ['Pearl Jam', 'pearl jam'].sort((a, b) =>
    a.localeCompare(b),
  )[0];
  const events = [
    // URI a: title differs only in case; earliest timestamp is on the second event.
    {
      content_type: 'music' as const,
      uri: uri('a'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 30000,
      occurred_at: baseTs + 120_000,
    },
    {
      content_type: 'music' as const,
      uri: uri('a'),
      title: 'fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: null,
      occurred_at: baseTs + 60_000,
    },
    // URI b: same title, artist differs only in case.
    {
      content_type: 'music' as const,
      uri: uri('b'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 40000,
      occurred_at: baseTs + 180_000,
    },
    {
      content_type: 'music' as const,
      uri: uri('b'),
      title: 'Fatal',
      artist: 'pearl jam',
      album: 'Lost Dogs',
      ms_played: 50000,
      occurred_at: baseTs + 240_000,
    },
    // URI c: same title and artist, album differs only in case -> first-seen album wins.
    {
      content_type: 'music' as const,
      uri: uri('c'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'LOST DOGS',
      ms_played: 10000,
      occurred_at: baseTs + 300_000,
    },
    {
      content_type: 'music' as const,
      uri: uri('c'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 20000,
      occurred_at: baseTs + 360_000,
    },
    // URI d: conflicting album (valid + null) must disqualify the entire URI.
    {
      content_type: 'music' as const,
      uri: uri('d'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 60000,
      occurred_at: baseTs + 420_000,
    },
    {
      content_type: 'music' as const,
      uri: uri('d'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: null,
      ms_played: 60000,
      occurred_at: baseTs + 480_000,
    },
    // URI e: conflicting album (valid + empty string) must disqualify the entire URI.
    {
      content_type: 'music' as const,
      uri: uri('e'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 60000,
      occurred_at: baseTs + 540_000,
    },
    {
      content_type: 'music' as const,
      uri: uri('e'),
      title: 'Fatal',
      artist: 'Pearl Jam',
      album: '',
      ms_played: 60000,
      occurred_at: baseTs + 600_000,
    },
  ];
  const groups = createTrackGroups(db, { statisticalEvents: () => events });
  const review = groups.review();
  expect(review.suggestions).toHaveLength(1);
  const suggestion = review.suggestions[0];
  expect(suggestion.members.map((m) => m.uri)).toEqual([
    uri('a'),
    uri('b'),
    uri('c'),
  ]);
  expect(suggestion.members[0]).toEqual({
    key: uri('a'),
    uri: uri('a'),
    name: titleTie,
    artist: 'Pearl Jam',
    album: 'Lost Dogs',
    count: 2,
    measured_ms: 30000,
    measured_events: 1,
    first_observed: new Date(baseTs + 60_000).toISOString(),
  });
  expect(suggestion.members[1]).toMatchObject({
    uri: uri('b'),
    name: 'Fatal',
    artist: artistTie,
    album: 'Lost Dogs',
    count: 2,
    measured_ms: 90000,
    measured_events: 2,
  });
  expect(suggestion.members[2]).toMatchObject({
    uri: uri('c'),
    name: 'Fatal',
    artist: 'Pearl Jam',
    album: 'LOST DOGS',
    count: 2,
    measured_ms: 30000,
    measured_events: 2,
  });

  // Join the suggestion and verify findGroup() matches review().groups identically
  // even when a saved member has conflicting tuples.
  groups.join({
    revision: review.revision,
    groups: [
      {
        key: suggestion.key,
        members: suggestion.members.map((m) => m.key),
      },
    ],
  });
  const afterJoin = groups.review();
  expect(groups.findGroup(uri('a'))).toEqual(afterJoin.groups[0]);
});

test('suggestion buckets sort mixed-case URIs with localeCompare, filter invalid URIs, and produce exact SHA-256 keys', () => {
  const db = memory();
  const baseTs = Date.UTC(2026, 0, 1, 12, 0, 0);
  const mixedUris = [uri('B'), uri('a'), uri('A'), uri('b')];
  const expectedOrder = [...mixedUris].sort((a, b) => a.localeCompare(b));
  // Ensure the test actually exercises a case where localeCompare differs from ASCII sort.
  expect(expectedOrder).not.toEqual([...mixedUris].sort());

  const titleByUri = new Map<string, string>([
    [uri('B'), 'Cafe\u0301'],
    [uri('a'), 'caf\u00e9'],
    [uri('A'), 'CAF\u00c9'],
    [uri('b'), 'Caf\u00e9'],
  ]);
  const events = [
    ...mixedUris.map((trackUri, i) => ({
      content_type: 'music' as const,
      uri: trackUri,
      title: titleByUri.get(trackUri)!,
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 60000,
      occurred_at: baseTs + i * 60_000,
    })),
    // Invalid URIs (including repeated ones) must be ignored completely.
    ...[
      'spotify:track:short',
      'spotify:track:short',
      'spotify:track:' + 'a'.repeat(23),
      'spotify:track:' + 'a'.repeat(21) + '!',
      'spotify:episode:' + 'a'.repeat(22),
    ].map((badUri, i) => ({
      content_type: 'music' as const,
      uri: badUri,
      title: 'Caf\u00e9',
      artist: 'Pearl Jam',
      album: 'Lost Dogs',
      ms_played: 60000,
      occurred_at: baseTs + (i + 10) * 60_000,
    })),
  ];

  const review = createTrackGroups(db, {
    statisticalEvents: () => events,
  }).review();
  expect(review.suggestions).toHaveLength(1);
  const suggestion = review.suggestions[0];
  expect(suggestion.members.map((m) => m.uri)).toEqual(expectedOrder);
  expect(suggestion.name).toBe(titleByUri.get(expectedOrder[0])!);
  const expectedKey = createHash('sha256')
    .update(JSON.stringify(['pearl jam', 'caf\u00e9', 'lost dogs']))
    .digest('hex');
  expect(suggestion.key).toBe(expectedKey);
});

test('findGroup caches saved groups per revision across multiple groups, reuses warm review(), and keeps ungrouped lookups scan-free', () => {
  const db = memory();
  importHistory(db, 'multi-groups.json', [
    event('a', 0, {
      ms_played: 60000,
      master_metadata_track_name: 'Fatal',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Lost Dogs',
    }),
    event('b', 1, {
      ms_played: 45000,
      master_metadata_track_name: 'Fatal',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Lost Dogs',
    }),
    event('d', 2, {
      ms_played: 30000,
      master_metadata_track_name: 'Black',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Ten',
    }),
    event('e', 3, {
      ms_played: 50000,
      master_metadata_track_name: 'Black',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Ten',
    }),
    event('z', 4, {
      ms_played: 20000,
      master_metadata_track_name: 'Solo',
      master_metadata_album_artist_name: 'Other Artist',
      master_metadata_album_album_name: 'Other Album',
    }),
  ]);

  // Empty saved groups: repeated ungrouped lookups cache empty map and never scan.
  let emptyCalls = 0;
  const emptyAnalytics = createAnalytics(db);
  const emptyGroups = createTrackGroups(db, {
    statisticalEvents: () => {
      emptyCalls++;
      return emptyAnalytics.statisticalEvents();
    },
  });
  expect(emptyGroups.findGroup(uri('z'))).toBeNull();
  expect(emptyGroups.findGroup(uri('a'))).toBeNull();
  expect(emptyCalls).toBe(0);

  // Join both suggested groups using a separate instance so `groups` starts cold.
  const setup = createTrackGroups(db);
  setup.join(selection(setup));

  let providerCalls = 0;
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db, {
    statisticalEvents: () => {
      providerCalls++;
      return analytics.statisticalEvents();
    },
  });

  // Ungrouped lookup before first grouped lookup must remain scan-free even when saved groups exist.
  expect(groups.findGroup(uri('z'))).toBeNull();
  expect(providerCalls).toBe(0);

  // First grouped lookup scans once and caches all saved groups for this revision.
  const firstGroup = groups.findGroup(uri('a'));
  expect(providerCalls).toBe(1);
  expect(firstGroup).toMatchObject({
    key: uri('a'),
    name: 'Fatal',
    artist: 'Pearl Jam',
  });
  expect(firstGroup!.members.map((m) => m.uri)).toEqual([uri('a'), uri('b')]);

  // Repeated lookups for the same group, another saved group, and an ungrouped track incur zero extra scans.
  expect(groups.findGroup(uri('a'))).toEqual(firstGroup);
  const secondGroup = groups.findGroup(uri('d'));
  expect(secondGroup).toMatchObject({
    key: uri('d'),
    name: 'Black',
    artist: 'Pearl Jam',
  });
  expect(secondGroup!.members.map((m) => m.uri)).toEqual([uri('d'), uri('e')]);
  expect(groups.findGroup(uri('z'))).toBeNull();
  expect(providerCalls).toBe(1);

  // Warm review() populates cachedGroups so subsequent findGroup() calls incur zero extra scans.
  let warmCalls = 0;
  const warmGroups = createTrackGroups(db, {
    statisticalEvents: () => {
      warmCalls++;
      return analytics.statisticalEvents();
    },
  });
  const warmReview = warmGroups.review();
  expect(warmCalls).toBe(1);
  expect(warmGroups.findGroup(uri('a'))).toEqual(
    warmReview.groups.find((g) => g.key === uri('a')) ?? null,
  );
  expect(warmGroups.findGroup(uri('d'))).toEqual(
    warmReview.groups.find((g) => g.key === uri('d')) ?? null,
  );
  expect(warmGroups.findGroup(uri('z'))).toBeNull();
  expect(warmCalls).toBe(1);
});

test('findGroup and review caches invalidate after join(), undo(), addExclusion(), importHistory(), and revision_lineage rotation', () => {
  const db = memory();
  importHistory(db, 'invalidation.json', [
    event('a', 0, {
      ms_played: 60000,
      master_metadata_track_name: 'Fatal',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Lost Dogs',
    }),
    event('b', 1, {
      ms_played: 45000,
      master_metadata_track_name: 'Fatal',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Lost Dogs',
    }),
    event('d', 2, {
      ms_played: 30000,
      master_metadata_track_name: 'Black',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Ten',
    }),
    event('e', 3, {
      ms_played: 50000,
      master_metadata_track_name: 'Black',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Ten',
    }),
  ]);

  let providerCalls = 0;
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db, {
    statisticalEvents: () => {
      providerCalls++;
      return analytics.statisticalEvents();
    },
  });

  // Cache empty groups first, then invalidate via join().
  expect(groups.findGroup(uri('a'))).toBeNull();
  expect(providerCalls).toBe(0);
  const initialReview = groups.review();
  const fatalSuggestion = initialReview.suggestions.find((group) =>
    group.members.some((m) => m.key === uri('a')),
  )!;
  groups.join({
    revision: initialReview.revision,
    groups: [
      {
        key: fatalSuggestion.key,
        members: fatalSuggestion.members.map((m) => m.key),
      },
    ],
  });
  providerCalls = 0;

  const joined = groups.findGroup(uri('a'));
  expect(providerCalls).toBe(1);
  expect(joined!.members.map((m) => m.uri)).toEqual([uri('a'), uri('b')]);
  expect(joined!.members[0].count).toBe(1);

  // Invalidate via importHistory() adding another play for member a.
  importHistory(db, 'more-plays.json', [
    event('a', 10, {
      ms_played: 70000,
      master_metadata_track_name: 'Fatal',
      master_metadata_album_artist_name: 'Pearl Jam',
      master_metadata_album_album_name: 'Lost Dogs',
    }),
  ]);
  const afterImport = groups.findGroup(uri('a'));
  expect(providerCalls).toBe(2);
  expect(afterImport!.members[0].count).toBe(2);
  expect(afterImport!.members[0].measured_ms).toBe(130000);

  // Invalidate via addExclusion() excluding member b (falls back to zero stats).
  addExclusion(db, { kind: 'track', key: uri('b') });
  const afterExclusion = groups.findGroup(uri('a'));
  expect(providerCalls).toBe(3);
  expect(afterExclusion!.members[1].count).toBe(0);
  expect(afterExclusion!.members[1].first_observed).toBe('');

  // Invalidate via revision_lineage change with the same revision number (e.g. archive restore).
  const warmReview = groups.review();
  expect(providerCalls).toBe(4);
  expect(groups.findGroup(uri('a'))).toEqual(warmReview.groups[0]);
  expect(providerCalls).toBe(4);
  writeState(db, 'revision_lineage', 'restored-archive-lineage');
  expect(groups.findGroup(uri('a'))).toEqual(afterExclusion);
  expect(providerCalls).toBe(5);
  expect(groups.review().revision).toBe(warmReview.revision);
  expect(providerCalls).toBe(6);

  // Invalidate via undo() removing the group completely.
  groups.undo({
    revision: Number(readState(db, 'revision')),
    key: uri('a'),
  });
  expect(groups.findGroup(uri('a'))).toBeNull();
  // No saved groups remain, so undo invalidation caches empty map with zero scans.
  expect(providerCalls).toBe(6);
});
