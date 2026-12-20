import { afterEach, expect, spyOn, test } from 'bun:test';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import {
  buildHistoryMetadataIndex,
  createHistorySearch,
} from '../../src/server/analytics/history-search';
import { importHistory, normalize } from '../../src/server/importer';
import type { Observation } from '../../src/shared/types';
import { closeDatabases, event, filters, memory } from './fixtures/database';

afterEach(closeDatabases);

function referenceLinearSearch(
  rows: readonly Observation[],
  offset: number,
  limit: number,
  search: string,
) {
  const term = normalize(search);
  const start = Math.max(0, offset);
  const end = offset + limit;
  const page: Observation[] = [];
  let total = 0;
  if (!term) {
    total = rows.length;
    if (end > start && start < total) {
      for (
        let i = total - 1 - start, stop = Math.max(0, total - end);
        i >= stop;
        i--
      ) {
        page.push(rows[i]);
      }
    }
  } else {
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const text = normalize(`${row.title} ${row.artist} ${row.album || ''}`);
      if (!text.includes(term)) continue;
      if (total >= start && total < end) page.push(row);
      total++;
    }
  }
  return { total, items: page, offset, limit };
}

test('indexed history search matches reference linear scan across queries, Unicode, punctuation, offsets, and filters', () => {
  const db = memory();
  importHistory(db, 'mixed.json', [
    event('2025-01-10T10:00:00Z', 'Cafe\u0301', 'Bjo\u0308rk', {
      master_metadata_album_album_name: 'De\u0301but',
      ms_played: 180000,
    }),
    event('2025-02-15T10:00:00Z', 'NIGHTCALL', 'Kavinsky', {
      master_metadata_album_album_name: null,
      ms_played: 90000,
    }),
    event('2025-03-20T10:00:00Z', 'Caf\u00e9 Society', 'AC/DC', {
      master_metadata_album_album_name: "Don't Stop (2009 Remaster)",
      ms_played: 210000,
    }),
    // Same-timestamp ties to verify exact (occurred_at DESC, id DESC) ordering
    event('2025-04-01T12:00:00Z', 'Track 1', 'R.E.M.', {
      master_metadata_album_album_name: 'Automatic',
      ms_played: 60000,
    }),
    event('2025-04-01T12:00:00Z', 'Track 10', 'R.E.M.', {
      master_metadata_album_album_name: 'Automatic',
      ms_played: 240000,
    }),
    event('2025-05-05T02:30:00Z', 'Track 1', 'R.E.M.', {
      master_metadata_album_album_name: 'Automatic',
      ms_played: 180000,
    }),
    {
      ts: '2025-05-10T18:00:00Z',
      ms_played: 300000,
      episode_name: 'Deep Dive: Caf\u00e9 Culture',
      episode_show_name: 'History Pod',
      spotify_episode_uri: 'spotify:episode:0000000000000000000001',
    },
    event('2025-06-01T23:30:00Z', 'Track 2', 'Radiohead', {
      master_metadata_album_album_name: 'OK Computer',
      ms_played: 250000,
    }),
    event('2025-06-02T01:30:00Z', 'Cafe\u0301', 'Bjo\u0308rk', {
      master_metadata_album_album_name: 'De\u0301but',
      ms_played: 15000,
    }),
  ]);

  const analytics = createAnalytics(db);
  const filterSpecs = [
    '',
    'content=all',
    'content=podcast',
    'minimum_ms=30000',
    'timezone=America/New_York',
    'range=custom&from=2025-03-01&to=2025-06-01&timezone=America/New_York&content=all',
  ];
  const queries = [
    '',
    '   ',
    'a',
    'e',
    '/',
    '(',
    'ca',
    'ok',
    'ac',
    'CAF\u00c9',
    'cafe\u0301',
    'BJ\u00d6RK',
    'bjo\u0308rk',
    'd\u00e9but',
    "don't",
    'ac/dc',
    '(2009',
    'r.e.m.',
    'nightcall kavinsky',
    'caf\u00e9 bjo\u0308rk',
    'bj\u00f6rk d\u00e9but',
    // Incremental prefix chain including non-matching extensions
    't',
    'tr',
    'tra',
    'trac',
    'track',
    'track 1',
    'track 10',
    'track 10z',
    'track 10zz',
  ];
  const pages: [number, number][] = [
    [0, 50],
    [0, 2],
    [1, 2],
    [2, 2],
    [10, 5],
    [0, 0],
    [-2, 5],
  ];

  for (const spec of filterSpecs) {
    const f = parseFilters(new URLSearchParams(spec));
    const selectedRows = analytics.exploreData(f).rows;
    for (const q of queries) {
      for (const [offset, limit] of pages) {
        const actual = analytics.history(f, offset, limit, q);
        const expected = referenceLinearSearch(selectedRows, offset, limit, q);
        expect(actual.total).toBe(expected.total);
        expect(actual.offset).toBe(expected.offset);
        expect(actual.limit).toBe(expected.limit);
        expect(actual.items.map((r) => r.id)).toEqual(
          expected.items.map((r) => r.id),
        );
      }
    }
  }
});

test('paginated offsets 0, 50, 100, and 150 reuse cached match indices without rescanning rows', () => {
  const db = memory();
  const startMs = Date.parse('2025-01-01T00:00:00Z');
  const rows = Array.from({ length: 1000 }, (_, i) => {
    const track = i % 20;
    return event(
      new Date(startMs + i * 60000).toISOString(),
      `Track ${track}`,
      `Artist ${track % 4}`,
      { master_metadata_album_album_name: `Album ${track % 5}` },
    );
  });
  importHistory(db, 'pagination.json', rows);

  const analytics = createAnalytics(db);
  const f = filters();
  const includesSpy = spyOn(String.prototype, 'includes');
  try {
    // First page populates metadata index (20 unique tuples) and match list
    const page0 = analytics.history(f, 0, 50, 'Artist 2');
    expect(page0.total).toBe(250);
    expect(page0.items).toHaveLength(50);
    // Evaluates includes() once per unique metadata string (20), not per row (1000)
    expect(includesSpy).toHaveBeenCalledTimes(20);

    // Subsequent pages must slice the cached Uint32Array without calling includes()
    includesSpy.mockClear();
    const page50 = analytics.history(f, 50, 50, 'Artist 2');
    const page100 = analytics.history(f, 100, 50, 'Artist 2');
    const page150 = analytics.history(f, 150, 50, 'Artist 2');
    expect(includesSpy).not.toHaveBeenCalled();

    expect(page50.total).toBe(250);
    expect(page100.total).toBe(250);
    expect(page150.total).toBe(250);
    expect(page50.items).toHaveLength(50);
    expect(page100.items).toHaveLength(50);
    expect(page150.items).toHaveLength(50);

    // Pages are contiguous and strictly reverse-chronological
    const combined = [
      ...page0.items,
      ...page50.items,
      ...page100.items,
      ...page150.items,
    ];
    expect(new Set(combined.map((r) => r.id)).size).toBe(200);
    for (let i = 1; i < combined.length; i++) {
      expect(combined[i - 1].occurred_at).toBeGreaterThanOrEqual(
        combined[i].occurred_at,
      );
    }
  } finally {
    includesSpy.mockRestore();
  }
});

test('incremental prefix queries narrow directly from cached match indices', () => {
  const db = memory();
  const startMs = Date.parse('2025-01-01T00:00:00Z');
  importHistory(
    db,
    'prefix.json',
    Array.from({ length: 400 }, (_, i) => {
      const track = i % 40;
      return event(
        new Date(startMs + i * 60000).toISOString(),
        `Track ${track}`,
        `Artist ${track % 10}`,
        { master_metadata_album_album_name: `Album ${track % 8}` },
      );
    }),
  );
  const analytics = createAnalytics(db);
  const rows = analytics.exploreData(filters()).rows;
  const search = createHistorySearch();

  const keystrokes = [
    'a',
    'ar',
    'art',
    'arti',
    'artis',
    'artist',
    'artist 3',
    'artist 39',
    'artist 399',
  ];
  for (const term of keystrokes) {
    const matches = search.matchIndices('sel:1', 'all:1', rows, term);
    const expected = referenceLinearSearch(rows, 0, rows.length, term);
    expect(matches.length).toBe(expected.total);
    expect(Array.from(matches, (idx) => rows[idx].id)).toEqual(
      expected.items.map((r) => r.id),
    );
  }
  const stats = search.stats();
  expect(stats.metadataIndexBuilds).toBe(1);
  expect(stats.fullScans).toBe(1);
  expect(stats.prefixNarrowings).toBe(keystrokes.length - 1);

  // Re-querying an already cached term hits the match cache directly
  search.matchIndices('sel:1', 'all:1', rows, 'artist 3');
  expect(search.stats().matchCacheHits).toBe(1);
});

test('metadata index cache and match cache evict under byte limits and reset on clear/revision change', () => {
  const db = memory();
  const startMs = Date.parse('2025-01-01T00:00:00Z');
  importHistory(
    db,
    'evict.json',
    Array.from({ length: 200 }, (_, i) =>
      event(
        new Date(startMs + i * 60000).toISOString(),
        `Song ${i % 25}`,
        `Band ${i % 10}`,
        { master_metadata_album_album_name: `Record ${i % 15}` },
      ),
    ),
  );
  const analytics = createAnalytics(db);
  const rows = analytics.exploreData(filters()).rows;
  const singleIndex = buildHistoryMetadataIndex(rows);

  // Allow ~1.5 metadata indexes and ~1500 bytes of match lists so eviction is guaranteed
  const metadataMaxBytes = Math.floor(singleIndex.estimatedBytes * 1.5);
  const matchMaxBytes = 1500;
  const search = createHistorySearch({
    metadataMaxBytes,
    metadataMaxEntries: 10,
    matchMaxBytes,
    matchMaxEntries: 50,
  });

  // Trigger metadata cache evictions across distinct selections
  for (let s = 0; s < 5; s++) {
    const matches = search.matchIndices(
      `sel:${s}`,
      `meta:${s}`,
      rows,
      'song 1',
    );
    expect(matches.length).toBeGreaterThan(0);
    expect(search.stats().metadataBytes).toBeLessThanOrEqual(metadataMaxBytes);
  }
  expect(search.stats().metadataEvictions).toBeGreaterThan(0);
  expect(search.stats().metadataEntries).toBe(1);

  // Trigger match cache evictions across many distinct search terms
  for (let i = 0; i < 25; i++) {
    const matches = search.matchIndices('sel:0', 'meta:0', rows, `song ${i}`);
    expect(matches.length).toBeGreaterThan(0);
    expect(search.stats().matchBytes).toBeLessThanOrEqual(matchMaxBytes);
  }
  expect(search.stats().matchEvictions).toBeGreaterThan(0);

  // Clear resets both caches completely
  search.clear();
  expect(search.stats().metadataEntries).toBe(0);
  expect(search.stats().metadataBytes).toBe(0);
  expect(search.stats().matchEntries).toBe(0);
  expect(search.stats().matchBytes).toBe(0);

  // Revision bump in createAnalytics invalidates both caches and reflects new imports
  const f = filters();
  const before = analytics.history(f, 0, 50, 'Song 1');
  const beforePage2 = analytics.history(f, 50, 50, 'Song 1');
  expect(before.total).toBe(88);
  expect(beforePage2.items).toHaveLength(38);

  importHistory(db, 'evict-2.json', [
    event(new Date(startMs + 201 * 60000).toISOString(), 'Song 1', 'Band 1', {
      master_metadata_album_album_name: 'Record 1',
    }),
  ]);
  const after = analytics.history(f, 0, 50, 'Song 1');
  const afterPage2 = analytics.history(f, 50, 50, 'Song 1');
  expect(after.total).toBe(89);
  expect(after.items[0]?.occurred_at).toBe(startMs + 201 * 60000);
  expect(afterPage2.items).toHaveLength(39);
});
