import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import * as calendarModule from '../../src/server/analytics/calendar';
import {
  MS_PER_DAY,
  calendar,
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from '../../src/server/analytics/calendar';
import { createAnalytics } from '../../src/server/analytics/engine';
import { lowerBound, upperBound } from '../../src/server/observation-bounds';
import { rankSelection } from '../../src/server/analytics/rankings';
import { buildHabitsSummary } from '../../src/server/analytics/report';
import { artistResolver, createArtists } from '../../src/server/artists';
import { openDatabase, readState } from '../../src/server/database';
import { addExclusion } from '../../src/server/exclusions';
import { importHistory } from '../../src/server/importer';
import { trackKey } from '../../src/server/insights';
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
      // 28 days out of 10 years (~3652 days) is ~31 rows; boundary-strip
      // filtering only calls local() for today, last, and the two boundary strips.
      expect(selected28d.rows.length).toBeGreaterThan(20);
      expect(selected28d.rows.length).toBeLessThan(60);
      expect(localCalls).toBeGreaterThan(0);
      expect(localCalls).toBeLessThan(selected28d.rows.length);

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

  test('cached firstArtistTimestamps matches uncached scan across content slices, windows, minimum_ms, and DST timezones', () => {
    const db = createDb();
    // Include timestamps straddling UTC midnight and America/New_York + Europe/London DST transitions,
    // short plays (< 30s) as an artist's earliest play, and an artist name appearing in both music and podcast.
    importHistory(db, 'parity.json', [
      // Artist A: earliest play is 5s on 2024-03-10T04:30:00Z (2024-03-09 in NY EST, 2024-03-10 in UTC/London)
      musicRecord(Date.UTC(2024, 2, 10, 4, 30, 0), 1, {
        ms_played: 5_000,
        master_metadata_album_artist_name: 'DST Artist',
        master_metadata_track_name: 'Short Intro',
        spotify_track_uri: 'spotify:track:0000000000000000000101',
      }),
      // Artist A: long play in May 2025
      musicRecord(Date.UTC(2025, 4, 15, 18, 0, 0), 2, {
        ms_played: 180_000,
        master_metadata_album_artist_name: 'DST Artist',
        master_metadata_track_name: 'Full Song',
        spotify_track_uri: 'spotify:track:0000000000000000000102',
      }),
      // Artist B: first heard around US fall-back DST boundary 2024-11-03T04:30:00Z
      musicRecord(Date.UTC(2024, 10, 3, 4, 30, 0), 3, {
        ms_played: 150_000,
        master_metadata_album_artist_name: 'Autumn Artist',
        master_metadata_track_name: 'Fallback Song',
        spotify_track_uri: 'spotify:track:0000000000000000000103',
      }),
      musicRecord(Date.UTC(2025, 4, 18, 12, 0, 0), 4, {
        ms_played: 150_000,
        master_metadata_album_artist_name: 'Autumn Artist',
        master_metadata_track_name: 'Spring Song',
        spotify_track_uri: 'spotify:track:0000000000000000000104',
      }),
      // Artist C: brand new right near UTC/NY day boundary in May 2025
      musicRecord(Date.UTC(2025, 4, 19, 3, 30, 0), 5, {
        ms_played: 120_000,
        master_metadata_album_artist_name: 'Midnight Debut',
        master_metadata_track_name: 'Late Night',
        spotify_track_uri: 'spotify:track:0000000000000000000105',
      }),
      // Shared creator name across podcast (earlier) and music (later) to verify per-content isolation
      podcastRecord(Date.UTC(2023, 0, 10, 10, 0, 0), 6, {
        episode_show_name: 'Cross Media',
        episode_name: 'Ep 1',
      }),
      musicRecord(Date.UTC(2025, 4, 17, 10, 0, 0), 7, {
        ms_played: 200_000,
        master_metadata_album_artist_name: 'Cross Media',
        master_metadata_track_name: 'Theme',
        spotify_track_uri: 'spotify:track:0000000000000000000107',
      }),
      // Audiobook entry
      audiobookRecord(Date.UTC(2024, 6, 1, 23, 30, 0), 8, {
        audiobook_title: 'Summer Book',
      }),
      audiobookRecord(Date.UTC(2025, 4, 16, 14, 0, 0), 9, {
        audiobook_title: 'New Book',
      }),
    ]);

    const fixedNow = Date.UTC(2025, 4, 20, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const resolveArtist = artistResolver(db);
    const allRows = analytics.exploreData({
      timezone: 'UTC',
      range: 'all',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'all',
      minimum_ms: 0,
    }).rows;

    const contents: Filters['content'][] = [
      'all',
      'music',
      'podcast',
      'audiobook',
    ];
    const timezones = ['UTC', 'America/New_York', 'Europe/London'];
    const ranges: Pick<Filters, 'range' | 'from' | 'to'>[] = [
      { range: '28d', from: '', to: '' },
      { range: '6m', from: '', to: '' },
      { range: '12m', from: '', to: '' },
      { range: 'all', from: '', to: '' },
      { range: 'custom', from: '2025-05-01', to: '2025-05-19' },
    ];
    const minimums = [0, 30_000];

    for (const content of contents) {
      for (const timezone of timezones) {
        const local = calendar(timezone);
        for (const r of ranges) {
          for (const minimum_ms of minimums) {
            const filters: Filters = {
              timezone,
              range: r.range,
              anchor: 'latest',
              from: r.from,
              to: r.to,
              content,
              minimum_ms,
            };
            const ref = referenceSelect(allRows, filters, fixedNow);
            const expectedRanked = rankSelection({
              rows: ref.rows,
              contentRows: ref.contentRows,
              local,
              keyForTrack: trackKey,
              resolveArtist,
            });
            const expectedHabits = buildHabitsSummary({
              rows: ref.rows,
              contentRows: ref.contentRows,
              local,
              from: ref.from,
              to: ref.to,
              keyForTrack: trackKey,
              resolveArtist,
            });

            // Query habits BEFORE rankings so it exercises the uncached-rankings path with firstArtistTimestamps
            const actualHabitsUncached = analytics.habits(filters);
            expect(actualHabitsUncached.summary.first_observed_artists).toBe(
              expectedHabits.summary.first_observed_artists,
            );
            expect(actualHabitsUncached.summary).toEqual(
              expectedHabits.summary,
            );

            // Now query rankings (populates rankedCache) and verify exact first_observed per artist
            const actualRankings = analytics.rankings(filters, {
              kind: 'artists',
              offset: 0,
              limit: 50,
              search: '',
            });
            expect(
              actualRankings.items.map((item) => ({
                key: item.key,
                first_observed: item.first_observed,
              })),
            ).toEqual(
              expectedRanked.artists.map((item) => ({
                key: item.key,
                first_observed: item.first_observed,
              })),
            );

            // Query habits again with rankedCache warm to confirm parity
            const actualHabitsCached = analytics.habits(filters);
            expect(actualHabitsCached.summary).toEqual(expectedHabits.summary);
          }
        }
      }
    }
  });

  test('invalidates cached firstArtistTimestamps after imports, exclusions, and artist group updates', () => {
    const db = createDb();
    const earlyUri = 'spotify:track:0000000000000000000201';
    importHistory(db, 'initial.json', [
      // Artist Old: heard in 2023 and again in May 2025
      musicRecord(Date.UTC(2023, 5, 10, 12, 0, 0), 1, {
        master_metadata_album_artist_name: 'Old Artist',
        master_metadata_track_name: 'Early Song',
        spotify_track_uri: earlyUri,
      }),
      musicRecord(Date.UTC(2025, 4, 10, 12, 0, 0), 2, {
        master_metadata_album_artist_name: 'Old Artist',
        master_metadata_track_name: 'Recent Song',
        spotify_track_uri: 'spotify:track:0000000000000000000202',
      }),
      // Artist Debut: only heard in May 2025 initially
      musicRecord(Date.UTC(2025, 4, 12, 12, 0, 0), 3, {
        master_metadata_album_artist_name: 'Debut Artist',
        master_metadata_track_name: 'Debut Song',
        spotify_track_uri: 'spotify:track:0000000000000000000203',
      }),
      // Artist Alias: only heard in May 2025 initially; will later be grouped with Veteran Artist
      musicRecord(Date.UTC(2025, 4, 14, 12, 0, 0), 4, {
        master_metadata_album_artist_name: 'Alias Artist',
        master_metadata_track_name: 'Alias Song',
        spotify_track_uri: 'spotify:track:0000000000000000000204',
      }),
      musicRecord(Date.UTC(2022, 1, 5, 12, 0, 0), 5, {
        master_metadata_album_artist_name: 'Veteran Artist',
        master_metadata_track_name: 'Classic Song',
        spotify_track_uri: 'spotify:track:0000000000000000000205',
      }),
    ]);

    const fixedNow = Date.UTC(2025, 4, 20, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const window28d: Filters = {
      timezone: 'UTC',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    };

    const getFirstMap = () =>
      new Map(
        analytics
          .rankings(window28d, {
            kind: 'artists',
            offset: 0,
            limit: 20,
            search: '',
          })
          .items.map((item) => [item.name, item.first_observed]),
      );

    // Baseline: Old Artist (2023-06-10), Debut Artist (2025-05-12), Alias Artist (2025-05-14)
    expect(analytics.habits(window28d).summary.first_observed_artists).toBe(2);
    const initialFirst = getFirstMap();
    expect(initialFirst.get('Old Artist')).toBe('2023-06-10');
    expect(initialFirst.get('Debut Artist')).toBe('2025-05-12');
    expect(initialFirst.get('Alias Artist')).toBe('2025-05-14');

    // 1. Import an earlier play for Debut Artist -> first_observed moves back to 2023-02-01
    importHistory(db, 'backfill.json', [
      musicRecord(Date.UTC(2023, 1, 1, 12, 0, 0), 6, {
        master_metadata_album_artist_name: 'Debut Artist',
        master_metadata_track_name: 'Earlier Demo',
        spotify_track_uri: 'spotify:track:0000000000000000000206',
      }),
    ]);
    expect(analytics.habits(window28d).summary.first_observed_artists).toBe(1);
    expect(getFirstMap().get('Debut Artist')).toBe('2023-02-01');

    // 2. Exclude Old Artist's 2023 track -> first_observed moves forward to 2025-05-10
    addExclusion(db, { kind: 'track', key: earlyUri });
    expect(analytics.habits(window28d).summary.first_observed_artists).toBe(2);
    expect(getFirstMap().get('Old Artist')).toBe('2025-05-10');

    // 3. Group Alias Artist with Veteran Artist -> grouped first_observed becomes 2022-02-05
    const artistsService = createArtists(db);
    artistsService.group({
      key: 'veteran artist',
      name: 'Veteran Collective',
      members: ['veteran artist', 'alias artist'],
      revision: Number(readState(db, 'revision')),
    });
    expect(analytics.habits(window28d).summary.first_observed_artists).toBe(1);
    expect(getFirstMap().get('Veteran Collective')).toBe('2022-02-05');
  });

  test('regression: warm firstArtistTimestamps avoids rescanning contentRows on filtered cache misses', () => {
    const db = createDb();
    const count = 4000;
    const start = Date.UTC(2016, 0, 1);
    const span = Date.UTC(2026, 0, 1) - start;
    importHistory(
      db,
      'ten-years-rankings.json',
      Array.from({ length: count }, (_, i) =>
        musicRecord(start + Math.floor((i * span) / count), i),
      ),
    );

    // Direct unit-level proof: neither rankSelection nor buildHabitsSummary touches contentRows
    // when firstArtistTimestamps is provided.
    const resolveArtist = artistResolver(db);
    const local = calendar('America/New_York');
    const bootstrap = createAnalytics(db);
    const allMusic = bootstrap.exploreData({
      timezone: 'America/New_York',
      range: 'all',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    }).rows;
    const narrow = bootstrap.exploreData({
      timezone: 'America/New_York',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    });
    const firstMap = new Map<string, number>();
    for (const row of allMusic) {
      const k = resolveArtist(row).key;
      if (!firstMap.has(k)) firstMap.set(k, row.occurred_at);
    }
    const poisonedContentRows = new Proxy([] as Observation[], {
      get() {
        throw new Error('contentRows should not be accessed when cached');
      },
    });
    const rankedWithCache = rankSelection({
      rows: narrow.rows,
      contentRows: poisonedContentRows,
      local,
      keyForTrack: trackKey,
      resolveArtist,
      firstArtistTimestamps: firstMap,
    });
    expect(rankedWithCache.artists.length).toBeGreaterThan(0);

    const habitsWithCache = buildHabitsSummary({
      rows: narrow.rows,
      contentRows: poisonedContentRows,
      local,
      from: narrow.from,
      to: narrow.to,
      keyForTrack: trackKey,
      resolveArtist,
      firstArtistTimestamps: firstMap,
    });
    expect(habitsWithCache.summary.unique_artists).toBe(
      rankedWithCache.artists.length,
    );

    // End-to-end engine proof: on a warm firstArtistTimestamps cache miss in rankedCache,
    // rankings() and dashboard() only call local() proportional to the narrow window.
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
        content: 'music',
        minimum_ms: 0,
      };

      // Warm snapshot, contentSlices, and firstArtistTimestamps
      analytics.rankings(base, {
        kind: 'artists',
        offset: 0,
        limit: 10,
        search: '',
      });

      // Evict rankedCache (capacity 4) using 5 distinct 1-day windows
      for (let day = 1; day <= 5; day++) {
        analytics.rankings(
          {
            ...base,
            range: 'custom',
            from: `2020-01-0${day}`,
            to: `2020-01-0${day}`,
          },
          { kind: 'artists', offset: 0, limit: 1, search: '' },
        );
      }

      // Now base is a rankedCache miss, but firstArtistTimestamps is warm
      localCalls = 0;
      const page = analytics.rankings(base, {
        kind: 'artists',
        offset: 0,
        limit: 10,
        search: '',
      });
      expect(page.items.length).toBeGreaterThan(0);
      // Without cached firstArtistTimestamps, this would scan all 4000 rows;
      // with the cache, local() is only called for selected rows + unique artists (< 200).
      expect(localCalls).toBeLessThan(200);
    } finally {
      spy.mockRestore();
    }
  });

  test('matches referenceSelect across 8 IANA timezones including midnight DST, short windows, open-ended ranges, and minimum_ms=30000', () => {
    const db = createDb();
    const records: Record<string, unknown>[] = [];
    let idx = 0;

    // Dense 30-minute samples across spring-forward, fall-back, and midnight DST
    // transitions (New York, Havana, Santiago) plus a multi-month interior span.
    const windows = [
      [Date.UTC(2024, 2, 8, 0, 0), Date.UTC(2024, 2, 13, 0, 0), 30 * 60_000],
      [Date.UTC(2024, 3, 5, 0, 0), Date.UTC(2024, 3, 10, 0, 0), 30 * 60_000],
      [Date.UTC(2024, 4, 1, 0, 0), Date.UTC(2024, 7, 31, 0, 0), 12 * 3_600_000],
      [Date.UTC(2024, 8, 6, 0, 0), Date.UTC(2024, 8, 11, 0, 0), 30 * 60_000],
      [Date.UTC(2024, 10, 1, 0, 0), Date.UTC(2024, 10, 6, 0, 0), 30 * 60_000],
    ] as const;

    for (const [startMs, endMs, stepMs] of windows) {
      for (let t = startMs; t <= endMs; t += stepMs) {
        const msPlayed = idx % 7 === 0 ? 15_000 : 120_000 + (idx % 5) * 30_000;
        records.push(musicRecord(t, idx, { ms_played: msPlayed }));
        idx++;
      }
    }

    importHistory(db, 'dst-eight-zones.json', records);

    // Insert null ms_played rows in boundary strips and interior to verify minimum_ms parity
    const nullTimestamps = [
      Date.UTC(2024, 2, 10, 4, 15),
      Date.UTC(2024, 5, 15, 12, 0),
      Date.UTC(2024, 10, 3, 4, 45),
    ];
    for (let i = 0; i < nullTimestamps.length; i++) {
      db.query(
        `INSERT INTO observations
          (id, source, content_type, occurred_at, timestamp_kind, precision, title, artist, album, uri, ms_played, track_duration_ms, skipped, reason_end, match_key, identity_key, occurrence, raw_json)
         VALUES
          (?, 'recent', 'music', ?, 'reported', 'millisecond', 'Null Track', 'Null Artist', 'Null Album', 'spotify:track:0000000000000000000099', NULL, 180000, NULL, NULL, ?, ?, 1, '{}')`,
      ).run(`null-dst-${i}`, nullTimestamps[i], `mk-null-${i}`, `ik-null-${i}`);
    }
    db.query(
      `UPDATE state SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'revision'`,
    ).run();

    const fixedNow = Date.UTC(2024, 10, 10, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const statisticalAll = analytics.statisticalEvents();

    const timezones = [
      'UTC',
      'America/New_York',
      'America/Havana',
      'America/Santiago',
      'Pacific/Kiritimati',
      'Pacific/Pago_Pago',
      'Etc/GMT+12',
      'Asia/Kathmandu',
    ];

    const variants: Omit<Filters, 'timezone'>[] = [
      // Single-day windows on DST transition dates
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
        from: '2024-04-06',
        to: '2024-04-06',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-03',
        to: '2024-11-03',
        content: 'all',
        minimum_ms: 30_000,
      },
      // 2-day windows (innerLo >= innerHi fallback)
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-10',
        to: '2024-03-11',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-04-06',
        to: '2024-04-07',
        content: 'all',
        minimum_ms: 0,
      },
      // 3-day windows (minimal interior)
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-09',
        to: '2024-03-11',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-04-05',
        to: '2024-04-07',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-09-07',
        to: '2024-09-09',
        content: 'all',
        minimum_ms: 30_000,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-02',
        to: '2024-11-04',
        content: 'all',
        minimum_ms: 0,
      },
      // Multi-month windows with minimum_ms = 0 and minimum_ms = 30000
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-09',
        to: '2024-11-04',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-03-09',
        to: '2024-11-04',
        content: 'all',
        minimum_ms: 30_000,
      },
      // Open-ended from (to only)
      {
        range: 'custom',
        anchor: 'latest',
        from: '',
        to: '2024-09-08',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '',
        to: '2024-09-08',
        content: 'all',
        minimum_ms: 30_000,
      },
      // Open-ended to (from only)
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-04-06',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-04-06',
        to: '',
        content: 'all',
        minimum_ms: 30_000,
      },
      // Inverted range
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-11-04',
        to: '2024-03-09',
        content: 'all',
        minimum_ms: 0,
      },
    ];

    for (const timezone of timezones) {
      for (const variant of variants) {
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

  test('preserves exact order when non-monotonic midnight DST boundary strips are not contiguous with the interior', () => {
    const db = createDb();
    const start = Date.UTC(2024, 3, 1, 0, 0);
    const end = Date.UTC(2024, 3, 10, 23, 0);
    const records: Record<string, unknown>[] = [];
    let idx = 0;
    for (let t = start; t <= end; t += 3_600_000) {
      records.push(musicRecord(t, idx++));
    }
    importHistory(db, 'non-monotonic.json', records);

    // Simulate non-monotonic midnight fall-back transitions on both left (2024-04-03)
    // and right (2024-04-08) boundary strips.
    const overrides = new Map<number, string>([
      [Date.UTC(2024, 3, 3, 0, 0), '2024-04-03'],
      [Date.UTC(2024, 3, 3, 1, 0), '2024-04-02'],
      [Date.UTC(2024, 3, 3, 2, 0), '2024-04-03'],
      [Date.UTC(2024, 3, 8, 21, 0), '2024-04-08'],
      [Date.UTC(2024, 3, 8, 22, 0), '2024-04-09'],
      [Date.UTC(2024, 3, 8, 23, 0), '2024-04-08'],
    ]);
    const realCalendar = calendarModule.calendar;
    const makeLocal = (tz: string, maxEntries?: number) => {
      const fn = realCalendar(tz, maxEntries);
      return (timestamp: number) => {
        const override = overrides.get(timestamp);
        if (override !== undefined) return { day: override, hour: 0 };
        return fn(timestamp);
      };
    };
    const spy = spyOn(calendarModule, 'calendar').mockImplementation(makeLocal);

    try {
      const fixedNow = Date.UTC(2024, 3, 12, 12, 0, 0);
      const analytics = createAnalytics(db, () => fixedNow);
      const allRows = analytics.statisticalEvents();
      const nonMonotonicLocal = makeLocal('UTC');

      const windows = [
        { from: '2024-04-03', to: '2024-04-07' }, // left strip non-contiguous only
        { from: '2024-04-04', to: '2024-04-08' }, // right strip non-contiguous only
        { from: '2024-04-03', to: '2024-04-08' }, // both strips non-contiguous
      ];

      for (const { from, to } of windows) {
        const filters: Filters = {
          timezone: 'UTC',
          range: 'custom',
          anchor: 'latest',
          from,
          to,
          content: 'all',
          minimum_ms: 0,
        };
        const actual = analytics.exploreData(filters);
        const expected = allRows.filter((row) => {
          const day = nonMonotonicLocal(row.occurred_at).day;
          return day >= from && day <= to;
        });
        expect(actual.rows.map((r) => r.id)).toEqual(expected.map((r) => r.id));
      }
    } finally {
      spy.mockRestore();
    }
  });

  test('regression: multi-month select() calls local() only for boundary-strip rows', () => {
    const db = createDb();
    const count = 5000;
    const start = Date.UTC(2023, 0, 1);
    const span = Date.UTC(2025, 0, 1) - start;
    importHistory(
      db,
      'two-years.json',
      Array.from({ length: count }, (_, i) =>
        musicRecord(start + Math.floor((i * span) / count), i, {
          ms_played: i % 5 === 0 ? 10_000 : 180_000,
        }),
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
      const fixedNow = Date.UTC(2025, 0, 2, 12, 0, 0);
      const analytics = createAnalytics(db, () => fixedNow);
      const allRows = analytics.statisticalEvents();

      const cases = [
        { from: '2023-06-01', to: '2024-06-01', minimum_ms: 0 },
        { from: '2023-06-02', to: '2024-06-02', minimum_ms: 30_000 },
      ];

      for (const { from, to, minimum_ms } of cases) {
        const fromMs = Date.parse(from + 'T00:00:00Z');
        const toMs = Date.parse(to + 'T00:00:00Z');
        const lo = lowerBound(allRows, fromMs - MS_PER_DAY);
        const innerLo = lowerBound(allRows, fromMs + MS_PER_DAY);
        const innerHi = lowerBound(allRows, toMs);
        const hi = upperBound(allRows, toMs + 2 * MS_PER_DAY);
        const boundaryStripRows = innerLo - lo + (hi - innerHi);

        localCalls = 0;
        const selected = analytics.exploreData({
          timezone: 'America/New_York',
          range: 'custom',
          anchor: 'latest',
          from,
          to,
          content: 'all',
          minimum_ms,
        });
        expect(selected.rows.length).toBeGreaterThan(1500);
        // Only boundary-strip rows plus today & last may call local().
        expect(localCalls).toBeGreaterThan(0);
        expect(localCalls).toBeLessThanOrEqual(boundaryStripRows + 2);
        expect(localCalls).toBeLessThan(selected.rows.length * 0.05);
      }
    } finally {
      spy.mockRestore();
    }
  });

  test('falls back to exact comparison for non-normalized overflow dates like 2024-02-31', () => {
    const db = createDb();
    const records: Record<string, unknown>[] = [];
    let idx = 0;

    // Dense 6-hour samples across non-leap Feb/Mar 2023 and leap Feb/Mar 2024
    const windows = [
      [Date.UTC(2023, 1, 27, 0, 0), Date.UTC(2023, 2, 3, 18, 0), 6 * 3_600_000],
      [Date.UTC(2024, 1, 1, 0, 0), Date.UTC(2024, 2, 5, 18, 0), 6 * 3_600_000],
    ] as const;

    for (const [startMs, endMs, stepMs] of windows) {
      for (let t = startMs; t <= endMs; t += stepMs) {
        const msPlayed = idx % 4 === 0 ? 10_000 : 180_000;
        records.push(musicRecord(t, idx, { ms_played: msPlayed }));
        idx++;
      }
    }

    importHistory(db, 'overflow-dates.json', records);

    const fixedNow = Date.UTC(2024, 2, 10, 12, 0, 0);
    const analytics = createAnalytics(db, () => fixedNow);
    const statisticalAll = analytics.statisticalEvents();

    const timezones = ['UTC', 'America/New_York', 'Pacific/Kiritimati'];
    const variants: Omit<Filters, 'timezone'>[] = [
      // Date.parse('2024-02-31T00:00:00Z') normalizes to 2024-03-02, which must not
      // treat 2024-03-01 rows as interior matches.
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-02-01',
        to: '2024-02-31',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-02-01',
        to: '2024-02-31',
        content: 'all',
        minimum_ms: 30_000,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '',
        to: '2024-02-31',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-02-31',
        to: '2024-03-05',
        content: 'all',
        minimum_ms: 0,
      },
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-02-31',
        to: '',
        content: 'all',
        minimum_ms: 0,
      },
      // Non-leap-year Feb 29 normalizes to 2023-03-01
      {
        range: 'custom',
        anchor: 'latest',
        from: '2023-02-01',
        to: '2023-02-29',
        content: 'all',
        minimum_ms: 0,
      },
      // Valid leap-year Feb 29 still matches referenceSelect
      {
        range: 'custom',
        anchor: 'latest',
        from: '2024-02-01',
        to: '2024-02-29',
        content: 'all',
        minimum_ms: 0,
      },
    ];

    for (const timezone of timezones) {
      const local = calendar(timezone);
      for (const variant of variants) {
        const filters: Filters = { timezone, ...variant };
        const actual = analytics.exploreData(filters);
        const expected = referenceSelect(statisticalAll, filters, fixedNow);
        expect(actual.from).toBe(expected.from);
        expect(actual.to).toBe(expected.to);
        expect(actual.rows.map((r) => r.id)).toEqual(
          expected.rows.map((r) => r.id),
        );
        if (variant.to === '2024-02-31') {
          expect(
            actual.rows.some(
              (row) => local(row.occurred_at).day >= '2024-03-01',
            ),
          ).toBe(false);
        }
      }
    }
  });
});
