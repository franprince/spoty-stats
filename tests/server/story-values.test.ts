import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import {
  createListeningStories,
  createListeningStoriesGenreArtists,
  selectTurningPointCandidates,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { artistProfileMap } from '../../src/server/artists';
import {
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import type { StoryAlbum } from '../../src/shared/listening-stories';
import {
  add,
  loadStoryWindow,
  MAX_MONTHS,
  nextMonth,
  recordStoryAlbum,
  topKByEvents,
  topValues,
  values,
  type Values,
} from '../../src/server/story-values';

const fullSort = <T extends { key: string; events: number }>(
  items: Iterable<T>,
  limit: number,
) =>
  limit <= 0
    ? []
    : [...items]
        .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
        .slice(0, Math.floor(limit));

test('topKByEvents handles empty inputs and non-positive limits', () => {
  const sample = [
    { key: 'b', events: 2 },
    { key: 'a', events: 3 },
  ];
  expect(topKByEvents([], 5)).toEqual([]);
  expect(topKByEvents(sample, 0)).toEqual([]);
  expect(topKByEvents(sample, -3)).toEqual([]);
  expect(topKByEvents(sample, Number.NaN)).toEqual([]);
});

test('topKByEvents matches full sort for size < k, size === k, and size > k', () => {
  const items = [
    { key: 'delta', events: 2 },
    { key: 'alpha', events: 5 },
    { key: 'charlie', events: 5 },
    { key: 'bravo', events: 3 },
    { key: 'echo', events: 1 },
  ];
  for (const limit of [1, 3, 5, 8]) {
    expect(topKByEvents(items, limit)).toEqual(fullSort(items, limit));
  }
});

test('topKByEvents breaks heavy ties across the k boundary using localeCompare', () => {
  const items = [
    { key: 'z-leader', events: 10 },
    { key: 'm-tied', events: 2 },
    { key: 'a-tied', events: 2 },
    { key: 'f-tied', events: 2 },
    { key: 'c-tied', events: 2 },
    { key: 'b-tied', events: 2 },
    { key: 'e-tied', events: 2 },
    { key: 'd-tied', events: 2 },
    { key: 'low-1', events: 1 },
    { key: 'low-2', events: 1 },
  ];
  expect(topKByEvents(items, 5)).toEqual(fullSort(items, 5));
  expect(topKByEvents(items, 6).map((x) => x.key)).toEqual([
    'z-leader',
    'a-tied',
    'b-tied',
    'c-tied',
    'd-tied',
    'e-tied',
  ]);
});

test('topKByEvents preserves Unicode localeCompare collation order', () => {
  // UTF-16 code-unit order puts accented characters ('é', 'ñ', 'ä') after 'z',
  // while localeCompare collates them near their base letters.
  const keys = [
    'zeta',
    'école',
    'echo',
    'foxtrot',
    'ñandú',
    'norte',
    'oso',
    'ärger',
    'alpha',
    'bravo',
  ];
  const items = keys.map((key) => ({ key, events: 4 }));
  for (const limit of [3, 5, 7, 10]) {
    expect(topKByEvents(items, limit)).toEqual(fullSort(items, limit));
  }
});

test('topKByEvents skips localeCompare for candidates below the k-th threshold', () => {
  const items = [
    { key: 'a', events: 100 },
    { key: 'b', events: 90 },
    { key: 'c', events: 80 },
    ...Array.from({ length: 500 }, (_, i) => ({
      key: `low-${String(i).padStart(3, '0')}`,
      events: i % 50,
    })),
  ];
  const orig = String.prototype.localeCompare;
  let calls = 0;
  String.prototype.localeCompare = function (...args: Parameters<typeof orig>) {
    calls++;
    return orig.apply(this, args);
  };
  try {
    const result = topKByEvents(items, 3);
    expect(result.map((x) => x.key)).toEqual(['a', 'b', 'c']);
    expect(calls).toBe(0);
  } finally {
    String.prototype.localeCompare = orig;
  }
});

test('topValues computes share and time_share identically to values().slice(0, limit) without mutating map', () => {
  const map: Values = new Map();
  add(map, 'gamma', 'Gamma', 3, 90000);
  add(map, 'alpha', 'Alpha', 3, 30000);
  add(map, 'beta', 'Beta', 4, 120000);
  add(map, 'delta', 'Delta', 1, 10000);
  add(map, 'école', 'École', 3, 60000);

  expect(topValues(new Map(), 0, 0, 5)).toEqual([]);
  expect(topValues(map, 14, 310000, 0)).toEqual([]);
  expect(topValues(map, 0, 0, 3)).toEqual(values(map, 0, 0).slice(0, 3));

  for (const limit of [1, 3, 5, 10]) {
    const bounded = topValues(map, 14, 310000, limit);
    const full = values(map, 14, 310000).slice(0, limit);
    expect(JSON.stringify(bounded)).toBe(JSON.stringify(full));
  }

  // Original map entries must remain untouched.
  for (const entry of map.values()) {
    expect(entry.share).toBe(0);
    expect(entry.time_share).toBe(0);
  }
});

test('regression parity: bounded top-K matches full-sort output on a multi-month archive with ties and Unicode keys', () => {
  const db = openDatabase(':memory:');
  try {
    const artistNames = [
      'Alpha',
      'Ärger',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
      'École',
      'Foxtrot',
      'Golf',
      'Hotel',
      'India',
      'Juliet',
      'Kilo',
      'Lima',
      'Ñandú',
      'Norte',
    ];
    const rows = [];
    for (let month = 1; month <= 4; month++) {
      const mm = String(month).padStart(2, '0');
      for (let i = 0; i < artistNames.length; i++) {
        const artist = artistNames[i];
        // Create deliberate ties across rank 6..12 and distinct leaders per month.
        const plays = i === month ? 5 : i % 3 === 0 ? 3 : 2;
        for (let p = 0; p < plays; p++) {
          const day = String(1 + ((i + p) % 27)).padStart(2, '0');
          const track = `${artist} Track ${(p % 2) + 1}`;
          rows.push({
            ts: `2025-${mm}-${day}T10:${String((i * 3 + p) % 60).padStart(2, '0')}:00Z`,
            ms_played: 60000 + (i + p) * 1000,
            master_metadata_track_name: track,
            master_metadata_album_artist_name: artist,
            master_metadata_album_album_name: `${artist} Album ${(i + p) % 2}`,
            spotify_track_uri: `spotify:track:${String(i * 10 + (p % 2)).padStart(22, '0')}`,
            skipped: false,
          });
        }
      }
    }
    importHistory(db, 'parity.json', rows);

    // Attach 12 distinct genres so genreCategories (top 8) and folded `other` genre_artists are exercised.
    for (let i = 0; i < artistNames.length; i++) {
      const artist = artistNames[i];
      mergeCatalog(
        db,
        'artist',
        String(i + 1).padStart(22, 'A'),
        {
          name: artist,
          artist,
          genres: [`genre-${String(i % 12).padStart(2, '0')}`],
        },
        'spotify-api',
      );
    }

    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const home = createHomeTimeline(db, analytics, false)(filters);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2025, 4, 1),
      false,
    )(filters);

    // Independently compute expected full-sort monthly & summary rankings from exploreData.
    const data = analytics.exploreData(filters);
    const byMonth = new Map<
      string,
      {
        artists: Values;
        songs: Map<
          string,
          {
            key: string;
            name: string;
            artist: string;
            events: number;
            measured_ms: number;
          }
        >;
        albums: Map<
          string,
          {
            key: string;
            name: string;
            artist: string;
            image: string | null;
            events: number;
            measured_ms: number;
          }
        >;
        events: number;
        ms: number;
      }
    >();
    const wholeArtists: Values = new Map();
    const wholeSongs = new Map<
      string,
      {
        key: string;
        name: string;
        artist: string;
        events: number;
        measured_ms: number;
      }
    >();
    let wholeEvents = 0;
    let wholeMs = 0;

    for (const r of data.rows) {
      const month = data.local(r.occurred_at).day.slice(0, 7);
      const artist = data.resolveArtist(r);
      const trackKey = data.keyForTrack(r);
      const ms = r.ms_played ?? 0;
      let b = byMonth.get(month);
      if (!b) {
        b = {
          artists: new Map(),
          songs: new Map(),
          albums: new Map(),
          events: 0,
          ms: 0,
        };
        byMonth.set(month, b);
      }
      b.events++;
      b.ms += ms;
      add(b.artists, artist.key, artist.name, 1, ms);
      const s = b.songs.get(trackKey) ?? {
        key: trackKey,
        name: r.title,
        artist: r.artist,
        events: 0,
        measured_ms: 0,
      };
      s.events++;
      s.measured_ms += ms;
      b.songs.set(trackKey, s);

      wholeEvents++;
      wholeMs += ms;
      add(wholeArtists, artist.key, artist.name, 1, ms);
      const ws = wholeSongs.get(trackKey) ?? {
        key: trackKey,
        name: r.title,
        artist: r.artist,
        events: 0,
        measured_ms: 0,
      };
      ws.events++;
      ws.measured_ms += ms;
      wholeSongs.set(trackKey, ws);
    }

    for (const month of home.months) {
      const b = byMonth.get(month.month)!;
      const expectedLeaders = withTies(
        values(b.artists, b.events, b.ms),
        6,
        10,
      );
      const expectedSongs = fullSort(b.songs.values(), 5);
      expect(JSON.stringify(month.leaders)).toBe(
        JSON.stringify(expectedLeaders),
      );
      expect(JSON.stringify(month.songs)).toBe(JSON.stringify(expectedSongs));
    }

    expect(JSON.stringify(home.summary.leaders)).toBe(
      JSON.stringify(
        withTies(values(wholeArtists, wholeEvents, wholeMs), 6, 10),
      ),
    );
    expect(JSON.stringify(home.summary.songs)).toBe(
      JSON.stringify(fullSort(wholeSongs.values(), 5)),
    );

    // Stories artist_categories (top 8 + other) and monthly leaders (top 6) match full sort.
    expect(JSON.stringify(stories.artist_categories.slice(0, 8))).toBe(
      JSON.stringify(values(wholeArtists, wholeEvents, wholeMs).slice(0, 8)),
    );
    const otherGenreArtists =
      createListeningStoriesGenreArtists(db, analytics)(filters, 'other')
        .months ?? {};
    for (const month of stories.months) {
      const b = byMonth.get(month.month)!;
      expect(JSON.stringify(month.leaders)).toBe(
        JSON.stringify(values(b.artists, b.events, b.ms).slice(0, 6)),
      );
      expect(month.genre_artists.other).toBeUndefined();
      expect((otherGenreArtists[month.month] ?? []).length).toBeGreaterThan(0);
      expect((otherGenreArtists[month.month] ?? []).length).toBeLessThanOrEqual(
        12,
      );
    }
  } finally {
    db.close();
  }
});

test('add() only calls map.set on first insertion and accumulates in place on hits', () => {
  const map: Values = new Map();
  let setCalls = 0;
  const origSet = map.set.bind(map);
  map.set = ((key: string, val) => {
    setCalls++;
    return origSet(key, val);
  }) as typeof map.set;

  add(map, 'alpha', 'Alpha', 1, 1000);
  add(map, 'alpha', 'Alpha', 2, 2000);
  add(map, 'alpha', 'Alpha', 3, 3000);
  add(map, 'beta', 'Beta', 1, 500);

  expect(setCalls).toBe(2);
  expect(map.get('alpha')).toEqual({
    key: 'alpha',
    name: 'Alpha',
    events: 6,
    measured_ms: 6000,
    share: 0,
    time_share: 0,
  });
  expect(map.get('beta')?.events).toBe(1);
});

test('selectTurningPointCandidates avoids localeCompare for non-selected windows and matches full-window output', () => {
  const makeMonth = (
    month: string,
    artistCounts: [string, string, number][],
  ) => {
    const events = artistCounts.reduce((n, [, , c]) => n + c, 0);
    const measured_ms = events * 120000;
    return {
      month,
      events,
      measured_ms,
      supported: true,
      artists: artistCounts.map(([key, name, c]) => ({
        key,
        name,
        events: c,
        measured_ms: c * 120000,
        share: c / events,
        time_share: (c * 120000) / measured_ms,
      })),
    };
  };

  // Months 0..8 have 40 tied artists (would trigger heavy localeCompare if sorted).
  // Months 9..11 have distinct artist counts, and month 12 shifts sharply so only
  // month 12 is selected (with distinct counts in its before window -> 0 localeCompare).
  const tiedArtists: [string, string, number][] = Array.from(
    { length: 40 },
    (_, i) => [`tied-${String(i).padStart(2, '0')}`, `Tied ${i}`, 2],
  );
  const distinctArtists: [string, string, number][] = Array.from(
    { length: 10 },
    (_, i) => [`dist-${String(i).padStart(2, '0')}`, `Dist ${i}`, 20 - i],
  );
  const shiftedArtists: [string, string, number][] = Array.from(
    { length: 10 },
    (_, i) => [`new-${String(i).padStart(2, '0')}`, `New ${i}`, 20 - i],
  );

  // Case 1: steady series with no turning points -> 0 localeCompare calls.
  const steadyMonths = Array.from({ length: 12 }, (_, m) =>
    makeMonth(`2024-${String(m + 1).padStart(2, '0')}`, tiedArtists),
  );

  // Case 2: shifted series with non-selected tied windows and 2 separated peaks (>93 days apart).
  const shiftedMonths = [
    ...Array.from({ length: 9 }, (_, m) =>
      makeMonth(`2024-${String(m + 1).padStart(2, '0')}`, tiedArtists),
    ),
    makeMonth('2024-10', distinctArtists),
    makeMonth('2024-11', distinctArtists),
    makeMonth('2024-12', distinctArtists),
    makeMonth('2025-01', distinctArtists),
    makeMonth('2025-02', shiftedArtists),
  ];

  const orig = String.prototype.localeCompare;
  let calls = 0;
  String.prototype.localeCompare = function (...args: Parameters<typeof orig>) {
    calls++;
    return orig.apply(this, args);
  };
  try {
    expect(selectTurningPointCandidates(steadyMonths)).toEqual([]);
    expect(calls).toBe(0);

    const winners = selectTurningPointCandidates(shiftedMonths);
    expect(winners.map((w) => w.month)).toEqual(['2024-10', '2025-02']);
    // 2024-10 has tiedArtists in its before window (selected), while all earlier
    // non-selected tied windows (months 3..8) were never sorted.
    // Re-check specifically with only distinct-count winners:
    calls = 0;
    const distinctOnly = [
      ...Array.from({ length: 6 }, (_, m) =>
        makeMonth(`2024-${String(m + 1).padStart(2, '0')}`, tiedArtists),
      ),
      makeMonth('2024-07', tiedArtists),
    ];
    expect(selectTurningPointCandidates(distinctOnly)).toEqual([]);
    expect(calls).toBe(0);

    // Peak consolidation: 2025-01 (d=1.0) suppresses 2025-02 (d~0.67) without sorting 2025-02.
    calls = 0;
    const peakSeries = [
      makeMonth('2024-10', distinctArtists),
      makeMonth('2024-11', distinctArtists),
      makeMonth('2024-12', distinctArtists),
      makeMonth('2025-01', shiftedArtists),
      makeMonth('2025-02', shiftedArtists),
    ];
    const peakWinners = selectTurningPointCandidates(peakSeries);
    expect(peakWinners).toHaveLength(1);
    expect(peakWinners[0].month).toBe('2025-01');
    expect(peakWinners[0].distance).toBe(1);
    expect(calls).toBe(0);
  } finally {
    String.prototype.localeCompare = orig;
  }
});

test('createListeningStories skips unknown and non-top-3 genre artist attribution while matching full-pass output', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 10 full months:
    // - 2024-01..2024-02: only unmapped artists (100% unknown genre)
    // - 2024-03..2024-06: Era A artists with multi-tag fractional genres (6+ genres)
    // - 2024-07..2024-10: Era B artists (turning point at 2024-07) with ties and fractional weights
    for (let m = 1; m <= 10; m++) {
      const mm = String(m).padStart(2, '0');
      const end = new Date(Date.UTC(2024, m, 0)).getUTCDate();
      for (let day = 1; day <= end; day++) {
        const dd = String(day).padStart(2, '0');
        if (m <= 2) {
          for (let k = 0; k < 2; k++) {
            rows.push({
              ts: `2024-${mm}-${dd}T10:${String(k).padStart(2, '0')}:00Z`,
              ms_played: 150000,
              master_metadata_track_name: `Unknown Song ${k}`,
              master_metadata_album_artist_name: `Unmapped ${k}`,
              master_metadata_album_album_name: `Unmapped Album`,
              spotify_track_uri: `spotify:track:unmapped${m}${day}${k}`,
              skipped: false,
            });
          }
        } else if (m <= 6) {
          const artists = [
            'EraA One',
            'EraA Two',
            'EraA Three',
            'EraA Four',
            'Unmapped 0',
          ];
          for (let k = 0; k < artists.length; k++) {
            rows.push({
              ts: `2024-${mm}-${dd}T11:${String(k).padStart(2, '0')}:00Z`,
              ms_played: 120000 + k * 1000,
              master_metadata_track_name: `${artists[k]} Track`,
              master_metadata_album_artist_name: artists[k],
              master_metadata_album_album_name: `${artists[k]} Album`,
              spotify_track_uri: `spotify:track:eraA${k}`,
              skipped: false,
            });
          }
        } else {
          const artists = ['EraB One', 'EraB Two', 'EraB Three', 'EraB Four'];
          for (let k = 0; k < artists.length; k++) {
            rows.push({
              ts: `2024-${mm}-${dd}T12:${String(k).padStart(2, '0')}:00Z`,
              ms_played: 130000 + k * 1000,
              master_metadata_track_name: `${artists[k]} Track`,
              master_metadata_album_artist_name: artists[k],
              master_metadata_album_album_name: `${artists[k]} Album`,
              spotify_track_uri: `spotify:track:eraB${k}`,
              skipped: false,
            });
          }
        }
      }
    }
    importHistory(db, 'deferred-genres.json', rows);

    const catalogEntries: [string, string[]][] = [
      ['EraA One', ['rock', 'indie', 'shoegaze']],
      ['EraA Two', ['rock', 'pop', 'synthpop']],
      ['EraA Three', ['indie', 'folk', 'ambient']],
      ['EraA Four', ['jazz', 'soul', 'funk', 'dub']],
      ['EraB One', ['electronic', 'ambient', 'techno']],
      ['EraB Two', ['electronic', 'house', 'indie']],
      ['EraB Three', ['ambient', 'jazz', 'classical']],
      ['EraB Four', ['metal', 'punk', 'rock']],
    ];
    catalogEntries.forEach(([name, genres], idx) => {
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'C'),
        { name, artist: name, genres },
        'spotify-api',
      );
    });

    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2024, 11, 1),
      false,
    )(filters);

    // Independently compute full-pass genre_artists across all rows in chronological order.
    const data = analytics.exploreData(filters);
    const allocate = genreAllocator(createCatalog(db), artistProfileMap(db));
    const fullGenreArtists = new Map<string, Map<string, Values>>();
    for (const row of data.rows) {
      const month = data.local(row.occurred_at).day.slice(0, 7);
      const artist = data.resolveArtist(row);
      const ms = row.ms_played ?? 0;
      const byGenre = fullGenreArtists.get(month) ?? new Map<string, Values>();
      fullGenreArtists.set(month, byGenre);
      for (const [tag, weight] of allocate(row, artist)) {
        const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
        const contrib = byGenre.get(key) ?? new Map();
        add(contrib, artist.key, artist.name, weight, ms * weight);
        byGenre.set(key, contrib);
      }
    }

    // Verify unknown-only months have empty genre_artists.
    expect(stories.months[0].genre_artists).toEqual({});
    expect(stories.months[1].genre_artists).toEqual({});

    // Verify every month's genre_artists matches the full-pass top-3 visible genres & top-3 artists.
    for (const month of stories.months) {
      const topVisible = month.genres
        .filter((g) => g.key !== 'unknown' && g.key !== 'other')
        .sort((a, b) => b.share - a.share)
        .slice(0, 3);
      const expected: Record<
        string,
        { key: string; name: string; events: number }[]
      > = {};
      for (const g of topVisible) {
        const contrib = fullGenreArtists.get(month.month)?.get(g.key);
        if (!contrib) continue;
        expected[g.key] = topKByEvents(contrib.values(), 3).map((a) => ({
          key: a.key,
          name: a.name,
          events: a.events,
        }));
      }
      expect(JSON.stringify(month.genre_artists)).toBe(
        JSON.stringify(expected),
      );
      expect(Object.keys(month.genre_artists).length).toBeLessThanOrEqual(3);
      expect(month.genre_artists.unknown).toBeUndefined();
      expect(month.genre_artists.other).toBeUndefined();
    }

    // Verify turning point at 2024-07 was detected accurately.
    const tp = stories.turning_points.find((p) => p.month === '2024-07');
    expect(tp).toBeDefined();
    expect(tp!.distance).toBe(1);
    expect(tp!.persistence).toBe('sustained shift');
    expect(tp!.sustained_through).toBe('2024-10');
  } finally {
    db.close();
  }
});

test('loadStoryWindow handles empty inputs, multi-month windows, and MAX_MONTHS truncation', () => {
  const db = openDatabase(':memory:');
  try {
    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);

    const empty = loadStoryWindow(analytics, filters);
    expect(empty.rows).toEqual([]);
    expect(empty.first).toBeNull();
    expect(empty.last).toBeNull();
    expect(empty.start).toBeNull();

    importHistory(db, 'multi-month.json', [
      {
        ts: '2024-02-10T10:00:00Z',
        ms_played: 120000,
        master_metadata_track_name: 'Track A',
        master_metadata_album_artist_name: 'Artist A',
        master_metadata_album_album_name: 'Album A',
        spotify_track_uri: 'spotify:track:aaaaaaaaaaaaaaaaaaaaaa',
        skipped: false,
      },
      {
        ts: '2024-05-20T15:30:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Track B',
        master_metadata_album_artist_name: 'Artist B',
        master_metadata_album_album_name: 'Album B',
        spotify_track_uri: 'spotify:track:bbbbbbbbbbbbbbbbbbbbbb',
        skipped: false,
      },
    ]);

    const multi = loadStoryWindow(analytics, filters);
    expect(multi.rows).toHaveLength(2);
    expect(multi.data.rows).toBe(multi.rows);
    expect(multi.first).toBe('2024-02-10');
    expect(multi.last).toBe('2024-05-20');
    expect(multi.start).toBe('2024-02');

    // Add an older play beyond the 240-month window to verify cutoff clamping.
    importHistory(db, 'old.json', [
      {
        ts: '2000-01-15T12:00:00Z',
        ms_played: 90000,
        master_metadata_track_name: 'Old Track',
        master_metadata_album_artist_name: 'Old Artist',
        master_metadata_album_album_name: 'Old Album',
        spotify_track_uri: 'spotify:track:cccccccccccccccccccccc',
        skipped: false,
      },
    ]);

    const truncated = loadStoryWindow(analytics, filters);
    expect(truncated.rows).toHaveLength(3);
    expect(truncated.first).toBe('2000-01-15');
    expect(truncated.last).toBe('2024-05-20');
    expect(truncated.start).toBe(nextMonth('2024-05', -(MAX_MONTHS - 1)));
  } finally {
    db.close();
  }
});

test('recordStoryAlbum initializes once, registers labels, and accumulates repeated hits in place', () => {
  const albums = new Map<string, StoryAlbum>();
  const albumLabels = new Map<string, { name: string; artist: string }>();

  let albumSetCalls = 0;
  const origAlbumSet = albums.set.bind(albums);
  albums.set = ((key: string, val: StoryAlbum) => {
    albumSetCalls++;
    return origAlbumSet(key, val);
  }) as typeof albums.set;

  let labelSetCalls = 0;
  const origLabelSet = albumLabels.set.bind(albumLabels);
  albumLabels.set = ((key: string, val: { name: string; artist: string }) => {
    labelSetCalls++;
    return origLabelSet(key, val);
  }) as typeof albumLabels.set;

  recordStoryAlbum(
    albums,
    albumLabels,
    'alb-1',
    'First Album',
    'Artist A',
    1000,
  );
  recordStoryAlbum(
    albums,
    albumLabels,
    'alb-1',
    'First Album',
    'Artist A',
    2500,
  );
  recordStoryAlbum(albums, albumLabels, 'alb-1', 'First Album', 'Artist A', 0);
  recordStoryAlbum(
    albums,
    albumLabels,
    'alb-2',
    'Second Album',
    'Artist B',
    4000,
  );

  expect(albumSetCalls).toBe(2);
  expect(labelSetCalls).toBe(2);
  expect(albums.get('alb-1')).toEqual({
    key: 'alb-1',
    name: 'First Album',
    artist: 'Artist A',
    image: null,
    events: 3,
    measured_ms: 3500,
  });
  expect(albums.get('alb-2')).toEqual({
    key: 'alb-2',
    name: 'Second Album',
    artist: 'Artist B',
    image: null,
    events: 1,
    measured_ms: 4000,
  });
  expect(albumLabels.get('alb-1')).toEqual({
    name: 'First Album',
    artist: 'Artist A',
  });
  expect(albumLabels.get('alb-2')).toEqual({
    name: 'Second Album',
    artist: 'Artist B',
  });
});
