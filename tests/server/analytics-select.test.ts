import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import * as calendarModule from '../../src/server/analytics/calendar';
import {
  calendar,
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from '../../src/server/analytics/calendar';
import { createAnalytics } from '../../src/server/analytics/engine';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import type { Filters, Observation } from '../../src/shared/types';

const dbs: Database[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

function createDb() {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
}

/** Reference full-scan implementation matching the pre-optimization select(). */
function referenceSelect(
  statisticalAll: readonly Observation[],
  filters: Filters,
  now: number,
) {
  const local = calendar(filters.timezone);
  const today = local(now).day;
  const contentRows = statisticalAll.filter(
    (r) => filters.content === 'all' || r.content_type === filters.content,
  );
  const last = contentRows.at(-1)?.occurred_at;
  const end =
    filters.anchor === 'latest' && last !== undefined ? local(last).day : today;
  const from =
    filters.range === 'custom'
      ? filters.from
      : filters.range === '28d'
        ? shiftDay(end, -27)
        : filters.range === '6m'
          ? sixMonthsBefore(end)
          : filters.range === '12m'
            ? monthsBefore(end, 12)
            : null;
  const to =
    filters.range === 'custom'
      ? filters.to
      : filters.range === 'all'
        ? null
        : end;
  const rows = contentRows.filter((row) => {
    if (
      filters.minimum_ms !== 0 &&
      (row.ms_played === null || row.ms_played < filters.minimum_ms)
    )
      return false;
    if (!from && !to) return true;
    const day = local(row.occurred_at).day;
    return (!from || day >= from) && (!to || day <= to);
  });
  return { rows, contentRows, from, to };
}

function musicRecord(
  tsMs: number,
  i: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    ts: new Date(tsMs).toISOString(),
    ms_played: 120_000 + (i % 5) * 30_000,
    master_metadata_track_name: `Track ${i % 20}`,
    master_metadata_album_artist_name: `Artist ${i % 8}`,
    master_metadata_album_album_name: `Album ${i % 10}`,
    spotify_track_uri: `spotify:track:${String(i % 20).padStart(22, '0')}`,
    ...overrides,
  };
}

function podcastRecord(tsMs: number, i: number) {
  return {
    ts: new Date(tsMs).toISOString(),
    ms_played: 300_000,
    episode_name: `Episode ${i}`,
    episode_show_name: `Show ${i % 3}`,
    spotify_episode_uri: `spotify:episode:${String(i).padStart(22, '0')}`,
  };
}

function audiobookRecord(tsMs: number, i: number) {
  return {
    ts: new Date(tsMs).toISOString(),
    ms_played: 420_000,
    audiobook_title: `Book ${i % 2}`,
    audiobook_chapter_title: `Chapter ${i}`,
    audiobook_uri: `spotify:show:${String(i).padStart(22, '0')}`,
  };
}

describe('analytics select() binary search and cached content slices', () => {
  test('matches reference full scan row-for-row across extreme timezones and DST transitions', () => {
    const db = createDb();
    const records: Record<string, unknown>[] = [];
    let idx = 0;

    // Dense 30-minute samples around DST spring-forward (2024-03-10) and
    // fall-back (2024-11-03) in America/New_York, plus year-boundary and
    // rolling-window samples across 2023-2025.
    const windows = [
      [Date.UTC(2023, 11, 30, 0, 0), Date.UTC(2024, 0, 3, 0, 0), 60 * 60_000],
      [Date.UTC(2024, 2, 8, 0, 0), Date.UTC(2024, 2, 12, 0, 0), 30 * 60_000],
      [Date.UTC(2024, 10, 1, 0, 0), Date.UTC(2024, 10, 5, 0, 0), 30 * 60_000],
      [Date.UTC(2025, 0, 1, 0, 0), Date.UTC(2025, 2, 15, 0, 0), 6 * 3_600_000],
    ] as const;

    for (const [startMs, endMs, stepMs] of windows) {
      for (let t = startMs; t <= endMs; t += stepMs) {
        if (idx % 11 === 0) records.push(podcastRecord(t, idx));
        else if (idx % 17 === 0) records.push(audiobookRecord(t, idx));
        else records.push(musicRecord(t, idx));
        idx++;
      }
    }

    // Add an unmeasured (null ms_played) standard-format row to test minimum_ms
    const standardRecords = [
      {
        endTime: '2024-03-10 06:30',
        artistName: 'Standard Artist',
        trackName: 'Standard Track',
        msPlayed: 15_000,
      },
    ];

    importHistory(db, 'extended-dst.json', records);
    importHistory(db, 'StreamingHistory_music_0.json', standardRecords);

    const fixedNow = Date.UTC(2025, 2, 10, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const statisticalAll = analytics.statisticalEvents();
    expect(statisticalAll.length).toBeGreaterThan(500);

    const timezones = [
      'UTC',
      'America/New_York',
      'Pacific/Kiritimati',
      'Pacific/Niue',
    ];
    const filterVariants: Omit<Filters, 'timezone'>[] = [
      {
        range: '28d',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: '28d',
        anchor: 'today',
        from: '',
        to: '',
        content: 'music',
        minimum_ms: 150_000,
      },
      {
        range: '6m',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'podcast',
        minimum_ms: 0,
      },
      {
        range: '12m',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'audiobook',
        minimum_ms: 0,
      },
      {
        range: 'all',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'all',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'music',
        minimum_ms: 180_000,
      },
      // DST spring-forward single day and boundary spans
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-10',
        to: '2024-03-10',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-09',
        to: '2024-03-11',
        content: 'all',
        minimum_ms: 150_000,
      },
      // DST fall-back single day and boundary spans
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-03',
        to: '2024-11-03',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-02',
        to: '2024-11-04',
        content: 'music',
        minimum_ms: 0,
      },
      // Open-ended custom bounds (from only, to only, neither)
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-03',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '',
        to: '2024-03-10',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      // Inverted range
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-03',
        to: '2024-03-10',
        content: 'all',
        minimum_ms: 0,
      },
      // Malformed custom date strings fall back to full scan
      {
        range: 'custom',
        anchor: 'latest',
        from: 'not-a-date',
        to: '2024-11-03',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-10',
        to: 'not-a-date',
        content: 'all',
        minimum_ms: 0,
      },
    ];

    for (const timezone of timezones) {
      for (const variant of filterVariants) {
        const filters: Filters = { timezone, ...variant };
        const actual = analytics.exploreData(filters);
        const expected = referenceSelect(statisticalAll, filters, fixedNow);
        expect(actual.from).toBe(expected.from);
        expect(actual.to).toBe(expected.to);
        expect(actual.rows.map((r) => r.id)).toEqual(
          expected.rows.map((r) => r.id),
        );
      }
    }
  });

  test('handles empty archive, minimum_ms with null ms_played, and snapshot reload invalidation', () => {
    const db = createDb();
    const fixedNow = Date.UTC(2025, 5, 1, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);

    const base: Filters = {
      timezone: 'America/New_York',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'all',
      minimum_ms: 0,
    };

    // Empty archive
    expect(analytics.exploreData(base).rows).toEqual([]);
    expect(
      analytics.exploreData({ ...base, range: 'all', content: 'music' }).rows,
    ).toEqual([]);
    expect(analytics.dependsOnClock(base)).toBe(true);

    // Import initial music + podcast rows
    importHistory(db, 'batch-1.json', [
      musicRecord(Date.UTC(2025, 4, 20, 12, 0), 1),
      podcastRecord(Date.UTC(2025, 4, 21, 12, 0), 2),
    ]);

    expect(
      analytics.exploreData({ ...base, content: 'music' }).rows,
    ).toHaveLength(1);
    expect(
      analytics.exploreData({ ...base, content: 'podcast' }).rows,
    ).toHaveLength(1);
    expect(
      analytics.exploreData({ ...base, content: 'audiobook' }).rows,
    ).toHaveLength(0);
    expect(analytics.dependsOnClock({ ...base, content: 'music' })).toBe(false);
    expect(analytics.dependsOnClock({ ...base, content: 'audiobook' })).toBe(
      true,
    );

    // Import new rows (bumps revision) -> cached content slices must invalidate
    importHistory(db, 'batch-2.json', [
      musicRecord(Date.UTC(2025, 4, 22, 12, 0), 3),
      audiobookRecord(Date.UTC(2025, 4, 23, 12, 0), 4),
    ]);

    expect(
      analytics.exploreData({ ...base, content: 'music' }).rows,
    ).toHaveLength(2);
    expect(
      analytics.exploreData({ ...base, content: 'audiobook' }).rows,
    ).toHaveLength(1);
    expect(analytics.dependsOnClock({ ...base, content: 'audiobook' })).toBe(
      false,
    );

    // Insert a row with null ms_played directly to verify minimum_ms filtering
    db.query(
      `INSERT INTO observations
        (id, source, content_type, occurred_at, timestamp_kind, precision, title, artist, album, uri, ms_played, track_duration_ms, skipped, reason_end, match_key, identity_key, occurrence, raw_json)
       VALUES
        ('null-ms-1', 'recent', 'music', ?, 'reported', 'millisecond', 'Null Track', 'Null Artist', 'Null Album', 'spotify:track:0000000000000000000099', NULL, 180000, NULL, NULL, 'mk-null', 'ik-null', 1, '{}')`,
    ).run(Date.UTC(2025, 4, 24, 12, 0));
    db.query(
      `UPDATE state SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'revision'`,
    ).run();

    expect(
      analytics.exploreData({
        ...base,
        range: 'all',
        content: 'music',
        minimum_ms: 0,
      }).rows,
    ).toHaveLength(3);
    expect(
      analytics.exploreData({
        ...base,
        range: 'all',
        content: 'music',
        minimum_ms: 1,
      }).rows,
    ).toHaveLength(2);
    expect(
      analytics.exploreData({
        ...base,
        range: '28d',
        content: 'music',
        minimum_ms: 1,
      }).rows,
    ).toHaveLength(2);
  });

  test('preserves rankSelection first_observed, buildHabitsSummary first_observed_artists, and dependsOnClock', () => {
    const db = createDb();
    // Returning Artist first heard in 2023, heard again in May 2025.
    // New Artist first heard in May 2025.
    // Podcast Show heard in May 2025.
    importHistory(db, 'history.json', [
      musicRecord(Date.UTC(2023, 5, 15, 15, 0), 1, {
        master_metadata_album_artist_name: 'Returning Artist',
        master_metadata_track_name: 'Old Song',
        spotify_track_uri: 'spotify:track:0000000000000000000001',
      }),
      musicRecord(Date.UTC(2025, 4, 10, 15, 0), 2, {
        master_metadata_album_artist_name: 'Returning Artist',
        master_metadata_track_name: 'New Song',
        spotify_track_uri: 'spotify:track:0000000000000000000002',
      }),
      musicRecord(Date.UTC(2025, 4, 12, 15, 0), 3, {
        master_metadata_album_artist_name: 'Brand New Artist',
        master_metadata_track_name: 'Debut',
        spotify_track_uri: 'spotify:track:0000000000000000000003',
      }),
      podcastRecord(Date.UTC(2025, 4, 12, 16, 0), 4),
    ]);

    const fixedNow = Date.UTC(2025, 4, 20, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const musicWindow: Filters = {
      timezone: 'America/New_York',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    };

    const artistRankings = analytics.rankings(musicWindow, {
      kind: 'artists',
      offset: 0,
      limit: 10,
      search: '',
      sort: 'events',
    });
    const byName = new Map(
      artistRankings.items.map((item) => [item.name, item.first_observed]),
    );
    expect(byName.get('Returning Artist')).toBe('2023-06-15');
    expect(byName.get('Brand New Artist')).toBe('2025-05-12');

    const habits = analytics.habits(musicWindow);
    expect(habits.summary.unique_artists).toBe(2);
    expect(habits.summary.first_observed_artists).toBe(1);

    // dependsOnClock checks
    expect(analytics.dependsOnClock(musicWindow)).toBe(false);
    expect(analytics.dependsOnClock({ ...musicWindow, anchor: 'today' })).toBe(
      true,
    );
    expect(analytics.dependsOnClock({ ...musicWindow, range: 'all' })).toBe(
      false,
    );
    expect(
      analytics.dependsOnClock({ ...musicWindow, content: 'audiobook' }),
    ).toBe(true);
  });

  test('regression: narrow 28d select() does not call local() across all archive rows', () => {
    const db = createDb();
    const count = 4000;
    const start = Date.UTC(2016, 0, 1);
    const span = Date.UTC(2026, 0, 1) - start;
    importHistory(
      db,
      'ten-years.json',
      Array.from({ length: count }, (_, i) =>
        musicRecord(start + Math.floor((i * span) / count), i),
      ),
    );

    let localCalls = 0;
    const realCalendar = calendarModule.calendar;
    const spy = spyOn(calendarModule, 'calendar').mockImplementation(
      (tz: string, maxEntries?: number) => {
        const fn = realCalendar(tz, maxEntries);
        return (timestamp: number) => {
          localCalls++;
          return fn(timestamp);
        };
      },
    );

    try {
      const analytics = createAnalytics(db);
      const base: Filters = {
        timezone: 'America/New_York',
        range: '28d',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'all',
        minimum_ms: 0,
      };

      const selected28d = analytics.exploreData(base);
      // 28 days out of 10 years (~3652 days) is ~31 rows + ~3 days of UTC padding.
      expect(selected28d.rows.length).toBeGreaterThan(20);
      expect(selected28d.rows.length).toBeLessThan(60);
      expect(localCalls).toBeGreaterThan(selected28d.rows.length);
      expect(localCalls).toBeLessThan(100);

      // range: 'all' should skip per-row local() calls completely (only today + last).
      localCalls = 0;
      const selectedAll = analytics.exploreData({ ...base, range: 'all' });
      expect(selectedAll.rows.length).toBe(count);
      expect(localCalls).toBeGreaterThan(0);
      expect(localCalls).toBeLessThanOrEqual(2);
    } finally {
      spy.mockRestore();
    }
  });
});
