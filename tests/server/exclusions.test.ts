import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, readState } from '../../src/server/database';
import {
  closeDatabases,
  event as baseEvent,
  memory,
  trackDatabase,
} from './fixtures/database';
import {
  addExclusion,
  exportExclusions,
  listExclusions,
  removeExclusion,
} from '../../src/server/exclusions';
import { exportBackup, importHistory } from '../../src/server/importer';
import {
  createAnalytics,
  parseFilters,
  getCoverage,
} from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesOrigins,
} from '../../src/server/listening-stories';
import { createArtists } from '../../src/server/artists';
import {
  restoreTrackGroups,
  createTrackGroups,
} from '../../src/server/track-groups';
import {
  buildSoundtrackPreviewSnapshot,
  soundtrackSetup,
} from '../../src/server/soundtrack';
import { createApp } from '../../src/server/http';

const directories: string[] = [];
afterEach(closeDatabases);
afterEach(() => {
  for (const dir of directories.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
const uri = (letter: string) => 'spotify:track:' + letter.repeat(22);
const event = (day: string, letter = 'a', artist = 'Alpha', extra = {}) =>
  baseEvent(day, 'Song ' + letter, artist, {
    ms_played: 180000,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: uri(letter),
    ...extra,
  });
const filters = parseFilters(new URLSearchParams('timezone=UTC&content=music'));
const video = {
  period: 'full',
  timezone: 'UTC',
  mode: 'cumulative',
  metric: 'events',
  top: 5,
  seconds: 15,
  theme: 'mixtape',
  title: 'Music',
  from: '',
  to: '',
};

test('artist exclusions invalidate every analytical surface and removal restores raw-preserved history', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2025-01-01'),
    event('2025-01-02'),
    event('2025-01-03'),
    event('2025-06-01', 'b', 'Beta'),
    event('2025-06-02', 'b', 'Beta'),
  ]);
  const analytics = createAnalytics(db),
    explore = createExplore(db, analytics);
  const stories = createListeningStories(db, analytics);
  const before = exportBackup(db);
  expect(analytics.dashboard(filters).summary.events).toBe(5);
  expect(
    stories(filters).months.reduce((n, month) => n + month.events, 0),
  ).toBe(5);
  const rule = addExclusion(db, { kind: 'artist', key: 'alpha' });
  const report = analytics.dashboard(filters);
  const habits = analytics.habits(filters);
  expect(report.summary).toMatchObject({
    events: 2,
    measured_ms: 360000,
    unique_artists: 1,
  });
  expect(report.tracks.map((r) => r.key)).toEqual([uri('b')]);
  expect(report.artists.map((r) => r.name)).toEqual(['Beta']);
  expect(report.albums[0].count).toBe(2);
  expect(habits.insights.totals.events).toBe(2);
  expect(habits.insights.heatmap.reduce((n, cell) => n + cell.count, 0)).toBe(
    2,
  );
  expect(analytics.history(filters, 0, 50).total).toBe(2);
  expect(analytics.details(filters, 'artist', 'alpha')).toBeNull();
  expect(
    explore.compare(
      filters,
      '2025-01-01',
      '2025-01-31',
      '2025-06-01',
      '2025-06-30',
    ).earlier.events,
  ).toBe(0);
  expect(explore.rediscovery(filters).items).toEqual([]);
  expect(
    explore.journeys(filters, 'alpha').choices.map((choice) => choice.key),
  ).toEqual(['beta']);
  expect(
    explore.coverage('UTC', 2025).days.reduce((n, day) => n + day.total, 0),
  ).toBe(2);
  expect(explore.context(filters).eligible).toBe(2);
  expect(
    stories(filters).months.reduce((n, month) => n + month.events, 0),
  ).toBe(2);
  expect(
    createListeningStoriesEras(
      db,
      analytics,
    )(filters).months.reduce((n, month) => n + month.events, 0),
  ).toBe(2);
  expect(
    createListeningStoriesOrigins(
      db,
      analytics,
    )(filters).origins.artists.map((a) => a.name),
  ).toEqual(['Beta']);
  expect(buildSoundtrackPreviewSnapshot(db, video).data.events).toBe(2);
  expect(soundtrackSetup(db, 'UTC').from).toBe('2025-06-01');
  expect(getCoverage(db).observations).toBe(5);
  const after = exportBackup(db);
  for (const key of [
    'observations',
    'source_records',
    'imports',
    'catalog',
  ] as const)
    expect(after[key]).toEqual(before[key]);
  removeExclusion(db, { id: rule.id });
  expect(analytics.dashboard(filters).summary.events).toBe(5);
  expect(
    stories(filters).months.reduce((n, month) => n + month.events, 0),
  ).toBe(5);
});

test('track exclusions retain other songs, exact name-only identities and non-music isolation', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('2026-01-01'),
    event('2026-01-02', 'b'),
  ]);
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'Song a',
      artistName: 'Alpha',
      msPlayed: 180000,
    },
  ]);
  importHistory(db, 'podcast.json', [
    {
      ts: '2026-02-02T12:00:00Z',
      ms_played: 180000,
      episode_name: 'Song a',
      episode_show_name: 'Alpha',
      spotify_episode_uri: 'spotify:episode:' + 'p'.repeat(22),
    },
  ]);
  const analytics = createAnalytics(db);
  addExclusion(db, { kind: 'track', key: uri('a') });
  expect(analytics.dashboard(filters).summary.events).toBe(2);
  expect(
    analytics
      .dashboard(filters)
      .tracks.some((r) => r.key === 'local:music:alpha:song a'),
  ).toBe(true);
  addExclusion(db, { kind: 'track', key: 'local:music:alpha:song a' });
  expect(analytics.dashboard(filters).tracks.map((r) => r.key)).toEqual([
    uri('b'),
  ]);
  addExclusion(db, { kind: 'artist', key: 'alpha' });
  expect(
    analytics.dashboard({ ...filters, content: 'all' }).summary.events,
  ).toBe(1);
  expect(
    analytics.dashboard({ ...filters, content: 'all' }).tracks[0].name,
  ).toBe('Song a');
});

test('overlapping rules, exact artist names, future imports and no-op mutations are stable', () => {
  const db = memory();
  importHistory(db, 'tracks.json', [
    event('2026-01-01'),
    event('2026-01-02', 'b', 'Alpha & Beta'),
  ]);
  const track = addExclusion(db, { kind: 'track', key: uri('a') });
  const revision = readState(db, 'revision');
  expect(addExclusion(db, { kind: 'track', key: uri('a') })).toEqual(track);
  expect(readState(db, 'revision')).toBe(revision);
  const artist = addExclusion(db, { kind: 'artist', key: 'alpha' });
  removeExclusion(db, { id: track.id });
  const afterRemove = readState(db, 'revision');
  removeExclusion(db, { id: track.id });
  expect(readState(db, 'revision')).toBe(afterRemove);
  importHistory(db, 'later.json', [event('2026-02-01', 'c', ' ALPHA ')]);
  const analytics = createAnalytics(db);
  expect(analytics.dashboard(filters).artists.map((r) => r.name)).toEqual([
    'Alpha & Beta',
  ]);
  removeExclusion(db, { id: artist.id });
  expect(analytics.dashboard(filters).summary.events).toBe(3);
});

test('excluded timing anchors do not inflate intervals or fabricate adjacent/repeated plays', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2026-01-01T12:00:00Z'),
    event('2026-01-01T12:03:00Z', 'b', 'Beta'),
    event('2026-01-01T12:06:00Z'),
    event('2026-01-01T12:09:00Z', 'c', 'Gamma'),
  ]);
  const analytics = createAnalytics(db);
  addExclusion(db, { kind: 'track', key: uri('b') });
  const habits = analytics.habits(filters);
  expect(habits.insights.repeat_runs).toEqual([]);
  expect(habits.insights.connected_transitions).toBe(1);
  expect(habits.insights.patterns.boomerangs).toEqual([]);
  const items = analytics.history(filters, 0, 50).items;
  expect(
    items.find((row) => row.occurred_at === Date.parse('2026-01-01T12:06:00Z'))
      ?.neighbor_interval_ms,
  ).toBe(180000);
});

test('excluded tracks do not establish an artist first-listen baseline', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2025-01-01'),
    event('2026-01-01', 'b'),
  ]);
  addExclusion(db, { kind: 'track', key: uri('a') });
  const habits = createAnalytics(db).habits({
    ...filters,
    range: 'custom',
    from: '2026-01-01',
    to: '2026-01-31',
  });
  expect(habits.summary.first_observed_artists).toBe(1);
  expect(habits.insights.months[0].first_observed_artists).toBe(1);
});

test('group exclusions capture current members and remain reversible after ungrouping', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2026-01-01'),
    event('2026-01-02', 'b'),
    event('2026-01-03', 'c', 'Alias'),
  ]);
  restoreTrackGroups(db, [
    {
      key: uri('a'),
      members: [uri('a'), uri('b')],
      joined_at: new Date().toISOString(),
    },
  ]);
  const track = addExclusion(db, { kind: 'track', key: uri('b') });
  expect(track.members).toEqual([uri('a'), uri('b')]);
  const groups = createTrackGroups(db);
  groups.undo({ key: uri('a'), revision: groups.review().revision });
  expect(createAnalytics(db).dashboard(filters).summary.events).toBe(1);
  removeExclusion(db, { id: track.id });
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const artist = addExclusion(db, { kind: 'artist', key: group.key });
  expect(artist.members).toEqual(['alias', 'alpha']);
  artists.undo({
    key: group.key,
    revision: artists.configuration(group.key).revision,
  });
  expect(createAnalytics(db).dashboard(filters).summary.events).toBe(0);
  removeExclusion(db, { id: artist.id });
  expect(createAnalytics(db).dashboard(filters).summary.events).toBe(3);
});

test('backups round-trip exclusions, accept older versions and roll back malformed rules', () => {
  const source = memory();
  importHistory(source, 'history.json', [event('2026-01-01')]);
  addExclusion(source, { kind: 'track', key: uri('a') });
  const backup = exportBackup(source);
  expect(backup.version).toBe(9);
  const target = memory();
  expect(importHistory(target, 'backup.json', backup).already_imported).toBe(
    false,
  );
  expect(listExclusions(target)).toEqual(backup.exclusions);
  expect(createAnalytics(target).dashboard(filters).summary.events).toBe(0);
  expect(exportBackup(target).observations).toEqual(backup.observations);
  expect(importHistory(target, 'again.json', backup).already_imported).toBe(
    true,
  );
  const older = memory();
  const { exclusions: _rules, ...old } = backup;
  void _rules;
  importHistory(older, 'v8.json', { ...old, version: 8 });
  expect(listExclusions(older)).toEqual([]);
  expect(createAnalytics(older).dashboard(filters).summary.events).toBe(1);
  const broken = memory();
  expect(() =>
    importHistory(broken, 'broken.json', {
      ...backup,
      exclusions: [
        { ...backup.exclusions[0], members: ['spotify:episode:wrong'] },
      ],
    }),
  ).toThrow();
  expect(getCoverage(broken).observations).toBe(0);
  expect(listExclusions(broken)).toEqual([]);
  expect(() =>
    importHistory(broken, 'missing.json', { ...old, version: 9 }),
  ).toThrow();
});

test('exportExclusions remains exported for backups and lists all exclusions', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2026-01-01'),
    event('2026-01-02', 'b', 'Beta'),
  ]);
  expect(exportExclusions(db)).toEqual([]);

  const trackRule = addExclusion(db, { kind: 'track', key: uri('a') });
  const artistRule = addExclusion(db, { kind: 'artist', key: 'beta' });
  const expected = listExclusions(db);

  expect(exportExclusions(db)).toEqual(expected);
  expect(exportExclusions(db)).toEqual(
    [trackRule, artistRule].sort((a, b) => a.id.localeCompare(b.id)),
  );
  expect(exportBackup(db).exclusions).toEqual(exportExclusions(db));
  // @ts-expect-error exportExclusions no longer accepts an observations filter argument
  expect(exportExclusions(db, [])).toEqual(expected);
});

test('exclusions survive a database reopen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-exclusions-'));
  directories.push(dir);
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  try {
    importHistory(db, 'history.json', [event('2026-01-01')]);
    addExclusion(db, { kind: 'artist', key: 'alpha' });
  } finally {
    db.close();
  }
  const reopened = trackDatabase(openDatabase(path));
  expect(listExclusions(reopened)).toHaveLength(1);
  expect(createAnalytics(reopened).dashboard(filters).summary.events).toBe(0);
});

test('exclusion routes enforce authentication, origin and input validation', async () => {
  const db = memory();
  importHistory(db, 'history.json', [event('2026-01-01')]);
  const base = 'http://127.0.0.1:3005';
  const app = createApp(db, { publicUrl: base });
  const locked = createApp(db, { publicUrl: base, password: 'secret' });
  const request = (method: string, body?: unknown, origin = base) =>
    new Request(base + '/api/exclusions', {
      method,
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  expect((await locked.handle(request('GET'))).status).toBe(401);
  expect(
    (await locked.handle(request('POST', { kind: 'artist', key: 'alpha' })))
      .status,
  ).toBe(401);
  expect(
    (
      await app.handle(
        request('POST', { kind: 'artist', key: 'alpha' }, 'https://evil.test'),
      )
    ).status,
  ).toBe(403);
  for (const input of [
    null,
    {},
    { kind: ['artist'], key: 'alpha' },
    { kind: 'album', key: 'alpha:album' },
    { kind: 'artist', key: 'missing' },
  ])
    expect((await app.handle(request('POST', input))).status).toBe(400);
  const response = await app.handle(
    request('POST', { kind: 'track', key: uri('a') }),
  );
  expect(response.status).toBe(200);
  const rule = await response.json();
  expect(
    (await (await app.handle(request('GET'))).json()).exclusions,
  ).toHaveLength(1);
  expect((await app.handle(request('DELETE', { id: 'bad' }))).status).toBe(400);
  expect((await app.handle(request('DELETE', { id: rule.id }))).status).toBe(
    200,
  );
  expect((await (await app.handle(request('GET'))).json()).exclusions).toEqual(
    [],
  );
});

test('addExclusion resolves Spotify URI tracks, local:music: tracks, and grouped tracks deterministically', () => {
  const db = memory();
  const trackA = uri('a');
  const trackB = uri('b');
  importHistory(db, 'tracks.json', [
    event('2026-01-01', 'a', 'Zeta', {
      master_metadata_track_name: 'Song Z',
      spotify_track_uri: trackA,
    }),
    event('2026-01-02', 'a', 'Alpha', {
      master_metadata_track_name: 'Song B',
      spotify_track_uri: trackA,
    }),
    event('2026-01-03', 'a', 'Alpha', {
      master_metadata_track_name: 'Song A',
      spotify_track_uri: trackA,
    }),
    event('2026-01-04', 'b', 'Beta', {
      master_metadata_track_name: 'Song Early',
      spotify_track_uri: trackB,
    }),
  ]);
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'local song',
      artistName: 'local artist',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-02 12:00',
      trackName: 'Local Song',
      artistName: 'Local Artist',
      msPlayed: 180000,
    },
  ]);

  const singleUri = addExclusion(db, { kind: 'track', key: trackA });
  expect(singleUri).toMatchObject({
    kind: 'track',
    name: 'Song A',
    artist: 'Alpha',
    members: [trackA],
  });

  const localRule = addExclusion(db, {
    kind: 'track',
    key: 'local:music:local artist:local song',
  });
  expect(localRule).toMatchObject({
    kind: 'track',
    name: 'Local Song',
    artist: 'Local Artist',
    members: ['local:music:local artist:local song'],
  });

  restoreTrackGroups(db, [
    {
      key: trackA,
      members: [trackA, trackB],
      joined_at: new Date().toISOString(),
    },
  ]);
  const groupedRule = addExclusion(db, { kind: 'track', key: trackB });
  expect(groupedRule).toMatchObject({
    kind: 'track',
    name: 'Song A',
    artist: 'Alpha',
    members: [trackA, trackB],
  });

  expect(() => addExclusion(db, { kind: 'track', key: uri('z') })).toThrow(
    'This music entry is no longer available. Refresh and try again.',
  );
  expect(() =>
    addExclusion(db, { kind: 'track', key: 'local:music:missing:song' }),
  ).toThrow('This music entry is no longer available. Refresh and try again.');
});

test('addExclusion matches ASCII and non-ASCII Unicode artists including covering-index fallback', () => {
  const db = memory();
  importHistory(db, 'artists.json', [
    event('2026-01-01', 'a', '  Alpha  '),
    event('2026-01-02', 'b', 'ALPHA'),
    event('2026-01-03', 'c', 'Édith Piaf'),
    event('2026-01-04', 'd', 'Cafe\u0301'),
    event('2026-01-05', 'e', '\tTab Artist\u00a0'),
  ]);

  const ascii = addExclusion(db, { kind: 'artist', key: 'alpha' });
  expect(ascii).toMatchObject({
    kind: 'artist',
    name: '  Alpha  ',
    artist: '  Alpha  ',
    members: ['alpha'],
  });

  const accented = addExclusion(db, { kind: 'artist', key: 'édith piaf' });
  expect(accented).toMatchObject({
    kind: 'artist',
    name: 'Édith Piaf',
    artist: 'Édith Piaf',
    members: ['édith piaf'],
  });

  const nfc = addExclusion(db, { kind: 'artist', key: 'café' });
  expect(nfc).toMatchObject({
    kind: 'artist',
    name: 'Cafe\u0301',
    artist: 'Cafe\u0301',
    members: ['café'],
  });

  const whitespace = addExclusion(db, {
    kind: 'artist',
    key: 'tab artist',
  });
  expect(whitespace).toMatchObject({
    kind: 'artist',
    name: '\tTab Artist\u00a0',
    artist: '\tTab Artist\u00a0',
    members: ['tab artist'],
  });

  // Non-NFC input must not falsely match even when NFD exists in observations.
  expect(() => addExclusion(db, { kind: 'artist', key: 'cafe\u0301' })).toThrow(
    'This music entry is no longer available. Refresh and try again.',
  );
});

test('duplicate addExclusion saves preserve original created_at without bumping revision', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2026-01-01', 'a', 'Alpha'),
    event('2026-01-02', 'b', 'Beta'),
  ]);

  addExclusion(db, { kind: 'track', key: uri('b') });
  const track = addExclusion(db, { kind: 'track', key: uri('a') });
  const artist = addExclusion(db, { kind: 'artist', key: 'alpha' });

  const originalCreatedAt = '2020-01-01T00:00:00.000Z';
  for (const rule of [track, artist]) {
    db.query('UPDATE listening_exclusions SET data_json=? WHERE id=?').run(
      JSON.stringify({ ...rule, created_at: originalCreatedAt }),
      rule.id,
    );
  }
  const revisionBefore = readState(db, 'revision');

  const dupTrack = addExclusion(db, { kind: 'track', key: uri('a') });
  const dupArtist = addExclusion(db, { kind: 'artist', key: 'alpha' });

  expect(dupTrack).toEqual({ ...track, created_at: originalCreatedAt });
  expect(dupArtist).toEqual({ ...artist, created_at: originalCreatedAt });
  expect(readState(db, 'revision')).toBe(revisionBefore);
});

test('addExclusion saves the artist spelling main picked: first by SQLite order that normalize() matches', () => {
  const db = memory();
  importHistory(db, 'artists.json', [
    event('2026-01-01', 'a', 'Café'),
    event('2026-01-02', 'b', 'CAFÉ'),
    event('2026-01-03', 'c', 'beta'),
    event('2026-01-04', 'd', '\tBeta\n'),
    event('2026-01-05', 'e', 'élan'),
    event('2026-01-06', 'f', 'Élan'),
  ]);
  // SQLite's lower(trim()) folds ASCII only and trims spaces only, so it
  // misses CAFÉ, the tab/newline spelling and the decomposed É.
  for (const [key, spelling] of [
    ['café', 'CAFÉ'],
    ['beta', '\tBeta\n'],
    ['élan', 'Élan'],
  ])
    expect(addExclusion(db, { kind: 'artist', key })).toMatchObject({
      kind: 'artist',
      name: spelling,
      artist: spelling,
      members: [key],
    });
});

test('addExclusion orders local track spellings by UTF-8 bytes like SQLite', () => {
  const db = memory();
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'Song',
      artistName: '😀 Band',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-02 12:00',
      trackName: 'Song',
      artistName: '﻿😀 Band',
      msPlayed: 180000,
    },
  ]);
  // U+FEFF sorts after the emoji's surrogates in JS but before its UTF-8
  // bytes in SQLite; both spellings normalize to the same local identity.
  expect(
    addExclusion(db, { kind: 'track', key: 'local:music:😀 band:song' }),
  ).toMatchObject({ name: 'Song', artist: '﻿😀 Band' });
});

test('addExclusion finds local tracks stored with an empty URI', () => {
  const db = memory();
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'Empty Uri Song',
      artistName: 'Empty Artist',
      msPlayed: 180000,
    },
  ]);
  db.query("UPDATE observations SET uri='' WHERE title='Empty Uri Song'").run();
  expect(
    addExclusion(db, {
      kind: 'track',
      key: 'local:music:empty artist:empty uri song',
    }),
  ).toMatchObject({ name: 'Empty Uri Song', artist: 'Empty Artist' });
});

test('local track exclusion uses observations_music_local covering index with early exit and handles NULL/empty URIs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-local-index-'));
  directories.push(dir);
  const dbPath = join(dir, 'archive.db');
  const firstOpen = openDatabase(dbPath);
  firstOpen.close();
  // Reopening an existing v2 database creates/retains the index idempotently.
  const db = trackDatabase(openDatabase(dbPath));

  const indexNames = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='observations'",
    )
    .all()
    .map((row) => row.name);
  expect(indexNames).toContain('observations_music_local');

  const plan = db
    .query<{ detail: string }, []>(
      "EXPLAIN QUERY PLAN SELECT DISTINCT artist, title, uri FROM observations WHERE content_type = 'music' AND (uri IS NULL OR uri = '') ORDER BY artist, title, uri",
    )
    .all()
    .map((row) => row.detail);
  expect(plan).toEqual([
    'SCAN observations USING COVERING INDEX observations_music_local',
  ]);
  expect(plan.some((line) => line.includes('USE TEMP B-TREE'))).toBe(false);

  // Extended-only archive (zero local rows) immediately rejects missing local key.
  const trackMid = uri('m');
  const trackLate = uri('z');
  importHistory(db, 'extended.json', [
    event('2026-01-01', 'm', 'Mid Artist'),
    event('2026-01-02', 'z', 'Zeta Artist'),
  ]);
  expect(() =>
    addExclusion(db, { kind: 'track', key: 'local:music:missing:track' }),
  ).toThrow('This music entry is no longer available. Refresh and try again.');

  // Add local rows with both uri IS NULL and uri = '' plus a row sorting before
  // and after Mid Artist.
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-02-01 12:00',
      trackName: 'Alpha Local',
      artistName: 'Alpha Local Artist',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-02 12:00',
      trackName: 'Null And Empty',
      artistName: 'Beta Artist',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-03 12:00',
      trackName: 'Null And Empty',
      artistName: 'Beta Artist',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-04 12:00',
      trackName: 'Empty Only',
      artistName: 'Gamma Artist',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-05 12:00',
      trackName: 'Late Local',
      artistName: 'Omega Local Artist',
      msPlayed: 180000,
    },
  ]);
  // Turn one of the Beta Artist rows and the Gamma Artist row into empty-string URI.
  db.query(
    "UPDATE observations SET uri='' WHERE id = (SELECT id FROM observations WHERE artist='Beta Artist' ORDER BY id LIMIT 1)",
  ).run();
  db.query("UPDATE observations SET uri='' WHERE artist='Gamma Artist'").run();

  // Mixed group where Spotify URI ('Mid Artist') sorts before local member ('Omega Local Artist'):
  // early exit preserves Spotify URI spelling.
  const lateLocalKey = 'local:music:omega local artist:late local';
  const joinedAt = new Date().toISOString();
  const insertGroupMember = db.query(
    'INSERT INTO track_group_members (uri, group_key, joined_at) VALUES (?, ?, ?)',
  );
  insertGroupMember.run(trackMid, trackMid, joinedAt);
  insertGroupMember.run(lateLocalKey, trackMid, joinedAt);
  expect(addExclusion(db, { kind: 'track', key: lateLocalKey })).toMatchObject({
    kind: 'track',
    name: 'Song m',
    artist: 'Mid Artist',
    members: [lateLocalKey, trackMid],
  });

  // Mixed group where local member ('Alpha Local Artist') sorts before Spotify URI ('Zeta Artist'):
  // local spelling wins and stops at first match.
  const earlyLocalKey = 'local:music:alpha local artist:alpha local';
  insertGroupMember.run(trackLate, trackLate, joinedAt);
  insertGroupMember.run(earlyLocalKey, trackLate, joinedAt);
  expect(addExclusion(db, { kind: 'track', key: trackLate })).toMatchObject({
    kind: 'track',
    name: 'Alpha Local',
    artist: 'Alpha Local Artist',
    members: [earlyLocalKey, trackLate],
  });

  // Both uri IS NULL and uri = '' rows are resolvable through the covering index.
  expect(
    addExclusion(db, {
      kind: 'track',
      key: 'local:music:beta artist:null and empty',
    }),
  ).toMatchObject({
    kind: 'track',
    name: 'Null And Empty',
    artist: 'Beta Artist',
  });
  expect(
    addExclusion(db, {
      kind: 'track',
      key: 'local:music:gamma artist:empty only',
    }),
  ).toMatchObject({
    kind: 'track',
    name: 'Empty Only',
    artist: 'Gamma Artist',
  });

  // Unicode NFC/case/whitespace normalization and SQLite UTF-8 byte ordering
  // (U+FEFF sorts before emoji UTF-8 bytes in SQLite BINARY order).
  importHistory(db, 'unicode-local.json', [
    {
      endTime: '2026-02-06 12:00',
      trackName: 'Cafe\u0301 Song',
      artistName: '\t\u00c9dith\u00a0',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-07 12:00',
      trackName: 'Emoji Track',
      artistName: '😀 Group',
      msPlayed: 180000,
    },
    {
      endTime: '2026-02-08 12:00',
      trackName: 'Emoji Track',
      artistName: 'Emoji Placeholder',
      msPlayed: 180000,
    },
  ]);
  db.query(
    "UPDATE observations SET artist = char(0xFEFF) || '😀 Group' WHERE artist = 'Emoji Placeholder'",
  ).run();
  expect(
    addExclusion(db, {
      kind: 'track',
      key: 'local:music:édith:café song',
    }),
  ).toMatchObject({
    name: 'Cafe\u0301 Song',
    artist: '\t\u00c9dith\u00a0',
  });
  expect(
    addExclusion(db, {
      kind: 'track',
      key: 'local:music:😀 group:emoji track',
    }),
  ).toMatchObject({
    name: 'Emoji Track',
    artist: '\uFEFF😀 Group',
  });
});
