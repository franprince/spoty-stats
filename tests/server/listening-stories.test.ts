import { deepStrictEqual } from 'node:assert';
import { expect, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { createArtists, artistProfileMap } from '../../src/server/artists';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
  createListeningStoriesOrigins,
  selectTurningPointIndices,
} from '../../src/server/listening-stories';
import { listEraNames } from '../../src/server/listening-stories-eras';
import { createStoryArtwork } from '../../src/server/story-artwork';
import {
  createFavoriteStories,
  extractFavoriteStoryEvents,
} from '../../src/server/favorite-stories';
import { favoriteTimelines } from '../../src/server/listening-stories-favorites';
import {
  expandFavoriteTimeline,
  favoriteKinds,
  favoriteMetrics,
} from '../../src/shared/listening-stories-favorites';
import { importHistory, exportBackup } from '../../src/server/importer';
import {
  saveArtistOrigin,
  listArtistOrigins,
} from '../../src/server/listening-stories-origins';
import {
  createCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { genreAllocator } from '../../src/server/genre-attribution';
import {
  add,
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  topValues,
  values as mapValues,
  windowMonths,
  type Values,
} from '../../src/server/story-values';
import { createApp } from '../../src/server/http';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { filters as filter } from './fixtures/database';
const event = (day: string, artist = 'Alpha', minute = 0) => ({
  ts: day + `T10:${String(minute).padStart(2, '0')}:00Z`,
  ms_played: 120000,
  master_metadata_track_name: artist + ' song',
  master_metadata_album_artist_name: artist,
  spotify_track_uri: 'spotify:track:' + artist,
  skipped: false,
  conn_country: 'JP',
});
test('landscapes expand missing calendar months and conserve events; origins never use listener country', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-03-31', 'Beta'),
    ]);
    const analytics = createAnalytics(db);
    const stories = createListeningStories(db, analytics)(filter());
    const origins = createListeningStoriesOrigins(db, analytics)(filter());
    expect(stories.months.map((m) => m.month)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
    ]);
    expect(stories.months[1].supported).toBe(false);
    expect('origins' in stories).toBe(false);
    expect(origins.origins.unknown_events).toBe(2);
    expect(origins.origins.countries.map((c) => c.key)).toEqual(['unknown']);
    expect(stories.turning_points).toEqual([]);
    for (const m of stories.months.filter((m) => m.events)) {
      expect(m.artists.reduce((n, v) => n + v.share, 0)).toBeCloseTo(1);
      expect(m.genres.reduce((n, v) => n + v.share, 0)).toBeCloseTo(1);
    }
  } finally {
    db.close();
  }
});
test('sourced origins validate ISO codes and URL, survive backup, and split country allocations', () => {
  const db = openDatabase(':memory:'),
    restored = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2025-01-01')]);
    const origin = {
      artist_key: 'alpha',
      countries: ['AR', 'GB'],
      meaning: 'formation',
      source_url: 'https://example.org/artist',
      note: 'Formed across two countries.',
    };
    saveArtistOrigin(db, origin);
    expect(() =>
      saveArtistOrigin(db, { ...origin, countries: ['ZZ'] }),
    ).toThrow();
    expect(() =>
      saveArtistOrigin(db, { ...origin, source_url: 'javascript:alert(1)' }),
    ).toThrow();
    const origins = createListeningStoriesOrigins(
      db,
      createAnalytics(db),
    )(filter());
    expect(origins.origins.countries.map((c) => c.events)).toEqual([0.5, 0.5]);
    expect(origins.origins.countries.every((c) => c.artist_count === 1)).toBe(
      true,
    );
    importHistory(restored, 'archive.json', exportBackup(db));
    expect(listArtistOrigins(restored)).toEqual(listArtistOrigins(db));
    const bad = exportBackup(db);
    bad.artist_origins.push({ ...bad.artist_origins[0] });
    expect(() => importHistory(restored, 'bad.json', bad)).toThrow();
  } finally {
    db.close();
    restored.close();
  }
});
test('genre tags split events while unclassified history stays Unknown', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
    ]);
    mergeCatalog(
      db,
      'artist',
      'A'.repeat(22),
      {
        name: 'Alpha',
        artist: 'Alpha',
        album: null,
        album_id: null,
        image: null,
        genres: ['rock', 'pop'],
        release_date: null,
        recovered_at: new Date().toISOString(),
      },
      'spotify-api',
    );
    const result = createListeningStories(db, createAnalytics(db))(filter());
    const m = result.months[0];
    expect(m.genre_coverage).toBe(0.5);
    expect(m.genres.find((v) => v.key === 'genre:rock')?.share).toBe(0.25);
    expect(m.genres.find((v) => v.key === 'unknown')?.share).toBe(0.5);
  } finally {
    db.close();
  }
});
test('turning evidence requires three preceding months, later gaps withhold persistence', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    for (let month = 1; month <= 7; month++) {
      if (month === 6) continue;
      const end = new Date(Date.UTC(2025, month, 0)).getUTCDate();
      for (let day = 1; day <= end; day++)
        for (let n = 0; n < 2; n++)
          rows.push(
            event(
              `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
              month < 4 ? 'Alpha' : 'Beta',
              n,
            ),
          );
    }
    importHistory(db, 'a.json', rows);
    const result = createListeningStories(db, createAnalytics(db))(filter());
    const point = result.turning_points.find((p) => p.month === '2025-04');
    expect(point?.distance).toBe(1);
    expect(point?.persistence).toBe('not enough later history');
    expect(
      point?.checkpoints.find((c) => c.months_after === 3)?.supported,
    ).toBe(false);
    expect(point?.genre_distance).toBeNull();
  } finally {
    db.close();
  }
});
test('favorite ties remain co-leaders and first recorded comes from eligible archive history', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    for (let day = 1; day <= 31; day++)
      for (const artist of ['Alpha', 'Beta'])
        rows.push(
          event(
            `2025-01-${String(day).padStart(2, '0')}`,
            artist,
            artist === 'Alpha' ? 0 : 1,
          ),
        );
    importHistory(db, 'a.json', rows);
    const timeline = expandFavoriteTimeline(
      createFavoriteStories(db, createAnalytics(db))(
        filter(),
        'artist',
        'events',
      ),
    );
    const last = timeline.windows.at(-1)!;
    expect(last.supported).toBe(true);
    expect(last.leaders).toEqual(['alpha', 'beta']);
    expect(last.ranks.map((r) => r.rank)).toEqual([1, 1]);
    expect(last.ranks.every((r) => r.first_recorded === '2025-01-01')).toBe(
      true,
    );
    expect(timeline.moments.some((m) => m.type === 'long reign')).toBe(false);
  } finally {
    db.close();
  }
});
test('story routes inherit authenticated owner and cross-origin mutation protection', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const get = await app.handle(
      new Request('http://localhost:3001/api/listening-stories?range=all'),
    );
    expect(get.status).toBe(200);
    const post = await app.handle(
      new Request('http://localhost:3001/api/artist-origins', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }),
    );
    expect(post.status).toBe(403);
  } finally {
    db.close();
  }
});

test('multi-credit genres retain unresolved fractions and expose contributing archive artists', () => {
  const db = openDatabase(':memory:');
  try {
    const trackId = 'T'.repeat(22),
      artistId = 'A'.repeat(22),
      otherId = 'B'.repeat(22);
    importHistory(db, 'credits.json', [
      { ...event('2025-01-01'), spotify_track_uri: 'spotify:track:' + trackId },
    ]);
    mergeCatalog(
      db,
      'track',
      trackId,
      {
        name: 'Alpha song',
        artist: 'Alpha',
        artists: [
          { id: artistId, name: 'Alpha' },
          { id: otherId, name: 'Other' },
        ],
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      artistId,
      { name: 'Alpha', artist: 'Alpha', genres: ['rock', 'pop'] },
      'spotify-api',
    );
    const month = createListeningStories(db, createAnalytics(db))(filter())
      .months[0];
    expect(month.genres.find((g) => g.key === 'unknown')?.events).toBe(0.5);
    expect(month.genres.find((g) => g.key === 'genre:rock')?.events).toBe(0.25);
    expect(month.genre_artists['genre:rock']).toEqual([
      {
        key: 'alpha',
        name: 'Alpha',
        events: 0.25,
        measured_ms: 30000,
        share: 0.25,
      },
    ]);
  } finally {
    db.close();
  }
});

test('supported sustained artist shift remains bounded by latest evidence', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    for (let month = 1; month <= 7; month++) {
      const end = new Date(Date.UTC(2025, month, 0)).getUTCDate();
      for (let day = 1; day <= end; day++)
        for (let n = 0; n < 2; n++)
          rows.push(
            event(
              `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
              month < 4 ? 'Alpha' : 'Beta',
              n,
            ),
          );
    }
    importHistory(db, 'sustained.json', rows);
    const result = createListeningStories(db, createAnalytics(db))(filter());
    const point = result.turning_points.find((p) => p.month === '2025-04');
    expect(point?.persistence).toBe('sustained shift');
    expect(point?.sustained_through).toBe('2025-07');
    expect(
      point?.checkpoints.find((c) => c.months_after === 6)?.supported,
    ).toBe(false);
  } finally {
    db.close();
  }
});

test('owner era names persist through backup and invalidate aggregate cache', async () => {
  const db = openDatabase(':memory:'),
    restored = openDatabase(':memory:');
  try {
    const { saveEraName, deleteEraName } =
      await import('../../src/server/listening-stories-eras');
    const stories = createListeningStories(db, createAnalytics(db));
    expect(stories(filter()).era_names).toEqual([]);
    saveEraName(db, { month: '2025-04', name: 'Spring discoveries' });
    expect(stories(filter()).era_names[0]?.name).toBe('Spring discoveries');
    importHistory(restored, 'eras.json', exportBackup(db));
    expect(
      createListeningStories(restored, createAnalytics(restored))(filter())
        .era_names[0]?.name,
    ).toBe('Spring discoveries');
    expect(() => saveEraName(db, { month: '2025-13', name: 'bad' })).toThrow();
    deleteEraName(db, '2025-04');
    expect(stories(filter()).era_names).toEqual([]);
  } finally {
    db.close();
    restored.close();
  }
});

test('Other genre contributors combine an artist’s fractional allocations across omitted tags', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'many-tags.json', [event('2025-01-01')]);
    mergeCatalog(
      db,
      'artist',
      'A'.repeat(22),
      {
        name: 'Alpha',
        artist: 'Alpha',
        genres: Array.from({ length: 10 }, (_, i) => 'tag ' + i),
      },
      'spotify-api',
    );
    const analytics = createAnalytics(db);
    const month = createListeningStories(db, analytics)(filter()).months[0];
    const other = month.genres.find((genre) => genre.key === 'other')!;
    expect(other.events).toBeCloseTo(0.2);
    expect(month.genre_artists.other).toBeUndefined();
    const otherArtists = createListeningStoriesGenreArtists(db, analytics)(
      filter(),
      'other',
    ).months['2025-01'];
    expect(otherArtists).toHaveLength(1);
    expect(otherArtists[0]).toMatchObject({
      key: 'alpha',
      name: 'Alpha',
    });
    expect(otherArtists[0].events).toBeCloseTo(other.events);
  } finally {
    db.close();
  }
});

test('v8 backups missing era names fail before importing any records', () => {
  const source = openDatabase(':memory:'),
    destination = openDatabase(':memory:');
  try {
    importHistory(source, 'source.json', [event('2025-01-01')]);
    importHistory(destination, 'existing.json', [
      event('2025-02-01', 'Existing'),
    ]);
    const before = exportBackup(destination);
    const invalid: Record<string, unknown> = { ...exportBackup(source) };
    delete invalid.era_names;
    expect(() =>
      importHistory(destination, 'incomplete-v8.json', invalid),
    ).toThrow('Unsupported or incomplete archive backup.');
    const after = exportBackup(destination);
    expect(after.observations).toEqual(before.observations);
    expect(after.imports).toEqual(before.imports);
    expect(after.era_names).toEqual(before.era_names);
  } finally {
    source.close();
    destination.close();
  }
});

test('stories output is stable across the shared-module extraction', () => {
  const db = openDatabase(':memory:');
  try {
    const trackId = 'S'.repeat(22);
    const alpha = (day: string) => ({
      ...event(day),
      spotify_track_uri: 'spotify:track:' + trackId,
      master_metadata_album_album_name: 'First',
    });
    importHistory(db, 'a.json', [
      alpha('2025-01-02'),
      { ...event('2025-01-03', 'Beta'), master_metadata_album_album_name: 'B' },
      event('2025-02-10', 'Beta'),
      alpha('2025-03-31'),
    ]);
    mergeCatalog(
      db,
      'track',
      trackId,
      {
        name: 'Alpha song',
        artist: 'Alpha',
        album: 'First',
        image: 'https://i.scdn.co/image/alpha',
      },
      'spotify-api',
    );
    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.parse('2025-04-01'),
      false,
    )(filter());
    // Favorites, origins and full genre contributors left this answer for their
    // own requests. Put back together they must still match the recorded snapshot.
    expect('favorites' in stories).toBe(false);
    expect('origins' in stories).toBe(false);
    expect(
      Object.keys(stories.media!).some((k) => k.startsWith('track:')),
    ).toBe(false);
    const favorite = createFavoriteStories(db, analytics);
    const parts = favoriteKinds.flatMap((kind) =>
      favoriteMetrics.map((metric) => favorite(filter(), kind, metric)),
    );
    const originsPart = createListeningStoriesOrigins(db, analytics)(filter());
    const genreArtistsPart = createListeningStoriesGenreArtists(db, analytics);
    const unknownByMonth = genreArtistsPart(filter(), 'unknown').months ?? {};
    const otherByMonth = genreArtistsPart(filter(), 'other').months ?? {};
    const originMonthByKey = new Map(
      originsPart.months.map((m) => [m.month, m]),
    );
    expect(
      JSON.parse(
        JSON.stringify({
          ...stories,
          months: stories.months.map((m) => {
            const originMonth = originMonthByKey.get(m.month)!;
            return {
              ...m,
              countries: originMonth.countries,
              origin_coverage: originMonth.origin_coverage,
              genre_artists: {
                ...m.genre_artists,
                ...(unknownByMonth[m.month]
                  ? { unknown: unknownByMonth[m.month] }
                  : {}),
                other: otherByMonth[m.month] ?? [],
              },
            };
          }),
          origins: originsPart.origins,
          media: Object.assign({}, stories.media, ...parts.map((p) => p.media)),
          favorites: parts.map(expandFavoriteTimeline),
          revision: 'x',
        }),
      ),
    ).toMatchSnapshot();
  } finally {
    db.close();
  }
});

test('each favorites request is one timeline whose parts add up to the full ranking', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // Thirteen artists tie every day, so more share the lead than a window lists.
    for (let day = 1; day <= 60; day++) {
      const date = new Date(Date.UTC(2025, 0, day)).toISOString().slice(0, 10);
      for (let n = 0; n < 13; n++)
        rows.push(event(date, 'Tied ' + String(n).padStart(2, '0'), n));
      if (day > 30)
        for (let n = 13; n < 17; n++) rows.push(event(date, 'New', n));
    }
    importHistory(db, 'ties.json', rows);
    const analytics = createAnalytics(db);
    const source = extractFavoriteStoryEvents(
      analytics.exploreData(filter()),
      filter(),
    );
    const whole = favoriteTimelines(source.events, source.firstRecorded);
    expect(whole).toHaveLength(4);
    const favorite = createFavoriteStories(db, analytics);
    for (const expected of whole) {
      const part = favorite(filter(), expected.kind, expected.metric);
      expect(expandFavoriteTimeline(part)).toEqual(expected);
      // Names and first recorded days are sent once, not in every window.
      expect(part.entities.length).toBe(
        new Set(part.entities.map(([key, name]) => key + '\u0000' + name)).size,
      );
      expect(
        part.windows.every((w) => w.ranks.every((r) => r.length === 4)),
      ).toBe(true);
      expect(Object.keys(part.media).sort()).toEqual(
        [
          ...new Set(part.entities.map(([key]) => expected.kind + ':' + key)),
        ].sort(),
      );
    }
    const artists = favorite(filter(), 'artist', 'events');
    const early = artists.windows.find((w) => w.to === '2025-01-29')!;
    expect(early.ranks).toHaveLength(12);
    expect(early.leaders).toHaveLength(13);
    // Once one artist leads alone the leader follows from the ranking itself.
    expect(artists.windows.at(-1)!.leaders).toBeUndefined();
    expect(expandFavoriteTimeline(artists).windows.at(-1)!.leaders).toEqual([
      'new',
    ]);
    expect(artists.entities.find(([key]) => key === 'new')).toEqual([
      'new',
      'New',
      '2025-01-31',
    ]);
  } finally {
    db.close();
  }
});

test('favorites requests validate the kind and measure and default to the opening timeline', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2025-01-01')]);
    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const get = (query: string) =>
      app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/favorites?range=all' +
            query,
        ),
      );
    const opening = await get('');
    expect(opening.status).toBe(200);
    expect(await opening.json()).toMatchObject({
      kind: 'artist',
      metric: 'events',
      entities: [['alpha', 'Alpha', '2025-01-01']],
    });
    const tracks = await (await get('&kind=track&metric=hours')).json();
    expect(tracks).toMatchObject({ kind: 'track', metric: 'hours' });
    expect(tracks.windows[0].ranks[0]).toEqual([0, 1, 120000, 1]);
    for (const query of [
      '&kind=album',
      '&metric=share',
      '&kind=',
      '&metric=',
    ]) {
      const invalid = await get(query);
      expect(invalid.status).toBe(400);
      expect((await invalid.json()).error).toMatch(/^Invalid favorites/);
    }
    app.close();
  } finally {
    db.close();
  }
});

test('artist-origins/artists searches beyond top 500, preserves canonical artist groups, joins saved origins, and clamps limit', async () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // Create 520 distinct artists: Artist 001..518 with 2 plays each, plus two
    // lower-ranked artists (1 play each) and two grouped variants.
    for (let i = 1; i <= 518; i++) {
      const name = `Archive Artist ${String(i).padStart(3, '0')}`;
      const day = `2025-01-${String((i % 28) + 1).padStart(2, '0')}`;
      rows.push(event(day, name, i % 59));
      rows.push(event(day, name, (i + 1) % 59));
    }
    rows.push(event('2025-01-15', 'Deep Cut Rarities', 1));
    rows.push(event('2025-01-16', 'Alias One', 2));
    rows.push(event('2025-01-17', 'Alias Two', 3));
    importHistory(db, 'many.json', rows);

    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const artistsRes = await (
      await app.handle(
        new Request('http://localhost:3001/api/artists?search=alias'),
      )
    ).json();
    const groupRes = await app.handle(
      new Request('http://localhost:3001/api/artist-groups', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:3001',
        },
        body: JSON.stringify({
          key: 'alias one',
          revision: artistsRes.revision,
          name: 'Canonical Alias',
          members: ['alias one', 'alias two'],
        }),
      }),
    );
    expect(groupRes.status).toBe(200);
    const { key: groupKey } = (await groupRes.json()) as { key: string };
    expect(groupKey).toMatch(/^artist-group:/);

    saveArtistOrigin(db, {
      artist_key: groupKey,
      countries: ['AR', 'ES'],
      meaning: 'origin',
      source_url: 'https://example.org/canonical-alias',
      note: 'Grouped canonical artist',
    });

    // Main listening-stories origins payload remains capped at 500 artists.
    const originsPayload = createListeningStoriesOrigins(
      db,
      createAnalytics(db),
    )(filter());
    expect(originsPayload.origins.artists).toHaveLength(500);
    expect(
      originsPayload.origins.artists.some((a) => a.key === 'deep cut rarities'),
    ).toBe(false);

    // Search finds artist ranked beyond 500.
    const deepRes = await app.handle(
      new Request(
        'http://localhost:3001/api/artist-origins/artists?q=deep%20cut',
      ),
    );
    expect(deepRes.status).toBe(200);
    const deepBody = (await deepRes.json()) as {
      total: number;
      archive_total: number;
      artists: {
        key: string;
        name: string;
        count: number;
        ms: number;
        rank: number;
        origin?: { countries: string[] };
      }[];
    };
    expect(deepBody.archive_total).toBe(520);
    expect(deepBody.total).toBe(1);
    expect(deepBody.artists[0]).toMatchObject({
      key: 'deep cut rarities',
      name: 'Deep Cut Rarities',
      count: 1,
      ms: 120000,
    });
    expect(deepBody.artists[0].rank).toBeGreaterThan(500);

    // Search resolves canonical group key, aggregates member plays, and joins saved origin.
    const groupSearch = await (
      await app.handle(
        new Request(
          'http://localhost:3001/api/artist-origins/artists?q=canonical',
        ),
      )
    ).json();
    expect(groupSearch.total).toBe(1);
    expect(groupSearch.artists[0]).toMatchObject({
      key: groupKey,
      name: 'Canonical Alias',
      count: 2,
      ms: 240000,
      origin: {
        artist_key: groupKey,
        countries: ['AR', 'ES'],
      },
    });

    // Default limit is 50; limit > 100 is clamped to 100; limit < 1 is clamped to 1.
    const defaultPage = await (
      await app.handle(
        new Request('http://localhost:3001/api/artist-origins/artists'),
      )
    ).json();
    expect(defaultPage.total).toBe(520);
    expect(defaultPage.artists).toHaveLength(50);

    const cappedPage = await (
      await app.handle(
        new Request(
          'http://localhost:3001/api/artist-origins/artists?limit=500',
        ),
      )
    ).json();
    expect(cappedPage.artists).toHaveLength(100);

    const minPage = await (
      await app.handle(
        new Request('http://localhost:3001/api/artist-origins/artists?limit=0'),
      )
    ).json();
    expect(minPage.artists).toHaveLength(1);

    app.close();
  } finally {
    db.close();
  }
});

test('artist-origins/artists is an analytics calculation with a canonical cache key that a saved origin invalidates', async () => {
  const base = 'http://localhost:3001';
  const key = (path: string) => calculationFor(new URL(path, base))!;
  const search = '/api/artist-origins/artists';
  // q is normalized, limit clamped and content fixed to music in the key.
  const canonical = key(`${search}?range=all&timezone=UTC&q=Deep&limit=5`);
  expect(canonical.kind).toBe(search);
  expect(canonical.catalog).toBe(true);
  for (const variant of [
    `${search}?timezone=UTC&range=all&q=%20%20deep%20&limit=5`,
    `${search}?range=all&timezone=UTC&q=DEEP&limit=5.9&content=podcast`,
  ])
    expect(key(variant).query).toBe(canonical.query);
  expect(new URLSearchParams(canonical.query).get('content')).toBe('music');
  expect(key(`${search}?range=all&q=deeper&limit=5`).query).not.toBe(
    canonical.query,
  );
  for (const [limit, expected] of [
    ['', '50'],
    ['abc', '50'],
    ['0', '1'],
    ['-4', '1'],
    ['101', '100'],
    ['1e9', '100'],
  ])
    expect(
      new URLSearchParams(key(`${search}?limit=${limit}`).query).get('limit'),
    ).toBe(expected);
  expect(new URLSearchParams(key(search).query).has('q')).toBe(false);

  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01', 'Deep Cut'),
      event('2025-01-02', 'Deep Cut', 1),
      event('2025-01-03', 'Other'),
    ]);
    const app = createApp(db, { publicUrl: base });
    const get = (query: string) =>
      app.handle(
        new Request(`${base}${search}?range=all&timezone=UTC${query}`),
      );

    const cold = await get('&q=deep');
    expect(cold.status).toBe(200);
    expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
    const revision = cold.headers.get('X-Analytics-Revision');
    const storiesRevision = cold.headers.get('X-Analytics-Stories-Revision');
    expect(storiesRevision).toBe('0');
    expect(await cold.json()).toEqual({
      total: 1,
      archive_total: 2,
      artists: [
        { key: 'deep cut', name: 'Deep Cut', count: 2, ms: 240000, rank: 1 },
      ],
    });
    // A differently spelled but equivalent query is served from the cache.
    const warm = await get('&q=%20DEEP%20&content=podcast');
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');

    // Saving an origin bumps stories_revision without bumping global revision,
    // so the next read recalculates while unrelated endpoints stay warm.
    saveArtistOrigin(db, {
      artist_key: 'deep cut',
      countries: ['AR'],
      meaning: 'origin',
      source_url: 'https://example.org/deep-cut',
      note: '',
    });
    const fresh = await get('&q=deep');
    expect(fresh.headers.get('X-Analytics-Cache')).toBe('miss');
    expect(fresh.headers.get('X-Analytics-Revision')).toBe(revision);
    expect(fresh.headers.get('X-Analytics-Stories-Revision')).not.toBe(
      storiesRevision,
    );
    expect((await fresh.json()).artists[0].origin).toMatchObject({
      artist_key: 'deep cut',
      countries: ['AR'],
    });

    // Filters are still validated before any calculation.
    const invalid = await app.handle(
      new Request(`${base}${search}?range=all&timezone=Not/AZone&q=deep`),
    );
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe('Invalid timezone.');
    app.close();
  } finally {
    db.close();
  }
});

test('mixed solo and multi-credit tracks keep genre_artists and genre=other consistent across single and all-month lookups', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'F');
    mergeCatalog(
      db,
      'artist',
      id(1),
      { name: 'Lead Artist', genres: ['rock', 'dream pop'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      id(2),
      { name: 'Guest Artist', genres: ['jazz', 'shoegaze'] },
      'spotify-api',
    );
    for (let i = 0; i < 8; i++) {
      mergeCatalog(
        db,
        'artist',
        id(10 + i),
        { name: `Top ${i}`, genres: [`top-genre-${i}`] },
        'spotify-api',
      );
    }
    const collabUri = 'spotify:track:' + 'C'.repeat(21) + '1';
    mergeCatalog(
      db,
      'track',
      'C'.repeat(21) + '1',
      {
        name: 'Joint Track',
        artist: 'Lead Artist',
        artists: [
          { id: id(1), name: 'Lead Artist' },
          { id: id(2), name: 'Guest Artist' },
        ],
      },
      'spotify-api',
    );

    const rows = [];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 10; n++) {
        rows.push(event(`2025-01-0${(n % 9) + 1}`, `Top ${i}`, i * 5 + n));
      }
    }
    // Lead Artist plays 4 solo tracks (0.5 rock, 0.5 dream pop each) and
    // 2 collab tracks (0.25 rock, 0.25 dream pop, 0.25 jazz, 0.25 shoegaze each).
    for (let n = 0; n < 4; n++) {
      rows.push(event('2025-01-10', 'Lead Artist', n));
    }
    for (let n = 0; n < 2; n++) {
      rows.push({
        ts: `2025-01-11T10:0${n}:00Z`,
        ms_played: 120000,
        master_metadata_track_name: 'Joint Track',
        master_metadata_album_artist_name: 'Lead Artist',
        spotify_track_uri: collabUri,
        skipped: false,
        conn_country: 'JP',
      });
    }
    importHistory(db, 'mixed.json', rows);

    const analytics = createAnalytics(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2025, 2, 1),
      false,
    )(filter());
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);

    // Top 8 genres are top-genre-0..7; rock, dream pop, jazz, shoegaze all fold into Other.
    const otherAll = genreArtists(filter(), 'other');
    expect(otherAll.months['2025-01']).toEqual([
      {
        key: 'lead artist',
        name: 'Lead Artist',
        events: 6,
        measured_ms: 720000,
        share: 6 / 86,
      },
    ]);

    // Named genre lookup for rock reflects 4 * 0.5 + 2 * 0.25 = 2.5.
    const rockAll = genreArtists(filter(), 'genre:rock');
    expect(rockAll.months['2025-01']).toEqual([
      {
        key: 'lead artist',
        name: 'Lead Artist',
        events: 2.5,
        measured_ms: 300000,
        share: 2.5 / 86,
      },
    ]);

    // Collage genre_artists matches createListeningStoriesGenreArtists for every top visible genre.
    for (const [key, list] of Object.entries(stories.months[0].genre_artists)) {
      expect(genreArtists(filter(), key).months['2025-01'].slice(0, 3)).toEqual(
        list,
      );
    }
  } finally {
    db.close();
  }
});

test('turning-point distance guards zero-total maps, empty maps, and disjoint key sets', () => {
  const emptyMonth = (month: string) => ({
    month,
    events: 0,
    measured_ms: 0,
    supported: true,
    artists: new Map(),
  });
  const singleArtistMonth = (month: string, key: string, name: string) => ({
    month,
    events: 50,
    measured_ms: 50 * 120000,
    supported: true,
    artists: new Map([
      [
        key,
        {
          key,
          name,
          events: 50,
          measured_ms: 50 * 120000,
          share: 1,
          time_share: 1,
        },
      ],
    ]),
  });

  // All empty / zero-total months produce distance 0 (never NaN).
  expect(
    selectTurningPointIndices([
      emptyMonth('2025-01'),
      emptyMonth('2025-02'),
      emptyMonth('2025-03'),
      emptyMonth('2025-04'),
    ]),
  ).toEqual([]);

  // Zero-total preceding window vs populated month: TV distance = |1 - 0| / 2 = 0.5.
  const fromEmpty = selectTurningPointIndices([
    emptyMonth('2025-01'),
    emptyMonth('2025-02'),
    emptyMonth('2025-03'),
    singleArtistMonth('2025-04', 'alpha', 'Alpha'),
  ]);
  expect(fromEmpty).toHaveLength(1);
  expect(fromEmpty[0].month).toBe('2025-04');
  expect(fromEmpty[0].distance).toBe(0.5);

  // Populated preceding window vs empty/zero-total month: TV distance = |0 - 1| / 2 = 0.5.
  const toEmpty = selectTurningPointIndices([
    singleArtistMonth('2025-01', 'alpha', 'Alpha'),
    singleArtistMonth('2025-02', 'alpha', 'Alpha'),
    singleArtistMonth('2025-03', 'alpha', 'Alpha'),
    emptyMonth('2025-04'),
  ]);
  expect(toEmpty).toHaveLength(1);
  expect(toEmpty[0].month).toBe('2025-04');
  expect(toEmpty[0].distance).toBe(0.5);

  // Disjoint key sets: TV distance = (1 + 1) / 2 = 1.
  const disjoint = selectTurningPointIndices([
    singleArtistMonth('2025-01', 'alpha', 'Alpha'),
    singleArtistMonth('2025-02', 'alpha', 'Alpha'),
    singleArtistMonth('2025-03', 'alpha', 'Alpha'),
    singleArtistMonth('2025-04', 'beta', 'Beta'),
  ]);
  expect(disjoint).toHaveLength(1);
  expect(disjoint[0].month).toBe('2025-04');
  expect(disjoint[0].distance).toBe(1);
});

test('createListeningStories caches allocator/dense genre index across filter & timezone changes, bounds local lookups, and invalidates on stamp changes', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'A');
    const profileArtistId = id(999);
    mergeCatalog(
      db,
      'artist',
      id(1),
      {
        name: 'Artist 0',
        artist: 'Artist 0',
        genres: ['jazz', 'soul'],
        image: 'https://i.scdn.co/image/a0',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      id(2),
      {
        name: 'Artist 1',
        artist: 'Artist 1',
        genres: ['rock'],
        image: 'https://i.scdn.co/image/a1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      profileArtistId,
      {
        name: 'Artist 1 Profile',
        artist: 'Artist 1 Profile',
        genres: ['shoegaze'],
        image: 'https://i.scdn.co/image/profile999',
      },
      'spotify-api',
    );
    for (let a = 0; a < 2; a++) {
      ingestSpotifyCatalog(db, 'track', {
        id: id(100 + a),
        name: `Track ${a}`,
        artists: [{ id: id(a + 1), name: `Artist ${a}` }],
        album: {
          id: id(200 + a),
          name: `Album ${a}`,
          artists: [{ id: id(a + 1), name: `Artist ${a}` }],
        },
      });
    }

    // 480 plays across 10 days (every 30 minutes) spanning spring DST in America/New_York.
    const startMs = Date.UTC(2025, 2, 5, 0, 0, 0);
    const rows = Array.from({ length: 480 }, (_, i) => {
      const a = i % 2;
      return {
        ts: new Date(startMs + i * 30 * 60_000).toISOString(),
        ms_played: 180_000,
        master_metadata_track_name: `Track ${a}`,
        master_metadata_album_artist_name: `Artist ${a}`,
        master_metadata_album_album_name: `Album ${a}`,
        spotify_track_uri: `spotify:track:${id(100 + a)}`,
        skipped: false,
        conn_country: 'US',
      };
    });
    importHistory(db, 'cache-test.json', rows);

    const baseAnalytics = createAnalytics(db);
    let localCalls = 0;
    const spyAnalytics: ReturnType<typeof createAnalytics> = {
      ...baseAnalytics,
      exploreData: (f) => {
        const d = baseAnalytics.exploreData(f);
        const origLocal = d.local;
        return {
          ...d,
          local: (ts: number) => {
            localCalls++;
            return origLocal(ts);
          },
        };
      },
    };

    const catalog = createCatalog(db);
    let snapshotCalls = 0;
    let trackFindCalls = 0;
    const spyCatalog: ReturnType<typeof createCatalog> = {
      ...catalog,
      snapshot: () => {
        snapshotCalls++;
        const snap = catalog.snapshot();
        return {
          ...snap,
          find: (...args) => {
            if (args[0] === 'track') trackFindCalls++;
            return snap.find(...args);
          },
        };
      },
    };

    const stories = createListeningStories(
      db,
      spyAnalytics,
      () => Date.UTC(2025, 3, 1),
      false,
      spyCatalog,
    );

    // Call 1 (cold, UTC): builds genreAllocator (1 snapshot) + StoryArtwork (1 snapshot).
    const utcResult = stories(filter('timezone=UTC'));
    expect(snapshotCalls).toBe(2);
    expect(trackFindCalls).toBe(2);
    // Exact UTC day bounds: ~10 distinct days + 2 loadStoryWindow boundary calls << 480 rows.
    expect(localCalls).toBeLessThan(30);
    expect(utcResult.genre_categories.some((g) => g.key === 'genre:jazz')).toBe(
      true,
    );

    // Call 2 (warm, timezone change to America/New_York): reuses allocator & dense genre index.
    snapshotCalls = 0;
    trackFindCalls = 0;
    localCalls = 0;
    const nyResult = stories(filter('timezone=America/New_York'));
    expect(snapshotCalls).toBe(1);
    expect(trackFindCalls).toBe(0);
    // Non-UTC day probes skip most daytime rows while falling back near midnight/DST.
    expect(localCalls).toBeLessThan(rows.length * 0.45);
    expect(nyResult.genre_categories.some((g) => g.key === 'genre:jazz')).toBe(
      true,
    );

    // Updating catalog genres bumps catalog_revision -> invalidates cached allocator & dense index.
    mergeCatalog(
      db,
      'artist',
      id(1),
      {
        name: 'Artist 0',
        artist: 'Artist 0',
        genres: ['synthpop'],
        image: 'https://i.scdn.co/image/a0',
      },
      'spotify-api',
    );
    snapshotCalls = 0;
    const afterCatalogUpdate = stories(filter('timezone=America/New_York'));
    expect(snapshotCalls).toBe(2);
    expect(
      afterCatalogUpdate.genre_categories.some(
        (g) => g.key === 'genre:synthpop',
      ),
    ).toBe(true);
    expect(
      afterCatalogUpdate.genre_categories.some((g) => g.key === 'genre:jazz'),
    ).toBe(false);

    // Updating an artist profile bumps archive revision -> invalidates profiles, allocator & dense index.
    createArtists(db).profile({
      key: 'artist 1',
      id: profileArtistId,
      revision: Number(readState(db, 'revision')),
    });
    snapshotCalls = 0;
    const afterProfileUpdate = stories(filter('timezone=America/New_York'));
    expect(snapshotCalls).toBe(2);
    expect(
      afterProfileUpdate.genre_categories.some(
        (g) => g.key === 'genre:shoegaze',
      ),
    ).toBe(true);
    expect(
      afterProfileUpdate.genre_categories.some((g) => g.key === 'genre:rock'),
    ).toBe(false);
  } finally {
    db.close();
  }
});

test('createListeningStories matches row-by-row reference with exact deepStrictEqual parity across UTC and America/New_York DST windows', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'G');
    // 24 distinct genres force dynamic Float64Array growth beyond initial capacity (16).
    const genrePool = Array.from(
      { length: 24 },
      (_, i) => `tag-${String(i).padStart(2, '0')}`,
    );
    for (let a = 0; a < 18; a++) {
      const tags =
        a === 17
          ? []
          : [
              genrePool[a % genrePool.length],
              genrePool[(a + 5) % genrePool.length],
              genrePool[(a + 11) % genrePool.length],
            ];
      mergeCatalog(
        db,
        'artist',
        id(a + 1),
        { name: `Artist ${a}`, artist: `Artist ${a}`, genres: tags },
        'spotify-api',
      );
      const credits =
        a % 4 === 0 && a > 0
          ? [
              { id: id(a + 1), name: `Artist ${a}` },
              { id: id(a), name: `Artist ${a - 1}` },
            ]
          : [{ id: id(a + 1), name: `Artist ${a}` }];
      ingestSpotifyCatalog(db, 'track', {
        id: id(100 + a),
        name: `Track ${a}`,
        artists: credits,
        album: { id: id(200 + a), name: `Album ${a}`, artists: credits },
      });
    }

    // Cover spring-forward (2025-03-09), mid-year, and fall-back (2025-11-02) with plays
    // across all 24 hours including near-midnight boundaries and non-music episodes.
    const windows = [
      { start: Date.UTC(2025, 2, 8, 0, 5, 0), count: 96, stepMin: 45 },
      { start: Date.UTC(2025, 5, 30, 22, 10, 0), count: 48, stepMin: 30 },
      { start: Date.UTC(2025, 10, 1, 0, 5, 0), count: 96, stepMin: 45 },
    ];
    const rows = [];
    let idx = 0;
    for (const w of windows) {
      for (let k = 0; k < w.count; k++) {
        const ts = new Date(w.start + k * w.stepMin * 60_000).toISOString();
        const a = idx % 18;
        if (idx % 19 === 0) {
          rows.push({
            ts,
            ms_played: 300_000,
            episode_name: `Episode ${idx}`,
            episode_show_name: 'Show Alpha',
            spotify_episode_uri: `spotify:episode:${id(500 + idx)}`,
            skipped: false,
            conn_country: 'US',
          });
        } else {
          rows.push({
            ts,
            ms_played: 90_000 + (idx % 7) * 15_000,
            master_metadata_track_name: `Track ${a}`,
            master_metadata_album_artist_name: `Artist ${a}`,
            master_metadata_album_album_name: `Album ${a}`,
            spotify_track_uri: `spotify:track:${id(100 + a)}`,
            skipped: false,
            conn_country: 'US',
          });
        }
        idx++;
      }
    }
    importHistory(db, 'dst-parity.json', rows);

    const analytics = createAnalytics(db);
    const catalog = createCatalog(db);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.UTC(2025, 11, 1),
      false,
      catalog,
    );

    for (const tz of ['UTC', 'America/New_York']) {
      const f = filter(`timezone=${encodeURIComponent(tz)}`);
      const actual = stories(f);

      // Independent row-by-row reference using data.local(ts) on every play and Map-based accumulation.
      const data = analytics.exploreData(f);
      const profiles = artistProfileMap(db);
      const allocate = genreAllocator(catalog, profiles);
      const refMonthDays = new Map<string, Set<string>>();
      const refMonthEvents = new Map<string, number>();
      const refMonthMs = new Map<string, number>();
      const refMonthGenres = new Map<string, Values>();
      const refTotalGenres: Values = new Map();
      let refTotal = 0;
      let refTotalMs = 0;
      for (const row of data.rows) {
        const day = data.local(row.occurred_at).day;
        const month = day.slice(0, 7);
        const artist = data.resolveArtist(row);
        const ms = row.ms_played ?? 0;
        let days = refMonthDays.get(month);
        if (!days) {
          days = new Set();
          refMonthDays.set(month, days);
        }
        days.add(day);
        refMonthEvents.set(month, (refMonthEvents.get(month) ?? 0) + 1);
        refMonthMs.set(month, (refMonthMs.get(month) ?? 0) + ms);
        let mg = refMonthGenres.get(month);
        if (!mg) {
          mg = new Map();
          refMonthGenres.set(month, mg);
        }
        for (const entry of allocate(row, artist)) {
          add(mg, entry.key, entry.tag, entry.weight, ms * entry.weight);
          add(
            refTotalGenres,
            entry.key,
            entry.tag,
            entry.weight,
            ms * entry.weight,
          );
        }
        refTotal++;
        refTotalMs += ms;
      }

      const refGenreCategories = topValues(
        refTotalGenres,
        refTotal,
        refTotalMs,
        9,
      )
        .filter((v) => v.key !== 'unknown')
        .slice(0, 8);
      deepStrictEqual(
        actual.genre_categories.filter(
          (v) => v.key !== 'other' && v.key !== 'unknown',
        ),
        refGenreCategories,
      );

      const categoryKeys = new Set(refGenreCategories.map((v) => v.key));
      for (const m of actual.months) {
        const expectedEvents = refMonthEvents.get(m.month) ?? 0;
        const expectedMs = refMonthMs.get(m.month) ?? 0;
        const expectedDays = refMonthDays.get(m.month)?.size ?? 0;
        expect(m.events).toBe(expectedEvents);
        expect(m.measured_ms).toBe(expectedMs);
        expect(m.active_days).toBe(expectedDays);

        const mg = refMonthGenres.get(m.month) ?? new Map();
        const expectedCoverage = expectedEvents
          ? 1 - (mg.get('unknown')?.events ?? 0) / expectedEvents
          : 0;
        expect(m.genre_coverage).toBe(expectedCoverage);

        const refGenres = mapValues(mg, expectedEvents, expectedMs);
        const keep = refGenres.filter(
          (v) => categoryKeys.has(v.key) || v.key === 'unknown',
        );
        const others = refGenres.filter(
          (v) => !categoryKeys.has(v.key) && v.key !== 'unknown',
        );
        const expectedFolded = [
          ...keep,
          {
            key: 'other',
            name: 'Other',
            events: others.reduce((n, v) => n + v.events, 0),
            measured_ms: others.reduce((n, v) => n + v.measured_ms, 0),
            share: others.reduce((n, v) => n + v.share, 0),
            time_share: others.reduce((n, v) => n + v.time_share, 0),
          },
        ];
        deepStrictEqual(m.genres, expectedFolded);
      }
    }
  } finally {
    db.close();
  }
});

test('createListeningStoriesEras matches row-by-row reference with exact deepStrictEqual parity across UTC, DST windows, extreme offsets, truncated 25-year spans, and artwork fallback paths', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'E');
    // Artist 0: direct profile artwork
    mergeCatalog(
      db,
      'artist',
      id(1),
      {
        name: 'Artist 0',
        artist: 'Artist 0',
        image: 'https://i.scdn.co/image/artist0',
      },
      'spotify-api',
    );
    // Artist 1: hidden profile image override (must stay hidden even though its track has cover art)
    mergeCatalog(
      db,
      'artist',
      id(2),
      {
        name: 'Artist 1',
        artist: 'Artist 1',
        image: 'https://i.scdn.co/image/artist1hidden',
      },
      'spotify-api',
    );
    setImageOverride(db, 'artist', id(2), null);
    ingestSpotifyCatalog(db, 'track', {
      id: id(101),
      name: 'Track 1',
      artists: [{ id: id(2), name: 'Artist 1' }],
      album: {
        id: id(201),
        name: 'Album 1',
        artists: [{ id: id(2), name: 'Artist 1' }],
        images: [{ url: 'https://i.scdn.co/image/album1' }],
      },
    });
    // Artist 2: no direct profile artwork; first track has no image, second track has album artwork
    ingestSpotifyCatalog(db, 'track', {
      id: id(102),
      name: 'Track 2 Plain',
      artists: [{ id: id(3), name: 'Artist 2' }],
      album: {
        id: id(202),
        name: 'Album 2 Plain',
        artists: [{ id: id(3), name: 'Artist 2' }],
      },
    });
    ingestSpotifyCatalog(db, 'track', {
      id: id(123),
      name: 'Track 2 Art',
      artists: [{ id: id(3), name: 'Artist 2' }],
      album: {
        id: id(223),
        name: 'Album 2 Art',
        artists: [{ id: id(3), name: 'Artist 2' }],
        images: [{ url: 'https://i.scdn.co/image/album2fallback' }],
      },
    });
    // Artist 3: no direct profile artwork and no track artwork

    const rows = [];
    // Pre-window plays spanning 2001-2005 (>240 months before 2025-11) plus boundary plays around 2005-12-01.
    for (let y = 2001; y <= 2004; y++) {
      for (let d = 1; d <= 5; d++) {
        rows.push({
          ts: new Date(Date.UTC(y, 5, d, 12, 0, 0)).toISOString(),
          ms_played: 180_000,
          master_metadata_track_name: 'Old Track',
          master_metadata_album_artist_name: 'PreWindow Artist',
          master_metadata_album_album_name: 'Old Album',
          spotify_track_uri: `spotify:track:${id(900)}`,
          skipped: false,
          conn_country: 'US',
        });
      }
    }
    // Plays tightly straddling the 240-month cutoff (2005-11-30 through 2005-12-02) every 2 hours
    for (let h = -24; h <= 36; h += 2) {
      rows.push({
        ts: new Date(
          Date.UTC(2005, 11, 1, 0, 0, 0) + h * 3_600_000,
        ).toISOString(),
        ms_played: 150_000,
        master_metadata_track_name: 'Track 0',
        master_metadata_album_artist_name: 'Artist 0',
        master_metadata_album_album_name: 'Album 0',
        spotify_track_uri: `spotify:track:${id(100)}`,
        skipped: false,
        conn_country: 'US',
      });
    }
    // In-window DST transitions (spring-forward 2025-03-09, mid-year 2025-06-30, fall-back 2025-11-02)
    const windows = [
      {
        start: Date.UTC(2025, 2, 8, 0, 5, 0),
        count: 72,
        stepMin: 60,
        artist: 1,
      },
      {
        start: Date.UTC(2025, 5, 30, 22, 10, 0),
        count: 48,
        stepMin: 30,
        artist: 2,
      },
      {
        start: Date.UTC(2025, 9, 1, 10, 0, 0),
        count: 24,
        stepMin: 30,
        artist: 3,
      },
      {
        start: Date.UTC(2025, 10, 1, 0, 5, 0),
        count: 72,
        stepMin: 60,
        artist: 4,
      },
    ];
    let idx = 0;
    for (const w of windows) {
      for (let k = 0; k < w.count; k++) {
        const ts = new Date(w.start + k * w.stepMin * 60_000).toISOString();
        if (w.artist === 4) {
          rows.push({
            ts,
            ms_played: 240_000,
            episode_name: `Episode ${idx}`,
            episode_show_name: 'Show Alpha',
            spotify_episode_uri: `spotify:episode:${id(500 + idx)}`,
            skipped: false,
            conn_country: 'US',
          });
        } else if (w.artist === 2) {
          // First play uses the plain track without image, subsequent plays use the track with album cover
          const useArt = k >= 2;
          rows.push({
            ts,
            ms_played: 120_000 + (idx % 5) * 10_000,
            master_metadata_track_name: useArt
              ? 'Track 2 Art'
              : 'Track 2 Plain',
            master_metadata_album_artist_name: 'Artist 2',
            master_metadata_album_album_name: useArt
              ? 'Album 2 Art'
              : 'Album 2 Plain',
            spotify_track_uri: `spotify:track:${id(useArt ? 123 : 102)}`,
            skipped: false,
            conn_country: 'US',
          });
        } else {
          rows.push({
            ts,
            ms_played: 120_000 + (idx % 5) * 10_000,
            master_metadata_track_name: `Track ${w.artist}`,
            master_metadata_album_artist_name: `Artist ${w.artist}`,
            master_metadata_album_album_name: `Album ${w.artist}`,
            spotify_track_uri: `spotify:track:${id(100 + w.artist)}`,
            skipped: false,
            conn_country: 'US',
          });
        }
        idx++;
      }
    }
    importHistory(db, 'eras-parity.json', rows);

    const analytics = createAnalytics(db);
    const catalog = createCatalog(db);
    const eras = createListeningStoriesEras(db, analytics, catalog);

    for (const tz of [
      'UTC',
      'America/New_York',
      'Pacific/Kiritimati',
      'Etc/GMT+12',
    ]) {
      const f = filter(`timezone=${encodeURIComponent(tz)}`);
      const actual = eras(f);

      // Independent row-by-row reference starting from index 0 and resolving artwork via resolveBatch.
      const {
        data,
        rows: dataRows,
        first,
        last,
        start,
      } = loadStoryWindow(analytics, f);
      const profiles = artistProfileMap(db);
      const monthData = new Map<
        string,
        { artists: Values; events: number; ms: number; days: Set<string> }
      >();
      const musicArtists = new Map<string, string>();
      let firstEligible = -1;
      for (let i = 0; i < dataRows.length; i++) {
        const row = dataRows[i];
        const day = data.local(row.occurred_at).day;
        const month = day.slice(0, 7);
        if (start && month < start) continue;
        if (firstEligible === -1) firstEligible = i;
        const artist = data.resolveArtist(row);
        const ms = row.ms_played ?? 0;
        if (row.content_type === 'music' && !musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        let bucket = monthData.get(month);
        if (!bucket) {
          bucket = { artists: new Map(), events: 0, ms: 0, days: new Set() };
          monthData.set(month, bucket);
        }
        bucket.events++;
        bucket.ms += ms;
        bucket.days.add(day);
        add(bucket.artists, artist.key, artist.name, 1, ms);
      }
      const turningMonths = [];
      const refMonths = [];
      const leaderKeys = new Set<string>();
      for (const month of windowMonths(start, last)) {
        const b = monthData.get(month) ?? {
          artists: new Map(),
          events: 0,
          ms: 0,
          days: new Set(),
        };
        const partial = isPartialMonth(month, first, last);
        const leaders = topValues(b.artists, b.events, b.ms, 6);
        if (leaders[0]) leaderKeys.add(leaders[0].key);
        turningMonths.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          supported: isSupportedMonth(partial, b.events, b.days.size),
          artists: b.artists,
        });
        refMonths.push({
          month,
          events: b.events,
          measured_ms: b.ms,
          leaders,
        });
      }
      const turning_points = selectTurningPointIndices(turningMonths).map(
        ({ month }) => ({ month }),
      );
      const cuts = new Set(turning_points.map((p) => p.month));
      let eraTotals = new Map<string, number>();
      const flushEraLeader = () => {
        let bestKey = '';
        let bestEvents = -1;
        for (const [key, events] of eraTotals) {
          if (events > bestEvents || (events === bestEvents && key < bestKey)) {
            bestKey = key;
            bestEvents = events;
          }
        }
        if (bestKey) leaderKeys.add(bestKey);
        eraTotals = new Map();
      };
      for (const m of refMonths) {
        if (cuts.has(m.month)) flushEraLeader();
        for (const leader of m.leaders) {
          eraTotals.set(
            leader.key,
            (eraTotals.get(leader.key) ?? 0) + leader.events,
          );
        }
      }
      flushEraLeader();
      const boundedKeys = [...leaderKeys]
        .map((key) => 'artist:' + key)
        .slice(0, 4096);
      const resolvedMedia = boundedKeys.length
        ? createStoryArtwork(catalog, profiles).resolveBatch({
            keys: boundedKeys,
            rows: dataRows,
            startIndex: firstEligible,
            artistNames: musicArtists,
            resolveArtistKey: (row) => data.resolveArtist(row).key,
            includePlaceholders: true,
          })
        : {};
      const refMedia = Object.fromEntries(
        Object.entries(resolvedMedia).filter(([, item]) => item.image !== null),
      );
      const expected = {
        from: first,
        to: last,
        era_names: listEraNames(db),
        months: refMonths,
        turning_points,
        media: refMedia,
      };
      deepStrictEqual(actual, expected);

      // Verify specific artwork fallback & hidden-override semantics
      expect(actual.media['artist:artist 0']?.image).toBe(
        'https://i.scdn.co/image/artist0',
      );
      expect(actual.media['artist:artist 0']?.artwork_kind).toBe('artist');
      expect(actual.media['artist:artist 1']).toBeUndefined();
      expect(actual.media['artist:artist 2']?.image).toBe(
        'https://i.scdn.co/image/album2fallback',
      );
      expect(actual.media['artist:artist 2']?.artwork_kind).toBe('album');
      expect(actual.media['artist:artist 3']).toBeUndefined();
      expect(actual.media['artist:show alpha']).toBeUndefined();
    }
  } finally {
    db.close();
  }
});

test('createListeningStoriesEras caches day bounds, seeks truncated windows, and calls resolveArtist at most once per eligible row', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'S');
    // Seed one track with artwork so art.canFallback is true, while leaving Artist 0 without any artwork
    // (previously this forced resolveBatch to rescan all eligible music rows).
    ingestSpotifyCatalog(db, 'track', {
      id: id(101),
      name: 'Track 1',
      artists: [{ id: id(2), name: 'Artist 1' }],
      album: {
        id: id(201),
        name: 'Album 1',
        artists: [{ id: id(2), name: 'Artist 1' }],
        images: [{ url: 'https://i.scdn.co/image/album1' }],
      },
    });

    const rows = [];
    // 120 pre-window plays in 2001-2004 (outside the 240-month window ending 2025-03)
    const preWindowStart = Date.UTC(2001, 0, 1, 10, 0, 0);
    for (let i = 0; i < 120; i++) {
      rows.push({
        ts: new Date(preWindowStart + i * 7 * 86_400_000).toISOString(),
        ms_played: 120_000,
        master_metadata_track_name: 'Old Song',
        master_metadata_album_artist_name: 'Old Artist',
        master_metadata_album_album_name: 'Old Album',
        spotify_track_uri: `spotify:track:${id(999)}`,
        skipped: false,
        conn_country: 'US',
      });
    }
    // 480 in-window plays across 10 days (48 plays/day, 30 min apart)
    const inWindowStart = Date.UTC(2025, 2, 5, 0, 15, 0);
    const inWindowCount = 480;
    for (let i = 0; i < inWindowCount; i++) {
      const a = i % 3 === 0 ? 0 : 1;
      rows.push({
        ts: new Date(inWindowStart + i * 30 * 60_000).toISOString(),
        ms_played: 150_000,
        master_metadata_track_name: `Track ${a}`,
        master_metadata_album_artist_name: `Artist ${a}`,
        master_metadata_album_album_name: `Album ${a}`,
        spotify_track_uri: `spotify:track:${id(100 + a)}`,
        skipped: false,
        conn_country: 'US',
      });
    }
    importHistory(db, 'eras-spy.json', rows);

    const baseAnalytics = createAnalytics(db);
    let localCalls = 0;
    let resolveArtistCalls = 0;
    const spyAnalytics: ReturnType<typeof createAnalytics> = {
      ...baseAnalytics,
      exploreData: (f) => {
        const d = baseAnalytics.exploreData(f);
        const origLocal = d.local;
        const origResolveArtist = d.resolveArtist;
        return {
          ...d,
          local: (ts: number) => {
            localCalls++;
            return origLocal(ts);
          },
          resolveArtist: (row) => {
            resolveArtistCalls++;
            return origResolveArtist(row);
          },
        };
      },
    };

    const eras = createListeningStoriesEras(
      db,
      spyAnalytics,
      createCatalog(db),
    );

    // UTC: exact day bounds + lowerBound skips all 120 pre-window rows + single-pass artwork
    const utcResult = eras(filter('timezone=UTC'));
    expect(localCalls).toBeLessThan(30);
    expect(resolveArtistCalls).toBe(inWindowCount);
    expect(utcResult.media['artist:artist 1']?.image).toBe(
      'https://i.scdn.co/image/album1',
    );
    expect(utcResult.media['artist:artist 0']).toBeUndefined();

    // America/New_York: daytime probes skip most rows + lowerBound skips pre-window rows + single-pass artwork
    localCalls = 0;
    resolveArtistCalls = 0;
    const nyResult = eras(filter('timezone=America/New_York'));
    expect(localCalls).toBeLessThan(inWindowCount * 0.45);
    expect(resolveArtistCalls).toBe(inWindowCount);
    expect(nyResult.media['artist:artist 1']?.image).toBe(
      'https://i.scdn.co/image/album1',
    );
  } finally {
    db.close();
  }
});
