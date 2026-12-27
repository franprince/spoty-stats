import { expect, spyOn, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import * as detailsModule from '../../src/server/analytics/details';
import {
  buildEntityDetails,
  buildMonthlyRankIndex,
  type MonthlyRankIndex,
} from '../../src/server/analytics/details';
import { createArtists } from '../../src/server/artists';
import {
  createAlbumKeyMemoizer,
  importHistory,
} from '../../src/server/importer';
import { restoreTrackGroups } from '../../src/server/track-groups';
import { event as baseEvent, filters, uri } from './fixtures/database';

const event = (day: string, artist: string, title = artist + ' song') =>
  baseEvent(day + 'T10:00:00Z', title, artist, {
    ms_played: 60000,
    spotify_track_uri: 'spotify:track:' + (artist + title).padEnd(22, 'x'),
  });
const times = (count: number, day: string, artist: string, title?: string) =>
  Array.from({ length: count }, (_, i) =>
    event(
      day.slice(0, 8) + String(Number(day.slice(8)) + i).padStart(2, '0'),
      artist,
      title,
    ),
  );

test('details carry the selection total and every month with its chart rank', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      ...times(3, '2025-01-01', 'Alpha'),
      ...times(2, '2025-01-10', 'Beta'),
      ...times(1, '2025-03-01', 'Alpha'),
      ...times(5, '2025-03-10', 'Beta'),
    ]);
    const analytics = createAnalytics(db);
    const alpha = analytics.details(filters(), 'artist', 'alpha')!;
    expect(alpha.selection_events).toBe(11);
    expect(alpha.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 1 },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
      { month: '2025-03', events: 1, measured_ms: 60000, rank: 2 },
    ]);
    // A month's counts are the selection's: a custom range keeps its months.
    const march = analytics.details(
      filters('range=custom&from=2025-03-01&to=2025-03-31'),
      'artist',
      'alpha',
    )!;
    expect(march.selection_events).toBe(6);
    expect(march.months).toEqual([
      { month: '2025-03', events: 1, measured_ms: 60000, rank: 2 },
    ]);
  } finally {
    db.close();
  }
});

test('ties share a place, and songs and albums rank among their own kind', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      ...times(2, '2025-01-05', 'Beta', 'Two'),
      ...times(3, '2025-01-10', 'Beta', 'Three'),
    ]);
    const analytics = createAnalytics(db);
    const alpha = analytics.details(filters(), 'artist', 'alpha')!;
    // Beta leads with 5; Alpha is second.
    expect(alpha.months?.[0]).toMatchObject({ events: 2, rank: 2 });
    const one = analytics.details(
      filters(),
      'track',
      'spotify:track:' + 'AlphaOne'.padEnd(22, 'x'),
    )!;
    // "Three" has 3; "One" and "Two" tie on 2 and share second place.
    expect(one.months?.[0]).toMatchObject({ events: 2, rank: 2 });
    const album = analytics.details(filters(), 'album', 'alpha:alpha album')!;
    expect(album.months?.[0]).toMatchObject({ events: 2, rank: 2 });
  } finally {
    db.close();
  }
});

test('months are local: a listen late on January 31 in UTC is February in Tokyo', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      { ...event('2025-01-10', 'Alpha'), ts: '2025-01-10T10:00:00Z' },
      { ...event('2025-01-31', 'Alpha'), ts: '2025-01-31T23:30:00Z' },
    ]);
    const analytics = createAnalytics(db);
    const at = (timezone: string) =>
      analytics
        .details(
          parseFilters(new URLSearchParams(`range=all&timezone=${timezone}`)),
          'artist',
          'alpha',
        )!
        .months?.map((m) => [m.month, m.events]);
    expect(at('UTC')).toEqual([['2025-01', 2]]);
    expect(at('Asia/Tokyo')).toEqual([
      ['2025-01', 1],
      ['2025-02', 1],
    ]);
  } finally {
    db.close();
  }
});

test('songs chart among songs: an episode neither takes a place nor gets one', () => {
  const db = openDatabase(':memory:');
  try {
    const episode = (day: string) => ({
      ts: day + 'T12:00:00Z',
      ms_played: 120000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'P'.repeat(22),
    });
    importHistory(db, 'a.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      episode('2025-01-05'),
      episode('2025-01-06'),
      episode('2025-01-07'),
    ]);
    const analytics = createAnalytics(db);
    const all = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=all'),
    );
    const song = analytics.details(
      all,
      'track',
      'spotify:track:' + 'AlphaOne'.padEnd(22, 'x'),
    )!;
    expect(song.months).toEqual([
      { month: '2025-01', events: 2, measured_ms: 120000, rank: 1 },
    ]);
    const show = analytics.history(all, 0, 1).items[0];
    const id = analytics.details(all, 'track', show.uri!);
    expect(id?.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 360000, rank: null },
    ]);
  } finally {
    db.close();
  }
});

test('cached entity details match uncached results across kinds, ties, aliases, groups, episodes, and 240-month windows', () => {
  const db = openDatabase(':memory:');
  try {
    const epUri = 'spotify:episode:' + 'E'.repeat(22);
    importHistory(db, 'mixed.json', [
      // Pre-window event (> 240 months before 2025-03)
      {
        ts: '2004-01-15T10:00:00Z',
        ms_played: 90000,
        master_metadata_track_name: 'Vintage',
        master_metadata_album_artist_name: 'Café',
        master_metadata_album_album_name: 'Naïve',
        spotify_track_uri: uri(1),
        skipped: false,
      },
      // 2025-01: tie for 1st between track 1 (via alias 1+2 = 2 plays) and track 3 (2 plays), track 4 has 1 play (rank 3)
      {
        ts: '2025-01-02T10:00:00Z',
        ms_played: 120000,
        master_metadata_track_name: 'Vintage',
        master_metadata_album_artist_name: 'Café',
        master_metadata_album_album_name: 'Naïve',
        spotify_track_uri: uri(1),
        skipped: false,
      },
      {
        ts: '2025-01-03T10:00:00Z',
        ms_played: 60000,
        master_metadata_track_name: 'Vintage (Remaster)',
        master_metadata_album_artist_name: 'Café',
        master_metadata_album_album_name: 'Naïve',
        spotify_track_uri: uri(2),
        skipped: false,
      },
      {
        ts: '2025-01-04T10:00:00Z',
        ms_played: 60000,
        master_metadata_track_name: 'Member Song A',
        master_metadata_album_artist_name: 'Member A',
        master_metadata_album_album_name: 'Split Album',
        spotify_track_uri: uri(3),
        skipped: false,
      },
      {
        ts: '2025-01-05T10:00:00Z',
        ms_played: 60000,
        master_metadata_track_name: 'Member Song A',
        master_metadata_album_artist_name: 'Member A',
        master_metadata_album_album_name: 'Split Album',
        spotify_track_uri: uri(3),
        skipped: false,
      },
      {
        ts: '2025-01-06T10:00:00Z',
        ms_played: 60000,
        master_metadata_track_name: 'Member Song B',
        master_metadata_album_artist_name: 'Member B',
        master_metadata_album_album_name: 'Other Album',
        spotify_track_uri: uri(4),
        skipped: false,
      },
      // Non-music episode in 2025-01 (3 plays) — must never chart among songs
      {
        ts: '2025-01-07T10:00:00Z',
        ms_played: 300000,
        episode_name: 'Ep 1',
        episode_show_name: 'Pod Show',
        spotify_episode_uri: epUri,
      },
      {
        ts: '2025-01-08T10:00:00Z',
        ms_played: 300000,
        episode_name: 'Ep 1',
        episode_show_name: 'Pod Show',
        spotify_episode_uri: epUri,
      },
      {
        ts: '2025-01-09T10:00:00Z',
        ms_played: 300000,
        episode_name: 'Ep 1',
        episode_show_name: 'Pod Show',
        spotify_episode_uri: epUri,
      },
      // 2025-03: single listen to anchor the 240-month window
      {
        ts: '2025-03-10T10:00:00Z',
        ms_played: 100000,
        master_metadata_track_name: 'Member Song B',
        master_metadata_album_artist_name: 'Member B',
        master_metadata_album_album_name: 'Other Album',
        spotify_track_uri: uri(4),
        skipped: false,
      },
    ]);

    const artists = createArtists(db);
    const { key: groupKey } = artists.group({
      key: 'member a',
      name: 'Combined Act',
      members: ['member a', 'member b'],
      revision: Number(readState(db, 'revision')),
    });
    restoreTrackGroups(db, [
      {
        key: uri(1),
        members: [uri(1), uri(2)],
        joined_at: '2025-01-01T00:00:00Z',
      },
    ]);

    const warm = createAnalytics(db);
    const filterSets = [
      filters('range=all&content=all'),
      filters('range=all&content=music'),
      filters('range=custom&from=2025-01-01&to=2025-03-31&content=all'),
      parseFilters(
        new URLSearchParams('range=all&timezone=Asia/Tokyo&content=all'),
      ),
    ];
    const queries: Array<['artist' | 'track' | 'album', string]> = [
      ['artist', 'café'],
      ['artist', groupKey],
      ['artist', 'member b'],
      ['artist', 'pod show'],
      ['artist', 'nonexistent'],
      ['track', uri(1)],
      ['track', uri(2)],
      ['track', uri(3)],
      ['track', uri(4)],
      ['track', epUri],
      ['album', 'café:naïve'],
      ['album', 'member a:split album'],
      ['album', 'member b:other album'],
      ['album', 'missing:album'],
    ];

    for (const f of filterSets) {
      for (const [kind, key] of queries) {
        const cachedResult = warm.details(f, kind, key);
        const freshResult = createAnalytics(db).details(f, kind, key);
        expect(cachedResult).toEqual(freshResult);
      }
    }

    // Verify specific rank-tie, 240-month window, alias, and episode invariants on warm hits.
    const all = filters('range=all&content=all');
    const track1 = warm.details(all, 'track', uri(2))!;
    expect(track1.key).toBe(uri(1));
    expect(track1.events).toBe(3);
    expect(track1.measured_events).toBe(3);
    expect(track1.months).toHaveLength(240);
    expect(track1.months?.find((m) => m.month === '2025-01')).toEqual({
      month: '2025-01',
      events: 2,
      measured_ms: 180000,
      rank: 1,
    });
    const track3 = warm.details(all, 'track', uri(3))!;
    expect(track3.months?.find((m) => m.month === '2025-01')?.rank).toBe(1);
    const track4 = warm.details(all, 'track', uri(4))!;
    expect(track4.months?.find((m) => m.month === '2025-01')?.rank).toBe(3);
    const ep = warm.details(all, 'track', epUri)!;
    expect(ep.music_track).toBe(false);
    expect(ep.months?.find((m) => m.month === '2025-01')).toEqual({
      month: '2025-01',
      events: 3,
      measured_ms: 900000,
      rank: null,
    });
    const podArtist = warm.details(all, 'artist', 'pod show')!;
    expect(podArtist.music_artist).toBe(false);
    const grouped = warm.details(
      filters('range=all&content=music'),
      'artist',
      'member b',
    )!;
    expect(grouped.key).toBe(groupKey);
    expect(grouped.name).toBe('Combined Act');
    expect(grouped.events).toBe(4);
  } finally {
    db.close();
  }
});

test('entity detail cache invalidates when archive revision changes', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'initial.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      ...times(1, '2025-01-10', 'Beta', 'Two'),
    ]);
    const analytics = createAnalytics(db);
    const f = filters();
    const alphaBefore = analytics.details(f, 'artist', 'alpha')!;
    expect(alphaBefore.events).toBe(2);
    expect(alphaBefore.selection_events).toBe(3);
    expect(alphaBefore.months).toEqual([
      { month: '2025-01', events: 2, measured_ms: 120000, rank: 1 },
    ]);

    // Importing new history bumps revision and clears the cached index.
    importHistory(db, 'more.json', [...times(3, '2025-01-15', 'Beta', 'Two')]);
    const alphaAfter = analytics.details(f, 'artist', 'alpha')!;
    expect(alphaAfter.events).toBe(2);
    expect(alphaAfter.selection_events).toBe(6);
    expect(alphaAfter.months).toEqual([
      { month: '2025-01', events: 2, measured_ms: 120000, rank: 2 },
    ]);
    const betaAfter = analytics.details(f, 'artist', 'beta')!;
    expect(betaAfter.events).toBe(4);
    expect(betaAfter.months).toEqual([
      { month: '2025-01', events: 4, measured_ms: 240000, rank: 1 },
    ]);
  } finally {
    db.close();
  }
});

test('buildEntityDetails computes a single entity directly and analytics.details caches per-entity hits across kinds', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'scan.json', [
      ...times(3, '2025-01-01', 'Alpha', 'One'),
      ...times(20, '2025-01-05', 'Beta', 'Two'),
      ...times(15, '2025-02-01', 'Beta', 'Two'),
    ]);
    const analytics = createAnalytics(db);
    const f = filters();
    const data = analytics.exploreData(f);
    const albumKey = createAlbumKeyMemoizer();
    let trackKeyCalls = 0;
    let albumKeyCalls = 0;
    let resolveArtistCalls = 0;
    const details = buildEntityDetails(
      f,
      'artist',
      'alpha',
      data.rows,
      new Map(),
      (row) => {
        trackKeyCalls++;
        return data.keyForTrack(row);
      },
      (row) => {
        resolveArtistCalls++;
        return data.resolveArtist(row);
      },
      data.local,
      (artist, album) => {
        albumKeyCalls++;
        return albumKey(artist, album);
      },
    )!;
    expect(details.events).toBe(3);
    expect(details.selection_events).toBe(38);
    expect(details.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 2 },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
    ]);
    // Only Alpha's 3 rows are aggregated for tracks/albums, never Beta's 35 rows.
    expect(trackKeyCalls).toBe(3);
    expect(albumKeyCalls).toBe(3);
    // Pass 1 checks all 38 rows (+1 normalization, +1 display name) and Pass 2
    // only scans Alpha's active month (23 rows in Jan), skipping Feb's 15 rows.
    expect(resolveArtistCalls).toBe(1 + 38 + 1 + 23);

    // Missing entities return null immediately after Pass 1 without formatting dates.
    let missLocalCalls = 0;
    let missOnThisDayCalls = 0;
    const missing = buildEntityDetails(
      f,
      'artist',
      'nonexistent',
      data.rows,
      new Map(),
      data.keyForTrack,
      data.resolveArtist,
      (ts) => {
        missLocalCalls++;
        return data.local(ts);
      },
      albumKey,
      () => {
        missOnThisDayCalls++;
        throw new Error('onThisDay should not be computed on a miss');
      },
    );
    expect(missing).toBeNull();
    expect(missLocalCalls).toBe(0);
    expect(missOnThisDayCalls).toBe(0);

    // Per-entity cache hits return the cached response across artist, track,
    // and album clicks without evicting sibling kinds, and null misses do not
    // evict valid cached entries.
    const trackUri = 'spotify:track:' + 'AlphaOne'.padEnd(22, 'x');
    const artistFirst = analytics.details(f, 'artist', 'alpha');
    const trackFirst = analytics.details(f, 'track', trackUri);
    const albumFirst = analytics.details(f, 'album', 'alpha:alpha album');
    expect(artistFirst).not.toBeNull();
    expect(artistFirst).toMatchObject({
      kind: 'artist',
      key: 'alpha',
      name: 'Alpha',
      events: 3,
    });
    expect(trackFirst).not.toBeNull();
    expect(trackFirst).toMatchObject({
      kind: 'track',
      key: trackUri,
      name: 'One',
      events: 3,
    });
    expect(albumFirst).not.toBeNull();
    expect(albumFirst).toMatchObject({
      kind: 'album',
      key: 'alpha:alpha album',
      name: 'Alpha album',
      events: 3,
    });
    for (let i = 0; i < 80; i++) {
      expect(analytics.details(f, 'artist', `missing-${i}`)).toBeNull();
    }
    expect(analytics.details(f, 'artist', 'alpha')).toBe(artistFirst);
    expect(analytics.details(f, 'track', trackUri)).toBe(trackFirst);
    expect(analytics.details(f, 'album', 'alpha:alpha album')).toBe(albumFirst);
  } finally {
    db.close();
  }
});

test('cached MonthlyRankIndex skips Pass 2 rescan on subsequent uncached clicks of the same kind', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'rescan.json', [
      ...times(3, '2025-01-01', 'Alpha', 'One'),
      ...times(5, '2025-01-05', 'Beta', 'Two'),
      ...times(5, '2025-01-12', 'Gamma', 'Three'),
      ...times(2, '2025-02-01', 'Beta', 'Two'),
      ...times(4, '2025-02-10', 'Gamma', 'Three'),
    ]);
    const analytics = createAnalytics(db);
    const f = filters();
    const data = analytics.exploreData(f);
    const albumKey = createAlbumKeyMemoizer();
    let indexBuilds = 0;
    let cachedIndex: MonthlyRankIndex | undefined;
    const getMonthlyRanks = () => {
      if (!cachedIndex) {
        indexBuilds++;
        cachedIndex = buildMonthlyRankIndex(
          data.rows,
          'artist',
          data.keyForTrack,
          data.resolveArtist,
          data.local,
          albumKey,
        );
      }
      return cachedIndex;
    };

    // First uncached artist click builds the MonthlyRankIndex once.
    const alpha = buildEntityDetails(
      f,
      'artist',
      'alpha',
      data.rows,
      new Map(),
      data.keyForTrack,
      data.resolveArtist,
      data.local,
      albumKey,
      undefined,
      getMonthlyRanks,
    )!;
    expect(indexBuilds).toBe(1);
    expect(alpha.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 3 },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
    ]);

    // Second uncached artist click reuses the cached MonthlyRankIndex and never
    // invokes local() or keyOf() across non-matching rows in entityMonths.
    let localCalls = 0;
    let resolveArtistCalls = 0;
    const beta = buildEntityDetails(
      f,
      'artist',
      'beta',
      data.rows,
      new Map(),
      data.keyForTrack,
      (row) => {
        resolveArtistCalls++;
        return data.resolveArtist(row);
      },
      (ts) => {
        localCalls++;
        return data.local(ts);
      },
      albumKey,
      undefined,
      getMonthlyRanks,
    )!;
    expect(indexBuilds).toBe(1);
    expect(beta.months).toEqual([
      { month: '2025-01', events: 5, measured_ms: 300000, rank: 1 },
      { month: '2025-02', events: 2, measured_ms: 120000, rank: 2 },
    ]);
    // Pass 1 checks every row (+1 normalize, +1 display name), with 0 Pass 2 calls.
    expect(resolveArtistCalls).toBe(1 + data.rows.length + 1);
    // local() is called only for start/end window endpoints (3 calls: first, last, last)
    // plus Beta's 7 matching rows — never for Alpha's or Gamma's 12 non-matching rows.
    expect(localCalls).toBe(3 + 7);

    // Exact parity against fallback Pass 2 scan (monthlyRanks omitted).
    const betaFallback = buildEntityDetails(
      f,
      'artist',
      'beta',
      data.rows,
      new Map(),
      data.keyForTrack,
      data.resolveArtist,
      data.local,
      albumKey,
    )!;
    expect(beta).toEqual(betaFallback);
  } finally {
    db.close();
  }
});

test('missing entities and non-charting episodes never trigger MonthlyRankIndex construction', () => {
  const db = openDatabase(':memory:');
  try {
    const epUri = 'spotify:episode:' + 'Z'.repeat(22);
    importHistory(db, 'miss-safety.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      {
        ts: '2025-01-05T12:00:00Z',
        ms_played: 180000,
        episode_name: 'Ep',
        episode_show_name: 'Pod',
        spotify_episode_uri: epUri,
      },
    ]);
    const analytics = createAnalytics(db);
    const all = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=all'),
    );
    const data = analytics.exploreData(all);
    const albumKey = createAlbumKeyMemoizer();

    let monthlyRankCalls = 0;
    const throwingGetter = (): MonthlyRankIndex => {
      monthlyRankCalls++;
      throw new Error('MonthlyRankIndex should not be built');
    };

    // Missing entity returns null after Pass 1 without building MonthlyRankIndex.
    const missing = buildEntityDetails(
      all,
      'artist',
      'nonexistent',
      data.rows,
      new Map(),
      data.keyForTrack,
      data.resolveArtist,
      data.local,
      albumKey,
      undefined,
      throwingGetter,
    );
    expect(missing).toBeNull();
    expect(monthlyRankCalls).toBe(0);

    // Non-music episode under kind === 'track' has chartedOwn.size === 0 and must
    // not build MonthlyRankIndex.
    const episode = buildEntityDetails(
      all,
      'track',
      epUri,
      data.rows,
      new Map(),
      data.keyForTrack,
      data.resolveArtist,
      data.local,
      albumKey,
      undefined,
      throwingGetter,
    )!;
    expect(episode.music_track).toBe(false);
    expect(episode.months).toEqual([
      { month: '2025-01', events: 1, measured_ms: 180000, rank: null },
    ]);
    expect(monthlyRankCalls).toBe(0);
  } finally {
    db.close();
  }
});

test('MonthlyRankIndex matches fallback scan for skewed counts and invalidates on snapshot reload', () => {
  const db = openDatabase(':memory:');
  try {
    // Skewed month: maxCount (10) > distinct entities (3) exercises the sorted fallback mode.
    importHistory(db, 'skewed.json', [
      ...times(10, '2025-01-01', 'Alpha', 'Hit'),
      ...times(4, '2025-01-12', 'Beta', 'Mid'),
      ...times(4, '2025-01-17', 'Gamma', 'Mid2'),
    ]);
    const analytics = createAnalytics(db);
    const f = filters();
    const data = analytics.exploreData(f);
    const albumKey = createAlbumKeyMemoizer();
    const index = buildMonthlyRankIndex(
      data.rows,
      'artist',
      data.keyForTrack,
      data.resolveArtist,
      data.local,
      albumKey,
    );
    expect(index.months.get('2025-01')?.mode).toBe('sorted');
    for (const key of ['alpha', 'beta', 'gamma']) {
      const withIndex = buildEntityDetails(
        f,
        'artist',
        key,
        data.rows,
        new Map(),
        data.keyForTrack,
        data.resolveArtist,
        data.local,
        albumKey,
        undefined,
        index,
      );
      const withoutIndex = buildEntityDetails(
        f,
        'artist',
        key,
        data.rows,
        new Map(),
        data.keyForTrack,
        data.resolveArtist,
        data.local,
        albumKey,
      );
      expect(withIndex).toEqual(withoutIndex);
    }

    // Warm monthlyRankCache via analytics.details, then import new history and
    // verify an uncached sibling entity reflects the updated rank.
    expect(analytics.details(f, 'artist', 'alpha')?.months?.[0]?.rank).toBe(1);
    expect(analytics.details(f, 'artist', 'beta')?.months?.[0]?.rank).toBe(2);

    importHistory(db, 'more-beta.json', [
      ...times(8, '2025-01-22', 'Beta', 'Mid'),
    ]);
    // Gamma was never cached before; after reload, Beta has 12, Alpha 10, Gamma 4 -> rank 3.
    expect(analytics.details(f, 'artist', 'gamma')?.months?.[0]?.rank).toBe(3);
    expect(analytics.details(f, 'artist', 'alpha')?.months?.[0]?.rank).toBe(2);
    expect(analytics.details(f, 'artist', 'beta')?.months?.[0]?.rank).toBe(1);
  } finally {
    db.close();
  }
});

test('analytics.details builds MonthlyRankIndex once per selection and kind across distinct entities', () => {
  const db = openDatabase(':memory:');
  const buildSpy = spyOn(detailsModule, 'buildMonthlyRankIndex');
  try {
    const epUri = 'spotify:episode:' + 'Q'.repeat(22);
    importHistory(db, 'engine-reuse.json', [
      ...times(3, '2025-01-01', 'Alpha', 'One'),
      ...times(5, '2025-01-05', 'Beta', 'Two'),
      ...times(2, '2025-01-12', 'Gamma', 'Three'),
      ...times(4, '2025-02-01', 'Alpha', 'One'),
      ...times(1, '2025-02-10', 'Beta', 'Two'),
      {
        ts: '2025-01-20T12:00:00Z',
        ms_played: 180000,
        episode_name: 'Ep',
        episode_show_name: 'Pod',
        spotify_episode_uri: epUri,
      },
    ]);
    const analytics = createAnalytics(db);
    const all = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=all'),
    );

    // Missing entities and non-charting episodes never construct an index.
    expect(analytics.details(all, 'artist', 'nonexistent')).toBeNull();
    expect(analytics.details(all, 'track', epUri)?.months).toEqual([
      { month: '2025-01', events: 1, measured_ms: 180000, rank: null },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
    ]);
    expect(buildSpy).toHaveBeenCalledTimes(0);

    // Two distinct artists on the same selection build the artist index once.
    const alpha = analytics.details(all, 'artist', 'alpha')!;
    const beta = analytics.details(all, 'artist', 'beta')!;
    const gamma = analytics.details(all, 'artist', 'gamma')!;
    expect(buildSpy).toHaveBeenCalledTimes(1);
    expect(alpha.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 2 },
      { month: '2025-02', events: 4, measured_ms: 240000, rank: 1 },
    ]);
    expect(beta.months).toEqual([
      { month: '2025-01', events: 5, measured_ms: 300000, rank: 1 },
      { month: '2025-02', events: 1, measured_ms: 60000, rank: 2 },
    ]);
    expect(gamma.months).toEqual([
      { month: '2025-01', events: 2, measured_ms: 120000, rank: 3 },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
    ]);

    // A different kind on the same selection builds once and reuses across distinct tracks.
    const trackOne = analytics.details(
      all,
      'track',
      'spotify:track:' + 'AlphaOne'.padEnd(22, 'x'),
    )!;
    const trackTwo = analytics.details(
      all,
      'track',
      'spotify:track:' + 'BetaTwo'.padEnd(22, 'x'),
    )!;
    expect(buildSpy).toHaveBeenCalledTimes(2);
    expect(trackOne.months?.[0]?.rank).toBe(2);
    expect(trackTwo.months?.[0]?.rank).toBe(1);

    // A different selection builds once for that selection and reuses across distinct artists.
    const janOnly = filters(
      'range=custom&from=2025-01-01&to=2025-01-31&content=all',
    );
    expect(analytics.details(janOnly, 'artist', 'alpha')?.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 2 },
    ]);
    expect(analytics.details(janOnly, 'artist', 'beta')?.months).toEqual([
      { month: '2025-01', events: 5, measured_ms: 300000, rank: 1 },
    ]);
    expect(buildSpy).toHaveBeenCalledTimes(3);

    // Snapshot reload invalidates the cache, then rebuilds once for the new revision.
    importHistory(db, 'engine-reuse-2.json', [
      ...times(4, '2025-01-22', 'Gamma', 'Three'),
    ]);
    expect(analytics.details(all, 'artist', 'gamma')?.months?.[0]?.rank).toBe(
      1,
    );
    expect(analytics.details(all, 'artist', 'beta')?.months?.[0]?.rank).toBe(2);
    expect(buildSpy).toHaveBeenCalledTimes(4);
  } finally {
    buildSpy.mockRestore();
    db.close();
  }
});
