import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, readState } from '../../src/server/database';
import {
  closeDatabases,
  event as baseEvent,
  memory,
} from './fixtures/database';
import { exportBackup, importHistory } from '../../src/server/importer';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import {
  createArtists,
  exportArtistSettings,
  parseArtistId,
} from '../../src/server/artists';
import {
  createCatalog,
  getCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
  setImageOverride,
  slimCatalog,
} from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import { addExclusion } from '../../src/server/exclusions';
import {
  listArtistOrigins,
  saveArtistOrigin,
} from '../../src/server/listening-stories-origins';
import { createLibrary, routeLibrary } from '../../src/server/routes/library';
import { AnalyticsError } from '../../src/server/analytics-cache/worker';
import { routeReports } from '../../src/server/routes/reports';
import { rankingDecorators } from '../../src/server/routes/ranking-decoration';
import { routeExploreReports } from '../../src/server/routes/explore';
import { createExplore } from '../../src/server/explore';
import { createMetadataRankings } from '../../src/server/metadata-rankings';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';

afterEach(closeDatabases);

test('an explicit artwork lookup replaces an owner-supplied name with provider evidence and retains the override', async () => {
  const { db, artists } = fixture();
  artists.profile({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    id: id('m'),
  });
  setImageOverride(db, 'artist', id('m'), 'https://i.scdn.co/image/abc');
  const app = createApp(db, {
    publicUrl: 'http://127.0.0.1:3005',
    metadataFetch: (async () =>
      new Response(
        JSON.stringify({
          provider_name: 'Spotify',
          type: 'rich',
          title: 'Provider artist name',
          thumbnail_url: 'https://i.scdn.co/image/def',
        }),
      )) as typeof fetch,
  });
  const result = await app.metadata.resolve(
    'artist',
    id('m'),
    'spotify-oembed',
  );
  expect(result.job.status).toBe('done');
  expect(artists.find('alpha')).toMatchObject({
    name: 'Provider artist name',
    image: 'https://i.scdn.co/image/abc',
    fields: { name: { source: 'spotify-oembed', status: 'supplied' } },
  });
  expect(getCatalog(db, 'artist', id('m'))?.image).toBe(
    'https://i.scdn.co/image/def',
  );
});

const id = (letter: string) => letter.repeat(22);
const event = (artist: string, day: number, ms = 60000) =>
  baseEvent(`2026-01-${String(day).padStart(2, '0')}`, 'Song', artist, {
    ms_played: ms,
    skipped: undefined,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: `spotify:track:${id(day === 1 ? 't' : 'u')}`,
  });
const filters = parseFilters(new URLSearchParams());
function fixture() {
  const db = memory();
  importHistory(db, 'artists.json', [
    event('Alpha', 1),
    event('アルファ', 2, 1000),
    event('アルファ', 3),
  ]);
  mergeCatalog(db, 'artist', id('a'), { name: 'Alpha' }, 'spotify-api');
  mergeCatalog(
    db,
    'track',
    id('t'),
    { name: 'Song', artists: [{ id: id('b'), name: 'Alpha' }] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'album',
    id('z'),
    { name: 'Album', artists: [{ id: id('c'), name: 'アルファ' }] },
    'spotify-api',
  );
  return { db, artists: createArtists(db), analytics: createAnalytics(db) };
}

test('ambiguous profiles include embedded identities; exact selections and artwork work before fetching metadata', () => {
  const { db, artists, analytics } = fixture();
  const original = exportBackup(db);
  const stats = analytics.dashboard(filters);
  expect(createCatalog(db).find('artist', 'Alpha', 'Alpha')).toBeNull();
  expect(artists.find('alpha')).toBeNull();
  const config = artists.configuration('alpha');
  expect(config.candidates.map((c) => c.id)).toEqual([id('a'), id('b')]);
  artists.profile({
    key: 'alpha',
    revision: config.revision,
    id: `spotify:artist:${id('b')}`,
  });
  expect(artists.find('alpha')?.id).toBe(id('b'));
  expect(getCatalog(db, 'artist', id('b'))).toMatchObject({
    source: 'owner-selection',
    fields: { name: { fetched_at: null } },
  });
  expect(getCatalog(db, 'artist', id('b'))?.fetched_at).toBeUndefined();
  setImageOverride(db, 'artist', id('b'), 'https://i.scdn.co/image/abc');
  ingestSpotifyCatalog(db, 'artist', {
    id: id('b'),
    name: 'Verified Alpha',
    images: [{ url: 'https://i.scdn.co/image/def' }],
    genres: ['rock'],
  });
  expect(artists.find('alpha')).toMatchObject({
    name: 'Verified Alpha',
    image: 'https://i.scdn.co/image/abc',
    source: 'spotify-api',
  });
  expect(getCatalog(db, 'artist', id('b'))?.image).toBe(
    'https://i.scdn.co/image/def',
  );
  setImageOverride(db, 'artist', id('b'), null, true);
  expect(artists.find('alpha')?.image).toBe('https://i.scdn.co/image/def');
  artists.profile(
    { key: 'alpha', revision: artists.configuration('alpha').revision },
    true,
  );
  expect(artists.find('alpha')).toBeNull();
  artists.profile({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    id: `https://open.spotify.com/intl-es/artist/${id('m')}?si=example`,
  });
  expect(artists.find('alpha')?.id).toBe(id('m'));
  expect(artists.configuration('alpha').profile?.artist_id).toBe(id('m'));
  artists.profile(
    { key: 'alpha', revision: artists.configuration('alpha').revision },
    true,
  );
  expect(artists.find('alpha')).toBeNull();
  expect(exportBackup(db).observations).toEqual(original.observations);
  expect(analytics.dashboard(filters).summary).toEqual(stats.summary);
  expect(analytics.dashboard(filters).tracks).toEqual(stats.tracks);
  expect(analytics.dashboard(filters).artists).toEqual(stats.artists);
});

test('a sole embedded artist ID supports manual artwork, validates URLs and never borrows an album cover', () => {
  const { db, artists } = fixture();
  expect(artists.find('アルファ')).toMatchObject({ id: id('c'), image: null });
  expect(() =>
    setImageOverride(db, 'artist', id('c'), 'https://example.com/image/abc'),
  ).toThrow('supported HTTPS');
  expect(getCatalog(db, 'artist', id('c'))).toBeNull();
  setImageOverride(db, 'artist', id('c'), 'https://i.scdn.co/image/abc');
  expect(artists.find('アルファ')?.image).toBe('https://i.scdn.co/image/abc');
  for (const value of [
    `https://evil.test/artist/${id('a')}`,
    `https://open.spotify.com/track/${id('a')}`,
    `spotify:album:${id('a')}`,
    `https://open.spotify.com@evil.test/artist/${id('a')}`,
    'javascript:alert(1)',
    'a',
    null,
  ])
    expect(() => parseArtistId(value)).toThrow();
  expect(parseArtistId(id('a'))).toBe(id('a'));
});

test('music grouping consistently resolves totals, first observations, Insights and details without changing source/track/album identities', () => {
  const { db, artists, analytics } = fixture();
  importHistory(db, 'podcast.json', [
    {
      ts: '2026-01-04T12:00:00Z',
      ms_played: 60000,
      episode_name: 'Episode',
      episode_show_name: 'Alpha',
      spotify_episode_uri: `spotify:episode:${id('e')}`,
    },
  ]);
  const original = exportBackup(db);
  const before = analytics.dashboard(filters);
  const beforeHabits = analytics.habits(filters);
  const history = analytics.history(filters, 0, 100);
  const grouped = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'My artist',
    members: ['alpha', 'アルファ'],
  });
  const report = analytics.dashboard(filters);
  const habits = analytics.habits(filters);
  expect(report.summary).toEqual({
    ...before.summary,
    unique_artists: 1,
    first_observed_artists: 1,
  });
  expect(report.artists).toHaveLength(1);
  expect(report.artists[0]).toMatchObject({
    key: grouped.key,
    name: 'My artist',
    count: 3,
    measured_ms: 121000,
  });
  expect(report.tracks).toEqual(before.tracks);
  expect(report.albums).toEqual(before.albums);
  expect(habits.insights.months[0]).toMatchObject({
    first_observed_artists: 1,
    leader: { count: 3, entity: { key: grouped.key, name: 'My artist' } },
  });
  expect(habits.insights.dayparts[2].artists).toHaveLength(1);
  expect(analytics.details(filters, 'artist', 'alpha')).toMatchObject({
    key: grouped.key,
    name: 'My artist',
    events: 3,
    measured_ms: 121000,
  });
  expect(
    analytics.details(filters, 'artist', grouped.key)?.tracks,
  ).toHaveLength(2);
  const filtered = parseFilters(
    new URLSearchParams(
      'range=custom&from=2026-01-02&to=2026-01-03&minimum_ms=30000',
    ),
  );
  expect(analytics.dashboard(filtered).summary).toMatchObject({
    events: 1,
    unique_artists: 1,
    first_observed_artists: 0,
  });
  expect(
    analytics.habits(filtered).insights.months[0].first_observed_artists,
  ).toBe(0);
  expect(analytics.details(filtered, 'artist', grouped.key)?.events).toBe(1);
  const all = analytics.dashboard(
    parseFilters(new URLSearchParams('content=all')),
  );
  expect(all.artists.map((a) => [a.name, a.count])).toEqual([
    ['My artist', 3],
    ['Alpha', 1],
  ]);
  expect(
    analytics.dashboard(parseFilters(new URLSearchParams('content=podcast')))
      .artists[0],
  ).toMatchObject({
    key: 'alpha',
    name: 'Alpha',
    count: 1,
    music_artist: false,
  });
  expect(analytics.history(filters, 0, 100)).toEqual(history);
  const after = exportBackup(db);
  for (const field of [
    'observations',
    'source_records',
    'import_observations',
  ] as const)
    expect(after[field]).toEqual(original[field]);
  artists.undo({
    key: grouped.key,
    revision: artists.configuration(grouped.key).revision,
  });
  expect(analytics.dashboard(filters).artists).toEqual(before.artists);
  expect(analytics.habits(filters).insights).toEqual(beforeHabits.insights);
});

test('group names do not collide with existing artists; edits support in-place member removal while preserving metadata and undo cleans up group origins', () => {
  const { db, artists, analytics } = fixture();
  importHistory(db, 'third.json', [event('Other', 5), event('Fourth', 6)]);
  artists.profile({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    id: id('a'),
  });
  saveArtistOrigin(db, {
    artist_key: 'alpha',
    countries: ['JP'],
    meaning: 'origin',
    source_url: 'https://example.com/alpha',
    note: 'Member origin',
  });
  const input = {
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Other',
    members: ['alpha', 'アルファ'],
  };
  const group = artists.group(input);
  expect(artists.configuration(group.key).profile).toBeNull();
  expect(analytics.dashboard(filters).artists).toHaveLength(3);
  expect(
    new Set(analytics.dashboard(filters).artists.map((a) => a.key)).size,
  ).toBe(3);
  expect(() => artists.group(input)).toThrow('archive changed');
  const config = artists.configuration(group.key);
  expect(() =>
    artists.group({
      key: 'other',
      revision: config.revision,
      name: 'Bad',
      members: ['other', 'alpha'],
    }),
  ).toThrow('ungrouped');
  expect(() =>
    artists.group({
      key: 'other',
      revision: config.revision,
      name: 'Missing self',
      members: ['fourth', 'fourth'],
    }),
  ).toThrow('current artist');
  expect(() =>
    artists.group({
      key: group.key,
      revision: config.revision,
      name: 'Too few',
      members: ['alpha'],
    }),
  ).toThrow('2–100');
  expect(() =>
    artists.group({
      key: group.key,
      revision: config.revision,
      name: 'No original members',
      members: ['other', 'fourth'],
    }),
  ).toThrow('at least one current member');
  expect(artists.configuration(group.key).revision).toBe(config.revision);
  expect(artists.configuration(group.key).group?.members).toEqual([
    'alpha',
    'アルファ',
  ]);
  artists.group({
    key: group.key,
    revision: config.revision,
    name: 'Renamed',
    members: [...config.group!.members, 'other'],
  });
  expect(analytics.dashboard(filters).artists[0]).toMatchObject({
    name: 'Renamed',
    count: 4,
  });
  artists.profile({
    key: group.key,
    revision: artists.configuration(group.key).revision,
    id: id('m'),
  });
  saveArtistOrigin(db, {
    artist_key: group.key,
    countries: ['GB'],
    meaning: 'formation',
    source_url: 'https://example.com/group',
    note: 'Group origin',
  });
  // In-place removal of a saved member preserves the group key, profile, and origin.
  const updated = artists.group({
    key: group.key,
    revision: artists.configuration(group.key).revision,
    name: 'Renamed',
    members: ['alpha', 'other'],
  });
  expect(updated.key).toBe(group.key);
  expect(artists.configuration(group.key).group?.members).toEqual([
    'alpha',
    'other',
  ]);
  expect(artists.configuration(group.key).profile?.artist_id).toBe(id('m'));
  expect(listArtistOrigins(db).map((o) => o.artist_key)).toEqual([
    'alpha',
    group.key,
  ]);
  artists.undo({
    key: group.key,
    revision: artists.configuration(group.key).revision,
  });
  expect(artists.configuration('alpha').profile?.artist_id).toBe(id('a'));
  expect(
    exportArtistSettings(db).artist_profiles.map((p) => p.artist_key),
  ).toEqual(['alpha']);
  expect(listArtistOrigins(db).map((o) => o.artist_key)).toEqual(['alpha']);
});

test('v6 backups restore artist decisions and overrides idempotently; older versions work and conflicts roll back every table', () => {
  const { db, artists } = fixture();
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'アルファ'],
  });
  artists.profile({
    key: group.key,
    revision: artists.configuration(group.key).revision,
    id: id('m'),
  });
  setImageOverride(db, 'artist', id('m'), 'https://i.scdn.co/image/abc');
  const backup = exportBackup(db);
  const target = memory();
  importHistory(target, 'backup.json', backup);
  expect(exportArtistSettings(target)).toEqual(exportArtistSettings(db));
  expect(createArtists(target).find(group.key)?.image).toBe(
    'https://i.scdn.co/image/abc',
  );
  expect(importHistory(target, 'again.json', backup).already_imported).toBe(
    true,
  );
  for (const version of [2, 3, 4, 5]) {
    const old = memory();
    importHistory(old, 'old.json', {
      ...backup,
      version,
      artist_groups: undefined,
      artist_profiles: undefined,
    });
    expect(exportArtistSettings(old)).toEqual({
      artist_groups: [],
      artist_profiles: [],
    });
  }
  const invalid = [
    { ...backup, artist_groups: undefined },
    {
      ...backup,
      artist_groups: [
        { ...backup.artist_groups[0], members: ['alpha', 'alpha'] },
      ],
    },
    {
      ...backup,
      artist_profiles: [{ ...backup.artist_profiles[0], artist_id: id('q') }],
    },
    {
      ...backup,
      artist_profiles: [backup.artist_profiles[0], backup.artist_profiles[0]],
    },
  ];
  for (const value of invalid) {
    const empty = memory();
    const before = exportBackup(empty);
    expect(() => importHistory(empty, 'invalid.json', value)).toThrow();
    expect({ ...exportBackup(empty), exported_at: before.exported_at }).toEqual(
      before,
    );
  }
  const before = exportBackup(target);
  const revision = readState(target, 'revision');
  expect(() =>
    importHistory(target, 'conflict.json', {
      ...backup,
      artist_groups: [{ ...backup.artist_groups[0], name: 'Conflicting' }],
    }),
  ).toThrow('conflict');
  expect({ ...exportBackup(target), exported_at: before.exported_at }).toEqual(
    before,
  );
  expect(readState(target, 'revision')).toBe(revision);
  const targetArtists = createArtists(target);
  targetArtists.profile({
    key: group.key,
    revision: targetArtists.configuration(group.key).revision,
    id: id('q'),
  });
  const changed = exportBackup(target);
  expect(() => importHistory(target, 'profile-conflict.json', backup)).toThrow(
    'profile selections conflict',
  );
  expect({ ...exportBackup(target), exported_at: changed.exported_at }).toEqual(
    changed,
  );
});

test('artist routes require authentication and same origin, expose options for music, and perform no implicit provider requests', async () => {
  const { db, artists } = fixture();
  const base = 'http://127.0.0.1:3005';
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    origin = base,
  ) =>
    new Request(base + path, {
      method,
      headers: { Origin: origin },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const protectedApp = createApp(db, { password: 'test', publicUrl: base });
  for (const [path, method] of [
    ['/api/artists', 'GET'],
    ['/api/artists/profile', 'POST'],
    ['/api/artists/profile', 'DELETE'],
    ['/api/artist-groups', 'POST'],
    ['/api/artist-groups', 'DELETE'],
  ])
    expect((await protectedApp.handle(request(path, method))).status).toBe(401);
  let calls = 0;
  const offline = (() => {
    calls++;
    throw new Error('Unexpected network request');
  }) as unknown as typeof fetch;
  const app = createApp(db, {
    publicUrl: base,
    spotifyFetch: offline,
    metadataFetch: offline,
  });
  const detail = await (
    await app.handle(request('/api/entity?kind=artist&key=alpha'))
  ).json();
  expect(detail.catalog).toBeNull();
  expect(detail.artist_config.candidates).toHaveLength(2);
  const input = {
    key: 'alpha',
    revision: detail.artist_config.revision,
    id: id('b'),
  };
  expect(
    (
      await app.handle(
        request(
          '/api/artists/profile',
          'POST',
          input,
          'https://elsewhere.test',
        ),
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await app.handle(
        request('/api/artists/profile', 'POST', {
          ...input,
          id: `spotify:track:${id('b')}`,
        }),
      )
    ).status,
  ).toBe(400);
  expect(
    (await app.handle(request('/api/artists/profile', 'POST', input))).status,
  ).toBe(200);
  expect(
    (
      await (
        await app.handle(request('/api/entity?kind=artist&key=alpha'))
      ).json()
    ).catalog.id,
  ).toBe(id('b'));
  const report = await (await app.handle(request('/api/report'))).json();
  expect(
    report.artists.find((a: { key: string }) => a.key === 'alpha').catalog.id,
  ).toBe(id('b'));
  const groupInput = {
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'アルファ'],
  };
  expect(
    (
      await app.handle(
        request(
          '/api/artist-groups',
          'POST',
          groupInput,
          'https://elsewhere.test',
        ),
      )
    ).status,
  ).toBe(403);
  const response = await app.handle(
    request('/api/artist-groups', 'POST', groupInput),
  );
  expect(response.status).toBe(200);
  const group = await response.json();
  expect(
    (
      await (
        await app.handle(request(`/api/entity?kind=artist&key=${group.key}`))
      ).json()
    ).events,
  ).toBe(3);
  expect(
    (
      await app.handle(
        request('/api/artist-groups', 'DELETE', {
          key: group.key,
          revision: artists.configuration(group.key).revision,
        }),
      )
    ).status,
  ).toBe(200);
  expect(calls).toBe(0);
});

test('shared analytics statisticalEvents produces identical routeReports, rankingDecorators, and routeExploreReports payloads', async () => {
  const db = memory();
  const excludedTrackUri = `spotify:track:${id('x')}`;
  importHistory(db, 'equivalence.json', [
    {
      ts: '2025-02-01T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Alpha One',
      master_metadata_album_artist_name: 'Alpha',
      master_metadata_album_album_name: 'Alpha Album',
      spotify_track_uri: `spotify:track:${id('a')}`,
    },
    {
      ts: '2025-02-02T12:00:00Z',
      ms_played: 15000,
      skipped: true,
      master_metadata_track_name: 'Alpha Skipped',
      master_metadata_album_artist_name: 'Alpha',
      master_metadata_album_album_name: 'Alpha Album',
      spotify_track_uri: `spotify:track:${id('b')}`,
    },
    {
      ts: '2025-02-03T12:00:00Z',
      ms_played: 10000,
      skipped: true,
      master_metadata_track_name: 'Skip Track',
      master_metadata_album_artist_name: 'Skipped Only',
      master_metadata_album_album_name: 'Skip Album',
      spotify_track_uri: `spotify:track:${id('s')}`,
    },
    {
      ts: '2025-02-04T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Excluded Song',
      master_metadata_album_artist_name: 'Excluded Artist',
      master_metadata_album_album_name: 'Excluded Album',
      spotify_track_uri: `spotify:track:${id('e')}`,
    },
    {
      ts: '2025-02-05T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Excluded Track Only',
      master_metadata_album_artist_name: 'Beta',
      master_metadata_album_album_name: 'Beta Album',
      spotify_track_uri: excludedTrackUri,
    },
    {
      ts: '2026-01-10T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Beta Song',
      master_metadata_album_artist_name: 'Beta',
      master_metadata_album_album_name: 'Beta Album',
      spotify_track_uri: `spotify:track:${id('c')}`,
    },
    {
      ts: '2026-01-11T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Gamma Song',
      master_metadata_album_artist_name: 'Gamma',
      master_metadata_album_album_name: 'Gamma Album',
      spotify_track_uri: `spotify:track:${id('g')}`,
    },
    {
      ts: '2026-01-12T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Gamma JP',
      master_metadata_album_artist_name: 'ガンマ',
      master_metadata_album_album_name: 'Gamma Album',
      spotify_track_uri: `spotify:track:${id('h')}`,
    },
  ]);
  mergeCatalog(
    db,
    'artist',
    id('1'),
    { name: 'Alpha', image: 'https://i.scdn.co/image/alpha' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    id('2'),
    { name: 'Beta', image: 'https://i.scdn.co/image/beta' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    id('3'),
    { name: 'Combined Gamma', image: 'https://i.scdn.co/image/gamma' },
    'spotify-api',
  );
  const setupArtists = createArtists(db);
  setupArtists.profile({
    key: 'alpha',
    revision: setupArtists.configuration('alpha').revision,
    id: id('1'),
  });
  const group = setupArtists.group({
    key: 'gamma',
    revision: setupArtists.configuration('gamma').revision,
    name: 'Combined Gamma',
    members: ['gamma', 'ガンマ'],
  });
  setupArtists.profile({
    key: group.key,
    revision: setupArtists.configuration(group.key).revision,
    id: id('3'),
  });
  addExclusion(db, { kind: 'artist', key: 'excluded artist' });
  addExclusion(db, { kind: 'track', key: excludedTrackUri });

  const makeServices = (shared: boolean) => {
    const analytics = createAnalytics(db);
    const catalog = createCatalog(db);
    const library = shared
      ? createLibrary(db, catalog, {
          statisticalEvents: analytics.statisticalEvents,
        })
      : createLibrary(db, catalog);
    return {
      analytics,
      catalog,
      ...library,
      explore: createExplore(db, analytics),
      metadataRankings: createMetadataRankings(db, analytics),
    };
  };

  const shared = makeServices(true);
  const standalone = makeServices(false);

  expect(shared.artists.has('skipped only')).toBe(false);
  expect(shared.artists.has('excluded artist')).toBe(false);
  expect(shared.artists.has('alpha')).toBe(true);
  expect(shared.artists.has(group.key)).toBe(true);

  const rawArtists = shared.analytics.dashboard(filters).artists;
  expect(
    JSON.stringify(
      rankingDecorators(shared.catalog, shared.artists).artists(rawArtists),
    ),
  ).toBe(
    JSON.stringify(
      rankingDecorators(standalone.catalog, standalone.artists).artists(
        rawArtists,
      ),
    ),
  );

  const reportPaths = [
    '/api/report',
    '/api/rankings?kind=artists',
    '/api/entity?kind=artist&key=alpha',
    `/api/entity?kind=artist&key=${group.key}`,
  ];
  for (const path of reportPaths) {
    const url = new URL(path, 'http://127.0.0.1:3005');
    const sharedRes = routeReports(new Request(url), url, shared)!;
    const standaloneRes = routeReports(new Request(url), url, standalone)!;
    expect(sharedRes.status).toBe(standaloneRes.status);
    expect(await sharedRes.text()).toBe(await standaloneRes.text());
  }

  const explorePaths = [
    '/api/explore/compare?earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-31',
    '/api/explore/journeys?key=alpha',
    `/api/explore/journeys?key=${group.key}`,
  ];
  for (const path of explorePaths) {
    const url = new URL(path, 'http://127.0.0.1:3005');
    const sharedRes = routeExploreReports(
      new Request(url),
      url,
      shared.explore,
      shared.catalog,
      shared.artists,
    )!;
    const standaloneRes = routeExploreReports(
      new Request(url),
      url,
      standalone.explore,
      standalone.catalog,
      standalone.artists,
    )!;
    expect(sharedRes.status).toBe(standaloneRes.status);
    expect(await sharedRes.text()).toBe(await standaloneRes.text());
  }
});

test('cold /api/report decoration performs zero direct effective_events scans when wired to analytics.statisticalEvents', async () => {
  const { db } = fixture();
  let fullEventScans = 0;
  let anyEffectiveEventQueries = 0;
  const querySpy = spyOn(db, 'query').mockImplementation(((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('effective_events')) {
      anyEffectiveEventQueries++;
    }
    if (
      (sql.includes('FROM effective_events') ||
        sql.includes('FROM observations')) &&
      sql.includes('ORDER BY occurred_at,id')
    ) {
      fullEventScans++;
    }
    return (
      Object.getPrototypeOf(db).query as (
        s: string,
        ...args: unknown[]
      ) => unknown
    ).call(db, sql, ...rest);
  }) as typeof db.query);

  try {
    // 1. Cold createCalculator /api/report performs exactly one full effective_events scan
    const calculate = createCalculator(db);
    const calc = calculationFor(
      new URL('/api/report', 'http://127.0.0.1:3005'),
    )!;
    const result = await calculate(calc, Date.now());
    expect(result.status).toBe(200);
    expect(fullEventScans).toBe(1);

    // 2. Cold artist decoration with analytics.statisticalEvents adds zero effective_events queries
    fullEventScans = 0;
    anyEffectiveEventQueries = 0;
    const analytics = createAnalytics(db);
    const catalog = createCatalog(db);
    const shared = createLibrary(db, catalog, {
      statisticalEvents: analytics.statisticalEvents,
    });
    const report = analytics.dashboard(filters);
    expect(fullEventScans).toBe(1);
    const queriesBeforeDecoration = anyEffectiveEventQueries;
    rankingDecorators(catalog, shared.artists).artists(report.artists);
    expect(fullEventScans).toBe(1);
    expect(anyEffectiveEventQueries).toBe(queriesBeforeDecoration);

    // 3. Revision bump refreshes analytics.statisticalEvents and artists together
    importHistory(db, 'delta.json', [event('Delta', 4)]);
    expect(shared.artists.has('delta')).toBe(true);
    expect(fullEventScans).toBe(2);
    // Subsequent analytics.dashboard on the same revision reuses the snapshot
    analytics.dashboard(filters);
    expect(fullEventScans).toBe(2);
  } finally {
    querySpy.mockRestore();
  }
});

test('GET /api/artists and artist mutations run off-thread without main-thread effective_events scans on a file-backed server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'artists-worker-'));
  const path = join(dir, 'archive.db');
  const db = openDatabase(path);
  const analyticsService = createAnalyticsService(db, { databasePath: path });
  try {
    // Seed 120 distinct artists so entries beyond the 100-entry pagination cap exist.
    const rows = Array.from({ length: 120 }, (_, i) => ({
      ts: new Date(Date.UTC(2026, 0, 1) + i * 120000).toISOString(),
      ms_played: 60000,
      master_metadata_track_name: `Track ${i}`,
      master_metadata_album_artist_name: `Artist ${String(i).padStart(3, '0')}`,
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${String(i).padStart(22, '0')}`,
    }));
    // Give Artist 000 an extra play so it sorts ahead of equal-count entries.
    rows.push({
      ts: new Date(Date.UTC(2026, 0, 2)).toISOString(),
      ms_played: 60000,
      master_metadata_track_name: 'Track 0',
      master_metadata_album_artist_name: 'Artist 000',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${'0'.padStart(22, '0')}`,
    });
    importHistory(db, 'many-artists.json', rows);

    const base = 'http://127.0.0.1:3005';
    const app = createApp(db, { publicUrl: base, analyticsService });

    let mainThreadEffectiveEventQueries = 0;
    const querySpy = spyOn(db, 'query').mockImplementation(((
      sql: string,
      ...rest: unknown[]
    ) => {
      if (sql.includes('effective_events')) mainThreadEffectiveEventQueries++;
      return (
        Object.getPrototypeOf(db).query as (
          s: string,
          ...args: unknown[]
        ) => unknown
      ).call(db, sql, ...rest);
    }) as typeof db.query);

    try {
      // 1. Cold GET /api/artists runs in analytics-worker.ts without scanning effective_events on main thread.
      const cold = await app.handle(new Request(`${base}/api/artists`));
      expect(cold.status).toBe(200);
      expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
      expect(mainThreadEffectiveEventQueries).toBe(0);
      const coldBody = await cold.json();
      expect(coldBody.total).toBe(120);
      expect(coldBody.entries).toHaveLength(100);
      expect(coldBody.entries[0]).toMatchObject({
        key: 'artist 000',
        count: 2,
      });

      // 2. Ignored query params (including ?all=1, timezone, range) hit the same canonical cache entry.
      const warmAll = await app.handle(
        new Request(
          `${base}/api/artists?all=1&timezone=America/New_York&range=30d`,
        ),
      );
      expect(warmAll.status).toBe(200);
      expect(warmAll.headers.get('X-Analytics-Cache')).toBe('hit');
      expect((await warmAll.json()).entries).toHaveLength(100);

      // 3. Normalized search terms share one cache entry.
      const searchCold = await app.handle(
        new Request(`${base}/api/artists?search=%20ARTIST%20115%20`),
      );
      expect(searchCold.status).toBe(200);
      expect(searchCold.headers.get('X-Analytics-Cache')).toBe('miss');
      const searchBody = await searchCold.json();
      expect(searchBody.total).toBe(1);
      expect(searchBody.entries[0].key).toBe('artist 115');

      const searchWarm = await app.handle(
        new Request(`${base}/api/artists?search=artist%20115`),
      );
      expect(searchWarm.status).toBe(200);
      expect(searchWarm.headers.get('X-Analytics-Cache')).toBe('hit');

      // 4. Catalog updates do NOT invalidate /api/artists (catalog: false).
      mergeCatalog(
        db,
        'artist',
        id('a'),
        { name: 'Artist 115', image: 'https://i.scdn.co/image/artist115' },
        'spotify-api',
      );
      const afterCatalog = await app.handle(
        new Request(`${base}/api/artists?search=artist%20115`),
      );
      expect(afterCatalog.headers.get('X-Analytics-Cache')).toBe('hit');
      expect(mainThreadEffectiveEventQueries).toBe(0);

      // 5. POST & DELETE /api/artists/profile for an artist beyond top-100 cap run without main-thread scans.
      const currentRev = Number(readState(db, 'revision'));
      const staleProfile = await app.handle(
        new Request(`${base}/api/artists/profile`, {
          method: 'POST',
          headers: { Origin: base },
          body: JSON.stringify({
            key: 'artist 115',
            revision: currentRev - 1,
            id: id('a'),
          }),
        }),
      );
      expect(staleProfile.status).toBe(400);
      expect((await staleProfile.json()).error).toBe(
        'The archive changed. Refresh and review your artist selection again.',
      );

      const saveProfile = await app.handle(
        new Request(`${base}/api/artists/profile`, {
          method: 'POST',
          headers: { Origin: base },
          body: JSON.stringify({
            key: 'artist 115',
            revision: currentRev,
            id: id('a'),
          }),
        }),
      );
      expect(saveProfile.status).toBe(200);
      expect(await saveProfile.json()).toEqual({ key: 'artist 115' });
      expect(mainThreadEffectiveEventQueries).toBe(0);

      // Revision bump invalidates cached /api/artists.
      const afterProfileList = await app.handle(
        new Request(`${base}/api/artists?search=artist%20115`),
      );
      expect(afterProfileList.headers.get('X-Analytics-Cache')).toBe('miss');

      const deleteProfile = await app.handle(
        new Request(`${base}/api/artists/profile`, {
          method: 'DELETE',
          headers: { Origin: base },
          body: JSON.stringify({
            key: 'artist 115',
            revision: Number(readState(db, 'revision')),
          }),
        }),
      );
      expect(deleteProfile.status).toBe(200);
      expect(mainThreadEffectiveEventQueries).toBe(0);

      // 6. POST & DELETE /api/artist-groups for artists beyond top-100 cap run without main-thread scans.
      const createGroup = await app.handle(
        new Request(`${base}/api/artist-groups`, {
          method: 'POST',
          headers: { Origin: base },
          body: JSON.stringify({
            key: 'artist 115',
            revision: Number(readState(db, 'revision')),
            name: 'Combined 115+116',
            members: ['artist 115', 'artist 116'],
          }),
        }),
      );
      expect(createGroup.status).toBe(200);
      const grouped = await createGroup.json();
      expect(grouped.key).toMatch(/^artist-group:/);
      expect(mainThreadEffectiveEventQueries).toBe(0);

      const undoGroup = await app.handle(
        new Request(`${base}/api/artist-groups`, {
          method: 'DELETE',
          headers: { Origin: base },
          body: JSON.stringify({
            key: grouped.key,
            revision: Number(readState(db, 'revision')),
          }),
        }),
      );
      expect(undoGroup.status).toBe(200);
      expect(await undoGroup.json()).toEqual({ key: 'artist 115' });
      expect(mainThreadEffectiveEventQueries).toBe(0);

      // 7. File-backed worker keeps /api/health responsive during GET /api/artists.
      const listReq = app.handle(new Request(`${base}/api/artists`));
      const healthRes = await Promise.race([
        app.handle(new Request(`${base}/api/health`)),
        Bun.sleep(500).then(() => {
          throw new Error('HTTP blocked by GET /api/artists');
        }),
      ]);
      expect(healthRes.status).toBe(200);
      expect((await listReq).status).toBe(200);
      expect(mainThreadEffectiveEventQueries).toBe(0);
    } finally {
      querySpy.mockRestore();
    }
  } finally {
    analyticsService.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('artist saves still succeed when the analytics worker is busy', async () => {
  const { db, artists } = fixture();
  const library = createLibrary(db, createCatalog(db));
  const busy = async () => {
    throw new AnalyticsError('Analytics is busy. Retry shortly.');
  };
  const base = 'http://127.0.0.1:3005';
  const input = {
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    id: id('b'),
  };
  const response = await routeLibrary(
    new Request(base + '/api/artists/profile', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
    new URL(base + '/api/artists/profile'),
    library,
    busy,
  );
  expect(response!.status).toBe(200);
  const app = createApp(db, { publicUrl: base });
  const detail = await (
    await app.handle(
      new Request(base + '/api/entity?kind=artist&key=alpha', {
        headers: { Origin: base },
      }),
    )
  ).json();
  expect(detail.catalog.id).toBe(id('b'));
});

test('ArtistLookupSnapshot preserves decoration parity, skips artistCandidates, bounds warm SQLite queries, and refreshes after mutations', async () => {
  const db = memory();
  const rows: Array<Record<string, unknown>> = [];
  // Seed 40 music artists across 2025 and 2026 so rankings, weekly favorites, compare, and journeys all have multi-item batches.
  for (let i = 0; i < 40; i++) {
    const artistName = `Artist ${String(i).padStart(2, '0')}`;
    const trackId = String(i).padStart(22, '1');
    const year = i % 2 === 0 ? 2025 : 2026;
    const day = (i % 28) + 1;
    rows.push({
      ts: `${year}-01-${String(day).padStart(2, '0')}T12:00:00Z`,
      ms_played: 180000,
      master_metadata_track_name: `Song ${i}`,
      master_metadata_album_artist_name: artistName,
      master_metadata_album_album_name: `Album ${i}`,
      spotify_track_uri: `spotify:track:${trackId}`,
    });
    mergeCatalog(
      db,
      'artist',
      String(i).padStart(22, 'a'),
      { name: artistName, image: `https://i.scdn.co/image/artist-${i}` },
      'spotify-api',
    );
  }
  // Extra plays for group members to verify tie-breaking sort order: b.count - a.count || a.key.localeCompare(b.key).
  rows.push(
    {
      ts: '2026-02-01T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song 02b',
      master_metadata_album_artist_name: 'Artist 02',
      master_metadata_album_album_name: 'Album 02',
      spotify_track_uri: `spotify:track:${'2'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-02T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song 02c',
      master_metadata_album_artist_name: 'Artist 02',
      master_metadata_album_album_name: 'Album 02',
      spotify_track_uri: `spotify:track:${'2'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-03T12:00:00Z',
      ms_played: 180000,
      episode_name: 'Episode 1',
      episode_show_name: 'Podcast Show',
      spotify_episode_uri: `spotify:episode:${id('p')}`,
    },
  );
  importHistory(db, 'batch-snapshot.json', rows);
  // Add an ambiguous second catalog match for Artist 05 and a dedicated profile for Artist 04.
  mergeCatalog(
    db,
    'artist',
    id('z'),
    { name: 'Artist 05', image: 'https://i.scdn.co/image/artist-5-alt' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    id('y'),
    {
      name: 'Profiled Artist 04',
      image: 'https://i.scdn.co/image/artist-4-prof',
    },
    'spotify-api',
  );

  const analytics = createAnalytics(db);
  const catalog = createCatalog(db);
  const library = createLibrary(db, catalog, {
    statisticalEvents: analytics.statisticalEvents,
  });
  const explore = createExplore(db, analytics);
  const services = {
    analytics,
    catalog,
    ...library,
    explore,
    metadataRankings: createMetadataRankings(db, analytics),
  };

  // Group Artist 01 (1 play), Artist 02 (3 plays), Artist 03 (1 play) -> sorted names: ['Artist 02', 'Artist 01', 'Artist 03'].
  const group = library.artists.group({
    key: 'artist 01',
    revision: library.artists.configuration('artist 01').revision,
    name: 'Combined Trio',
    members: ['artist 03', 'artist 01', 'artist 02'],
  });
  library.artists.profile({
    key: 'artist 04',
    revision: library.artists.configuration('artist 04').revision,
    id: id('y'),
  });

  // 1. Output parity against direct per-item lookups (including group member sort order and non-music items).
  const allArtists = analytics.dashboard(
    parseFilters(new URLSearchParams('content=all')),
  ).artists;
  expect(allArtists.length).toBeGreaterThanOrEqual(30);
  const decorated = rankingDecorators(catalog, library.artists).artists(
    allArtists,
  );
  const expected = allArtists.map((item) => {
    const owned = !!item.music_artist && library.artists.has(item.key);
    const config = owned ? library.artists.configuration(item.key) : null;
    return {
      ...item,
      artist_names: config?.group
        ? config.members.map((member) => member.name)
        : undefined,
      catalog: slimCatalog(
        owned
          ? library.artists.find(item.key)
          : catalog.find('artist', item.name, item.artist),
      ),
    };
  });
  expect(decorated).toEqual(expected);
  expect(decorated.find((a) => a.key === group.key)?.artist_names).toEqual([
    'Artist 02',
    'Artist 01',
    'Artist 03',
  ]);
  expect(decorated.find((a) => a.key === 'artist 04')?.catalog?.id).toBe(
    id('y'),
  );
  expect(decorated.find((a) => a.key === 'artist 05')?.catalog).toBeNull();
  expect(
    decorated.find((a) => a.name === 'Podcast Show')?.artist_names,
  ).toBeUndefined();

  // 2. Zero artistCandidates() calls during ranking decoration, while /api/entity still returns candidates.
  let candidateCalls = 0;
  const origSnapshot = catalog.snapshot;
  const catalogWithSpy = {
    ...catalog,
    snapshot: () => {
      const snap = origSnapshot();
      return {
        ...snap,
        artistCandidates: (names: string[]) => {
          candidateCalls++;
          return snap.artistCandidates(names);
        },
      };
    },
    artistCandidates: (names: string[]) => {
      candidateCalls++;
      return catalog.artistCandidates(names);
    },
  };
  rankingDecorators(catalogWithSpy, library.artists).artists(allArtists);
  expect(candidateCalls).toBe(0);
  const entityUrl = new URL(
    '/api/entity?kind=artist&key=artist%2005',
    'http://127.0.0.1:3005',
  );
  const entityRes = routeReports(new Request(entityUrl), entityUrl, services)!;
  const entityBody = await entityRes.json();
  expect(entityBody.artist_config.candidates).toHaveLength(2);

  // 3. Warm caches, then assert bounded SQLite query counts across batch decoration and routes.
  const warmPaths = [
    '/api/report',
    '/api/rankings?kind=artists&limit=100',
    '/api/weekly-favorites',
    '/api/chapter-summary',
  ];
  for (const path of warmPaths) {
    const url = new URL(path, 'http://127.0.0.1:3005');
    routeReports(new Request(url), url, services);
  }
  const explorePaths = [
    '/api/explore/compare?earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-31',
    '/api/explore/journeys',
  ];
  for (const path of explorePaths) {
    const url = new URL(path, 'http://127.0.0.1:3005');
    routeExploreReports(
      new Request(url),
      url,
      explore,
      catalog,
      library.artists,
    );
  }

  let sqlCount = 0;
  const querySpy = spyOn(db, 'query').mockImplementation(((
    sql: string,
    ...rest: unknown[]
  ) => {
    sqlCount++;
    return (
      Object.getPrototypeOf(db).query as (
        s: string,
        ...args: unknown[]
      ) => unknown
    ).call(db, sql, ...rest);
  }) as typeof db.query);

  try {
    // Isolated batch decoration of 39 items: 1 catalog_revision + 1 combined artist revision/lineage = 2 queries.
    sqlCount = 0;
    rankingDecorators(catalog, library.artists).artists(allArtists);
    expect(sqlCount).toBe(2);

    // Non-music-only batch skips artists.lookupSnapshot() completely: only 1 catalog_revision query.
    const podcastOnly = allArtists.filter((a) => !a.music_artist);
    expect(podcastOnly.length).toBeGreaterThan(0);
    sqlCount = 0;
    rankingDecorators(catalog, library.artists).artists(podcastOnly);
    expect(sqlCount).toBe(1);

    // Warm route query counts stay O(1) instead of scaling with artist count.
    for (const path of warmPaths) {
      sqlCount = 0;
      const url = new URL(path, 'http://127.0.0.1:3005');
      const res = routeReports(new Request(url), url, services)!;
      expect(res.status).toBe(200);
      expect(sqlCount).toBeLessThanOrEqual(10);
    }
    for (const path of explorePaths) {
      sqlCount = 0;
      const url = new URL(path, 'http://127.0.0.1:3005');
      const res = routeExploreReports(
        new Request(url),
        url,
        explore,
        catalog,
        library.artists,
      )!;
      expect(res.status).toBe(200);
      expect(sqlCount).toBeLessThanOrEqual(10);
    }
  } finally {
    querySpy.mockRestore();
  }

  // 4. Fresh reads after profile(), group(), and undo() mutations while prior snapshots stay immutable.
  const beforeProfileSnap = library.artists.lookupSnapshot();
  expect(beforeProfileSnap.find('artist 05')).toBeNull();
  library.artists.profile({
    key: 'artist 05',
    revision: library.artists.configuration('artist 05').revision,
    id: id('z'),
  });
  expect(beforeProfileSnap.find('artist 05')).toBeNull();
  expect(library.artists.lookupSnapshot().find('artist 05')?.id).toBe(id('z'));

  const beforeGroupSnap = library.artists.lookupSnapshot();
  expect(beforeGroupSnap.has('artist 06')).toBe(true);
  const newGroup = library.artists.group({
    key: 'artist 06',
    revision: library.artists.configuration('artist 06').revision,
    name: 'Duo 6+7',
    members: ['artist 06', 'artist 07'],
  });
  expect(beforeGroupSnap.has('artist 06')).toBe(true);
  expect(beforeGroupSnap.has(newGroup.key)).toBe(false);
  const afterGroupSnap = library.artists.lookupSnapshot();
  expect(afterGroupSnap.has('artist 06')).toBe(false);
  expect(afterGroupSnap.has(newGroup.key)).toBe(true);
  expect(afterGroupSnap.groupMemberNames(newGroup.key)).toEqual([
    'Artist 06',
    'Artist 07',
  ]);

  library.artists.undo({
    key: newGroup.key,
    revision: library.artists.configuration(newGroup.key).revision,
  });
  expect(afterGroupSnap.has(newGroup.key)).toBe(true);
  const afterUndoSnap = library.artists.lookupSnapshot();
  expect(afterUndoSnap.has(newGroup.key)).toBe(false);
  expect(afterUndoSnap.has('artist 06')).toBe(true);
  expect(afterUndoSnap.groupMemberNames(newGroup.key)).toBeUndefined();
});

test('artists.list handles empty, whitespace, ASCII, mixed-case, and Unicode NFC/NFD queries with exact shape, sort order, total, and 100-entry cap', () => {
  const db = memory();
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < 110; i++) {
    rows.push({
      ts: new Date(Date.UTC(2026, 0, 1) + i * 60000).toISOString(),
      ms_played: 60000,
      master_metadata_track_name: `Track ${i}`,
      master_metadata_album_artist_name: `Artist ${String(i).padStart(3, '0')}`,
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${String(i).padStart(22, '1')}`,
    });
  }
  // Extra plays for Artist 050 and Björk to verify count-desc then key-asc sort order.
  rows.push(
    {
      ts: '2026-02-01T00:00:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Hit 1',
      master_metadata_album_artist_name: 'Artist 050',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${'50'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-01T00:05:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Hit 2',
      master_metadata_album_artist_name: 'Artist 050',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: `spotify:track:${'50'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-01T00:10:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Jóga',
      master_metadata_album_artist_name: 'Björk',
      master_metadata_album_album_name: 'Homogenic',
      spotify_track_uri: `spotify:track:${'200'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-01T00:15:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Hyperballad',
      master_metadata_album_artist_name: 'Björk',
      master_metadata_album_album_name: 'Post',
      spotify_track_uri: `spotify:track:${'201'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-01T00:20:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Eres',
      master_metadata_album_artist_name: 'Café Tacvba',
      master_metadata_album_album_name: 'Cuatro Caminos',
      spotify_track_uri: `spotify:track:${'202'.padStart(22, '1')}`,
    },
    {
      ts: '2026-02-01T00:25:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'Paranoid Android',
      master_metadata_album_artist_name: 'Radiohead',
      master_metadata_album_album_name: 'OK Computer',
      spotify_track_uri: `spotify:track:${'203'.padStart(22, '1')}`,
    },
  );
  importHistory(db, 'list-search.json', rows);
  const artists = createArtists(db);

  const empty = artists.list('');
  const whitespace = artists.list('   \t  ');
  expect(empty.total).toBe(113);
  expect(empty.entries).toHaveLength(100);
  expect(whitespace).toEqual(empty);
  expect(empty.entries[0]).toEqual({
    key: 'artist 050',
    name: 'Artist 050',
    count: 3,
    group_key: null,
  });
  expect(empty.entries[1]).toEqual({
    key: 'björk',
    name: 'Björk',
    count: 2,
    group_key: null,
  });
  expect(empty.entries[2]).toEqual({
    key: 'artist 000',
    name: 'Artist 000',
    count: 1,
    group_key: null,
  });

  // Non-empty query with >100 matches keeps exact total and 100-item cap in sort order.
  const manyMatches = artists.list('  ARTIST ');
  expect(manyMatches.revision).toBe(empty.revision);
  expect(manyMatches.total).toBe(110);
  expect(manyMatches.entries).toHaveLength(100);
  expect(manyMatches.entries[0].key).toBe('artist 050');
  expect(manyMatches.entries[1].key).toBe('artist 000');

  // Mixed-case ASCII query.
  const ascii = artists.list('  RaDiOhEaD  ');
  expect(ascii.total).toBe(1);
  expect(ascii.entries).toEqual([
    { key: 'radiohead', name: 'Radiohead', count: 1, group_key: null },
  ]);

  // Unicode NFC and decomposed NFD queries both match composed artist names.
  const nfcBjork = artists.list('björk');
  const nfdBjork = artists.list('BJO\u0308RK');
  expect(nfcBjork.total).toBe(1);
  expect(nfcBjork.entries[0].name).toBe('Björk');
  expect(nfdBjork).toEqual(nfcBjork);

  const nfdCafe = artists.list('cafe\u0301');
  expect(nfdCafe.total).toBe(1);
  expect(nfdCafe.entries[0]).toEqual({
    key: 'café tacvba',
    name: 'Café Tacvba',
    count: 1,
    group_key: null,
  });

  // Non-matching query returns empty list and zero total.
  expect(artists.list('no-such-artist')).toEqual({
    revision: empty.revision,
    total: 0,
    entries: [],
  });
});

test('artists.list caches normalized names lazily per revision and refreshes on importHistory, group, undo, and preloaded snapshots', () => {
  const db = memory();
  const row = (ts: string, artist: string, trackNum: string) => ({
    ts,
    ms_played: 60000,
    master_metadata_track_name: `Track ${trackNum}`,
    master_metadata_album_artist_name: artist,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: `spotify:track:${trackNum.padStart(22, '0')}`,
  });
  importHistory(db, 'initial.json', [
    row('2026-01-01T00:00:00Z', 'Alpha', '1'),
    row('2026-01-01T00:05:00Z', 'Beta', '2'),
    row('2026-01-01T00:10:00Z', 'Björk', '3'),
    row('2026-01-01T00:15:00Z', 'Café Tacvba', '4'),
  ]);
  const artists = createArtists(db);
  // Warm up entry loading for the current revision before spying on Unicode normalization.
  const initialSnapshot = artists.snapshot();

  const normalizeSpy = spyOn(String.prototype, 'normalize');
  try {
    // Empty and whitespace-only queries take the fast path without building searchNames.
    expect(artists.list('').total).toBe(4);
    expect(artists.list('   ').total).toBe(4);
    expect(normalizeSpy).toHaveBeenCalledTimes(0);

    // First non-empty query populates searchNames once (2 non-ASCII entries: Björk, Café Tacvba).
    expect(artists.list('alpha').total).toBe(1);
    expect(normalizeSpy).toHaveBeenCalledTimes(2);

    // Repeated non-empty queries on the same revision reuse searchNames without re-normalizing entries.
    expect(artists.list('beta').total).toBe(1);
    expect(artists.list('tacvba').total).toBe(1);
    expect(artists.list('alpha').total).toBe(1);
    expect(normalizeSpy).toHaveBeenCalledTimes(2);
  } finally {
    normalizeSpy.mockRestore();
  }

  // 1. importHistory bumps revision and invalidates searchNames.
  importHistory(db, 'second.json', [row('2026-01-02T00:00:00Z', 'Zoé', '5')]);
  const afterImport = artists.list('zoe\u0301');
  expect(afterImport.revision).toBeGreaterThan(initialSnapshot.revision);
  expect(afterImport.total).toBe(1);
  expect(afterImport.entries[0].name).toBe('Zoé');

  // 2. artists.group bumps revision and refreshes cached entries and searchNames.
  const grouped = artists.group({
    key: 'alpha',
    revision: afterImport.revision,
    name: 'Alpha + Beta',
    members: ['alpha', 'beta'],
  });
  const afterGroup = artists.list('alpha');
  expect(afterGroup.revision).toBeGreaterThan(afterImport.revision);
  expect(afterGroup.entries[0].group_key).toBe(grouped.key);

  // 3. artists.undo bumps revision and clears group_key in refreshed list.
  artists.undo({
    key: grouped.key,
    revision: afterGroup.revision,
  });
  const afterUndo = artists.list('alpha');
  expect(afterUndo.revision).toBeGreaterThan(afterGroup.revision);
  expect(afterUndo.entries[0].group_key).toBeNull();

  // 4. applyLoaded via a preloaded snapshot clears searchNames so stale normalized names never leak.
  const otherArtists = createArtists(db);
  // Warm searchNames on current revision, then bump revision via another import.
  expect(otherArtists.list('alpha').total).toBe(1);
  importHistory(db, 'third.json', [
    row('2026-01-03T00:00:00Z', 'Sigur Rós', '6'),
  ]);
  const latestRev = Number(readState(db, 'revision'));
  const preloaded = {
    revision: latestRev,
    entries: [
      {
        key: 'preloaded artist',
        name: 'Preloaded Artist',
        count: 5,
        group_key: null,
      },
    ],
  };
  // Trigger load(preloaded) -> applyLoaded() via a rejected profile save (before bumpRevision).
  expect(() =>
    otherArtists.profile(
      { key: 'preloaded artist', revision: latestRev, id: 'not-a-valid-id' },
      false,
      preloaded,
    ),
  ).toThrow();
  const afterPreloaded = otherArtists.list('preloaded');
  expect(afterPreloaded.revision).toBe(latestRev);
  expect(afterPreloaded.total).toBe(1);
  expect(afterPreloaded.entries[0].name).toBe('Preloaded Artist');
  expect(otherArtists.list('alpha').total).toBe(0);
});

test('GET /api/entity returns canonical artist_key for tracks and albums, including grouped music artists', async () => {
  const db = memory();
  const base = 'https://stats.example.test';
  const req = (path: string, method = 'GET', body?: unknown) =>
    new Request(base + path, {
      method,
      headers: {
        origin: base,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  const trackA = `spotify:track:${id('a')}`;
  const trackB = `spotify:track:${id('b')}`;
  importHistory(db, 'entity-artist-keys.json', [
    {
      ts: '2025-05-01T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song A',
      master_metadata_album_artist_name: 'Alpha',
      master_metadata_album_album_name: 'Alpha LP',
      spotify_track_uri: trackA,
    },
    {
      ts: '2025-05-02T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song B',
      master_metadata_album_artist_name: 'アルファ',
      master_metadata_album_album_name: 'Alias LP',
      spotify_track_uri: trackB,
    },
  ]);

  const offline = (() => {
    throw new Error('Unexpected network request');
  }) as unknown as typeof fetch;
  const app = createApp(db, {
    publicUrl: base,
    spotifyFetch: offline,
    metadataFetch: offline,
  });

  // Before grouping, track and album resolve to normalized ungrouped artist keys.
  const trackBefore = await (
    await app.handle(
      req(`/api/entity?kind=track&key=${encodeURIComponent(trackA)}`),
    )
  ).json();
  expect(trackBefore.artist_key).toBe('alpha');
  expect(trackBefore.albums[0]?.key).toBeTruthy();

  const albumBefore = await (
    await app.handle(
      req(
        `/api/entity?kind=album&key=${encodeURIComponent(trackBefore.albums[0].key)}`,
      ),
    )
  ).json();
  expect(albumBefore.artist_key).toBe('alpha');

  // Group 'alpha' and 'アルファ' into one canonical music artist group.
  const artists = createArtists(db);
  const groupRes = await app.handle(
    req('/api/artist-groups', 'POST', {
      key: 'alpha',
      revision: artists.configuration('alpha').revision,
      name: 'Combined Alpha',
      members: ['alpha', 'アルファ'],
    }),
  );
  expect(groupRes.status).toBe(200);
  const group = await groupRes.json();

  const trackAfterA = await (
    await app.handle(
      req(`/api/entity?kind=track&key=${encodeURIComponent(trackA)}`),
    )
  ).json();
  const trackAfterB = await (
    await app.handle(
      req(`/api/entity?kind=track&key=${encodeURIComponent(trackB)}`),
    )
  ).json();
  const albumAfter = await (
    await app.handle(
      req(
        `/api/entity?kind=album&key=${encodeURIComponent(trackAfterB.albums[0].key)}`,
      ),
    )
  ).json();

  expect(trackAfterA.artist_key).toBe(group.key);
  expect(trackAfterB.artist_key).toBe(group.key);
  expect(albumAfter.artist_key).toBe(group.key);
});
