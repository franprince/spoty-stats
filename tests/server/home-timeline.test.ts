import { expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../../src/shared/types';
import type { StoryAlbum } from '../../src/shared/listening-stories';
import type {
  HomeMonth,
  HomeSong,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';
import type { Analytics } from '../../src/server/explore/shared';
import {
  openDatabase,
  readArchiveCatalogStamp,
} from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { artistProfileMap } from '../../src/server/artists';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import {
  createAlbumKeyMemoizer,
  importHistory,
} from '../../src/server/importer';
import { createListeningStories } from '../../src/server/listening-stories';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import { createApp } from '../../src/server/http';
import { createStoryArtwork } from '../../src/server/story-artwork';
import {
  add,
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  recordStoryAlbum,
  topKByEvents,
  topValues,
  windowMonths,
  type Values,
} from '../../src/server/story-values';
import { event as baseEvent, filters } from './fixtures/database';

const event = (day: string, artist = 'Alpha', title = artist + ' song') =>
  baseEvent(day + 'T10:00:00Z', title, artist, {
    spotify_track_uri: 'spotify:track:' + artist + title.length,
  });

test('monthly leader shares equal the Listening stories event shares', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
      event('2025-01-03', 'Beta'),
      { ...event('2025-01-04'), master_metadata_album_artist_name: null },
      event('2025-03-31', 'Gamma'),
    ]);
    const analytics = createAnalytics(db);
    const home = createHomeTimeline(db, analytics, false)(filters());
    const stories = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
    )(filters());
    expect(home.months.map((m) => m.month)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
    ]);
    for (const [i, month] of home.months.entries()) {
      const story = stories.months[i];
      expect(month.events).toBe(story.events);
      expect(month.partial).toBe(story.partial);
      expect(month.supported).toBe(story.supported);
      expect(month.leaders.map((l) => [l.key, l.share])).toEqual(
        (story.leaders ?? []).map((l) => [l.key, l.share]),
      );
    }
    // Unidentified credits stay in the denominator.
    expect(home.months[0].events).toBe(4);
    expect(home.months[0].leaders[0]).toMatchObject({ share: 0.5 });
    expect(home.months[1]).toMatchObject({ events: 0, leaders: [] });
  } finally {
    db.close();
  }
});

test('songs, albums and artwork keys describe the month', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01', 'Alpha', 'One'),
      event('2025-01-02', 'Alpha', 'One'),
      event('2025-01-03', 'Alpha', 'Three'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const [month] = home.months;
    expect(month.songs.map((s) => [s.name, s.events])).toEqual([
      ['One', 2],
      ['Three', 1],
    ]);
    expect(month.albums[0]).toMatchObject({ name: 'Alpha album', events: 3 });
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        'artist:' + month.leaders[0].key,
        'album:' + month.albums[0].key,
        'track:' + month.songs[0].key,
      ]),
    );
    expect(home.summary.songs.map((s) => s.key)).toEqual(
      month.songs.map((s) => s.key),
    );
    expect(home.summary.albums.map((a) => a.key)).toEqual(
      month.albums.map((a) => a.key),
    );
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        ...home.summary.leaders.map((l) => 'artist:' + l.key),
        ...home.summary.songs.map((s) => 'track:' + s.key),
        ...home.summary.albums.map((a) => 'album:' + a.key),
      ]),
    );
  } finally {
    db.close();
  }
});

test('the summary counts the whole selection with the month rules', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
      event('2025-01-03', 'Beta'),
      { ...event('2025-01-04'), master_metadata_album_artist_name: null },
      event('2025-03-31', 'Gamma'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const { summary } = home;
    expect(summary).toMatchObject({ events: 5, active_days: 5, months: 2 });
    expect(summary.leaders[0]).toMatchObject({
      name: 'Beta',
      events: 2,
      share: 0.4,
    });
    for (const name of ['Alpha', 'Gamma'])
      expect(summary.leaders.find((l) => l.name === name)).toMatchObject({
        events: 1,
        share: 0.2,
      });
    expect(summary.leaders.reduce((n, l) => n + l.events, 0)).toBe(5);
    expect(home.months[0].leaders.reduce((n, l) => n + l.events, 0)).toBe(
      home.months[0].events,
    );
  } finally {
    db.close();
  }
});

test('the summary follows the period', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-03-31', 'Gamma'),
    ]);
    const { summary } = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(
      parseFilters(
        new URLSearchParams(
          'range=custom&from=2025-03-01&to=2025-03-31&timezone=UTC',
        ),
      ),
    );
    expect(summary.events).toBe(1);
    expect(summary.leaders[0].name).toBe('Gamma');
  } finally {
    db.close();
  }
});

test('the summary counts listens older than the 240 shown months', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2004-01-01'), event('2025-01-01')]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    expect(home.truncated).toBe(true);
    expect(home.summary.events).toBe(2);
    expect(home.summary.months).toBe(2);
  } finally {
    db.close();
  }
});

test('an empty selection has an empty summary', () => {
  const db = openDatabase(':memory:');
  try {
    const { summary } = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(filters());
    expect(summary).toEqual({
      events: 0,
      measured_ms: 0,
      measured_events: 0,
      active_days: 0,
      months: 0,
      leaders: [],
      songs: [],
      albums: [],
    });
  } finally {
    db.close();
  }
});

test('songs and albums played in several months are counted once per listen in the summary', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02'),
      event('2025-03-01'),
      event('2025-03-02'),
      event('2025-03-03'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const [jan, , mar] = home.months;
    expect(home.summary.songs[0].events).toBe(5);
    expect(home.summary.albums[0].events).toBe(5);
    expect(jan.songs[0].events).toBe(2);
    expect(jan.albums[0].events).toBe(2);
    expect(mar.songs[0].events).toBe(3);
    expect(mar.albums[0].events).toBe(3);
  } finally {
    db.close();
  }
});

test('withTies keeps every item tied with the last shown rank, up to the cap', () => {
  const items = [5, 4, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1].map((events) => ({
    events,
  }));
  expect(withTies(items, 6, 10)).toHaveLength(10);
  expect(withTies(items.slice(0, 7), 6, 10)).toHaveLength(7);
  expect(withTies([{ events: 3 }, { events: 2 }], 6, 10)).toHaveLength(2);
});

test('the period selection is reported and the route serves the timeline', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2025-01-15'), event('2026-03-15')]);
    const home = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(parseFilters(new URLSearchParams('range=12m&timezone=UTC')));
    expect(home.period).toEqual({ from: '2025-03-15', to: '2026-03-15' });
    expect(home.months.at(-1)?.month).toBe('2026-03');
    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const response = await app.handle(
      new Request('http://localhost:3001/api/home-timeline?range=all'),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).months.length).toBe(15);
  } finally {
    db.close();
  }
});

/** Reference bucket-and-merge HomeTimeline builder matching the pre-refactor contract. */
function referenceHomeTimeline(
  db: Database,
  analytics: Analytics,
  f: Filters,
  catalog = createCatalog(db),
): HomeTimeline {
  const revision = readArchiveCatalogStamp(db);
  const { data, rows, first, last, start } = loadStoryWindow(analytics, f);
  const art = createStoryArtwork(catalog, artistProfileMap(db));
  const albumKey = createAlbumKeyMemoizer();
  const musicArtists = new Map<string, string>();
  const trackLabels = new Map<string, { title: string; artist: string }>();
  const lastTrackRows = new Map<string, Observation>();
  const albumLabels = new Map<string, { name: string; artist: string }>();
  const newBucket = () => ({
    artists: new Map() as Values,
    songs: new Map<string, HomeSong>(),
    albums: new Map<string, StoryAlbum>(),
    events: 0,
    ms: 0,
    measured: 0,
    days: new Set<string>(),
  });
  type Bucket = ReturnType<typeof newBucket>;
  const record = (
    bucket: Bucket,
    row: Observation,
    day: string,
    artist: { key: string; name: string },
    trackKey: string,
    rowAlbumKey: string | null,
  ) => {
    const ms = row.ms_played ?? 0;
    bucket.events++;
    bucket.ms += ms;
    bucket.measured += row.ms_played === null ? 0 : 1;
    bucket.days.add(day);
    add(bucket.artists, artist.key, artist.name, 1, ms);
    if (row.content_type !== 'music') return;
    const song = bucket.songs.get(trackKey) ?? {
      key: trackKey,
      name: row.title,
      artist: row.artist,
      events: 0,
      measured_ms: 0,
    };
    song.events++;
    song.measured_ms += ms;
    bucket.songs.set(trackKey, song);
    if (rowAlbumKey && row.album) {
      recordStoryAlbum(
        bucket.albums,
        albumLabels,
        rowAlbumKey,
        row.album,
        row.artist,
        ms,
      );
    }
  };
  const buckets = new Map<string, Bucket>();
  let preWindow: Bucket | null = null;
  const preWindowMonths = new Set<string>();
  for (const row of rows) {
    const day = data.local(row.occurred_at).day;
    const month = day.slice(0, 7);
    const artist = data.resolveArtist(row);
    const trackKey = data.keyForTrack(row);
    const rowAlbumKey =
      row.content_type === 'music' && row.album
        ? albumKey(row.artist, row.album)
        : null;
    if (row.content_type === 'music') {
      if (!musicArtists.has(artist.key))
        musicArtists.set(artist.key, artist.name);
      if (!trackLabels.has(trackKey))
        trackLabels.set(trackKey, { title: row.title, artist: row.artist });
      lastTrackRows.set(trackKey, row);
      if (art.canFallback)
        art.captureCandidate(row, artist.key, trackKey, rowAlbumKey);
    }
    if (start && month < start) {
      preWindowMonths.add(month);
      preWindow ??= newBucket();
      record(preWindow, row, day, artist, trackKey, rowAlbumKey);
      continue;
    }
    let bucket = buckets.get(month);
    if (!bucket) {
      bucket = newBucket();
      buckets.set(month, bucket);
    }
    record(bucket, row, day, artist, trackKey, rowAlbumKey);
  }
  const whole = newBucket();
  let wholeActiveDays = 0;
  const mergeMap = <
    T extends { key: string; events: number; measured_ms: number },
  >(
    dst: Map<string, T>,
    src: Map<string, T>,
  ) => {
    for (const item of src.values()) {
      const existing = dst.get(item.key);
      if (existing) {
        existing.events += item.events;
        existing.measured_ms += item.measured_ms;
      } else {
        dst.set(item.key, { ...item });
      }
    }
  };
  const mergeBucket = (b: Bucket) => {
    whole.events += b.events;
    whole.ms += b.ms;
    whole.measured += b.measured;
    wholeActiveDays += b.days.size;
    for (const a of b.artists.values())
      add(whole.artists, a.key, a.name, a.events, a.measured_ms);
    mergeMap(whole.songs, b.songs);
    mergeMap(whole.albums, b.albums);
  };
  if (preWindow) mergeBucket(preWindow);
  for (const bucket of buckets.values()) mergeBucket(bucket);
  const mediaKeys = new Set<string>();
  const shown = (b: Bucket | undefined) => {
    const leaders = b
      ? withTies(topValues(b.artists, b.events, b.ms, 10), 6, 10)
      : [];
    const songs = b ? topKByEvents(b.songs.values(), 5) : [];
    const albums = b ? topKByEvents(b.albums.values(), 6) : [];
    for (const l of leaders) mediaKeys.add('artist:' + l.key);
    for (const s of songs) mediaKeys.add('track:' + s.key);
    for (const a of albums) mediaKeys.add('album:' + a.key);
    return { leaders, songs, albums };
  };
  const months: HomeMonth[] = windowMonths(start, last).map((month) => {
    const b = buckets.get(month);
    const partial = isPartialMonth(month, first, last);
    const activeDays = b?.days.size ?? 0;
    return {
      month,
      events: b?.events ?? 0,
      measured_ms: b?.ms ?? 0,
      measured_events: b?.measured ?? 0,
      active_days: activeDays,
      partial,
      supported: isSupportedMonth(partial, b?.events ?? 0, activeDays),
      ...shown(b),
    };
  });
  const summary: HomeSummary = {
    events: whole.events,
    measured_ms: whole.ms,
    measured_events: whole.measured,
    active_days: wholeActiveDays,
    months: buckets.size + preWindowMonths.size,
    ...shown(rows.length ? whole : undefined),
  };
  const media = art.resolveKeys(mediaKeys, {
    artists: musicArtists,
    tracks: trackLabels,
    lastTracks: lastTrackRows,
    albums: albumLabels,
  });
  for (const month of months) month.albums = art.hydrateAlbums(month.albums);
  summary.albums = art.hydrateAlbums(summary.albums);
  return {
    revision,
    period: { from: data.from, to: data.to },
    from: first,
    to: last,
    truncated: !!(first && start && first.slice(0, 7) < start),
    months,
    summary,
    media,
  };
}

function withDb(fn: (db: Database) => void) {
  const db = openDatabase(':memory:');
  try {
    fn(db);
  } finally {
    db.close();
  }
}

function assertTimelineParity(
  db: Database,
  f = filters(),
  analytics = createAnalytics(db),
  catalog = createCatalog(db),
) {
  const actual = createHomeTimeline(db, analytics, false, catalog)(f);
  const expected = referenceHomeTimeline(db, analytics, f, catalog);
  expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  return actual;
}

test('byte-for-byte JSON parity on tied event counts with localeCompare ordering and LEADER_CAP', () => {
  withDb((db) => {
    const records = [
      // Top 5 distinct counts, then 7 artists tied at 1 play (with Unicode keys)
      // to exercise localeCompare tie-breaking and withTies capping at 10.
      ...Array.from({ length: 5 }, (_, i) =>
        event(`2025-01-0${i + 1}`, 'Zeta', 'Zeta song'),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        event(`2025-01-0${i + 1}`, 'Éclair', 'Éclair song'),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        event(`2025-01-0${i + 1}`, 'Delta', 'Delta song'),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        event(`2025-01-0${i + 1}`, 'Charlie', 'Charlie song'),
      ),
      ...Array.from({ length: 2 }, (_, i) =>
        event(`2025-01-0${i + 1}`, 'Bravo', 'Bravo song'),
      ),
      event('2025-01-10', 'Über', 'Track U'),
      event('2025-01-11', 'Alpha', 'Track A'),
      event('2025-01-12', 'Álpha', 'Track A2'),
      event('2025-01-13', 'Omega', 'Track O'),
      event('2025-01-14', 'Mu', 'Track M'),
      event('2025-01-15', 'Kappa', 'Track K'),
      event('2025-01-16', 'Iota', 'Track I'),
    ];
    importHistory(db, 'ties.json', records);
    const actual = assertTimelineParity(db);
    expect(actual.months[0].leaders).toHaveLength(10);
  });
});

test('byte-for-byte JSON parity on pre-window truncated archives and empty in-window months', () => {
  withDb((db) => {
    importHistory(db, 'truncated.json', [
      // Pre-window rows (> 240 months before 2025-06)
      baseEvent('2004-01-05T10:00:00Z', 'Old Song', 'Old Artist', {
        master_metadata_album_album_name: 'Old Album First',
        spotify_track_uri: 'spotify:track:oldtrack00000000000001',
      }),
      baseEvent('2004-01-05T12:00:00Z', 'Old Song Later', 'Old Artist', {
        master_metadata_album_album_name: 'Old Album Second',
        spotify_track_uri: 'spotify:track:oldtrack00000000000001',
      }),
      baseEvent('2004-03-10T10:00:00Z', 'Another Old', 'Old Artist', {
        master_metadata_album_album_name: 'Old Album Two',
        spotify_track_uri: 'spotify:track:oldtrack00000000000002',
      }),
      // In-window rows with empty months in between
      baseEvent('2025-01-15T10:00:00Z', 'New Song', 'New Artist', {
        master_metadata_album_album_name: 'New Album',
        spotify_track_uri: 'spotify:track:newtrack00000000000001',
      }),
      baseEvent('2025-06-20T10:00:00Z', 'New Song', 'New Artist', {
        master_metadata_album_album_name: 'New Album',
        spotify_track_uri: 'spotify:track:newtrack00000000000001',
      }),
    ]);
    const actual = assertTimelineParity(db);
    expect(actual.truncated).toBe(true);
    expect(actual.summary.months).toBe(4);
    expect(actual.summary.active_days).toBe(4);
    expect(actual.months.filter((m) => m.events === 0).length).toBeGreaterThan(
      0,
    );
  });
});

test('byte-for-byte JSON parity on non-music rows mixed with music rows and null ms_played', () => {
  withDb((db) => {
    importHistory(db, 'mixed.json', [
      // Podcast-only creator (should be in leaders, not in media)
      {
        ts: '2025-02-01T08:00:00Z',
        ms_played: 600000,
        episode_name: 'Episode 1',
        episode_show_name: 'Podcast Only Show',
        spotify_episode_uri: 'spotify:episode:ep00000000000000000001',
      },
      {
        ts: '2025-02-02T08:00:00Z',
        ms_played: 600000,
        episode_name: 'Episode 2',
        episode_show_name: 'Podcast Only Show',
        spotify_episode_uri: 'spotify:episode:ep00000000000000000002',
      },
      // Artist appearing first in non-music, then in music
      {
        ts: '2025-02-03T08:00:00Z',
        ms_played: 120000,
        episode_name: 'Talk Ep',
        episode_show_name: 'Hybrid Artist',
        spotify_episode_uri: 'spotify:episode:ep00000000000000000003',
      },
      baseEvent('2025-02-04T09:00:00Z', 'Hybrid Track', 'Hybrid Artist', {
        spotify_track_uri: 'spotify:track:hyb0000000000000000001',
      }),
      baseEvent('2025-02-05T09:00:00Z', 'Unmeasured Song', 'Music Artist', {
        ms_played: 0,
        spotify_track_uri: 'spotify:track:mus0000000000000000001',
      }),
    ]);
    db.query(
      `UPDATE observations SET ms_played = NULL WHERE title = 'Unmeasured Song'`,
    ).run();
    const actual = assertTimelineParity(
      db,
      parseFilters(new URLSearchParams('range=all&content=all&timezone=UTC')),
    );
    expect(actual.months[0].measured_events).toBe(4);
    expect(actual.media['artist:podcast only show']).toBeUndefined();
    expect(actual.media['artist:hybrid artist']).toBeDefined();
  });
});

test('byte-for-byte JSON parity on non-monotonic DST days and out-of-order month rows', () => {
  withDb((db) => {
    importHistory(
      db,
      'dst.json',
      (
        [
          ['2025-09-30', 'Sep Song', 'Alpha', 'sep0000000000000000001'],
          ['2025-10-01', 'Oct Song 1', 'Alpha', 'oct0000000000000000001'],
          ['2025-10-02', 'Oct Song 2', 'Beta', 'oct0000000000000000002'],
          ['2025-10-03', 'Oct Song 3', 'Alpha', 'oct0000000000000000003'],
          ['2025-10-04', 'Oct Song 4', 'Gamma', 'oct0000000000000000004'],
          ['2025-10-05', 'Oct Song 5', 'Beta', 'oct0000000000000000005'],
        ] as const
      ).map(([day, title, artist, id]) =>
        baseEvent(`${day}T10:00:00Z`, title, artist, {
          spotify_track_uri: `spotify:track:${id}`,
        }),
      ),
    );
    const baseAnalytics = createAnalytics(db);
    // Simulate a DST fall-back where local day steps backwards inside 2025-10
    // AND a row whose local month steps back into already-finalized 2025-09.
    const baseData = baseAnalytics.exploreData(filters());
    const dayByOccurredAt = new Map<number, string>([
      [baseData.rows[0].occurred_at, '2025-09-30'],
      [baseData.rows[1].occurred_at, '2025-10-02'],
      [baseData.rows[2].occurred_at, '2025-10-03'],
      [baseData.rows[3].occurred_at, '2025-10-02'], // DST fall-back duplicate day
      [baseData.rows[4].occurred_at, '2025-09-30'], // Out-of-order month row
      [baseData.rows[5].occurred_at, '2025-10-04'],
    ]);
    const customAnalytics: Analytics = {
      ...baseAnalytics,
      exploreData(f) {
        const d = baseAnalytics.exploreData(f);
        return {
          ...d,
          local(occurredAt: number) {
            const orig = d.local(occurredAt);
            const override = dayByOccurredAt.get(occurredAt);
            return override ? { ...orig, day: override } : orig;
          },
        };
      },
    };
    const actual = assertTimelineParity(db, filters(), customAnalytics);
    const sep = actual.months.find((m) => m.month === '2025-09')!;
    const oct = actual.months.find((m) => m.month === '2025-10')!;
    expect(sep.events).toBe(2);
    expect(sep.active_days).toBe(1);
    expect(oct.events).toBe(4);
    expect(oct.active_days).toBe(3);
    expect(actual.summary.active_days).toBe(4);
  });
});

test('byte-for-byte JSON parity on out-of-order summary label precedence across months', () => {
  withDb((db) => {
    const sharedTrackId = '0000000000000000000301';
    importHistory(db, 'out-of-order-labels.json', [
      baseEvent('2025-09-29T10:00:00Z', 'Sep Opener', 'Opener', {
        spotify_track_uri: 'spotify:track:0000000000000000000300',
      }),
      baseEvent('2025-10-01T10:00:00Z', 'Oct Title', 'Shared Artist', {
        master_metadata_album_album_name: 'Oct Album',
        spotify_track_uri: `spotify:track:${sharedTrackId}`,
      }),
      baseEvent('2025-10-02T10:00:00Z', 'Sep Title', 'shared artist', {
        master_metadata_album_album_name: 'oct album',
        spotify_track_uri: `spotify:track:${sharedTrackId}`,
      }),
      baseEvent('2025-10-03T10:00:00Z', 'Oct Closer', 'Closer', {
        spotify_track_uri: 'spotify:track:0000000000000000000302',
      }),
    ]);
    const baseAnalytics = createAnalytics(db);
    const baseData = baseAnalytics.exploreData(filters());
    // Row 0 starts 2025-09, row 1 introduces the shared track in 2025-10,
    // and row 2 steps back into already-started 2025-09 with a different title/spelling.
    const dayByOccurredAt = new Map<number, string>([
      [baseData.rows[0].occurred_at, '2025-09-29'],
      [baseData.rows[1].occurred_at, '2025-10-01'],
      [baseData.rows[2].occurred_at, '2025-09-30'],
      [baseData.rows[3].occurred_at, '2025-10-03'],
    ]);
    const customAnalytics: Analytics = {
      ...baseAnalytics,
      exploreData(f) {
        const d = baseAnalytics.exploreData(f);
        return {
          ...d,
          local(occurredAt: number) {
            const orig = d.local(occurredAt);
            const override = dayByOccurredAt.get(occurredAt);
            return override ? { ...orig, day: override } : orig;
          },
        };
      },
    };
    const actual = assertTimelineParity(db, filters(), customAnalytics);
    const trackKey = `spotify:track:${sharedTrackId}`;
    const sep = actual.months.find((m) => m.month === '2025-09')!;
    const oct = actual.months.find((m) => m.month === '2025-10')!;
    expect(sep.songs.find((s) => s.key === trackKey)?.name).toBe('Sep Title');
    expect(oct.songs.find((s) => s.key === trackKey)?.name).toBe('Oct Title');
    expect(actual.summary.songs.find((s) => s.key === trackKey)?.name).toBe(
      'Sep Title',
    );
    expect(
      actual.summary.leaders.find((l) => l.key === 'shared artist')?.name,
    ).toBe('shared artist');
    expect(actual.summary.albums.find((a) => a.events === 2)?.name).toBe(
      'oct album',
    );
  });
});

test('byte-for-byte JSON parity on varying spellings across months and catalog artwork fallback', () => {
  withDb((db) => {
    const fallbackTrackId = '0000000000000000000101';
    const unresolvedTrackId = '0000000000000000000102';
    const hiddenAlbumArtistId = '0000000000000000000201';
    importHistory(db, 'spellings.json', [
      // Month 1: first-seen spellings for month 1 and summary
      baseEvent('2025-01-01T10:00:00Z', 'Title M1 First', 'Spelling Artist', {
        master_metadata_album_album_name: 'Album M1 First',
        spotify_track_uri: `spotify:track:${unresolvedTrackId}`,
      }),
      baseEvent('2025-01-02T10:00:00Z', 'Title M1 Second', 'spelling artist', {
        master_metadata_album_album_name: 'album m1 first',
        spotify_track_uri: `spotify:track:${unresolvedTrackId}`,
      }),
      baseEvent('2025-01-03T10:00:00Z', 'Cover Track', 'Fallback Artist', {
        master_metadata_album_album_name: 'Fallback Album',
        spotify_track_uri: `spotify:track:${fallbackTrackId}`,
      }),
      // Month 2: different casing/spelling for same normalized album & track URI
      baseEvent('2025-02-01T10:00:00Z', 'Title M2 First', 'SPELLING ARTIST', {
        master_metadata_album_album_name: 'ALBUM M1 FIRST',
        spotify_track_uri: `spotify:track:${unresolvedTrackId}`,
      }),
      baseEvent('2025-02-02T10:00:00Z', 'Title M2 Latest', 'Spelling Artist', {
        master_metadata_album_album_name: 'Album M1 First',
        spotify_track_uri: `spotify:track:${unresolvedTrackId}`,
      }),
      baseEvent('2025-02-03T10:00:00Z', 'Hidden Cover Track', 'Hidden Artist', {
        master_metadata_album_album_name: 'Hidden Album',
        spotify_track_uri: 'spotify:track:0000000000000000000103',
      }),
    ]);
    // Seed catalog with track cover for fallback and hidden artist override
    mergeCatalog(
      db,
      'track',
      fallbackTrackId,
      {
        name: 'Cover Track',
        artist: 'Fallback Artist',
        album: 'Fallback Album',
        image: `https://i.scdn.co/image/${fallbackTrackId}`,
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      hiddenAlbumArtistId,
      {
        name: 'Hidden Artist',
        image: `https://i.scdn.co/image/${hiddenAlbumArtistId}`,
      },
      'spotify-api',
    );
    setImageOverride(db, 'artist', hiddenAlbumArtistId, null);

    const actual = assertTimelineParity(db);
    // Month 1 keeps first-seen month 1 spelling; month 2 keeps first-seen month 2 spelling.
    expect(actual.months[0].songs[0].name).toBe('Title M1 First');
    expect(actual.months[1].songs[0].name).toBe('Title M2 First');
    // Summary keeps whole-archive first-seen spelling.
    expect(actual.summary.songs[0].name).toBe('Title M1 First');
    expect(actual.summary.albums[0].name).toBe('Album M1 First');
    // Unresolved track in media keeps the latest row spelling.
    expect(actual.media[`track:spotify:track:${unresolvedTrackId}`].name).toBe(
      'Title M2 Latest',
    );
    // Fallback artist & album resolve image from saved track cover.
    expect(actual.media['artist:fallback artist'].image).toBe(
      `https://i.scdn.co/image/${fallbackTrackId}`,
    );
    expect(actual.media['artist:fallback artist'].artwork_kind).toBe('album');
    expect(
      actual.months[0].albums.find((a) => a.name === 'Fallback Album')?.image,
    ).toBe(`https://i.scdn.co/image/${fallbackTrackId}`);
    // Hidden artist override suppresses image.
    expect(actual.media['artist:hidden artist'].image).toBeNull();
  });
});

test('createHomeTimeline reuses data.albumKey from analytics.exploreData', () => {
  withDb((db) => {
    importHistory(db, 'memo.json', [
      event('2025-01-01', 'Alpha', 'One'),
      event('2025-01-02', 'Alpha', 'Two'),
    ]);
    const baseAnalytics = createAnalytics(db);
    let albumKeyCalls = 0;
    const wrapped: Analytics = {
      ...baseAnalytics,
      exploreData(f) {
        const d = baseAnalytics.exploreData(f);
        const orig = d.albumKey ?? createAlbumKeyMemoizer();
        return {
          ...d,
          albumKey(artist: string, album: string) {
            albumKeyCalls++;
            return orig(artist, album);
          },
        };
      },
    };
    createHomeTimeline(db, wrapped, false)(filters());
    expect(albumKeyCalls).toBe(2);
  });
});

test('byte-for-byte JSON parity when multi-month summary rankings diverge from monthly rankings', () => {
  withDb((db) => {
    const names = ['Zed', 'Yan', 'Xan', 'Wes', 'Val', 'Uma', 'Tom', 'Sol'];
    importHistory(db, 'multi-month-ties.json', [
      ...names.map((artist, i) =>
        event(`2025-01-0${i + 1}`, artist, `${artist} Track`),
      ),
      event('2025-01-09', 'Zed', 'Zed Track'),
      ...names
        .slice(1)
        .map((artist, i) =>
          event(`2025-02-0${i + 1}`, artist, `${artist} Track`),
        ),
      event('2025-02-09', 'Sol', 'Sol Track'),
    ]);
    const actual = assertTimelineParity(db);
    expect(actual.months[0].leaders[0].name).toBe('Zed');
    expect(actual.months[1].leaders[0].name).toBe('Sol');
    expect(actual.summary.leaders[0].name).toBe('Sol');
    expect(actual.summary.songs).toHaveLength(5);
    expect(actual.summary.albums).toHaveLength(6);
  });
});
