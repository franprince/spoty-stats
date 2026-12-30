import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import {
  gapWords,
  monthShare,
  yearTape,
} from '../../src/components/explore/coverage-tape';
import { createJourneys } from '../../src/server/explore/journeys';
import { compare } from '../../src/server/explore/compare';
import { rediscovery } from '../../src/server/explore/rediscovery';
import { restoreTrackGroups } from '../../src/server/track-groups';
import {
  deleteChapter,
  listChapters,
  saveChapter,
} from '../../src/server/chapters';
import { exportBackup, importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { filters } from './fixtures/database';

const ext = (
  ts: string,
  title: string,
  artist: string,
  extra: Record<string, unknown> = {},
) => ({
  ts,
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + title,
  skipped: false,
  ...extra,
});

test('era comparisons, rediscovery, journeys and coverage follow effective events and source measurements', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'music.json', [
      ext('2025-01-01T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-02T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-03T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-04T10:00:00Z', 'Skip', 'Alpha', { skipped: true }),
      ext('2025-05-01T10:00:00Z', 'New', 'Beta', { ms_played: 0 }),
      ext('2025-06-01T10:00:00Z', 'New', 'Beta', { ms_played: 100000 }),
    ]);
    const explore = createExplore(db, createAnalytics(db));
    const comparison = explore.compare(
      filters(),
      '2025-01-01',
      '2025-01-31',
      '2025-05-01',
      '2025-06-30',
    );
    expect(comparison.earlier.events).toBe(3);
    expect(comparison.later.events).toBe(2);
    expect(comparison.earlier.measured_ms).toBe(360000);
    expect(comparison.later.measured_ms).toBe(100000);
    expect(comparison.relationship).toEqual({
      shared_artists: 0,
      new_artists: 1,
      past_artists: 1,
      overlap_percent: 0,
    });
    expect(
      comparison.leaders.find((item) => item.name === 'Alpha')?.change,
    ).toBe(-3);
    expect(explore.rediscovery(filters()).items[0]).toMatchObject({
      title: 'Old',
      plays: 3,
    });
    const journey = explore.journeys(filters(), 'alpha').journey;
    expect(journey?.first_day).toBe('2025-01-01');
    expect(journey?.events).toBe(3);
    const coverage = explore.coverage('UTC', 2025);
    expect(coverage.days.find((item) => item.day === '2025-01-04')?.total).toBe(
      1,
    );
    expect(
      coverage.days.find((item) => item.day === '2025-01-04')?.sources.extended,
    ).toBe(1);
    const allYears = explore.coverage('UTC');
    expect(allYears).toEqual({
      first: coverage.first,
      last: coverage.last,
      years: { '2025': coverage.days },
    });
  } finally {
    db.close();
  }
});

test('all-years coverage matches per-year coverage across timezones, gap years, and empty archives', async () => {
  const db = openDatabase(':memory:');
  try {
    const emptyExplore = createExplore(db, createAnalytics(db));
    expect(emptyExplore.coverage('UTC')).toEqual({
      first: null,
      last: null,
      years: {},
    });
    expect(emptyExplore.coverage('UTC', 2025)).toEqual({
      year: 2025,
      days: [],
      first: null,
      last: null,
    });

    importHistory(db, 'multi-year.json', [
      ext('2023-12-31T23:30:00Z', 'Boundary1', 'Alpha'),
      ext('2024-01-01T02:00:00Z', 'Boundary2', 'Alpha'),
      ext('2024-06-15T12:00:00Z', 'Mid2024', 'Beta'),
      ext('2026-01-01T01:00:00Z', 'Boundary3', 'Gamma'),
      ext('2026-01-01T01:30:00Z', 'Boundary4', 'Gamma'),
    ]);
    const explore = createExplore(db, createAnalytics(db));
    for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo']) {
      const archive = explore.coverage(tz);
      expect(archive.first).not.toBeNull();
      expect(archive.last).not.toBeNull();
      const start = Number(archive.first!.slice(0, 4));
      const end = Number(archive.last!.slice(0, 4));
      expect(Object.keys(archive.years).map(Number)).toEqual(
        Array.from({ length: end - start + 1 }, (_, i) => start + i),
      );
      for (let year = start; year <= end; year++) {
        const single = explore.coverage(tz, year);
        expect(archive.years[String(year)]).toEqual(single.days);
        expect(archive.first).toBe(single.first);
        expect(archive.last).toBe(single.last);
      }
    }

    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    try {
      const allRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=America/New_York',
        ),
      );
      expect(allRes.status).toBe(200);
      expect(await allRes.json()).toEqual(explore.coverage('America/New_York'));

      const oneRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=America/New_York&year=2024',
        ),
      );
      expect(oneRes.status).toBe(200);
      expect(await oneRes.json()).toEqual(
        explore.coverage('America/New_York', 2024),
      );

      for (const bad of ['?year=1800', '?year=']) {
        const res = await app.handle(
          new Request('http://127.0.0.1:3005/api/explore/coverage' + bad),
        );
        expect(res.status).toBe(400);
      }
    } finally {
      app.close();
    }
  } finally {
    db.close();
  }
});

test('compact coverage omits non-active year days and matches yearTape parity across timezones, leap years, gap years, and empty archives', async () => {
  const db = openDatabase(':memory:');
  try {
    const emptyExplore = createExplore(db, createAnalytics(db));
    expect(emptyExplore.coverageCompact('UTC')).toEqual({
      first: null,
      last: null,
      year: null,
      days: [],
      yearSummaries: [],
    });
    expect(emptyExplore.coverageCompact('UTC', 2024)).toEqual({
      first: null,
      last: null,
      year: null,
      days: [],
      yearSummaries: [],
    });
    expect(() => emptyExplore.coverageCompact('UTC', 1800)).toThrow(
      'Invalid coverage year.',
    );

    importHistory(db, 'compact-multi-year.json', [
      ext('2023-12-31T23:30:00Z', 'Boundary1', 'Alpha'),
      ext('2024-01-01T02:00:00Z', 'Boundary2', 'Alpha'),
      ext('2024-02-29T12:00:00Z', 'LeapDay', 'Beta'),
      ext('2024-06-15T12:00:00Z', 'Mid2024', 'Beta'),
      ext('2024-06-15T14:00:00Z', 'Mid2024Second', 'Beta'),
      // 2025 is a full gap year with zero records.
      ext('2026-01-01T01:00:00Z', 'Boundary3', 'Gamma'),
      ext('2026-01-01T01:30:00Z', 'Boundary4', 'Gamma'),
      ext('2026-01-05T12:00:00Z', 'TieGap1', 'Gamma'),
      ext('2026-01-09T12:00:00Z', 'TieGap2', 'Gamma'),
    ]);

    const explore = createExplore(db, createAnalytics(db));
    for (const tz of ['UTC', 'America/New_York', 'Asia/Tokyo']) {
      const compact = explore.coverageCompact(tz);
      const full = explore.coverage(tz);
      expect(compact.first).toBe(full.first);
      expect(compact.last).toBe(full.last);
      expect('years' in compact).toBe(false);

      const startYear = Number(compact.first!.slice(0, 4));
      const endYear = Number(compact.last!.slice(0, 4));
      expect(compact.year).toBe(endYear);
      expect(compact.days).toEqual(explore.coverage(tz, endYear).days);
      expect(compact.days).toEqual(full.years[String(endYear)]);
      expect(compact.yearSummaries.map((item) => item.year)).toEqual(
        Array.from(
          { length: endYear - startYear + 1 },
          (_, index) => startYear + index,
        ),
      );

      for (const summary of compact.yearSummaries) {
        const single = explore.coverage(tz, summary.year);
        expect(single.days).toEqual(full.years[String(summary.year)]);
        const tape = yearTape(
          summary.year,
          single.days,
          compact.first,
          compact.last,
        );
        expect(summary.onTape).toBe(tape.onTape);
        expect(summary.recorded).toBe(tape.recorded);
        expect(summary.records).toBe(tape.records);
        expect(summary.monthOnTape).toEqual(tape.months.map((m) => m.onTape));
        expect(summary.monthRecorded).toEqual(
          tape.months.map((m) => m.recorded),
        );
        expect(
          summary.monthOnTape.map((onTape, month) =>
            monthShare({ onTape, recorded: summary.monthRecorded[month] }),
          ),
        ).toEqual(tape.months.map((m) => monthShare(m)));
        expect(summary.gapCount).toBe(tape.gaps.length);
        const expectedLongest = tape.gaps.length
          ? tape.gaps.reduce((a, b) => (b.days > a.days ? b : a))
          : null;
        expect(summary.longestGap).toEqual(expectedLongest);
        expect(gapWords(summary)).toBe(gapWords(tape));
      }
    }

    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    try {
      const compactRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=America/New_York&compact=1',
        ),
      );
      expect(compactRes.status).toBe(200);
      const body = await compactRes.json();
      expect(body).toEqual(explore.coverageCompact('America/New_York'));
      expect(body.years).toBeUndefined();

      const compactYear = explore.coverageCompact('America/New_York', 2024);
      expect(compactYear.year).toBe(2024);
      expect(compactYear.days).toEqual(
        explore.coverage('America/New_York', 2024).days,
      );
      expect(compactYear.yearSummaries).toEqual(body.yearSummaries);

      const compactGapYear = explore.coverageCompact('UTC', 2025);
      expect(compactGapYear.year).toBe(2025);
      expect(compactGapYear.days).toEqual([]);
      expect(compactGapYear.yearSummaries).toEqual(
        explore.coverageCompact('UTC').yearSummaries,
      );

      // Out-of-range valid years fall back to endYear.
      expect(explore.coverageCompact('UTC', 2020)).toEqual(
        explore.coverageCompact('UTC'),
      );
      expect(explore.coverageCompact('UTC', 2030)).toEqual(
        explore.coverageCompact('UTC'),
      );
      expect(() => explore.coverageCompact('UTC', 1800)).toThrow(
        'Invalid coverage year.',
      );
      expect(() => explore.coverageCompact('UTC', 2101)).toThrow(
        'Invalid coverage year.',
      );

      const compactYearRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=America/New_York&compact=1&year=2024',
        ),
      );
      expect(compactYearRes.status).toBe(200);
      expect(await compactYearRes.json()).toEqual(compactYear);

      const compactOutOfRangeRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=UTC&compact=1&year=2020',
        ),
      );
      expect(compactOutOfRangeRes.status).toBe(200);
      expect(await compactOutOfRangeRes.json()).toEqual(
        explore.coverageCompact('UTC'),
      );

      const badRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=UTC&compact=bad',
        ),
      );
      expect(badRes.status).toBe(400);

      for (const bad of ['?compact=1&year=1800', '?compact=1&year=abc']) {
        const res = await app.handle(
          new Request('http://127.0.0.1:3005/api/explore/coverage' + bad),
        );
        expect(res.status).toBe(400);
      }
    } finally {
      app.close();
    }
  } finally {
    db.close();
  }
});

test('Explore responses use saved artwork and link an artist across sections', async () => {
  const db = openDatabase(':memory:');
  const trackId = 'A'.repeat(22);
  const artistId = 'B'.repeat(22);
  try {
    importHistory(db, 'history.json', [
      ext('2025-01-01T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-01-02T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-01-03T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-06-01T10:00:00Z', 'New song', 'Beta'),
    ]);
    mergeCatalog(
      db,
      'track',
      trackId,
      {
        name: 'Old song',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/cover',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      artistId,
      {
        name: 'Alpha',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/portrait',
      },
      'spotify-api',
    );
    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    const base = 'http://127.0.0.1:3005/api/explore/';
    const comparison = await (
      await app.handle(
        new Request(
          base +
            'compare?earlier_from=2025-01-01&earlier_to=2025-01-31&later_from=2025-06-01&later_to=2025-06-30',
        ),
      )
    ).json();
    expect(
      comparison.leaders.find((item: { key: string }) => item.key === 'alpha')
        .catalog.image,
    ).toBe('https://i.scdn.co/image/portrait');
    const rediscovery = await (
      await app.handle(new Request(base + 'rediscovery'))
    ).json();
    expect(rediscovery.items[0]).toMatchObject({
      artist_key: 'alpha',
      catalog: { image: 'https://i.scdn.co/image/cover' },
    });
    const journeys = await (
      await app.handle(new Request(base + 'journeys?key=alpha'))
    ).json();
    expect(journeys.journey.catalog.image).toBe(
      'https://i.scdn.co/image/portrait',
    );
  } finally {
    db.close();
  }
});

test('context uses only selected extended export fields and does not expose private raw values', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'history.json', [
      ext('2026-01-01T10:00:00Z', 'One', 'Artist', {
        platform: 'Linux',
        shuffle: true,
        offline: false,
        reason_start: 'clickrow',
        reason_end: 'trackdone',
        conn_country: 'AR',
        ip_addr: 'secret-private-address',
      }),
      ext('2026-01-02T10:00:00Z', 'Two', 'Artist'),
    ]);
    const context = createExplore(db, createAnalytics(db)).context(filters());
    expect(context.eligible).toBe(2);
    expect(context.fields.platform).toEqual({
      supplied: 1,
      values: [{ name: 'Linux', count: 1 }],
      raw: [{ name: 'Linux', label: 'Linux', count: 1 }],
      raw_more: { values: 0, events: 0 },
    });
    expect(context.fields.shuffle.values[0].name).toBe('Yes');
    expect(context.fields.shuffle.raw).toBeUndefined();
    expect(context.fields.offline.raw).toBeUndefined();
    expect(context.fields.reason_start.values).toEqual([
      { name: 'Selected track', count: 1 },
    ]);
    expect(context.fields.reason_end.values).toEqual([
      { name: 'Track finished', count: 1 },
    ]);
    expect(context.fields.country.values).toEqual([
      { name: 'Argentina', count: 1 },
    ]);
    expect(JSON.stringify(context)).not.toContain('secret-private-address');
  } finally {
    db.close();
  }
});

test('chapters edit, delete and round trip in full backups without changing listening rows', () => {
  const db = openDatabase(':memory:');
  const target = openDatabase(':memory:');
  try {
    importHistory(db, 'history.json', [
      ext('2026-01-01T10:00:00Z', 'Song', 'Artist'),
    ]);
    const chapter = saveChapter(db, {
      title: ' A chapter ',
      note: 'Private memory',
      from_day: '2026-01-01',
      to_day: '2026-02-01',
    });
    expect(chapter.title).toBe('A chapter');
    expect(saveChapter(db, { ...chapter, title: 'Changed' }).created_at).toBe(
      chapter.created_at,
    );
    const backup = exportBackup(db);
    expect(backup.version).toBe(9);
    expect(backup.chapters).toHaveLength(1);
    importHistory(target, 'backup.json', backup);
    expect(listChapters(target)[0].title).toBe('Changed');
    expect(exportBackup(target).observations).toEqual(backup.observations);
    expect(importHistory(target, 'again.json', backup).already_imported).toBe(
      true,
    );
    expect(deleteChapter(target, chapter.id)).toBe(true);
    expect(listChapters(target)).toHaveLength(0);
    expect(() =>
      saveChapter(db, {
        title: 'Bad',
        note: '',
        from_day: '2026-02-01',
        to_day: '2026-01-01',
      }),
    ).toThrow();
    const invalid = {
      ...backup,
      chapters: [{ ...backup.chapters[0], from_day: 'invalid' }],
    };
    const blank = openDatabase(':memory:');
    try {
      expect(() => importHistory(blank, 'invalid.json', invalid)).toThrow();
      expect(exportBackup(blank).observations).toHaveLength(0);
    } finally {
      blank.close();
    }
  } finally {
    db.close();
    target.close();
  }
});

test('explore and chapter routes use the existing archive authentication and mutation-origin rules', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db, {
      publicUrl: 'http://127.0.0.1:3005',
      password: 'secret',
    });
    expect(
      (
        await app.handle(
          new Request('http://127.0.0.1:3005/api/explore/coverage?year=2026'),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await app.handle(
          new Request('http://127.0.0.1:3005/api/chapters', {
            method: 'POST',
            headers: { Origin: 'https://elsewhere.invalid' },
            body: JSON.stringify({
              title: 'No',
              note: '',
              from_day: '2026-01-01',
              to_day: '2026-01-02',
            }),
          }),
        )
      ).status,
    ).toBe(403);
  } finally {
    db.close();
  }
});

test('journey links select artists beyond the first 100 choices and overlap uses the full population', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(
      db,
      'many-artists.json',
      Array.from({ length: 105 }, (_, i) =>
        ext(
          '2025-01-01T10:00:00Z',
          `Song ${i}`,
          `Artist ${String(i).padStart(3, '0')}`,
        ),
      ),
    );
    const explore = createExplore(db, createAnalytics(db));
    const result = explore.journeys(filters(), 'artist 104');
    expect(result.choices).toHaveLength(100);
    expect(result.choices.some((item) => item.key === 'artist 104')).toBe(true);
    expect(result.journey?.key).toBe('artist 104');
    expect(
      explore.journeys(filters(), 'artist 104', 'Artist 000').journey?.key,
    ).toBe('artist 104');
    const comparison = explore.compare(
      filters(),
      '2025-01-01',
      '2025-01-31',
      '2025-01-01',
      '2025-01-31',
    );
    expect(comparison.leaders).toHaveLength(30);
    expect(comparison.relationship.shared_artists).toBe(105);
    expect(comparison.relationship.overlap_percent).toBe(100);
    expect(
      explore.compare(
        filters(),
        '2024-01-01',
        '2024-01-31',
        '2024-02-01',
        '2024-02-28',
      ).relationship.overlap_percent,
    ).toBe(0);
  } finally {
    db.close();
  }
});

test('Explore artwork follows chosen artist groups and never decorates a podcast with a music portrait', async () => {
  const db = openDatabase(':memory:');
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  try {
    importHistory(db, 'identities.json', [
      ext('2025-01-01T10:00:00Z', 'Song', 'Alpha'),
      ext('2025-01-02T10:00:00Z', 'Other', 'Alias'),
      {
        ts: '2025-01-03T10:00:00Z',
        ms_played: 120000,
        episode_name: 'Episode',
        episode_show_name: 'Alpha',
        spotify_episode_uri: 'spotify:episode:' + 'P'.repeat(22),
      },
    ]);
    const artists = createArtists(db);
    const grouped = artists.group({
      key: 'alpha',
      revision: artists.configuration('alpha').revision,
      name: 'Combined',
      members: ['alpha', 'alias'],
    });
    const id = 'A'.repeat(22);
    artists.profile({
      key: grouped.key,
      revision: artists.configuration(grouped.key).revision,
      id,
    });
    mergeCatalog(
      db,
      'artist',
      id,
      {
        name: 'Alpha',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/portrait',
      },
      'spotify-api',
    );
    const get = async (path: string) =>
      (
        await app.handle(
          new Request('http://127.0.0.1:3005/api/explore/' + path),
        )
      ).json();
    const music = await get('journeys?key=' + grouped.key);
    expect(music.journey).toMatchObject({
      key: grouped.key,
      name: 'Combined',
      events: 2,
      catalog: { id },
    });
    const podcast = await get('journeys?content=podcast&key=alpha');
    expect(podcast.journey).toMatchObject({
      music_artist: false,
      catalog: null,
    });
    const comparison = await get(
      'compare?content=podcast&earlier_from=2025-01-01&earlier_to=2025-01-31&later_from=2025-02-01&later_to=2025-02-28',
    );
    expect(comparison.leaders[0]).toMatchObject({
      music_artist: false,
      catalog: null,
    });
  } finally {
    app.close();
    db.close();
  }
});

test('journeys caches sorted choices, skips archive scans on warm hits, and preserves tie-break and search semantics', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'journeys-cache.json', [
      ext('2025-01-01T10:00:00Z', 'S1', 'Éclair'),
      ext('2025-01-02T10:00:00Z', 'S2', 'Éclair'),
      ext('2025-01-03T10:00:00Z', 'S3', 'delta'),
      ext('2025-01-04T10:00:00Z', 'S4', 'Alpha'),
      ext('2025-01-05T10:00:00Z', 'S5', 'Beta'),
      ext('2025-01-06T10:00:00Z', 'S6', 'Gamma'),
      {
        ts: '2025-01-07T10:00:00Z',
        ms_played: 60000,
        episode_name: 'Ep 1',
        episode_show_name: 'Pod Show',
        spotify_episode_uri: 'spotify:episode:' + 'Q'.repeat(22),
      },
    ]);
    const analytics = createAnalytics(db);
    let resolveCalls = 0;
    let iterCalls = 0;
    const wrappedArrays = new WeakMap<object, unknown>();
    const wrappedAnalytics = {
      ...analytics,
      exploreData(f: ReturnType<typeof filters>) {
        const data = analytics.exploreData(f);
        let proxied = wrappedArrays.get(data.statisticalAll) as
          typeof data.statisticalAll | undefined;
        if (!proxied) {
          proxied = new Proxy(data.statisticalAll, {
            get(target, prop, receiver) {
              if (prop === Symbol.iterator) {
                return () => {
                  iterCalls++;
                  return target[Symbol.iterator]();
                };
              }
              if (prop === 'filter') {
                return (...args: Parameters<typeof target.filter>) => {
                  iterCalls++;
                  return target.filter(...args);
                };
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          wrappedArrays.set(data.statisticalAll, proxied);
        }
        return {
          ...data,
          statisticalAll: proxied,
          resolveArtist(row: (typeof data.statisticalAll)[number]) {
            resolveCalls++;
            return data.resolveArtist(row);
          },
        };
      },
    } as typeof analytics;

    const journeys = createJourneys(wrappedAnalytics);

    // Cold call populates cache.
    const initial = journeys(filters('content=all'));
    expect(iterCalls).toBe(1);
    expect(resolveCalls).toBe(7);
    expect(initial.choices.map((c) => c.key)).toEqual([
      'éclair',
      'alpha',
      'beta',
      'delta',
      'gamma',
      'pod show',
    ]);

    // Warm search hits reuse cache without scanning statisticalAll or resolving artists.
    const upperSearch = journeys(
      filters('content=all'),
      undefined,
      '  ÉCLAIR  ',
    );
    expect(iterCalls).toBe(1);
    expect(resolveCalls).toBe(7);
    expect(upperSearch.choices.map((c) => c.key)).toEqual(['éclair']);
    expect(upperSearch.journey?.key).toBe('éclair');

    const partialSearch = journeys(filters('content=all'), undefined, 'A');
    expect(iterCalls).toBe(1);
    expect(resolveCalls).toBe(7);
    expect(partialSearch.choices.map((c) => c.key)).toEqual([
      'éclair',
      'alpha',
      'beta',
      'delta',
      'gamma',
    ]);

    // Warm artist switch also avoids scanning.
    const switched = journeys(filters('content=all'), 'beta', '');
    expect(iterCalls).toBe(1);
    expect(resolveCalls).toBe(7);
    expect(switched.journey?.key).toBe('beta');
    expect(switched.choices.map((c) => c.key)).toEqual(
      initial.choices.map((c) => c.key),
    );

    // Content-type change invalidates cache.
    const podcastOnly = journeys(filters('content=podcast'));
    expect(iterCalls).toBe(2);
    expect(podcastOnly.choices.map((c) => c.key)).toEqual(['pod show']);
    expect(podcastOnly.journey?.music_artist).toBe(false);

    // Warm hit on podcast content.
    const podcastWarm = journeys(filters('content=podcast'), undefined, 'pod');
    expect(iterCalls).toBe(2);
    expect(podcastWarm.choices.map((c) => c.key)).toEqual(['pod show']);

    // Switching back to music rebuilds cache for music only.
    const musicOnly = journeys(filters('content=music'));
    expect(iterCalls).toBe(3);
    expect(musicOnly.choices.some((c) => c.key === 'pod show')).toBe(false);

    // Importing new history creates a new statisticalAll snapshot and invalidates cache.
    importHistory(db, 'journeys-more.json', [
      ext('2025-01-08T10:00:00Z', 'S7', 'Zeta'),
    ]);
    const afterImport = journeys(filters('content=music'));
    expect(iterCalls).toBe(4);
    expect(afterImport.choices.some((c) => c.key === 'zeta')).toBe(true);
  } finally {
    db.close();
  }
});

test('journeys never mutates cached choices when unshifting out-of-window or search-excluded keys', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(
      db,
      'many-artists-immutability.json',
      Array.from({ length: 105 }, (_, i) =>
        ext(
          '2025-01-01T10:00:00Z',
          `Song ${i}`,
          `Artist ${String(i).padStart(3, '0')}`,
        ),
      ),
    );
    const explore = createExplore(db, createAnalytics(db));

    const baseline = explore.journeys(filters());
    expect(baseline.choices).toHaveLength(100);
    expect(baseline.choices[0].key).toBe('artist 000');
    expect(baseline.choices[99].key).toBe('artist 099');

    // Out-of-window key is prepended and choices remain capped at 100.
    const outOfWindow = explore.journeys(filters(), 'artist 104');
    expect(outOfWindow.choices).toHaveLength(100);
    expect(outOfWindow.choices[0].key).toBe('artist 104');
    expect(outOfWindow.choices[1].key).toBe('artist 000');
    expect(outOfWindow.choices[99].key).toBe('artist 098');

    // Search-excluded key is prepended without polluting cached choices.
    const excludedBySearch = explore.journeys(
      filters(),
      'artist 103',
      'artist 000',
    );
    expect(excludedBySearch.choices.map((c) => c.key)).toEqual([
      'artist 103',
      'artist 000',
    ]);
    expect(excludedBySearch.journey?.key).toBe('artist 103');

    // Subsequent default call must still match baseline exactly.
    const afterMutations = explore.journeys(filters());
    expect(afterMutations.choices).toEqual(baseline.choices);
    expect(afterMutations.journey?.key).toBe('artist 000');
  } finally {
    db.close();
  }
});

test('journeys still returns results when archive exceeds the 8 MiB cache budget', () => {
  const count = 16500;
  const rows = Array.from({ length: count }, (_, i) => ({
    occurred_at: '2025-01-01T10:00:00Z',
    ms_played: 1000,
    content_type: 'music' as const,
    artist_key: `artist ${String(i).padStart(5, '0')}`,
    artist_name: `Artist ${String(i).padStart(5, '0')}`,
  }));
  const mockAnalytics = {
    exploreData: () => ({
      statisticalAll: rows,
      resolveArtist: (row: (typeof rows)[number]) => ({
        key: row.artist_key,
        name: row.artist_name,
      }),
      local: (ts: string) => ({ day: ts.slice(0, 10) }),
    }),
  } as unknown as ReturnType<typeof createAnalytics>;

  const journeys = createJourneys(mockAnalytics);
  const res = journeys(filters(), 'artist 16499', 'artist 000');
  expect(res.choices).toHaveLength(100);
  expect(res.choices[0].key).toBe('artist 16499');
  expect(res.choices[1].key).toBe('artist 00000');
  expect(res.journey?.key).toBe('artist 16499');
});

test('rediscovery enforces play/gap thresholds, preserves track-alias first-row metadata, handles DST dates, ignores caller minimum_ms, and respects empty archives', () => {
  const db = openDatabase(':memory:');
  try {
    const emptyExplore = createExplore(db, createAnalytics(db));
    expect(emptyExplore.rediscovery(filters())).toEqual({
      anchor: null,
      items: [],
    });

    // Podcast-only archive still yields empty rediscovery.
    importHistory(db, 'podcast-only.json', [
      {
        ts: '2025-06-01T10:00:00Z',
        ms_played: 600000,
        episode_name: 'Ep 1',
        episode_show_name: 'Pod',
        spotify_episode_uri: 'spotify:episode:' + 'Z'.repeat(22),
      },
    ]);
    expect(
      createExplore(db, createAnalytics(db)).rediscovery(filters()),
    ).toEqual({
      anchor: null,
      items: [],
    });

    const uriA = 'spotify:track:' + 'A'.repeat(22);
    const uriB = 'spotify:track:' + 'B'.repeat(22);
    const uriTwoPlays = 'spotify:track:' + 'C'.repeat(22);
    const uri89Days = 'spotify:track:' + 'D'.repeat(22);
    const uri90Days = 'spotify:track:' + 'E'.repeat(22);
    const uriDst = 'spotify:track:' + 'F'.repeat(22);

    importHistory(db, 'rediscovery-cases.json', [
      // Track alias group: 2 plays under uriA (first row) + 1 play under uriB => 3 plays total.
      // Also uses short/0ms plays to verify non-zero caller minimum_ms is ignored.
      ext('2025-01-01T12:00:00Z', 'Original Title', 'First Artist', {
        spotify_track_uri: uriA,
        ms_played: 0,
      }),
      ext('2025-01-02T12:00:00Z', 'Original Title', 'First Artist', {
        spotify_track_uri: uriA,
        ms_played: 1000,
      }),
      ext('2025-01-03T12:00:00Z', 'Remastered Title', 'Second Artist', {
        spotify_track_uri: uriB,
        ms_played: 500,
      }),

      // Only 2 plays => excluded by plays >= 3 threshold.
      ext('2025-01-01T12:00:00Z', 'Two Plays', 'Alpha', {
        spotify_track_uri: uriTwoPlays,
      }),
      ext('2025-01-02T12:00:00Z', 'Two Plays', 'Alpha', {
        spotify_track_uri: uriTwoPlays,
      }),

      // 3 plays, last played 2025-03-09 (89 days before 2025-06-06 in UTC) => excluded.
      ext('2025-03-07T12:00:00Z', 'Eighty Nine Days', 'Beta', {
        spotify_track_uri: uri89Days,
      }),
      ext('2025-03-08T12:00:00Z', 'Eighty Nine Days', 'Beta', {
        spotify_track_uri: uri89Days,
      }),
      ext('2025-03-09T12:00:00Z', 'Eighty Nine Days', 'Beta', {
        spotify_track_uri: uri89Days,
      }),

      // 3 plays, last played 2025-03-08 (90 days before 2025-06-06 in UTC) => included.
      ext('2025-03-06T12:00:00Z', 'Ninety Days', 'Gamma', {
        spotify_track_uri: uri90Days,
      }),
      ext('2025-03-07T12:00:00Z', 'Ninety Days', 'Gamma', {
        spotify_track_uri: uri90Days,
      }),
      ext('2025-03-08T12:00:00Z', 'Ninety Days', 'Gamma', {
        spotify_track_uri: uri90Days,
      }),

      // Non-UTC DST boundary test:
      // Last play 2025-03-09T04:30:00Z is 2025-03-08 23:30 EST in America/New_York
      // (before spring-forward) and 2025-03-09 in UTC.
      // With anchor 2025-06-06T15:00:00Z (2025-06-06 in both UTC and America/New_York):
      // NY days_away = 90 (included), UTC days_away = 89 (excluded).
      ext('2025-03-08T12:00:00Z', 'DST Track', 'Delta', {
        spotify_track_uri: uriDst,
      }),
      ext('2025-03-08T18:00:00Z', 'DST Track', 'Delta', {
        spotify_track_uri: uriDst,
      }),
      ext('2025-03-09T04:30:00Z', 'DST Track', 'Delta', {
        spotify_track_uri: uriDst,
      }),

      // Anchor play on 2025-06-06 (same calendar day in both UTC and America/New_York).
      ext('2025-06-06T15:00:00Z', 'Anchor Song', 'Epsilon'),
    ]);

    restoreTrackGroups(db, [
      {
        key: uriA,
        members: [uriA, uriB],
        joined_at: '2025-06-01T00:00:00Z',
      },
    ]);

    const explore = createExplore(db, createAnalytics(db));

    // Caller passes non-zero minimum_ms, narrow range, and podcast content — all must be ignored.
    const utcResult = explore.rediscovery(
      filters('timezone=UTC&range=28d&content=podcast&minimum_ms=30000'),
    );
    expect(utcResult.anchor).toBe('2025-06-06');
    expect(utcResult.items).toEqual([
      {
        key: uriA,
        title: 'Original Title',
        artist: 'First Artist',
        artist_key: 'first artist',
        uri: uriA,
        plays: 3,
        last_day: '2025-01-03',
        days_away: 154,
      },
      {
        key: uri90Days,
        title: 'Ninety Days',
        artist: 'Gamma',
        artist_key: 'gamma',
        uri: uri90Days,
        plays: 3,
        last_day: '2025-03-08',
        days_away: 90,
      },
    ]);
    // Eighty Nine Days (89 days away) and DST Track (89 days away in UTC) are excluded.
    expect(utcResult.items.some((item) => item.key === uri89Days)).toBe(false);
    expect(utcResult.items.some((item) => item.key === uriDst)).toBe(false);
    // Two Plays is excluded.
    expect(utcResult.items.some((item) => item.key === uriTwoPlays)).toBe(
      false,
    );

    // In America/New_York, 2025-03-09T04:30:00Z is 2025-03-08 (EST, before spring-forward),
    // which is 90 days before 2025-06-06 (EDT), so DST Track is included.
    const nyResult = explore.rediscovery(
      filters('timezone=America/New_York&minimum_ms=30000'),
    );
    expect(nyResult.anchor).toBe('2025-06-06');
    expect(nyResult.items.find((item) => item.key === uriDst)).toEqual({
      key: uriDst,
      title: 'DST Track',
      artist: 'Delta',
      artist_key: 'delta',
      uri: uriDst,
      plays: 3,
      last_day: '2025-03-08',
      days_away: 90,
    });
  } finally {
    db.close();
  }
});

test('rediscovery enforces exact tie-breaking, 40-item cap, and defers local/resolveArtist calls', () => {
  const db = openDatabase(':memory:');
  try {
    const events: Record<string, unknown>[] = [];
    // Create 45 qualifying tracks with controlled plays, days_away, and keys:
    // - Track 00: 5 plays, last 2025-01-10 (rank 1 by plays)
    // - Track 01: 4 plays, last 2025-01-05 (rank 2 by plays + days_away)
    // - Track 02: 4 plays, last 2025-01-10 (rank 3 by plays + days_away)
    // - Tracks 03..44 (42 tracks): 3 plays each, last 2025-01-10 (tie-broken by key.localeCompare)
    // - Plus 10 low-play tracks (1 play each) that must not trigger local() or resolveArtist().
    const addPlays = (
      id: string,
      title: string,
      artist: string,
      count: number,
      lastDay: string,
    ) => {
      for (let i = 0; i < count; i++) {
        const ts =
          i === count - 1
            ? `${lastDay}T12:00:00Z`
            : `2025-01-01T10:${String(i).padStart(2, '0')}:00Z`;
        events.push(
          ext(ts, title, artist, {
            spotify_track_uri: `spotify:track:${id}`,
          }),
        );
      }
    };

    addPlays('00'.padEnd(22, '0'), 'Top Plays', 'A0', 5, '2025-01-10');
    addPlays('01'.padEnd(22, '0'), 'Older Four', 'A1', 4, '2025-01-05');
    addPlays('02'.padEnd(22, '0'), 'Newer Four', 'A2', 4, '2025-01-10');
    for (let i = 3; i < 45; i++) {
      const code = String(i).padStart(2, '0');
      addPlays(
        `t${code}`.padEnd(22, '0'),
        `Tie ${code}`,
        `Artist ${code}`,
        3,
        '2025-01-10',
      );
    }
    for (let i = 0; i < 10; i++) {
      const code = String(i).padStart(2, '0');
      addPlays(
        `low${code}`.padEnd(22, '0'),
        `Low ${code}`,
        `LowArtist ${code}`,
        1,
        '2025-01-10',
      );
    }
    // Anchor play 2025-06-01 (>90 days after Jan 2025).
    events.push(ext('2025-06-01T12:00:00Z', 'Anchor', 'AnchorArtist'));

    importHistory(db, 'rediscovery-cap.json', events);
    const analytics = createAnalytics(db);
    let localCalls = 0;
    let resolveArtistCalls = 0;
    let statisticalFilterCalls = 0;
    const wrappedAnalytics = {
      ...analytics,
      exploreData(f: ReturnType<typeof filters>) {
        const data = analytics.exploreData(f);
        const proxiedStatisticalAll = new Proxy(data.statisticalAll, {
          get(target, prop, receiver) {
            if (prop === 'filter') {
              return (...args: Parameters<typeof target.filter>) => {
                statisticalFilterCalls++;
                return target.filter(...args);
              };
            }
            return Reflect.get(target, prop, receiver);
          },
        });
        return {
          ...data,
          statisticalAll: proxiedStatisticalAll,
          local(ts: number) {
            localCalls++;
            return data.local(ts);
          },
          resolveArtist(row: (typeof data.rows)[number]) {
            resolveArtistCalls++;
            return data.resolveArtist(row);
          },
        };
      },
    } as typeof analytics;

    const result = rediscovery(wrappedAnalytics, filters('minimum_ms=30000'));
    expect(result.anchor).toBe('2025-06-01');
    expect(result.items).toHaveLength(40);
    expect(result.items[0].title).toBe('Top Plays');
    expect(result.items[1].title).toBe('Older Four');
    expect(result.items[2].title).toBe('Newer Four');
    expect(result.items[3].title).toBe('Tie 03');
    expect(result.items[39].title).toBe('Tie 39');

    // Never filters statisticalAll; calls local() only for anchor + 45 tracks with plays >= 3;
    // calls resolveArtist() only for the 40 winners.
    expect(statisticalFilterCalls).toBe(0);
    expect(localCalls).toBe(1 + 45);
    expect(resolveArtistCalls).toBe(40);
  } finally {
    db.close();
  }
});

test('compare handles empty periods, null ms_played, mixed music/podcast rows, and per-event local day calculation', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'compare-edge-cases.json', [
      ext('2025-01-01T10:00:00Z', 'Song A', 'Alpha', { ms_played: 100000 }),
      ext('2025-01-01T10:05:00Z', 'Song B', 'Alpha', { ms_played: 0 }),
      ext('2025-01-01T10:14:59Z', 'Song C', 'Beta', { ms_played: 50000 }),
      {
        ts: '2025-01-02T10:00:00Z',
        ms_played: 60000,
        episode_name: 'Ep 1',
        episode_show_name: 'Beta',
        spotify_episode_uri: 'spotify:episode:' + 'E'.repeat(22),
      },
      ext('2025-05-01T10:00:00Z', 'Song D', 'Alpha', { ms_played: 90000 }),
      {
        ts: '2025-05-02T10:00:00Z',
        ms_played: 80000,
        episode_name: 'Ep 2',
        episode_show_name: 'Alpha',
        spotify_episode_uri: 'spotify:episode:' + 'F'.repeat(22),
      },
      ext('2025-05-02T10:05:00Z', 'Song E', 'Gamma', { ms_played: 70000 }),
    ]);

    const analytics = createAnalytics(db);
    const explore = createExplore(db, analytics);

    // Both periods empty
    const bothEmpty = explore.compare(
      filters(),
      '2024-01-01',
      '2024-01-31',
      '2024-02-01',
      '2024-02-28',
    );
    expect(bothEmpty.events).toBe(0);
    expect(bothEmpty.measured_ms).toBe(0);
    expect(bothEmpty.measured_events).toBe(0);
    expect(bothEmpty.active_days).toBe(0);
    expect(bothEmpty.earlier.events).toBe(0);
    expect(bothEmpty.later.events).toBe(0);
    expect(bothEmpty.leaders).toEqual([]);
    expect(bothEmpty.relationship).toEqual({
      shared_artists: 0,
      new_artists: 0,
      past_artists: 0,
      overlap_percent: 0,
    });

    // Earlier empty, later populated
    const earlierEmpty = explore.compare(
      filters('content=all'),
      '2024-01-01',
      '2024-01-31',
      '2025-05-01',
      '2025-05-31',
    );
    expect(earlierEmpty.earlier.events).toBe(0);
    expect(earlierEmpty.later.events).toBe(3);
    expect(earlierEmpty.relationship).toEqual({
      shared_artists: 0,
      new_artists: 2,
      past_artists: 0,
      overlap_percent: 0,
    });
    expect(earlierEmpty.leaders.every((l) => l.earlier_rank === null)).toBe(
      true,
    );

    // Mixed music + podcast rows across periods & per-event local day calculation
    let localCalls = 0;
    const wrappedAnalytics = {
      ...analytics,
      exploreData(f: ReturnType<typeof filters>) {
        const data = analytics.exploreData(f);
        return {
          ...data,
          local(ts: number) {
            localCalls++;
            return data.local(ts);
          },
        };
      },
    } as typeof analytics;

    const mixed = compare(
      wrappedAnalytics,
      filters('content=all'),
      '2025-01-01',
      '2025-01-31',
      '2025-05-01',
      '2025-05-31',
    );
    expect(mixed.earlier).toMatchObject({
      events: 4,
      measured_ms: 210000,
      measured_events: 4,
      active_days: 2,
    });
    expect(mixed.later).toMatchObject({
      events: 3,
      measured_ms: 240000,
      measured_events: 3,
      active_days: 2,
    });
    // Every row computes its local day: 4 earlier rows + 3 later rows = 7 calls
    expect(localCalls).toBe(7);

    const alpha = mixed.leaders.find((l) => l.name === 'Alpha');
    const beta = mixed.leaders.find((l) => l.name === 'Beta');
    const gamma = mixed.leaders.find((l) => l.name === 'Gamma');
    // Alpha had music in earlier and music+podcast in later -> music_artist false
    expect(alpha?.music_artist).toBe(false);
    // Beta had music+podcast in earlier and absent in later -> music_artist false
    expect(beta?.music_artist).toBe(false);
    // Gamma only had music in later -> music_artist true
    expect(gamma?.music_artist).toBe(true);

    // Null ms_played and pre-epoch / bucket-zero timestamps via synthetic exploreData
    const makeRow = (
      id: number,
      occurred_at: number,
      artist: string,
      ms_played: number | null,
      content_type: 'music' | 'podcast' = 'music',
    ) =>
      ({
        id,
        occurred_at,
        artist,
        artist_key: artist.toLowerCase(),
        ms_played,
        content_type,
      }) as unknown as ReturnType<typeof analytics.exploreData>['rows'][number];

    let syntheticLocalCalls = 0;
    const syntheticAnalytics = {
      exploreData(f: ReturnType<typeof filters>) {
        const isEarlier = f.from === '1969-12-31';
        const rows = isEarlier
          ? [
              makeRow(1, -60_000, 'PreEpoch', null),
              makeRow(2, 0, 'EpochZero', 1000),
              makeRow(3, 60_000, 'EpochZero', null),
            ]
          : [makeRow(4, 86_400_000, 'EpochZero', 2500)];
        return {
          rows,
          statisticalAll: rows,
          local(ts: number) {
            syntheticLocalCalls++;
            const day = new Date(ts).toISOString().slice(0, 10);
            return { day, hour: 0 };
          },
          resolveArtist(row: (typeof rows)[number]) {
            return {
              key: row.artist_key!,
              name: row.artist!,
            };
          },
        };
      },
    } as unknown as typeof analytics;

    const synthetic = compare(
      syntheticAnalytics,
      filters(),
      '1969-12-31',
      '1970-01-01',
      '1970-01-02',
      '1970-01-02',
    );
    expect(synthetic.earlier).toMatchObject({
      events: 3,
      measured_ms: 1000,
      measured_events: 1,
      active_days: 2,
    });
    expect(synthetic.later).toMatchObject({
      events: 1,
      measured_ms: 2500,
      measured_events: 1,
      active_days: 1,
    });
    // Every row computes its local day: 3 earlier rows + 1 later row = 4 calls
    expect(syntheticLocalCalls).toBe(4);
  } finally {
    db.close();
  }
});

test('compare preserves exact rank ties and topK leader tie-breaking across >30 artists', () => {
  const db = openDatabase(':memory:');
  try {
    const makeRow = (
      id: number,
      occurred_at: number,
      key: string,
      name: string,
    ) =>
      ({
        id,
        occurred_at,
        artist: name,
        artist_key: key,
        ms_played: 120000,
        content_type: 'music',
      }) as unknown as ReturnType<
        ReturnType<typeof createAnalytics>['exploreData']
      >['rows'][number];

    const earlierRows: ReturnType<typeof makeRow>[] = [];
    const laterRows: ReturnType<typeof makeRow>[] = [];
    let nextId = 1;
    const addPlays = (
      target: ReturnType<typeof makeRow>[],
      ts: number,
      key: string,
      name: string,
      count: number,
    ) => {
      for (let i = 0; i < count; i++) {
        target.push(makeRow(nextId++, ts + i * 1000, key, name));
      }
    };

    const tEarly = Date.parse('2025-01-10T12:00:00Z');
    const tLate = Date.parse('2025-06-10T12:00:00Z');

    // Top |change| = 5 tie:
    // - SurgeHigh: 2 -> 7 (change +5, later 7)
    // - SurgeLow:  0 -> 5 (change +5, later 5)
    // - DropFive:  5 -> 0 (change -5, later 0)
    addPlays(earlierRows, tEarly, 'surge-high', 'SurgeHigh', 2);
    addPlays(laterRows, tLate, 'surge-high', 'SurgeHigh', 7);
    addPlays(laterRows, tLate, 'surge-low', 'SurgeLow', 5);
    addPlays(earlierRows, tEarly, 'drop-five', 'DropFive', 5);

    // Same |change| = 3 and same later = 3, tie-broken by name.localeCompare:
    addPlays(laterRows, tLate, 'tie-b', 'Beta Tie', 3);
    addPlays(laterRows, tLate, 'tie-a', 'Alpha Tie', 3);

    // Rank stability when two keys have identical count AND localeCompare === 0 (NFC vs NFD):
    const nfcKey = '\u00e9-artist';
    const nfdKey = 'e\u0301-artist';
    expect(nfcKey.localeCompare(nfdKey)).toBe(0);
    addPlays(earlierRows, tEarly, nfcKey, 'NFC Artist', 4);
    addPlays(earlierRows, tEarly, nfdKey, 'NFD Artist', 4);

    // 35 additional artists with |change| = 1 to exceed the 30-leader cap
    for (let i = 0; i < 35; i++) {
      const padded = String(i).padStart(2, '0');
      addPlays(earlierRows, tEarly, `extra-${padded}`, `Extra ${padded}`, 2);
      addPlays(laterRows, tLate, `extra-${padded}`, `Extra ${padded}`, 1);
    }

    const syntheticAnalytics = {
      exploreData(f: ReturnType<typeof filters>) {
        const rows = f.from === '2025-01-01' ? earlierRows : laterRows;
        return {
          rows,
          statisticalAll: rows,
          local(ts: number) {
            return { day: new Date(ts).toISOString().slice(0, 10), hour: 12 };
          },
          resolveArtist(row: (typeof rows)[number]) {
            return {
              key: row.artist_key!,
              name: row.artist!,
            };
          },
        };
      },
    } as unknown as ReturnType<typeof createAnalytics>;

    const result = compare(
      syntheticAnalytics,
      filters(),
      '2025-01-01',
      '2025-01-31',
      '2025-06-01',
      '2025-06-30',
    );

    expect(result.leaders).toHaveLength(30);
    // Leader ordering: |change| desc, then later desc, then name.localeCompare asc
    expect(result.leaders.slice(0, 7).map((l) => l.name)).toEqual([
      'SurgeHigh',
      'SurgeLow',
      'DropFive',
      'NFC Artist',
      'NFD Artist',
      'Alpha Tie',
      'Beta Tie',
    ]);

    // Verify exact 1-based ranks in earlier period:
    // DropFive (5) -> rank 1
    // NFC Artist (4, inserted first) -> rank 2
    // NFD Artist (4, inserted second, localeCompare === 0) -> rank 3
    // 35 Extra artists + SurgeHigh all have count 2; 'extra-00'..'extra-34' sort before 'surge-high'
    // -> SurgeHigh earlier_rank = 3 + 35 + 1 = 39
    expect(
      result.leaders.find((l) => l.name === 'DropFive')?.earlier_rank,
    ).toBe(1);
    expect(result.leaders.find((l) => l.name === 'DropFive')?.later_rank).toBe(
      null,
    );
    expect(
      result.leaders.find((l) => l.name === 'NFC Artist')?.earlier_rank,
    ).toBe(2);
    expect(
      result.leaders.find((l) => l.name === 'NFD Artist')?.earlier_rank,
    ).toBe(3);
    expect(
      result.leaders.find((l) => l.name === 'SurgeHigh')?.earlier_rank,
    ).toBe(39);
    expect(result.leaders.find((l) => l.name === 'SurgeHigh')?.later_rank).toBe(
      1,
    );
    expect(
      result.leaders.find((l) => l.name === 'SurgeLow')?.earlier_rank,
    ).toBe(null);
    expect(result.leaders.find((l) => l.name === 'SurgeLow')?.later_rank).toBe(
      2,
    );
    // In later period: SurgeHigh(7)=1, SurgeLow(5)=2, tie-a(3)=3, tie-b(3)=4
    expect(result.leaders.find((l) => l.name === 'Alpha Tie')?.later_rank).toBe(
      3,
    );
    expect(result.leaders.find((l) => l.name === 'Beta Tie')?.later_rank).toBe(
      4,
    );
  } finally {
    db.close();
  }
});

test('compare counts two active days when two events in the same 15-minute UTC bucket straddle local midnight', () => {
  const db = openDatabase(':memory:');
  try {
    // Pacific/Kiritimati in 1970 had UTC-10:40, so local midnight on 1970-01-02 fell at
    // 1970-01-02T10:40:00Z, inside the UTC 15-minute bucket [10:30:00Z, 10:45:00Z).
    const beforeKiritimatiMidnight = '1970-01-02T10:35:00Z';
    const afterKiritimatiMidnight = '1970-01-02T10:42:00Z';
    expect(Math.floor(Date.parse(beforeKiritimatiMidnight) / 900_000)).toBe(
      Math.floor(Date.parse(afterKiritimatiMidnight) / 900_000),
    );

    importHistory(db, 'kiritimati-1970.json', [
      ext(beforeKiritimatiMidnight, 'Before Midnight', 'Alpha'),
      ext(afterKiritimatiMidnight, 'After Midnight', 'Alpha'),
    ]);

    const explore = createExplore(db, createAnalytics(db));
    const kiritimati = explore.compare(
      filters('timezone=Pacific/Kiritimati'),
      '1970-01-01',
      '1970-01-02',
      '1970-01-03',
      '1970-01-04',
    );
    expect(kiritimati.earlier.events).toBe(2);
    expect(kiritimati.earlier.active_days).toBe(2);

    // Africa/Monrovia (Liberia) in 1970 had UTC-00:44:30, so local midnight on 1970-01-01
    // fell at 1970-01-01T00:44:30Z, inside the UTC 15-minute bucket [00:30:00Z, 00:45:00Z).
    const beforeLiberiaMidnight = Date.parse('1970-01-01T00:40:00Z');
    const afterLiberiaMidnight = Date.parse('1970-01-01T00:44:45Z');
    expect(Math.floor(beforeLiberiaMidnight / 900_000)).toBe(
      Math.floor(afterLiberiaMidnight / 900_000),
    );

    const monroviaDay = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Monrovia',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    expect(monroviaDay.format(beforeLiberiaMidnight)).toBe('1969-12-31');
    expect(monroviaDay.format(afterLiberiaMidnight)).toBe('1970-01-01');

    const rows = [
      {
        id: 1,
        occurred_at: beforeLiberiaMidnight,
        artist: 'Alpha',
        artist_key: 'alpha',
        ms_played: 120000,
        content_type: 'music' as const,
      },
      {
        id: 2,
        occurred_at: afterLiberiaMidnight,
        artist: 'Alpha',
        artist_key: 'alpha',
        ms_played: 120000,
        content_type: 'music' as const,
      },
    ] as unknown as ReturnType<
      ReturnType<typeof createAnalytics>['exploreData']
    >['rows'];

    const syntheticAnalytics = {
      exploreData(f: ReturnType<typeof filters>) {
        const periodRows = f.from === '1969-12-31' ? rows : [];
        return {
          rows: periodRows,
          statisticalAll: periodRows,
          local(ts: number) {
            return { day: monroviaDay.format(ts), hour: 0 };
          },
          resolveArtist(row: (typeof rows)[number]) {
            return {
              key: row.artist_key!,
              name: row.artist!,
            };
          },
        };
      },
    } as unknown as ReturnType<typeof createAnalytics>;

    const liberia = compare(
      syntheticAnalytics,
      filters('timezone=Africa/Monrovia'),
      '1969-12-31',
      '1970-01-01',
      '1970-01-02',
      '1970-01-03',
    );
    expect(liberia.earlier.events).toBe(2);
    expect(liberia.earlier.active_days).toBe(2);
  } finally {
    db.close();
  }
});
