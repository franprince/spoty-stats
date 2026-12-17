import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import {
  createListeningStories,
  createListeningStoriesGenreArtists,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import { mergeCatalog } from '../../src/server/catalog';
import {
  add,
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
