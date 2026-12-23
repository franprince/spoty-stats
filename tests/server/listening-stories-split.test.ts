import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
  createListeningStoriesOrigins,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import {
  createCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
} from '../../src/server/catalog';
import {
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import type { Analytics } from '../../src/server/explore/shared';
import type { Observation } from '../../src/shared/types';
import { saveEraName } from '../../src/server/listening-stories-eras';
import { saveArtistOrigin } from '../../src/server/listening-stories-origins';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import {
  pressRecords,
  readStories,
} from '../../src/components/explore/discography/eras';
import { event, filters as filter } from './fixtures/database';

const makeEvent = (
  day: string,
  artist: string,
  minute: number,
  album = `${artist} Album`,
) =>
  event(
    `${day}T10:${String(minute % 60).padStart(2, '0')}:00Z`,
    `${artist} Track ${minute}`,
    artist,
    {
      ms_played: 180000,
      master_metadata_album_album_name: album,
      spotify_track_uri: `spotify:track:${artist.replace(/\s+/g, '')}${minute}`,
      conn_country: 'US',
    },
  );

test('eras endpoint matches core stories on boundaries, leaders, era names, and pressRecords()', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 7 full months with a sharp turning point at 2025-04.
    for (let month = 1; month <= 7; month++) {
      const end = new Date(Date.UTC(2025, month, 0)).getUTCDate();
      for (let day = 1; day <= end; day++) {
        const d = `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        rows.push(makeEvent(d, month < 4 ? 'Alpha' : 'Beta', 0));
        rows.push(makeEvent(d, month < 4 ? 'Gamma' : 'Delta', 1));
      }
    }
    importHistory(db, 'eras.json', rows);
    saveEraName(db, { month: '2025-04', name: 'Beta spring' });
    mergeCatalog(
      db,
      'artist',
      'A'.repeat(22),
      {
        name: 'Alpha',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/alpha',
        genres: ['rock'],
      },
      'spotify-api',
    );
    const analytics = createAnalytics(db);
    const core = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
    )(filter());
    const eras = createListeningStoriesEras(db, analytics)(filter());

    expect(eras.from).toBe(core.from);
    expect(eras.to).toBe(core.to);
    expect(eras.era_names).toEqual(core.era_names);
    expect(eras.turning_points.map((p) => p.month)).toEqual(
      core.turning_points.map((p) => p.month),
    );
    expect(eras.months).toEqual(
      core.months.map((m) => ({
        month: m.month,
        events: m.events,
        measured_ms: m.measured_ms,
        leaders: m.leaders ?? [],
      })),
    );
    expect(eras.media['artist:alpha']?.image).toBe(
      'https://i.scdn.co/image/alpha',
    );
    // Leader-scoped media never includes albums or tracks.
    expect(Object.keys(eras.media).every((k) => k.startsWith('artist:'))).toBe(
      true,
    );

    const coreShelf = pressRecords({
      ...readStories(core)!,
      chapters: [],
    });
    const erasShelf = pressRecords({
      ...readStories(eras)!,
      chapters: [],
    });
    expect(erasShelf).toEqual(coreShelf);
  } finally {
    db.close();
  }
});

test('core stories strips origins, countries, and non-collage genre_artists while sub-endpoints serve full details', async () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 15 artists across 5 genres in 2025-01 so genre_artists exceeds 3 genres & 3 artists.
    for (let a = 1; a <= 15; a++) {
      const name = `Artist ${String(a).padStart(2, '0')}`;
      for (let n = 0; n < 20 - a; n++) {
        rows.push(
          makeEvent(
            `2025-01-${String((n % 28) + 1).padStart(2, '0')}`,
            name,
            a * 2 + n,
          ),
        );
      }
    }
    importHistory(db, 'genres.json', rows);
    for (let a = 1; a <= 15; a++) {
      const name = `Artist ${String(a).padStart(2, '0')}`;
      const id = String(a).padStart(22, 'A');
      mergeCatalog(
        db,
        'artist',
        id,
        {
          name,
          artist: name,
          genres: [
            'rock',
            'pop',
            'jazz',
            'folk',
            'ambient',
            ...(a <= 3 ? ['metal', 'soul', 'funk', 'shoegaze', 'dub'] : []),
          ],
        },
        'spotify-api',
      );
    }
    saveArtistOrigin(db, {
      artist_key: 'artist 01',
      countries: ['AR', 'UY'],
      meaning: 'origin',
      source_url: 'https://example.org/artist-01',
      note: 'Rioplatense',
    });

    const analytics = createAnalytics(db);
    const core = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
    )(filter());

    // Stripped fields must not reappear in core /api/listening-stories.
    expect('origins' in core).toBe(false);
    for (const m of core.months) {
      expect('countries' in m).toBe(false);
      expect('origin_coverage' in m).toBe(false);
      const keys = Object.keys(m.genre_artists);
      expect(keys.length).toBeLessThanOrEqual(3);
      expect(keys).not.toContain('other');
      expect(keys).not.toContain('unknown');
      for (const list of Object.values(m.genre_artists)) {
        expect(list.length).toBeLessThanOrEqual(3);
      }
    }

    // Full 12 contributors are returned by /api/listening-stories/genre-artists.
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);
    const collageKey = Object.keys(core.months[0].genre_artists)[0];
    const collageFull = genreArtists(filter(), collageKey, '2025-01');
    expect(collageFull.artists).toHaveLength(12);
    expect(collageFull.artists!.slice(0, 3)).toEqual(
      core.months[0].genre_artists[collageKey],
    );
    expect(Object.keys(collageFull.media)).toHaveLength(12);
    // A non-collage genre (excluded from core) still returns all 12 via sub-endpoint.
    const nonCollageKey = [
      'genre:rock',
      'genre:pop',
      'genre:jazz',
      'genre:folk',
      'genre:ambient',
    ].find((k) => !(k in core.months[0].genre_artists))!;
    expect(
      genreArtists(filter(), nonCollageKey, '2025-01').artists,
    ).toHaveLength(12);

    // Origins endpoint returns full entries, countries, and per-month coverage.
    const origins = createListeningStoriesOrigins(db, analytics)(filter());
    expect(origins.origins.entries).toHaveLength(1);
    expect(origins.months).toHaveLength(1);
    expect(origins.months[0].origin_coverage).toBeGreaterThan(0);

    // HTTP validation & caching for all sub-endpoints.
    const cache = createAnalyticsService(db, { useWorker: false });
    const app = createApp(db, {
      publicUrl: 'http://localhost:3001',
      analyticsService: cache,
    });
    try {
      for (const bad of [
        '/api/listening-stories/genre-artists',
        '/api/listening-stories/genre-artists?genre=',
        '/api/listening-stories/genre-artists?genre=invalid',
        '/api/listening-stories/genre-artists?genre=genre:rock&month=2025-13',
      ]) {
        const res = await app.handle(
          new Request('http://localhost:3001' + bad),
        );
        expect(res.status).toBe(400);
      }

      const erasBefore = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/eras?range=all',
        ),
      );
      expect(erasBefore.status).toBe(200);
      expect(erasBefore.headers.get('X-Analytics-Cache')).toBe('miss');

      const erasHit = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/eras?range=all',
        ),
      );
      expect(erasHit.headers.get('X-Analytics-Cache')).toBe('hit');

      // Saving an era name invalidates /api/listening-stories/eras.
      saveEraName(db, { month: '2025-01', name: 'Winter mix' });
      const erasAfter = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/eras?range=all',
        ),
      );
      expect(erasAfter.headers.get('X-Analytics-Cache')).toBe('miss');
      expect((await erasAfter.json()).era_names[0]?.name).toBe('Winter mix');

      // Saving an artist origin invalidates /api/listening-stories/origins.
      const originsBefore = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/origins?range=all',
        ),
      );
      expect(originsBefore.headers.get('X-Analytics-Cache')).toBe('miss');
      saveArtistOrigin(db, {
        artist_key: 'artist 02',
        countries: ['JP'],
        meaning: 'origin',
        source_url: 'https://example.org/artist-02',
        note: '',
      });
      const originsAfter = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/origins?range=all',
        ),
      );
      expect(originsAfter.headers.get('X-Analytics-Cache')).toBe('miss');
      expect((await originsAfter.json()).origins.entries).toHaveLength(2);
    } finally {
      app.close();
      await cache.close();
    }
  } finally {
    db.close();
  }
});

test('eras and core stories stay within compact byte ceilings across a multi-year archive', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // 24 months, 40 artists/month -> representative multi-year shape.
    for (let m = 0; m < 24; m++) {
      const year = 2023 + Math.floor(m / 12);
      const month = String((m % 12) + 1).padStart(2, '0');
      for (let i = 0; i < 80; i++) {
        const artist = `Artist ${(m * 3 + (i % 25)) % 60}`;
        const day = `${year}-${month}-${String((i % 28) + 1).padStart(2, '0')}`;
        rows.push(makeEvent(day, artist, i));
      }
    }
    importHistory(db, 'multi-year.json', rows);
    for (let a = 0; a < 60; a++) {
      mergeCatalog(
        db,
        'artist',
        String(a).padStart(22, 'B'),
        {
          name: `Artist ${a}`,
          artist: `Artist ${a}`,
          genres: [`genre-${a % 12}`, `genre-${(a + 1) % 12}`],
        },
        'spotify-api',
      );
    }
    const analytics = createAnalytics(db);
    const erasJson = JSON.stringify(
      createListeningStoriesEras(db, analytics)(filter()),
    );
    const coreJson = JSON.stringify(
      createListeningStories(db, analytics, Date.now, false)(filter()),
    );
    const originsJson = JSON.stringify(
      createListeningStoriesOrigins(db, analytics)(filter()),
    );
    expect(erasJson.length).toBeLessThan(35_000);
    expect(erasJson.length).toBeLessThan(coreJson.length * 0.4);
    expect(originsJson.length).toBeGreaterThan(2_000);
  } finally {
    db.close();
  }
});

test('createListeningStoriesGenreArtists("other") matches core stories including fractional 8th/9th genre ties', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [];
    // Build 10 genres across 2 months:
    // Top 7 genres have clear counts (10..4).
    // 8th ('h-tie') and 9th ('i-tie') tie at exact fractional 1.5 events each
    // (3 plays * 1/2 weight), while 10th ('j-tail') has 1.0 event (2 plays * 1/2).
    const specs: Array<{
      artist: string;
      genres: string[];
      jan: number;
      feb: number;
    }> = [
      { artist: 'Art01', genres: ['a-top'], jan: 6, feb: 4 },
      { artist: 'Art02', genres: ['b-top'], jan: 5, feb: 4 },
      { artist: 'Art03', genres: ['c-top'], jan: 5, feb: 3 },
      { artist: 'Art04', genres: ['d-top'], jan: 4, feb: 3 },
      { artist: 'Art05', genres: ['e-top'], jan: 4, feb: 2 },
      { artist: 'Art06', genres: ['f-top'], jan: 3, feb: 2 },
      { artist: 'Art07', genres: ['g-top'], jan: 3, feb: 1 },
      // Fractional tie at 8th vs 9th boundary: 3 plays * 0.5 = 1.5 each.
      { artist: 'Art08', genres: ['h-tie', 'i-tie'], jan: 2, feb: 1 },
      // 10th genre + 9th genre overlap: Art09 contributes to j-tail (and a-top).
      { artist: 'Art09', genres: ['a-top', 'j-tail'], jan: 2, feb: 0 },
      // 11th and 12th genres with 1/3 fractional weight (3 * 1/3 = 1.0 each).
      {
        artist: 'Art10',
        genres: ['b-top', 'k-tri', 'l-tri'],
        jan: 2,
        feb: 1,
      },
      // Uncataloged artist stays Unknown and must not appear in Other.
      { artist: 'NoGenre', genres: [], jan: 4, feb: 2 },
    ];

    let minute = 0;
    for (const s of specs) {
      for (let i = 0; i < s.jan; i++) {
        rows.push(
          makeEvent(
            `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
            s.artist,
            minute++,
          ),
        );
      }
      for (let i = 0; i < s.feb; i++) {
        rows.push(
          makeEvent(
            `2025-02-${String((i % 28) + 1).padStart(2, '0')}`,
            s.artist,
            minute++,
          ),
        );
      }
    }
    importHistory(db, 'other-tie.json', rows);

    specs.forEach((s, idx) => {
      if (!s.genres.length) return;
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'C'),
        { name: s.artist, artist: s.artist, genres: s.genres },
        'spotify-api',
      );
    });

    const analytics = createAnalytics(db);
    const core = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
    )(filter());
    const visibleKeys = new Set(
      core.genre_categories
        .filter((c) => c.key !== 'other' && c.key !== 'unknown')
        .map((c) => c.key),
    );
    // Tie at 8th/9th boundary must keep 'genre:h-tie' visible and fold 'genre:i-tie' into Other.
    expect(visibleKeys.has('genre:h-tie')).toBe(true);
    expect(visibleKeys.has('genre:i-tie')).toBe(false);
    expect(visibleKeys.has('genre:j-tail')).toBe(false);

    const genreArtists = createListeningStoriesGenreArtists(db, analytics);
    const janOther = genreArtists(filter(), 'other', '2025-01');
    const allOther = genreArtists(filter(), 'other');

    // Row-by-row reference calculation using core's visibleKeys.
    const data = analytics.exploreData(filter());
    const allocate = genreAllocator(createCatalog(db), new Map());
    const refByMonth = new Map<
      string,
      Map<string, { key: string; name: string; events: number }>
    >();
    for (const row of data.rows) {
      const month = data.local(row.occurred_at).day.slice(0, 7);
      const artist = data.resolveArtist(row);
      const alloc = allocate(row, artist);
      let otherWeight = 0;
      for (const [tag, w] of alloc) {
        if (tag === unknownGenre) continue;
        if (!visibleKeys.has('genre:' + tag)) otherWeight += w;
      }
      if (otherWeight > 0) {
        let monthMap = refByMonth.get(month);
        if (!monthMap) {
          monthMap = new Map();
          refByMonth.set(month, monthMap);
        }
        const prev = monthMap.get(artist.key) ?? {
          key: artist.key,
          name: artist.name,
          events: 0,
        };
        prev.events += otherWeight;
        monthMap.set(artist.key, prev);
      }
    }
    const sortTop12 = (
      m: Map<string, { key: string; name: string; events: number }> | undefined,
    ) =>
      [...(m?.values() ?? [])]
        .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
        .slice(0, 12);

    expect(janOther.artists).toEqual(sortTop12(refByMonth.get('2025-01')));
    expect(allOther.months).toEqual({
      '2025-01': sortTop12(refByMonth.get('2025-01')),
      '2025-02': sortTop12(refByMonth.get('2025-02')),
    });
    // Art08 contributed 2 * 0.5 = 1.0 to 'i-tie' (folded into Other) in Jan.
    expect(janOther.artists?.find((a) => a.key === 'art08')?.events).toBe(1);
    // Uncataloged artist must not appear in Other.
    expect(janOther.artists?.find((a) => a.key === 'nogenre')).toBeUndefined();
  } finally {
    db.close();
  }
});

test('100,000-play synthetic benchmark verifies zero cache-hit lookups and parity for genreAllocator and Other genre-artists', () => {
  const db = openDatabase(':memory:');
  try {
    const artistCount = 200;
    const tracksPerArtist = 5;
    const totalPlays = 100_000;
    const genrePool = Array.from({ length: 16 }, (_, i) => `genre-${i}`);

    for (let a = 0; a < artistCount; a++) {
      const artistId = String(a + 1).padStart(22, 'A');
      const name = `Artist ${a}`;
      const tags = [
        genrePool[a % genrePool.length],
        genrePool[(a + 3) % genrePool.length],
        genrePool[(a + 7) % genrePool.length],
      ];
      mergeCatalog(
        db,
        'artist',
        artistId,
        { name, artist: name, genres: tags },
        'spotify-api',
      );
      for (let t = 0; t < tracksPerArtist; t++) {
        const trackNum = a * tracksPerArtist + t + 1;
        const trackId = String(trackNum).padStart(22, 'T');
        const credits =
          t === 0 && a > 0
            ? [
                { id: artistId, name },
                { id: String(a).padStart(22, 'A'), name: `Artist ${a - 1}` },
              ]
            : [{ id: artistId, name }];
        ingestSpotifyCatalog(db, 'track', {
          id: trackId,
          name: `Track ${trackNum}`,
          artists: credits,
          album: {
            id: String(trackNum).padStart(22, 'B'),
            name: `Album ${a}`,
            artists: credits,
          },
        });
      }
    }

    const distinctPairs = artistCount * tracksPerArtist;
    const rows: Observation[] = new Array(totalPlays);
    const artists: Array<{ key: string; name: string }> = new Array(totalPlays);
    const dayByTs = new Map<string, { day: string }>();
    const months = Array.from(
      { length: 12 },
      (_, i) => `2024-${String(i + 1).padStart(2, '0')}`,
    );
    for (let i = 0; i < totalPlays; i++) {
      const pairIdx = i % distinctPairs;
      const a = Math.floor(pairIdx / tracksPerArtist);
      const t = pairIdx % tracksPerArtist;
      const trackNum = a * tracksPerArtist + t + 1;
      const month = months[Math.floor((i * 12) / totalPlays)];
      const day = `${month}-${String((i % 28) + 1).padStart(2, '0')}`;
      const occurredAt = `${day}T12:00:00Z`;
      if (!dayByTs.has(occurredAt)) dayByTs.set(occurredAt, { day });
      rows[i] = {
        id: i + 1,
        occurred_at: occurredAt,
        ms_played: 180_000,
        content_type: 'music',
        title: `Track ${trackNum}`,
        artist: `Artist ${a}`,
        album: `Album ${a}`,
        uri: `spotify:track:${String(trackNum).padStart(22, 'T')}`,
        skipped: 0,
        reason_start: null,
        reason_end: null,
        platform: null,
        conn_country: 'US',
      };
      artists[i] = { key: `artist ${a}`, name: `Artist ${a}` };
    }

    const catalog = createCatalog(db);
    let snapshotFindCalls = 0;
    const spyCatalog: ReturnType<typeof createCatalog> = {
      ...catalog,
      snapshot: () => {
        const snap = catalog.snapshot();
        return {
          ...snap,
          find: (...args) => {
            snapshotFindCalls++;
            return snap.find(...args);
          },
        };
      },
    };

    // Measure current two-level cache genreAllocator across 100,000 plays.
    const allocate = genreAllocator(spyCatalog, new Map());
    const t0 = performance.now();
    let checksum = 0;
    for (let i = 0; i < totalPlays; i++) {
      const alloc = allocate(rows[i], artists[i]);
      checksum += alloc.size;
    }
    const twoLevelMs = performance.now() - t0;

    // Zero cache-hit lookups: snapshot.find runs once per distinct (artist, track) pair.
    expect(snapshotFindCalls).toBe(distinctPairs);

    // Compare against a flat-key baseline (artist.key + ':' + (row.uri ?? row.title)).
    const snap = catalog.snapshot();
    const flatCache = new Map<string, Map<string, number>>();
    const baselineAlloc = genreAllocator(catalog, new Map());
    // Seed baselineAlloc once per distinct pair so both compute identical maps.
    const t1 = performance.now();
    let baselineChecksum = 0;
    for (let i = 0; i < totalPlays; i++) {
      const row = rows[i];
      const artist = artists[i];
      const key = artist.key + ':' + (row.uri ?? row.title);
      let alloc = flatCache.get(key);
      if (!alloc) {
        alloc = baselineAlloc(row, artist);
        flatCache.set(key, alloc);
      }
      baselineChecksum += alloc.size;
    }
    const flatKeyMs = performance.now() - t1;
    void snap;

    expect(checksum).toBe(baselineChecksum);
    expect(twoLevelMs).toBeGreaterThanOrEqual(0);
    expect(flatKeyMs).toBeGreaterThanOrEqual(0);
    expect(twoLevelMs).toBeLessThan(5_000);

    // Measure and verify parity for createListeningStoriesGenreArtists('other', '2024-06')
    // over all 100,000 plays.
    const artistByRow = new WeakMap<
      Observation,
      { key: string; name: string }
    >();
    for (let i = 0; i < totalPlays; i++) artistByRow.set(rows[i], artists[i]);
    const stubAnalytics = {
      exploreData: () => ({
        rows,
        local: (ts: string) => dayByTs.get(ts)!,
        resolveArtist: (row: Observation) => artistByRow.get(row)!,
      }),
    } as unknown as Analytics;

    const genreArtists = createListeningStoriesGenreArtists(
      db,
      stubAnalytics,
      catalog,
    );
    const t2 = performance.now();
    const otherJune = genreArtists(filter(), 'other', '2024-06');
    const otherMs = performance.now() - t2;

    // Row-by-row reference for 'other' in 2024-06.
    const refTotals = new Map<string, { key: string; events: number }>();
    const refAlloc = genreAllocator(catalog, new Map());
    for (let i = 0; i < totalPlays; i++) {
      const alloc = refAlloc(rows[i], artists[i]);
      for (const [tag, weight] of alloc) {
        const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
        const entry = refTotals.get(key) ?? { key, events: 0 };
        entry.events += weight;
        refTotals.set(key, entry);
      }
    }
    const refVisible = new Set(
      [...refTotals.values()]
        .filter((v) => v.key !== 'unknown')
        .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
        .slice(0, 8)
        .map((v) => v.key),
    );
    const refJune = new Map<
      string,
      { key: string; name: string; events: number }
    >();
    for (let i = 0; i < totalPlays; i++) {
      if (!rows[i].occurred_at.startsWith('2024-06')) continue;
      const alloc = refAlloc(rows[i], artists[i]);
      let w = 0;
      for (const [tag, weight] of alloc) {
        if (tag === unknownGenre || refVisible.has('genre:' + tag)) continue;
        w += weight;
      }
      if (w > 0) {
        const artist = artists[i];
        const prev = refJune.get(artist.key) ?? {
          key: artist.key,
          name: artist.name,
          events: 0,
        };
        prev.events += w;
        refJune.set(artist.key, prev);
      }
    }
    const expectedJune = [...refJune.values()]
      .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
      .slice(0, 12);

    expect(otherJune.artists).toHaveLength(12);
    expect(otherJune.artists!.map((a) => a.key)).toEqual(
      expectedJune.map((a) => a.key),
    );
    for (let i = 0; i < expectedJune.length; i++) {
      expect(otherJune.artists![i].events).toBeCloseTo(
        expectedJune[i].events,
        10,
      );
    }
    expect(otherMs).toBeLessThan(5_000);
  } finally {
    db.close();
  }
});

test('single-month genre-artists matches full-scan parity across UTC-12, America/New_York DST, UTC+14, and out-of-window months', () => {
  const db = openDatabase(':memory:');
  try {
    // Plays positioned right around month starts/ends and US DST transitions
    // (2024-03-10 spring-forward and 2024-11-03 fall-back).
    const boundaryTimestamps = [
      '2024-02-29T10:00:00Z', // UTC+14: 2024-03-01 00:00; UTC-12: 2024-02-28 22:00
      '2024-02-29T23:30:00Z', // UTC+14: 2024-03-01 13:30; NY: 2024-02-29 18:30
      '2024-03-01T02:30:00Z', // NY: 2024-02-29 21:30; UTC-12: 2024-02-29 14:30
      '2024-03-01T05:30:00Z', // NY: 2024-03-01 00:30; UTC-12: 2024-02-29 17:30
      '2024-03-01T12:30:00Z', // UTC-12: 2024-03-01 00:30
      '2024-03-10T06:30:00Z', // NY DST spring-forward boundary
      '2024-03-10T07:30:00Z', // NY post spring-forward
      '2024-03-31T10:30:00Z', // UTC+14: 2024-04-01 00:30
      '2024-04-01T03:30:00Z', // NY (EDT UTC-4): 2024-03-31 23:30
      '2024-04-01T04:30:00Z', // NY (EDT UTC-4): 2024-04-01 00:30
      '2024-04-01T11:30:00Z', // UTC-12: 2024-03-31 23:30
      '2024-04-01T12:30:00Z', // UTC-12: 2024-04-01 00:30
      '2024-10-31T10:30:00Z', // UTC+14: 2024-11-01 00:30
      '2024-11-01T03:30:00Z', // NY (EDT): 2024-10-31 23:30
      '2024-11-03T05:30:00Z', // NY DST fall-back first 01:30
      '2024-11-03T06:30:00Z', // NY DST fall-back second 01:30
      '2024-12-01T04:30:00Z', // NY (EST UTC-5): 2024-11-30 23:30
      '2024-12-01T05:30:00Z', // NY (EST UTC-5): 2024-12-01 00:30
      '2024-12-01T11:30:00Z', // UTC-12: 2024-11-30 23:30
    ];
    const rows = boundaryTimestamps.map((ts, idx) =>
      event(ts, `Boundary Track ${idx}`, `Artist ${idx % 4}`, {
        ms_played: 180_000,
        master_metadata_album_album_name: `Album ${idx % 4}`,
        spotify_track_uri: `spotify:track:${String(idx + 1).padStart(22, 'Z')}`,
      }),
    );
    importHistory(db, 'tz-boundary.json', rows);

    const genresByArtist: [string, string[]][] = [
      ['Artist 0', ['rock']],
      ['Artist 1', ['rock', 'indie']],
      ['Artist 2', ['jazz']],
      // Artist 3 intentionally uncataloged -> 'unknown'
    ];
    genresByArtist.forEach(([name, genres], idx) => {
      mergeCatalog(
        db,
        'artist',
        String(idx + 1).padStart(22, 'D'),
        { name, artist: name, genres },
        'spotify-api',
      );
    });

    const analytics = createAnalytics(db);
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);

    for (const tz of ['Etc/GMT+12', 'America/New_York', 'Pacific/Kiritimati']) {
      const f = filter(`range=all&timezone=${encodeURIComponent(tz)}`);
      for (const genre of ['genre:rock', 'genre:indie', 'unknown', 'other']) {
        // Full-scan all-months response is the ground truth.
        const allMonths = genreArtists(f, genre).months ?? {};
        for (const m of [
          '2024-02',
          '2024-03',
          '2024-04',
          '2024-11',
          '2024-12',
        ]) {
          const single = genreArtists(f, genre, m);
          expect(single.artists).toEqual(allMonths[m] ?? []);
        }
        // Out-of-window months before start and after last return empty immediately.
        expect(genreArtists(f, genre, '2020-01')).toEqual({
          genre,
          month: '2020-01',
          artists: [],
          media: {},
        });
        expect(genreArtists(f, genre, '2026-06')).toEqual({
          genre,
          month: '2026-06',
          artists: [],
          media: {},
        });
      }
    }

    // Empty archive early return for both single-month and all-month shapes.
    const emptyDb = openDatabase(':memory:');
    try {
      const emptyGenreArtists = createListeningStoriesGenreArtists(
        emptyDb,
        createAnalytics(emptyDb),
      );
      expect(emptyGenreArtists(filter(), 'genre:rock', '2024-03')).toEqual({
        genre: 'genre:rock',
        month: '2024-03',
        artists: [],
        media: {},
      });
      expect(emptyGenreArtists(filter(), 'genre:rock')).toEqual({
        genre: 'genre:rock',
        months: {},
        media: {},
      });
    } finally {
      emptyDb.close();
    }
  } finally {
    db.close();
  }
});

test('single-month genre-artists bounds data.local and resolveArtistKey calls to the target month', () => {
  const db = openDatabase(':memory:');
  try {
    // 24 months (2023-01..2024-12), 100 plays/month = 2,400 plays total.
    const rows: Observation[] = [];
    const artistByRow = new WeakMap<
      Observation,
      { key: string; name: string }
    >();
    let idCounter = 1;
    for (let m = 0; m < 24; m++) {
      const year = 2023 + Math.floor(m / 12);
      const monthIndex = m % 12;
      for (let i = 0; i < 100; i++) {
        const day = 1 + (i % 28);
        const artistName = i % 2 === 0 ? 'NoArt Artist' : 'Other Artist';
        const row: Observation = {
          id: String(idCounter),
          source: 'extended',
          content_type: 'music',
          occurred_at: Date.UTC(year, monthIndex, day, 12, i % 60, 0),
          timestamp_kind: 'end',
          precision: 'second',
          title: `Track ${idCounter}`,
          artist: artistName,
          album: `Album ${m}`,
          uri: `spotify:track:${String(idCounter).padStart(22, 'M')}`,
          ms_played: 180_000,
          track_duration_ms: 180_000,
          skipped: 0,
          reason_end: 'trackdone',
          match_key: `mk:${idCounter}`,
          identity_key: `ik:${idCounter}`,
          occurrence: 1,
          raw_json: '{}',
        };
        rows.push(row);
        artistByRow.set(row, {
          key: artistName.toLowerCase(),
          name: artistName,
        });
        idCounter++;
      }
    }

    // NoArt Artist has genre 'rock' and NO direct artist portrait.
    mergeCatalog(
      db,
      'artist',
      String(1).padStart(22, 'A'),
      { name: 'NoArt Artist', artist: 'NoArt Artist', genres: ['rock'] },
      'spotify-api',
    );
    // An unrelated saved track has artwork so hasTrackArtwork is true and Phase 2
    // fallback scans [startIndex, endIndex) calling resolveArtistKey on every music row.
    mergeCatalog(
      db,
      'track',
      String(999999).padStart(22, 'T'),
      {
        name: 'Unrelated Cover',
        artist: 'Somebody Else',
        album: 'Some Album',
        image: 'https://i.scdn.co/image/unrelatedcover',
      },
      'spotify-api',
    );

    const catalog = createCatalog(db);
    let localCalls = 0;
    let resolveArtistCalls = 0;
    const stubAnalytics = {
      exploreData: () => ({
        rows,
        local: (ts: number) => {
          localCalls++;
          return { day: new Date(ts).toISOString().slice(0, 10) };
        },
        resolveArtist: (row: Observation) => {
          resolveArtistCalls++;
          return artistByRow.get(row)!;
        },
      }),
    } as unknown as Analytics;

    const genreArtists = createListeningStoriesGenreArtists(
      db,
      stubAnalytics,
      catalog,
    );

    // Target a middle month (2024-01: 100 plays out of 2,400).
    const res = genreArtists(filter(), 'genre:rock', '2024-01');
    expect(res.artists).toEqual([
      { key: 'noart artist', name: 'NoArt Artist', events: 50 },
    ]);

    // loadStoryWindow calls local() twice (first & last row) + padded month scan (~100 + <=2 days of rows).
    // Full scan would be 2,402 calls.
    expect(localCalls).toBeLessThan(150);

    // Main loop calls resolveArtist() once per row in 2024-01 (100 calls), and Phase 2 artwork
    // fallback calls resolveArtistKey() -> resolveArtist() once per row in [firstTarget, lastTarget + 1) (100 calls).
    // Unbounded artwork fallback would scan ~1,200..2,400 rows.
    expect(resolveArtistCalls).toBe(200);

    // Out-of-window month returns early without scanning or resolving any artists.
    localCalls = 0;
    resolveArtistCalls = 0;
    const oow = genreArtists(filter(), 'genre:rock', '2025-06');
    expect(oow).toEqual({
      genre: 'genre:rock',
      month: '2025-06',
      artists: [],
      media: {},
    });
    expect(localCalls).toBe(2); // Only loadStoryWindow first/last check
    expect(resolveArtistCalls).toBe(0);
  } finally {
    db.close();
  }
});
