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
      earlier_artists: 1,
      later_artists: 1,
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

      const badRes = await app.handle(
        new Request(
          'http://127.0.0.1:3005/api/explore/coverage?timezone=UTC&compact=bad',
        ),
      );
      expect(badRes.status).toBe(400);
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
    });
    expect(context.fields.shuffle.values[0].name).toBe('Yes');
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
