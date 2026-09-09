import { afterEach, expect, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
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
import { mergeCatalog } from '../../src/server/catalog';

const dbs: ReturnType<typeof openDatabase>[] = [];
const memory = () => {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
};
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
const uri = (id: string) => `spotify:track:${id.repeat(22)}`;
const event = (
  id: string,
  minute: number,
  patch: Record<string, unknown> = {},
) => ({
  ts: new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString(),
  ms_played: 60000,
  master_metadata_track_name: 'Fatal',
  master_metadata_album_artist_name: 'Pearl Jam',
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
  const beforeSummary = analytics.report(filters).summary;
  expect(groups.review().suggestions).toHaveLength(1);
  expect(
    analytics.details(filters, 'album', 'pearl jam:lost dogs')!.tracks,
  ).toHaveLength(2);
  groups.join(selection(groups));
  const report = analytics.report(filters);
  expect(report.summary).toEqual({ ...beforeSummary, unique_tracks: 1 });
  expect(report.tracks).toHaveLength(1);
  expect(report.tracks[0]).toMatchObject({
    key: uri('a'),
    uri: uri('a'),
    count: 215,
    measured_ms: 38025306,
  });
  expect(report.weekly[0].count).toBe(215);
  expect(report.insights.totals.unique_tracks).toBe(1);
  expect(report.insights.totals.first_observed_tracks).toBe(1);
  expect(report.insights.repeat_runs[0].count).toBe(215);
  expect(report.insights.artist_depth[0].top_track_count).toBe(215);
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
  expect(analytics.report(filters).summary).toEqual(beforeSummary);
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
  expect(analytics.report(filters).summary).toMatchObject({
    events: 4,
    measured_events: 3,
    measured_ms: 61000,
  });
  expect(
    analytics.report({ ...filters, minimum_ms: 30000 }).tracks[0].count,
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
  expect(analytics.report(march).insights.totals.first_observed_tracks).toBe(0);
  expect(analytics.report(march).insights.rediscoveries[0].entity.key).toBe(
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
  const before = JSON.stringify(createAnalytics(db).report(filters));
  mergeCatalog(
    db,
    'track',
    'a'.repeat(22),
    { name: 'Different', album: 'Different album' },
    'spotify-api',
  );
  expect(JSON.stringify(createAnalytics(db).report(filters))).toBe(before);
  importHistory(db, 'new.json', [event('c', 2)]);
  expect(exportTrackGroups(db)[0].members).toHaveLength(2);
  expect(groups.review().suggestions[0].members).toHaveLength(3);
  groups.join(selection(groups));
  expect(exportTrackGroups(db)[0].members).toHaveLength(3);
});

test('version 5 backups preserve grouping and raw data; old backups work; conflicts/malformed groups roll back', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('a', 0),
    event('b', 1),
    event('c', 2),
  ]);
  const groups = createTrackGroups(db);
  groups.join(selection(groups));
  const backup = exportBackup(db);
  expect(backup.version).toBe(5);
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
