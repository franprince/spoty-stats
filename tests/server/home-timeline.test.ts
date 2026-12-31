import { expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import type { Filters } from '../../src/shared/types';
import type { StoryAlbum } from '../../src/shared/listening-stories';
import type { HomeSong } from '../../src/shared/home-timeline';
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
) {
  const { data, rows, first, last, start } = loadStoryWindow(analytics, f);
  const art = createStoryArtwork(catalog, artistProfileMap(db));
  const albumKey = createAlbumKeyMemoizer();
  const artists = new Map<string, string>();
  const tracks = new Map<string, { title: string; artist: string }>();
  const lastTracks = new Map<string, (typeof rows)[number]>();
  const albums = new Map<string, { name: string; artist: string }>();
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
  const buckets = new Map<string, Bucket>();
  let preWindow: Bucket | null = null;
  const preWindowMonths = new Set<string>();
  for (const row of rows) {
    const day = data.local(row.occurred_at).day;
    const month = day.slice(0, 7);
    const artist = data.resolveArtist(row);
    const tk = data.keyForTrack(row);
    const isMusic = row.content_type === 'music';
    const ak = isMusic && row.album ? albumKey(row.artist, row.album) : null;
    if (isMusic) {
      if (!artists.has(artist.key)) artists.set(artist.key, artist.name);
      if (!tracks.has(tk))
        tracks.set(tk, { title: row.title, artist: row.artist });
      lastTracks.set(tk, row);
      if (art.canFallback) art.captureCandidate(row, artist.key, tk, ak);
    }
    const b =
      start && month < start
        ? (preWindowMonths.add(month), (preWindow ??= newBucket()))
        : (buckets.get(month) ?? buckets.set(month, newBucket()).get(month)!);
    const ms = row.ms_played ?? 0;
    b.events++;
    b.ms += ms;
    b.measured += row.ms_played === null ? 0 : 1;
    b.days.add(day);
    add(b.artists, artist.key, artist.name, 1, ms);
    if (!isMusic) continue;
    const song = b.songs.get(tk) ?? {
      key: tk,
      name: row.title,
      artist: row.artist,
      events: 0,
      measured_ms: 0,
    };
    song.events++;
    song.measured_ms += ms;
    b.songs.set(tk, song);
    if (ak && row.album)
      recordStoryAlbum(b.albums, albums, ak, row.album, row.artist, ms);
  }
  const whole = newBucket();
  let wholeActiveDays = 0;
  const merge = <
    T extends { key: string; events: number; measured_ms: number },
  >(
    dst: Map<string, T>,
    src: Map<string, T>,
  ) => {
    for (const x of src.values()) {
      const cur = dst.get(x.key);
      if (cur) {
        cur.events += x.events;
        cur.measured_ms += x.measured_ms;
      } else dst.set(x.key, { ...x });
    }
  };
  for (const b of preWindow
    ? [preWindow, ...buckets.values()]
    : buckets.values()) {
    whole.events += b.events;
    whole.ms += b.ms;
    whole.measured += b.measured;
    wholeActiveDays += b.days.size;
    for (const a of b.artists.values())
      add(whole.artists, a.key, a.name, a.events, a.measured_ms);
    merge(whole.songs, b.songs);
    merge(whole.albums, b.albums);
  }
  const mediaKeys = new Set<string>();
  const shown = (b: Bucket | undefined) => {
    const leaders = b
      ? withTies(topValues(b.artists, b.events, b.ms, 10), 6, 10)
      : [];
    const songs = b ? topKByEvents(b.songs.values(), 5) : [];
    const albumsList = b ? topKByEvents(b.albums.values(), 6) : [];
    for (const l of leaders) mediaKeys.add('artist:' + l.key);
    for (const s of songs) mediaKeys.add('track:' + s.key);
    for (const a of albumsList) mediaKeys.add('album:' + a.key);
    return { leaders, songs, albums: albumsList };
  };
  const months = windowMonths(start, last).map((month) => {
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
  const summary = {
    events: whole.events,
    measured_ms: whole.ms,
    measured_events: whole.measured,
    active_days: wholeActiveDays,
    months: buckets.size + preWindowMonths.size,
    ...shown(rows.length ? whole : undefined),
  };
  const media = art.resolveKeys(mediaKeys, {
    artists,
    tracks,
    lastTracks,
    albums,
  });
  for (const m of months) m.albums = art.hydrateAlbums(m.albums);
  summary.albums = art.hydrateAlbums(summary.albums);
  return {
    revision: readArchiveCatalogStamp(db),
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

const spotId = (n: number) => String(n).padStart(22, '0');
const track = (
  when: string,
  title: string,
  artist: string,
  n: number,
  album?: string,
  ms?: number,
) =>
  baseEvent(when.includes('T') ? when : `${when}T10:00:00Z`, title, artist, {
    ...(album !== undefined ? { master_metadata_album_album_name: album } : {}),
    ...(ms !== undefined ? { ms_played: ms } : {}),
    spotify_track_uri: `spotify:track:${spotId(n)}`,
  });

function analyticsWithDays(db: Database, days: readonly string[]): Analytics {
  const base = createAnalytics(db);
  const rows = base.exploreData(filters()).rows;
  const overrides = new Map(rows.map((row, i) => [row.occurred_at, days[i]]));
  return {
    ...base,
    exploreData(f) {
      const d = base.exploreData(f);
      return {
        ...d,
        local(at) {
          const orig = d.local(at);
          const day = overrides.get(at);
          return day ? { ...orig, day } : orig;
        },
      };
    },
  };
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
    const counts = [
      [5, 'Zeta'],
      [4, 'Éclair'],
      [3, 'Delta'],
      [2, 'Charlie'],
      [2, 'Bravo'],
    ] as const;
    const tied = ['Über', 'Alpha', 'Álpha', 'Omega', 'Mu', 'Kappa', 'Iota'];
    importHistory(db, 'ties.json', [
      ...counts.flatMap(([n, artist]) =>
        Array.from({ length: n }, (_, i) =>
          event(`2025-01-0${i + 1}`, artist, `${artist} song`),
        ),
      ),
      ...tied.map((artist, i) =>
        event(`2025-01-${10 + i}`, artist, `Track ${i}`),
      ),
    ]);
    expect(assertTimelineParity(db).months[0].leaders).toHaveLength(10);
  });
});

test('byte-for-byte JSON parity on pre-window truncated archives and empty in-window months', () => {
  withDb((db) => {
    importHistory(db, 'truncated.json', [
      track('2004-01-05', 'Old Song', 'Old Artist', 1, 'Old Album First'),
      track('2004-01-05T12:00:00Z', 'Old Later', 'Old Artist', 1, 'Old Alb 2'),
      track('2004-03-10', 'Another Old', 'Old Artist', 2, 'Old Album Two'),
      track('2025-01-15', 'New Song', 'New Artist', 3, 'New Album'),
      track('2025-06-20', 'New Song', 'New Artist', 3, 'New Album'),
    ]);
    const actual = assertTimelineParity(db);
    expect(actual.truncated).toBe(true);
    expect(actual.summary).toMatchObject({ months: 4, active_days: 4 });
    expect(actual.months.some((m) => m.events === 0)).toBe(true);
  });
});

test('byte-for-byte JSON parity on non-music rows mixed with music rows and null ms_played', () => {
  withDb((db) => {
    const ep = (
      day: string,
      name: string,
      show: string,
      n: number,
      ms = 6e5,
    ) => ({
      ts: `${day}T08:00:00Z`,
      ms_played: ms,
      episode_name: name,
      episode_show_name: show,
      spotify_episode_uri: `spotify:episode:${spotId(n)}`,
    });
    importHistory(db, 'mixed.json', [
      ep('2025-02-01', 'Episode 1', 'Podcast Only Show', 1),
      ep('2025-02-02', 'Episode 2', 'Podcast Only Show', 2),
      ep('2025-02-03', 'Talk Ep', 'Hybrid Artist', 3, 120000),
      track('2025-02-04', 'Hybrid Track', 'Hybrid Artist', 4),
      track('2025-02-05', 'Unmeasured Song', 'Music Artist', 5, undefined, 0),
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
    importHistory(db, 'dst.json', [
      track('2025-09-30', 'Sep Song', 'Alpha', 10),
      track('2025-10-01', 'Oct Song 1', 'Alpha', 11),
      track('2025-10-02', 'Oct Song 2', 'Beta', 12),
      track('2025-10-03', 'Oct Song 3', 'Alpha', 13),
      track('2025-10-04', 'Oct Song 4', 'Gamma', 14),
      track('2025-10-05', 'Oct Song 5', 'Beta', 15),
    ]);
    const actual = assertTimelineParity(
      db,
      filters(),
      analyticsWithDays(db, [
        '2025-09-30',
        '2025-10-02',
        '2025-10-03',
        '2025-10-02',
        '2025-09-30',
        '2025-10-04',
      ]),
    );
    expect(actual.months[0]).toMatchObject({
      month: '2025-09',
      events: 2,
      active_days: 1,
    });
    expect(actual.months[1]).toMatchObject({
      month: '2025-10',
      events: 4,
      active_days: 3,
    });
    expect(actual.summary.active_days).toBe(4);
  });
});

test('byte-for-byte JSON parity on out-of-order summary label precedence across months', () => {
  withDb((db) => {
    importHistory(db, 'out-of-order-labels.json', [
      track('2025-09-29', 'Sep Opener', 'Opener', 300),
      track('2025-10-01', 'Oct Title', 'Shared Artist', 301, 'Oct Album'),
      track('2025-10-02', 'Sep Title', 'shared artist', 301, 'oct album'),
      track('2025-10-03', 'Oct Closer', 'Closer', 302),
    ]);
    // Row 0 starts 2025-09, row 1 introduces the shared track in 2025-10,
    // and row 2 steps back into already-started 2025-09 with a different title/spelling.
    const actual = assertTimelineParity(
      db,
      filters(),
      analyticsWithDays(db, [
        '2025-09-29',
        '2025-10-01',
        '2025-09-30',
        '2025-10-03',
      ]),
    );
    const trackKey = `spotify:track:${spotId(301)}`;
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
    const fallbackId = spotId(101);
    const unresolvedId = spotId(102);
    const hiddenId = spotId(201);
    importHistory(db, 'spellings.json', [
      track('2025-01-01', 'Title M1 First', 'Spelling Artist', 102, 'Album M1'),
      track('2025-01-02', 'Title M1 2nd', 'spelling artist', 102, 'album m1'),
      track('2025-01-03', 'Cover Track', 'Fallback Artist', 101, 'Fall Album'),
      track('2025-02-01', 'Title M2 First', 'SPELLING ARTIST', 102, 'ALBUM M1'),
      track('2025-02-02', 'Title M2 Last', 'Spelling Artist', 102, 'Album M1'),
      track('2025-02-03', 'Hidden Track', 'Hidden Artist', 103, 'Hidden Album'),
    ]);
    const img = (id: string) => `https://i.scdn.co/image/${id}`;
    mergeCatalog(
      db,
      'track',
      fallbackId,
      {
        name: 'Cover Track',
        artist: 'Fallback Artist',
        album: 'Fall Album',
        image: img(fallbackId),
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      hiddenId,
      { name: 'Hidden Artist', image: img(hiddenId) },
      'spotify-api',
    );
    setImageOverride(db, 'artist', hiddenId, null);

    const actual = assertTimelineParity(db);
    expect(actual.months[0].songs[0].name).toBe('Title M1 First');
    expect(actual.months[1].songs[0].name).toBe('Title M2 First');
    expect(actual.summary.songs[0].name).toBe('Title M1 First');
    expect(actual.summary.albums[0].name).toBe('Album M1');
    expect(actual.media[`track:spotify:track:${unresolvedId}`].name).toBe(
      'Title M2 Last',
    );
    expect(actual.media['artist:fallback artist']).toMatchObject({
      image: img(fallbackId),
      artwork_kind: 'album',
    });
    expect(
      actual.months[0].albums.find((a) => a.name === 'Fall Album')?.image,
    ).toBe(img(fallbackId));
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

test('view projections preserve parity with full and trim months and media accurately', () => {
  withDb((db) => {
    const id1 = '1111111111111111111111';
    const id2 = '2222222222222222222222';
    const id3 = '3333333333333333333333';
    const id4 = '4444444444444444444444';
    importHistory(db, 'views.json', [
      // Month 1 (2025-01): Alpha leads (3), Beta runner-up (2)
      {
        ...event('2025-01-01', 'Alpha', 'Alpha Song 1', 'Alpha Album'),
        spotify_track_uri: `spotify:track:${id1}`,
      },
      {
        ...event('2025-01-02', 'Alpha', 'Alpha Song 1', 'Alpha Album'),
        spotify_track_uri: `spotify:track:${id1}`,
      },
      {
        ...event('2025-01-03', 'Alpha', 'Alpha Song 2', 'Alpha Album'),
        spotify_track_uri: `spotify:track:${id1}`,
      },
      {
        ...event('2025-01-04', 'Beta', 'Beta Song', 'Beta Album'),
        spotify_track_uri: `spotify:track:${id2}`,
      },
      {
        ...event('2025-01-05', 'Beta', 'Beta Song', 'Beta Album'),
        spotify_track_uri: `spotify:track:${id2}`,
      },
      // Month 2 (2025-02): Gamma leads (2), Delta runner-up (1)
      {
        ...event('2025-02-01', 'Gamma', 'Gamma Song', 'Gamma Album'),
        spotify_track_uri: `spotify:track:${id3}`,
      },
      {
        ...event('2025-02-02', 'Gamma', 'Gamma Song', 'Gamma Album'),
        spotify_track_uri: `spotify:track:${id3}`,
      },
      {
        ...event('2025-02-03', 'Delta', 'Delta Song', 'Delta Album'),
        spotify_track_uri: `spotify:track:${id4}`,
      },
    ]);
    const analytics = createAnalytics(db);
    const home = createHomeTimeline(db, analytics, false);
    const f = filters();

    const fullDefault = home(f);
    const fullExplicit = home(f, { view: 'full' });
    expect(fullExplicit).toEqual(fullDefault);
    expect('view' in fullDefault).toBe(false);
    expect('detail_month' in fullDefault).toBe(false);

    // Overview without month: full summary, slim months (leaders[0] only, empty songs/albums), trimmed media.
    const overview = home(f, { view: 'overview' });
    expect(overview.view).toBe('overview');
    expect(overview.detail_month).toBeUndefined();
    expect(overview.summary).toEqual(fullDefault.summary);
    expect(overview.truncated).toBe(fullDefault.truncated);
    expect(overview.months.map((m) => m.month)).toEqual(['2025-01', '2025-02']);
    for (let i = 0; i < fullDefault.months.length; i++) {
      const fullM = fullDefault.months[i];
      const ovM = overview.months[i];
      expect(ovM.events).toBe(fullM.events);
      expect(ovM.measured_ms).toBe(fullM.measured_ms);
      expect(ovM.active_days).toBe(fullM.active_days);
      expect(ovM.partial).toBe(fullM.partial);
      expect(ovM.supported).toBe(fullM.supported);
      expect(ovM.leaders).toEqual(fullM.leaders.slice(0, 1));
      expect(ovM.songs).toEqual([]);
      expect(ovM.albums).toEqual([]);
    }
    const expectedOverviewMediaKeys = new Set<string>();
    for (const l of fullDefault.summary.leaders)
      expectedOverviewMediaKeys.add('artist:' + l.key);
    for (const s of fullDefault.summary.songs)
      expectedOverviewMediaKeys.add('track:' + s.key);
    for (const a of fullDefault.summary.albums)
      expectedOverviewMediaKeys.add('album:' + a.key);
    for (const m of fullDefault.months)
      if (m.leaders[0])
        expectedOverviewMediaKeys.add('artist:' + m.leaders[0].key);
    for (const k of Object.keys(overview.media)) {
      expect(expectedOverviewMediaKeys.has(k)).toBe(true);
      expect(overview.media[k]).toEqual(fullDefault.media[k]);
    }

    // Overview with month=2025-02: 2025-02 has full detail, 2025-01 remains slim.
    const overviewWithMonth = home(f, { view: 'overview', month: '2025-02' });
    expect(overviewWithMonth.view).toBe('overview');
    expect(overviewWithMonth.detail_month).toBe('2025-02');
    expect(overviewWithMonth.months[0].leaders).toEqual(
      fullDefault.months[0].leaders.slice(0, 1),
    );
    expect(overviewWithMonth.months[0].songs).toEqual([]);
    expect(overviewWithMonth.months[1]).toEqual(fullDefault.months[1]);

    // Wall view: omits summary, slim months, leader artist media only.
    const wall = home(f, { view: 'wall' });
    expect(wall.view).toBe('wall');
    expect('summary' in wall).toBe(false);
    expect(wall.truncated).toBe(fullDefault.truncated);
    expect(wall.months).toEqual(overview.months);
    const expectedWallMediaKeys = new Set(
      fullDefault.months.flatMap((m) =>
        m.leaders[0] ? ['artist:' + m.leaders[0].key] : [],
      ),
    );
    for (const k of Object.keys(wall.media)) {
      expect(expectedWallMediaKeys.has(k)).toBe(true);
      expect(wall.media[k]).toEqual(fullDefault.media[k]);
    }

    // Month view: full detail and media for requested month only.
    const monthDetail = home(f, { view: 'month', month: '2025-02' });
    expect(monthDetail.view).toBe('month');
    expect(monthDetail.month).toEqual(fullDefault.months[1]);
    const expectedMonthMediaKeys = new Set<string>();
    for (const l of fullDefault.months[1].leaders)
      expectedMonthMediaKeys.add('artist:' + l.key);
    for (const s of fullDefault.months[1].songs)
      expectedMonthMediaKeys.add('track:' + s.key);
    for (const a of fullDefault.months[1].albums)
      expectedMonthMediaKeys.add('album:' + a.key);
    for (const k of Object.keys(monthDetail.media)) {
      expect(expectedMonthMediaKeys.has(k)).toBe(true);
      expect(monthDetail.media[k]).toEqual(fullDefault.media[k]);
    }
    expect(Object.keys(monthDetail.media)).not.toContain('artist:alpha');

    // Out-of-window month returns month: null and empty media.
    const missing = home(f, { view: 'month', month: '2020-01' });
    expect(missing.month).toBeNull();
    expect(missing.media).toEqual({});

    // Missing/invalid month for view=month throws.
    expect(() => home(f, { view: 'month', month: '' })).toThrow(
      'Choose a valid month.',
    );
  });
});
