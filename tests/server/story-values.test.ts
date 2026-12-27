import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { artistProfileMap } from '../../src/server/artists';
import {
  allocationWeight,
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import type {
  StoryAlbum,
  StoryGenreArtist,
} from '../../src/shared/listening-stories';
import {
  add,
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  MAX_MONTHS,
  nextMonth,
  recordStoryAlbum,
  topKByEvents,
  topValues,
  values,
  windowMonths,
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

test('turning-point peak consolidation, multi-peak separation, and zero localeCompare on non-selected windows', () => {
  const buildMonthRows = (month: string, artistCounts: [string, number][]) => {
    const [yearStr, monthStr] = month.split('-');
    const lastDay = new Date(
      Date.UTC(Number(yearStr), Number(monthStr), 0),
    ).getUTCDate();
    const rows = [];
    let leaderIdx = 0;
    let tailIdx = 0;
    for (const [artist, count] of artistCounts) {
      for (let p = 0; p < count; p++) {
        // Ensure day 01 and the actual last calendar day are covered so boundary
        // months are full (non-partial) and supported, and schedule leaders in
        // the morning so distinct leaders enter maps before 1-play tail artists.
        const isTail = count === 1;
        const idx = isTail ? tailIdx++ : leaderIdx++;
        const dayNum = isTail
          ? 1 + (idx % lastDay)
          : p === 0
            ? 1
            : p === 1
              ? lastDay
              : 1 + (p % lastDay);
        const dd = String(dayNum).padStart(2, '0');
        const baseHour = isTail ? 14 : 9;
        const hh = String(baseHour + Math.floor(idx / 60)).padStart(2, '0');
        const mm = String(idx % 60).padStart(2, '0');
        rows.push({
          ts: `${month}-${dd}T${hh}:${mm}:00Z`,
          ms_played: 120000,
          master_metadata_track_name: `${artist} Track`,
          master_metadata_album_artist_name: artist,
          master_metadata_album_album_name: `${artist} Album`,
          spotify_track_uri: `spotify:track:${artist.replace(/\s+/g, '')}`,
          skipped: false,
        });
      }
    }
    return rows;
  };

  const withSeries = (
    series: [string, [string, number][]][],
    run: (
      db: ReturnType<typeof openDatabase>,
      analytics: ReturnType<typeof createAnalytics>,
      filters: ReturnType<typeof parseFilters>,
    ) => void,
  ) => {
    const db = openDatabase(':memory:');
    try {
      const rows = series.flatMap(([month, counts]) =>
        buildMonthRows(month, counts),
      );
      importHistory(db, 'turning-points.json', rows);
      const filters = parseFilters(
        new URLSearchParams('range=all&timezone=UTC'),
      );
      const analytics = createAnalytics(db);
      // Warm exploreData outside any localeCompare spy.
      analytics.exploreData(filters);
      run(db, analytics, filters);
    } finally {
      db.close();
    }
  };

  const tiedTail: [string, number][] = Array.from({ length: 40 }, (_, i) => [
    `Tied ${String(i).padStart(2, '0')}`,
    1,
  ]);
  const eraA: [string, number][] = [
    ...[28, 25, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4].map(
      (c, i): [string, number] => [`EraA ${i}`, c],
    ),
    ...tiedTail,
  ];
  const eraB: [string, number][] = [20, 18, 16, 14, 12, 10, 8, 6, 4, 2].map(
    (c, i) => [`EraB ${i}`, c],
  );
  const eraC: [string, number][] = [25, 22, 19, 17, 15, 13, 11, 9, 7, 4].map(
    (c, i) => [`EraC ${i}`, c],
  );
  const eraCWithTiedTail: [string, number][] = [
    ...[25, 22, 19, 17, 15, 13, 11, 9].map((c, i): [string, number] => [
      `EraC ${i}`,
      c,
    ]),
    ...tiedTail,
  ];

  const countLocaleCompares = <T>(
    fn: () => T,
  ): { result: T; calls: number } => {
    const orig = String.prototype.localeCompare;
    let calls = 0;
    String.prototype.localeCompare = function (
      ...args: Parameters<typeof orig>
    ) {
      calls++;
      return orig.apply(this, args);
    };
    try {
      return { result: fn(), calls };
    } finally {
      String.prototype.localeCompare = orig;
    }
  };

  const afterAllMonths = () => Date.UTC(2025, 3, 1);

  // Case 1: steady series with no turning points -> 0 localeCompare calls.
  withSeries(
    Array.from({ length: 8 }, (_, m) => [
      `2024-${String(m + 1).padStart(2, '0')}`,
      eraA,
    ]),
    (db, analytics, filters) => {
      const storiesRun = countLocaleCompares(() =>
        createListeningStories(db, analytics, afterAllMonths, false)(filters),
      );
      expect(storiesRun.result.turning_points).toEqual([]);
      expect(storiesRun.calls).toBe(0);

      const erasRun = countLocaleCompares(() =>
        createListeningStoriesEras(db, analytics)(filters),
      );
      expect(erasRun.result.turning_points).toEqual([]);
      expect(erasRun.calls).toBe(0);
    },
  );

  // Case 2: multi-peak separation (>93 days apart: 2024-10 and 2025-02).
  withSeries(
    [
      ...Array.from({ length: 9 }, (_, m): [string, [string, number][]] => [
        `2024-${String(m + 1).padStart(2, '0')}`,
        eraA,
      ]),
      ['2024-10', eraB],
      ['2024-11', eraB],
      ['2024-12', eraB],
      ['2025-01', eraB],
      ['2025-02', eraC],
    ],
    (db, analytics, filters) => {
      const stories = createListeningStories(
        db,
        analytics,
        afterAllMonths,
        false,
      )(filters);
      expect(stories.turning_points.map((w) => w.month)).toEqual([
        '2024-10',
        '2025-02',
      ]);

      const eras = createListeningStoriesEras(db, analytics)(filters);
      expect(eras.turning_points.map((w) => w.month)).toEqual([
        '2024-10',
        '2025-02',
      ]);
    },
  );

  // Case 3: 93-day peak consolidation: 2025-01 (d=1.0) suppresses 2025-02
  // (d>=0.60, within 93 days) without sorting 2025-02's tied tail artists.
  withSeries(
    [
      ['2024-10', eraB],
      ['2024-11', eraB],
      ['2024-12', eraB],
      ['2025-01', eraC],
      ['2025-02', eraCWithTiedTail],
    ],
    (db, analytics, filters) => {
      const storiesRun = countLocaleCompares(() =>
        createListeningStories(db, analytics, afterAllMonths, false)(filters),
      );
      expect(storiesRun.result.turning_points).toHaveLength(1);
      expect(storiesRun.result.turning_points[0].month).toBe('2025-01');
      expect(storiesRun.result.turning_points[0].distance).toBe(1);
      expect(storiesRun.calls).toBe(0);

      const erasRun = countLocaleCompares(() =>
        createListeningStoriesEras(db, analytics)(filters),
      );
      expect(erasRun.result.turning_points.map((w) => w.month)).toEqual([
        '2025-01',
      ]);
      expect(erasRun.calls).toBe(0);
    },
  );
});

const expectGenreArtistsParity = (
  actual: Record<string, StoryGenreArtist[]>,
  expected: Record<string, StoryGenreArtist[]>,
) => {
  expect(Object.keys(actual)).toEqual(Object.keys(expected));
  const normalizedActual: Record<string, StoryGenreArtist[]> = {};
  for (const [gKey, expectedArtists] of Object.entries(expected)) {
    const actualArtists = actual[gKey] ?? [];
    expect(actualArtists).toHaveLength(expectedArtists.length);
    normalizedActual[gKey] = actualArtists.map((artist, i) => {
      expect(Object.hasOwn(artist, 'measured_ms')).toBe(true);
      expect(artist.measured_ms).toBeCloseTo(expectedArtists[i].measured_ms, 6);
      return {
        ...artist,
        measured_ms: expectedArtists[i].measured_ms,
      };
    });
  }
  expect(normalizedActual).toStrictEqual(expected);
  expect(JSON.stringify(normalizedActual)).toBe(JSON.stringify(expected));
};

test('expectGenreArtistsParity tolerates measured_ms float drift and rejects unexpected artist properties', () => {
  const expected: Record<string, StoryGenreArtist[]> = {
    rock: [
      {
        key: 'eraa one',
        name: 'EraA One',
        events: 10,
        measured_ms: 400000,
        share: 0.25,
      },
    ],
  };

  // Floating-point summation drift in measured_ms is tolerated.
  expectGenreArtistsParity(
    {
      rock: [
        {
          ...expected.rock[0],
          measured_ms: 400000 + 1e-10,
        },
      ],
    },
    expected,
  );

  // Any unexpected extra property on an artist must fail the structural check.
  const withUnexpectedProp = {
    rock: [
      {
        ...expected.rock[0],
        unexpected: 'extra',
      } as StoryGenreArtist,
    ],
  };
  expect(() =>
    expectGenreArtistsParity(withUnexpectedProp, expected),
  ).toThrow();

  const withUndefinedProp = {
    rock: [
      {
        ...expected.rock[0],
        unexpected: undefined,
      } as StoryGenreArtist,
    ],
  };
  expect(() => expectGenreArtistsParity(withUndefinedProp, expected)).toThrow();

  // Out-of-tolerance measured_ms must also fail.
  expect(() =>
    expectGenreArtistsParity(
      {
        rock: [
          {
            ...expected.rock[0],
            measured_ms: 400001,
          },
        ],
      },
      expected,
    ),
  ).toThrow();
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
      for (const entry of allocate(row, artist)) {
        const contrib = byGenre.get(entry.key) ?? new Map();
        add(contrib, artist.key, artist.name, entry.weight, ms * entry.weight);
        byGenre.set(entry.key, contrib);
      }
    }

    // Verify unknown-only months have empty genre_artists.
    expect(stories.months[0].genre_artists).toEqual({});
    expect(stories.months[1].genre_artists).toEqual({});

    // Verify every month's genre_artists matches the deduplicated union of
    // top-3 visible genres by share and top-3 visible genres by measured_ms.
    for (const month of stories.months) {
      const visible = month.genres.filter(
        (g) => g.key !== 'unknown' && g.key !== 'other',
      );
      const byShare = visible
        .toSorted(
          (a, b) =>
            b.share - a.share ||
            b.events - a.events ||
            a.name.localeCompare(b.name),
        )
        .slice(0, 3);
      const byMeasuredMs = visible
        .toSorted(
          (a, b) =>
            b.measured_ms - a.measured_ms ||
            b.events - a.events ||
            a.name.localeCompare(b.name),
        )
        .slice(0, 3);
      const seen = new Set<string>();
      const topVisible = [...byShare, ...byMeasuredMs].filter((g) => {
        if (seen.has(g.key)) return false;
        seen.add(g.key);
        return true;
      });
      const expected: Record<string, StoryGenreArtist[]> = {};
      for (const g of topVisible) {
        const contrib = fullGenreArtists.get(month.month)?.get(g.key);
        if (!contrib) continue;
        expected[g.key] = topKByEvents(contrib.values(), 3).map((a) => ({
          key: a.key,
          name: a.name,
          events: a.events,
          measured_ms: a.measured_ms,
          share: month.events ? a.events / month.events : 0,
        }));
      }
      expectGenreArtistsParity(month.genre_artists, expected);
      expect(Object.keys(month.genre_artists).length).toBeLessThanOrEqual(6);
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

test('createListeningStories precomputes genre_artists and media for hours-promoted top genres', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 3 short-track genres dominate by share/events; 3 long-track genres dominate by measured_ms.
    const shortArtists = ['Short A', 'Short B', 'Short C'];
    const longArtists = ['Long X', 'Long Y', 'Long Z'];
    for (let day = 1; day <= 10; day++) {
      const dd = String(day).padStart(2, '0');
      for (let i = 0; i < shortArtists.length; i++) {
        for (let play = 0; play < 5; play++) {
          rows.push({
            ts: `2024-05-${dd}T10:${String(i * 10 + play).padStart(2, '0')}:00Z`,
            ms_played: 30_000,
            master_metadata_track_name: `${shortArtists[i]} Track`,
            master_metadata_album_artist_name: shortArtists[i],
            master_metadata_album_album_name: `${shortArtists[i]} Album`,
            spotify_track_uri: `spotify:track:short${i}${day}${play}`,
            skipped: false,
          });
        }
      }
      for (let i = 0; i < longArtists.length; i++) {
        rows.push({
          ts: `2024-05-${dd}T14:${String(i).padStart(2, '0')}:00Z`,
          ms_played: 1_800_000,
          master_metadata_track_name: `${longArtists[i]} Suite`,
          master_metadata_album_artist_name: longArtists[i],
          master_metadata_album_album_name: `${longArtists[i]} Album`,
          spotify_track_uri: `spotify:track:long${i}${day}`,
          skipped: false,
        });
      }
      rows.push({
        ts: `2024-05-${dd}T16:00:00Z`,
        ms_played: 3_600_000,
        master_metadata_track_name: 'Unmapped Epic',
        master_metadata_album_artist_name: 'Unmapped Artist',
        master_metadata_album_album_name: 'Unmapped Album',
        spotify_track_uri: `spotify:track:unmapped${day}`,
        skipped: false,
      });
    }
    importHistory(db, 'hours-collage.json', rows);

    const catalog: [string, string[], string][] = [
      ['Short A', ['punk'], 'https://i.scdn.co/image/shorta000000000000000001'],
      ['Short B', ['pop'], 'https://i.scdn.co/image/shortb000000000000000002'],
      [
        'Short C',
        ['indie'],
        'https://i.scdn.co/image/shortc000000000000000003',
      ],
      [
        'Long X',
        ['post-rock'],
        'https://i.scdn.co/image/longx0000000000000000004',
      ],
      ['Long Y', ['jazz'], 'https://i.scdn.co/image/longy0000000000000000005'],
      [
        'Long Z',
        ['ambient'],
        'https://i.scdn.co/image/longz0000000000000000006',
      ],
    ];
    catalog.forEach(([name, genres, image], idx) => {
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'H'),
        { name, artist: name, genres, image },
        'spotify-api',
      );
    });

    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2024, 6, 1),
      false,
    )(filters);

    expect(stories.months).toHaveLength(1);
    const [may] = stories.months;
    expect(Object.keys(may.genre_artists).sort()).toEqual([
      'genre:ambient',
      'genre:indie',
      'genre:jazz',
      'genre:pop',
      'genre:post-rock',
      'genre:punk',
    ]);
    expect(may.genre_artists.unknown).toBeUndefined();
    expect(may.genre_artists.other).toBeUndefined();
    expect(may.genre_artists['genre:post-rock']?.[0]?.name).toBe('Long X');
    const longXKey = may.genre_artists['genre:post-rock']![0]!.key;
    expect(stories.media?.[`artist:${longXKey}`]?.image).toBe(
      'https://i.scdn.co/image/longx0000000000000000004',
    );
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

test('windowMonths handles null bounds, single-month, multi-month across years, and MAX_MONTHS clamping', () => {
  expect(windowMonths(null, null)).toEqual([]);
  expect(windowMonths(null, '2024-05-20')).toEqual([]);
  expect(windowMonths('2024-05', null)).toEqual([]);
  expect(windowMonths('2024-06', '2024-05-20')).toEqual([]);

  expect(windowMonths('2024-05', '2024-05-20')).toEqual(['2024-05']);
  expect(windowMonths('2023-11', '2024-02-15')).toEqual([
    '2023-11',
    '2023-12',
    '2024-01',
    '2024-02',
  ]);

  const clamped = windowMonths('2000-01', '2024-05-20');
  expect(clamped).toHaveLength(MAX_MONTHS);
  expect(clamped[0]).toBe(nextMonth('2024-05', -(MAX_MONTHS - 1)));
  expect(clamped.at(-1)).toBe('2024-05');
});

test('isSupportedMonth enforces event, active-day, and partial-month thresholds', () => {
  expect(isSupportedMonth(false, 40, 7)).toBe(true);
  expect(isSupportedMonth(false, 39, 7)).toBe(false);
  expect(isSupportedMonth(false, 40, 6)).toBe(false);
  expect(isSupportedMonth(false, 39, 6)).toBe(false);
  expect(isSupportedMonth(true, 40, 7)).toBe(false);
  expect(isSupportedMonth(true, 100, 30)).toBe(false);

  expect(isPartialMonth('2024-05', '2024-05-01', null)).toBe(false);
  expect(isPartialMonth('2024-05', '2024-05-02', null)).toBe(true);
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

test('genreAllocator reuses Map references for non-music, profiled, fallback, and identical multi-credit tracks', () => {
  const db = openDatabase(':memory:');
  try {
    const idA = 'A'.repeat(22);
    const idB = 'B'.repeat(22);
    const idC = 'C'.repeat(22);
    mergeCatalog(
      db,
      'artist',
      idA,
      { name: 'Solo Artist', genres: ['Rock', 'Indie', 'Shoegaze'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      idB,
      { name: 'Collab Partner', genres: ['Pop', 'Rock'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      idC,
      { name: 'Fallback Artist', genres: ['Jazz', 'Soul'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      'T'.repeat(21) + '1',
      {
        name: 'Duet 1',
        artist: 'Solo Artist',
        artists: [
          { id: idA, name: 'Solo Artist' },
          { id: idB, name: 'Collab Partner' },
          { id: idA, name: 'Solo Artist' }, // duplicate credit deduplicated
        ],
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      'T'.repeat(21) + '2',
      {
        name: 'Duet 2',
        artist: 'Solo Artist',
        artists: [
          { id: idA, name: 'Solo Artist' },
          { id: idB, name: 'Collab Partner' },
        ],
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      'T'.repeat(21) + '3',
      {
        name: 'Single Credit Track',
        artist: 'Unprofiled Solo',
        artists: [{ id: idA, name: 'Solo Artist' }],
      },
      'spotify-api',
    );

    const profiles = new Map<string, string>([['profiled artist', idA]]);
    const allocate = genreAllocator(createCatalog(db), profiles);

    // Non-music rows share the exact unknownAllocation reference.
    const pod1 = allocate(
      { content_type: 'podcast', title: 'Ep 1', artist: 'Show', uri: 'u1' },
      { key: 'show', name: 'Show' },
    );
    const pod2 = allocate(
      { content_type: 'audiobook', title: 'Ch 1', artist: 'Author', uri: 'u2' },
      { key: 'author', name: 'Author' },
    );
    expect(pod1).toBe(pod2);
    expect(pod1).toEqual([{ key: 'unknown', tag: unknownGenre, weight: 1 }]);

    // Profiled artist shares one Map reference across different tracks, and also
    // with a single-credit track referencing the same artist ID.
    const prof1 = allocate(
      {
        content_type: 'music',
        title: 'Track 1',
        artist: 'Profiled Artist',
        uri: 'spotify:track:p1',
      },
      { key: 'profiled artist', name: 'Profiled Artist' },
    );
    const prof2 = allocate(
      {
        content_type: 'music',
        title: 'Track 2',
        artist: 'Profiled Artist',
        uri: 'spotify:track:p2',
      },
      { key: 'profiled artist', name: 'Profiled Artist' },
    );
    const singleCredit = allocate(
      {
        content_type: 'music',
        title: 'Single Credit Track',
        artist: 'Unprofiled Solo',
        uri: 'spotify:track:' + 'T'.repeat(21) + '3',
      },
      { key: 'unprofiled solo', name: 'Unprofiled Solo' },
    );
    expect(prof1).toBe(prof2);
    expect(prof1).toBe(singleCredit);

    // Fallback artist shares one Map reference across different unmatched tracks.
    const fb1 = allocate(
      {
        content_type: 'music',
        title: 'Unmatched 1',
        artist: 'Fallback Artist',
        uri: 'spotify:track:fb1',
      },
      { key: 'fallback artist', name: 'Fallback Artist' },
    );
    const fb2 = allocate(
      {
        content_type: 'music',
        title: 'Unmatched 2',
        artist: 'Fallback Artist',
        uri: 'spotify:track:fb2',
      },
      { key: 'fallback artist', name: 'Fallback Artist' },
    );
    expect(fb1).toBe(fb2);
    expect(fb1).toEqual([
      { key: 'genre:jazz', tag: 'jazz', weight: 0.5 },
      { key: 'genre:soul', tag: 'soul', weight: 0.5 },
    ]);

    // Multi-credit tracks with the same deduplicated credit list share one Map.
    const duet1 = allocate(
      {
        content_type: 'music',
        title: 'Duet 1',
        artist: 'Solo Artist',
        uri: 'spotify:track:' + 'T'.repeat(21) + '1',
      },
      { key: 'solo artist', name: 'Solo Artist' },
    );
    const duet2 = allocate(
      {
        content_type: 'music',
        title: 'Duet 2',
        artist: 'Solo Artist',
        uri: 'spotify:track:' + 'T'.repeat(21) + '2',
      },
      { key: 'solo artist', name: 'Solo Artist' },
    );
    expect(duet1).toBe(duet2);
    expect(allocationWeight(duet1, 'rock')).toBeCloseTo(1 / 6 + 1 / 4, 15);
    expect(allocationWeight(duet1, 'indie')).toBeCloseTo(1 / 6, 15);
    expect(allocationWeight(duet1, 'shoegaze')).toBeCloseTo(1 / 6, 15);
    expect(allocationWeight(duet1, 'pop')).toBeCloseTo(1 / 4, 15);
  } finally {
    db.close();
  }
});

test('per-month allocation projection preserves exact parity for solo + multi-credit tracks, genre=other, and tie-breaking', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'E');
    // 10 genres so top 8 are visible and 2+ (shoegaze, dub, ambient) fall into Other.
    const catalogArtists: [number, string, string[]][] = [
      [1, 'Hybrid Alpha', ['rock', 'indie', 'shoegaze']], // 1/3 each
      [2, 'Hybrid Beta', ['rock', 'indie', 'shoegaze']], // ties Hybrid Alpha on solo
      [3, 'Partner Jazz', ['jazz', 'dub', 'ambient']], // 1/3 each
      [4, 'Partner Pop', ['pop', 'soul', 'funk', 'metal', 'punk']], // 1/5 each
      [5, 'Filler One', ['rock', 'pop', 'jazz', 'soul']],
      [6, 'Filler Two', ['funk', 'metal', 'punk', 'indie']],
      [7, 'Unknown Music', []],
    ];
    for (const [n, name, genres] of catalogArtists) {
      mergeCatalog(
        db,
        'artist',
        id(n),
        { name, artist: name, genres },
        'spotify-api',
      );
    }
    // Two distinct multi-credit collab tracks for Hybrid Alpha & Hybrid Beta.
    const collab1Uri = 'spotify:track:' + 'M'.repeat(21) + '1';
    const collab2Uri = 'spotify:track:' + 'M'.repeat(21) + '2';
    mergeCatalog(
      db,
      'track',
      'M'.repeat(21) + '1',
      {
        name: 'Collab Jazz',
        artist: 'Hybrid Alpha',
        artists: [
          { id: id(1), name: 'Hybrid Alpha' },
          { id: id(3), name: 'Partner Jazz' },
        ],
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      'M'.repeat(21) + '2',
      {
        name: 'Collab Pop',
        artist: 'Hybrid Alpha',
        artists: [
          { id: id(1), name: 'Hybrid Alpha' },
          { id: id(4), name: 'Partner Pop' },
        ],
      },
      'spotify-api',
    );

    const rows: Record<string, unknown>[] = [];
    let minute = 0;
    const pushMusic = (
      month: string,
      artist: string,
      title: string,
      uri: string,
      count: number,
    ) => {
      for (let i = 0; i < count; i++) {
        const day = String((minute % 28) + 1).padStart(2, '0');
        rows.push({
          ts: `${month}-${day}T12:${String(minute % 60).padStart(2, '0')}:00Z`,
          ms_played: 180000,
          master_metadata_track_name: title,
          master_metadata_album_artist_name: artist,
          master_metadata_album_album_name: `${artist} Album`,
          spotify_track_uri: uri,
          skipped: false,
          conn_country: 'US',
        });
        minute++;
      }
    };

    // Month 2024-01: Hybrid Alpha & Hybrid Beta both play solo + 2 distinct collabs (spilling into extra)
    for (const month of ['2024-01', '2024-02']) {
      // Fillers ensure the 8 top genres are rock, pop, jazz, soul, funk, metal, punk, indie.
      pushMusic(month, 'Filler One', 'F1', 'spotify:track:f1', 40);
      pushMusic(month, 'Filler Two', 'F2', 'spotify:track:f2', 40);
      // Hybrid Alpha & Hybrid Beta play identical solo + collab mixes to exercise tie-breaking.
      pushMusic(month, 'Hybrid Alpha', 'Solo A', 'spotify:track:soloA', 6);
      pushMusic(month, 'Hybrid Alpha', 'Collab Jazz', collab1Uri, 3);
      pushMusic(month, 'Hybrid Alpha', 'Collab Pop', collab2Uri, 2);
      pushMusic(month, 'Hybrid Beta', 'Solo B', 'spotify:track:soloB', 6);
      pushMusic(month, 'Hybrid Beta', 'Collab Jazz', collab1Uri, 3);
      pushMusic(month, 'Hybrid Beta', 'Collab Pop', collab2Uri, 2);
      pushMusic(month, 'Partner Jazz', 'PJ Solo', 'spotify:track:pj', 4);
      pushMusic(month, 'Unknown Music', 'Unk', 'spotify:track:unk', 5);
      // Non-music podcast row must never appear in Other or collage genre_artists.
      rows.push({
        ts: `${month}-15T15:00:00Z`,
        ms_played: 600000,
        episode_name: 'Episode 1',
        episode_show_name: 'Podcast Show',
        spotify_episode_uri: 'spotify:episode:ep1',
        skipped: false,
        conn_country: 'US',
      });
    }
    importHistory(db, 'mixed-collab.json', rows);

    const filters = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=all'),
    );
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2024, 5, 1),
      false,
    )(filters);
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);

    // Confirm shoegaze, dub, and ambient are folded into Other (not in top 8).
    const visibleKeys = new Set(
      stories.genre_categories
        .filter((g) => g.key !== 'other' && g.key !== 'unknown')
        .map((g) => g.key),
    );
    expect(visibleKeys.size).toBe(8);
    expect(visibleKeys.has('genre:shoegaze')).toBe(false);
    expect(visibleKeys.has('genre:dub')).toBe(false);
    expect(visibleKeys.has('genre:ambient')).toBe(false);

    // Every collage genre in createListeningStories must match top-3 of createListeningStoriesGenreArtists.
    for (const m of stories.months) {
      for (const [genreKey, collageTop3] of Object.entries(m.genre_artists)) {
        const all = genreArtists(filters, genreKey);
        expect(all.months[m.month].slice(0, 3)).toEqual(collageTop3);
      }
    }

    // Verify genre=other exact weights and tie-breaking across months.
    const otherAll = genreArtists(filters, 'other');
    for (const month of ['2024-01', '2024-02']) {
      const otherMonth = otherAll.months[month];
      const keys = otherMonth.map((a) => a.key);
      // Non-music and unknown-only artists must never appear in Other.
      expect(keys).not.toContain('podcast show');
      expect(keys).not.toContain('unknown music');

      // Hybrid Alpha and Hybrid Beta have identical Other weight:
      // 6 * (1/3 shoegaze) + 3 * (1/6 shoegaze + 1/6 dub + 1/6 ambient) + 2 * (1/6 shoegaze)
      // = 2 + 1.5 + 1/3 = 3.8333333333333335; tie broken by key ('hybrid alpha' < 'hybrid beta').
      // Partner Jazz has 4 * (2/3) = 2.6666666666666665.
      expect(keys).toEqual(['hybrid alpha', 'hybrid beta', 'partner jazz']);
      expect(otherMonth[0].events).toBe(otherMonth[1].events);
      expect(otherMonth[0].events).toBeCloseTo(2 + 1.5 + 1 / 3, 12);
      expect(otherMonth[2].events).toBeCloseTo(8 / 3, 12);
    }

    // Verify genre=unknown includes unknown music and podcast rows.
    const unknownMonth = genreArtists(filters, 'unknown').months['2024-01'];
    expect(unknownMonth.map((a) => a.key)).toEqual([
      'unknown music',
      'podcast show',
    ]);
    expect(unknownMonth[0].events).toBe(5);
    expect(unknownMonth[1].events).toBe(1);
  } finally {
    db.close();
  }
});

test('Listening Stories, Listening Eras, and Home Timeline match exact top-6 leaders and top-8 artist categories with ties and Unicode names', () => {
  const db = openDatabase(':memory:');
  try {
    const unicodeArtists = [
      'Alpha',
      'Ärger',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
      'École',
      'Éclair',
      'Foxtrot',
      'Golf',
      'Hotel',
      'Ñandú',
      'Norte',
      'Oso',
      'Zeta',
    ];
    const rows = [];
    for (let month = 1; month <= 6; month++) {
      const mm = String(month).padStart(2, '0');
      for (let i = 0; i < unicodeArtists.length; i++) {
        const artist = unicodeArtists[i];
        // Deliberate ties inside top 6, across the top-6/top-8 boundary, and in the tail.
        const plays = i < 2 ? 8 : i < 8 ? 5 : i < 11 ? 3 : 1;
        for (let p = 0; p < plays; p++) {
          const day = String(1 + ((i * 2 + p) % 27)).padStart(2, '0');
          rows.push({
            ts: `2024-${mm}-${day}T10:${String((i * 3 + p) % 60).padStart(2, '0')}:00Z`,
            ms_played: 120000 + i * 1000,
            master_metadata_track_name: `${artist} Track ${p}`,
            master_metadata_album_artist_name: artist,
            master_metadata_album_album_name: `${artist} Album`,
            spotify_track_uri: `spotify:track:${String(i * 100 + p).padStart(22, '0')}`,
            skipped: false,
          });
        }
      }
    }
    importHistory(db, 'unicode-parity.json', rows);
    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2024, 7, 1),
      false,
    )(filters);
    const eras = createListeningStoriesEras(db, analytics)(filters);
    const home = createHomeTimeline(db, analytics, false)(filters);

    expect(eras.months).toHaveLength(stories.months.length);
    expect(home.months).toHaveLength(stories.months.length);

    const top8Keys = new Set(
      stories.artist_categories
        .filter((c) => c.key !== 'other')
        .map((c) => c.key),
    );
    expect(top8Keys.size).toBe(8);

    for (let i = 0; i < stories.months.length; i++) {
      const sMonth = stories.months[i];
      const eMonth = eras.months[i];
      const hMonth = home.months[i];
      // Exact top-6 monthly leader parity across all three views.
      expect(eMonth.leaders).toEqual(sMonth.leaders!);
      expect(hMonth.leaders.slice(0, 6)).toEqual(sMonth.leaders!);
      // Monthly artist summary contains only top-8 global categories + Other, conserving events & ms.
      const nonOther = sMonth.artists.filter((a) => a.key !== 'other');
      expect(nonOther.every((a) => top8Keys.has(a.key))).toBe(true);
      expect(sMonth.artists.at(-1)?.key).toBe('other');
      expect(sMonth.artists.reduce((n, a) => n + a.events, 0)).toBe(
        sMonth.events,
      );
      expect(sMonth.artists.reduce((n, a) => n + a.measured_ms, 0)).toBe(
        sMonth.measured_ms,
      );
      expect(sMonth.artists.reduce((n, a) => n + a.share, 0)).toBeCloseTo(
        1,
        12,
      );
    }
  } finally {
    db.close();
  }
});

test('Listening Stories turning points, single-pass 1/3/6 checkpoints, persistence, and genre shifts match reference and Listening Eras boundaries', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 12 full calendar months (2024-01..2024-12), with a sustained shift at 2024-04
    // through 2024-10, and a partial/low-volume gap in 2024-11 so 2024-12 is unsupported.
    for (let month = 1; month <= 12; month++) {
      if (month === 11) continue; // gap breaks later support after 2024-10
      const mm = String(month).padStart(2, '0');
      const end = new Date(Date.UTC(2024, month, 0)).getUTCDate();
      for (let day = 1; day <= end; day++) {
        const dd = String(day).padStart(2, '0');
        const artists =
          month < 4
            ? ['EraOne A', 'EraOne B']
            : month <= 10
              ? ['EraTwo A', 'EraTwo B']
              : ['EraThree A', 'EraThree B'];
        for (let k = 0; k < artists.length; k++) {
          rows.push({
            ts: `2024-${mm}-${dd}T10:0${k}:00Z`,
            ms_played: 150000,
            master_metadata_track_name: `${artists[k]} Song`,
            master_metadata_album_artist_name: artists[k],
            master_metadata_album_album_name: `${artists[k]} Album`,
            spotify_track_uri: `spotify:track:${artists[k].replace(/\s+/g, '')}${k}`,
            skipped: false,
          });
        }
      }
    }
    importHistory(db, 'turning-checkpoints.json', rows);
    const catalogSpecs: [string, string[]][] = [
      ['EraOne A', ['rock']],
      ['EraOne B', ['rock', 'indie']],
      ['EraTwo A', ['electronic']],
      ['EraTwo B', ['electronic', 'ambient']],
      ['EraThree A', ['jazz']],
      ['EraThree B', ['jazz']],
    ];
    catalogSpecs.forEach(([name, genres], idx) => {
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'E'),
        { name, artist: name, genres },
        'spotify-api',
      );
    });

    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2025, 0, 1),
      false,
    )(filters);
    const eras = createListeningStoriesEras(db, analytics)(filters);

    expect(eras.turning_points.map((p) => p.month)).toEqual(
      stories.turning_points.map((p) => p.month),
    );
    expect(stories.turning_points.map((p) => p.month)).toEqual(['2024-04']);

    const tp = stories.turning_points[0];
    expect(tp.distance).toBe(1);
    expect(tp.kind).toBe('abrupt');
    expect(tp.persistence).toBe('sustained shift');
    expect(tp.sustained_through).toBe('2024-10');
    expect(tp.genre_distance).toBe(1);
    expect(tp.interpretation).toBe('Artist and genre shares both changed.');
    expect(tp.checkpoints).toEqual([
      {
        months_after: 1,
        month: '2024-05',
        supported: true,
        distance_from_before: 1,
        distance_from_after: 0,
      },
      {
        months_after: 3,
        month: '2024-07',
        supported: true,
        distance_from_before: 1,
        distance_from_after: 0,
      },
      {
        months_after: 6,
        month: '2024-10',
        supported: true,
        distance_from_before: 1,
        distance_from_after: 0,
      },
    ]);
  } finally {
    db.close();
  }
});

test('artists below top 6 and non-selected turning-point windows incur zero localeCompare calls in Stories and Eras', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 10 full months: 6 distinct top leaders per month + 40 tied 1-play tail artists.
    // Month 8 shifts to a distinct set of 6 leaders, so only month 8 is a turning point
    // (months 4..7, 9..10 are non-selected windows).
    const leaderCounts = [20, 16, 13, 10, 8, 6, 4, 3];
    for (let month = 1; month <= 10; month++) {
      const mm = String(month).padStart(2, '0');
      const prefix = month < 8 ? 'BeforeLeader' : 'AfterLeader';
      for (let rank = 0; rank < leaderCounts.length; rank++) {
        const artist = `${prefix} ${rank}`;
        for (let p = 0; p < leaderCounts[rank]; p++) {
          const day = String(1 + (p % 28)).padStart(2, '0');
          rows.push({
            ts: `2024-${mm}-${day}T09:${String((rank * 10 + p) % 60).padStart(2, '0')}:00Z`,
            ms_played: 180000,
            master_metadata_track_name: `${artist} Track ${p}`,
            master_metadata_album_artist_name: artist,
            master_metadata_album_album_name: `${artist} Album`,
            spotify_track_uri: `spotify:track:${prefix}${rank}p${p}`,
            skipped: false,
          });
        }
      }
      // 40 low-play tail artists all tied at 1 play each.
      for (let t = 0; t < 40; t++) {
        const day = String(1 + (t % 28)).padStart(2, '0');
        rows.push({
          ts: `2024-${mm}-${day}T14:${String(t % 60).padStart(2, '0')}:00Z`,
          ms_played: 90000,
          master_metadata_track_name: `Tail Song ${t}`,
          master_metadata_album_artist_name: `Tail Artist ${String(t).padStart(2, '0')}`,
          master_metadata_album_album_name: `Tail Album ${String(t).padStart(2, '0')}`,
          spotify_track_uri: `spotify:track:tail${month}x${t}`,
          skipped: false,
        });
      }
    }
    importHistory(db, 'zero-locale.json', rows);
    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    // Warm exploreData outside the spy.
    analytics.exploreData(filters);

    const orig = String.prototype.localeCompare;
    let erasLocaleCalls = 0;
    String.prototype.localeCompare = function (
      ...args: Parameters<typeof orig>
    ) {
      erasLocaleCalls++;
      return orig.apply(this, args);
    };
    let eras;
    try {
      eras = createListeningStoriesEras(db, analytics)(filters);
    } finally {
      String.prototype.localeCompare = orig;
    }

    // Listening Eras skips pre-shift artist sorting and only selects top-6 leaders:
    // 0 localeCompare calls even with a turning point and 40 tied tail artists per month.
    expect(eras.turning_points.map((p) => p.month)).toEqual(['2024-08']);
    expect(erasLocaleCalls).toBe(0);

    // Steady subset (first 6 months, no turning points): Stories also incurs 0 localeCompare calls
    // for all 40 tied tail artists per month and all non-selected turning-point windows.
    const steadyFilters = parseFilters(
      new URLSearchParams(
        'range=custom&from=2024-01-01&to=2024-06-30&timezone=UTC',
      ),
    );
    analytics.exploreData(steadyFilters);
    let storiesSteadyLocaleCalls = 0;
    String.prototype.localeCompare = function (
      ...args: Parameters<typeof orig>
    ) {
      storiesSteadyLocaleCalls++;
      return orig.apply(this, args);
    };
    let steadyStories;
    try {
      steadyStories = createListeningStories(
        db,
        analytics,
        () => Date.UTC(2024, 7, 1),
        false,
      )(steadyFilters);
    } finally {
      String.prototype.localeCompare = orig;
    }
    expect(steadyStories.turning_points).toEqual([]);
    expect(storiesSteadyLocaleCalls).toBe(0);
  } finally {
    db.close();
  }
});

test('createListeningStoriesGenreArtists computes measured_ms and share, ranks by hours, and breaks zero-duration ties deterministically', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [
      // Month 2025-01:
      // - Fast Artist: 4 short plays (30s each = 120_000ms) -> leads by share/events
      // - Slow Artist: 1 long play (1_800_000ms = 0.5h) -> leads by hours
      // - Dual Tag Artist: 2 plays (600_000ms each) with 2 genres ('indie rock', 'pop')
      //   -> 1.0 allocated event and 600_000ms for 'indie rock'
      // - Other Genre Artist: 3 plays in 'jazz' so total month events = 10
      ...Array.from({ length: 4 }, (_, i) => ({
        ts: `2025-01-0${i + 1}T10:00:00Z`,
        ms_played: 30_000,
        master_metadata_track_name: `Fast Track ${i}`,
        master_metadata_album_artist_name: 'Fast Artist',
        master_metadata_album_album_name: 'Fast Album',
        spotify_track_uri: `spotify:track:fast${String(i).padStart(18, '0')}`,
        skipped: false,
      })),
      {
        ts: '2025-01-05T10:00:00Z',
        ms_played: 1_800_000,
        master_metadata_track_name: 'Slow Epic',
        master_metadata_album_artist_name: 'Slow Artist',
        master_metadata_album_album_name: 'Slow Album',
        spotify_track_uri: 'spotify:track:slow000000000000000000',
        skipped: false,
      },
      ...Array.from({ length: 2 }, (_, i) => ({
        ts: `2025-01-0${i + 6}T10:00:00Z`,
        ms_played: 600_000,
        master_metadata_track_name: `Dual Track ${i}`,
        master_metadata_album_artist_name: 'Dual Tag Artist',
        master_metadata_album_album_name: 'Dual Album',
        spotify_track_uri: `spotify:track:dual${String(i).padStart(18, '0')}`,
        skipped: false,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        ts: `2025-01-${String(i + 8).padStart(2, '0')}T10:00:00Z`,
        ms_played: 100_000,
        master_metadata_track_name: `Jazz Track ${i}`,
        master_metadata_album_artist_name: 'Jazz Artist',
        master_metadata_album_album_name: 'Jazz Album',
        spotify_track_uri: `spotify:track:jazz${String(i).padStart(18, '0')}`,
        skipped: false,
      })),
      // Month 2025-02: durations set to NULL (unknown) after import -> hours must fall back to events desc, then key asc.
      {
        ts: '2025-02-01T10:00:00Z',
        ms_played: 0,
        master_metadata_track_name: 'Zeta 1',
        master_metadata_album_artist_name: 'Zeta Null',
        master_metadata_album_album_name: 'Null Album',
        spotify_track_uri: 'spotify:track:nullz10000000000000000',
        skipped: false,
      },
      {
        ts: '2025-02-02T10:00:00Z',
        ms_played: 0,
        master_metadata_track_name: 'Zeta 2',
        master_metadata_album_artist_name: 'Zeta Null',
        master_metadata_album_album_name: 'Null Album',
        spotify_track_uri: 'spotify:track:nullz20000000000000000',
        skipped: false,
      },
      {
        ts: '2025-02-03T10:00:00Z',
        ms_played: 0,
        master_metadata_track_name: 'Beta 1',
        master_metadata_album_artist_name: 'Beta Null',
        master_metadata_album_album_name: 'Null Album',
        spotify_track_uri: 'spotify:track:nullb10000000000000000',
        skipped: false,
      },
      {
        ts: '2025-02-04T10:00:00Z',
        ms_played: 0,
        master_metadata_track_name: 'Alpha 1',
        master_metadata_album_artist_name: 'Alpha Null',
        master_metadata_album_album_name: 'Null Album',
        spotify_track_uri: 'spotify:track:nulla10000000000000000',
        skipped: false,
      },
    ];
    importHistory(db, 'genre-metrics.json', rows);
    db.query(
      'UPDATE observations SET ms_played = NULL WHERE occurred_at >= ?',
    ).run(Date.parse('2025-02-01T00:00:00Z'));
    const catalogArtists: [string, string[]][] = [
      ['Fast Artist', ['indie rock']],
      ['Slow Artist', ['indie rock']],
      ['Dual Tag Artist', ['indie rock', 'pop']],
      ['Jazz Artist', ['jazz']],
      ['Zeta Null', ['indie rock']],
      ['Beta Null', ['indie rock']],
      ['Alpha Null', ['indie rock']],
    ];
    catalogArtists.forEach(([name, genres], idx) => {
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'M'),
        { name, artist: name, genres },
        'spotify-api',
      );
    });

    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const analytics = createAnalytics(db);
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);

    const byShare = genreArtists(filters, 'genre:indie rock', 'share');
    expect(byShare.months['2025-01']).toEqual([
      {
        key: 'fast artist',
        name: 'Fast Artist',
        events: 4,
        measured_ms: 120_000,
        share: 0.4,
      },
      {
        key: 'dual tag artist',
        name: 'Dual Tag Artist',
        events: 1,
        measured_ms: 600_000,
        share: 0.1,
      },
      {
        key: 'slow artist',
        name: 'Slow Artist',
        events: 1,
        measured_ms: 1_800_000,
        share: 0.1,
      },
    ]);

    const byHours = genreArtists(filters, 'genre:indie rock', 'hours');
    expect(byHours.months['2025-01']).toEqual([
      {
        key: 'slow artist',
        name: 'Slow Artist',
        events: 1,
        measured_ms: 1_800_000,
        share: 0.1,
      },
      {
        key: 'dual tag artist',
        name: 'Dual Tag Artist',
        events: 1,
        measured_ms: 600_000,
        share: 0.1,
      },
      {
        key: 'fast artist',
        name: 'Fast Artist',
        events: 4,
        measured_ms: 120_000,
        share: 0.4,
      },
    ]);

    // Zero-duration month falls back to events desc, then key asc.
    expect(byHours.months['2025-02']).toEqual([
      {
        key: 'zeta null',
        name: 'Zeta Null',
        events: 2,
        measured_ms: 0,
        share: 0.5,
      },
      {
        key: 'alpha null',
        name: 'Alpha Null',
        events: 1,
        measured_ms: 0,
        share: 0.25,
      },
      {
        key: 'beta null',
        name: 'Beta Null',
        events: 1,
        measured_ms: 0,
        share: 0.25,
      },
    ]);
  } finally {
    db.close();
  }
});
