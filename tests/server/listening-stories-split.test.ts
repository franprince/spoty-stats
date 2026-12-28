import { expect, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { createArtists } from '../../src/server/artists';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
  createListeningStoriesOrigins,
  genreArtistsSelection,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import {
  createCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import {
  genreAllocator,
  unknownGenre,
  type GenreAllocation,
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
    const collageFull = genreArtists(filter(), collageKey);
    expect(collageFull.months['2025-01']).toHaveLength(12);
    expect(collageFull.months['2025-01'].slice(0, 3)).toEqual(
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
      genreArtists(filter(), nonCollageKey).months['2025-01'],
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
        '/api/listening-stories/genre-artists?genre=unknown&metric=',
        '/api/listening-stories/genre-artists?genre=unknown&metric=bogus',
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
    const allOther = genreArtists(filter(), 'other');

    // Row-by-row reference calculation using core's visibleKeys.
    const data = analytics.exploreData(filter());
    const allocate = genreAllocator(createCatalog(db), new Map());
    const refByMonth = new Map<
      string,
      Map<
        string,
        {
          key: string;
          name: string;
          events: number;
          measured_ms: number;
          share: number;
        }
      >
    >();
    const refMonthEvents = new Map<string, number>();
    for (const row of data.rows) {
      const month = data.local(row.occurred_at).day.slice(0, 7);
      refMonthEvents.set(month, (refMonthEvents.get(month) ?? 0) + 1);
      const artist = data.resolveArtist(row);
      const alloc = allocate(row, artist);
      let otherWeight = 0;
      for (const entry of alloc) {
        if (entry.tag === unknownGenre) continue;
        if (!visibleKeys.has(entry.key)) otherWeight += entry.weight;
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
          measured_ms: 0,
          share: 0,
        };
        prev.events += otherWeight;
        prev.measured_ms += (row.ms_played ?? 0) * otherWeight;
        monthMap.set(artist.key, prev);
      }
    }
    const sortTop12 = (
      month: string,
      m:
        | Map<
            string,
            {
              key: string;
              name: string;
              events: number;
              measured_ms: number;
              share: number;
            }
          >
        | undefined,
    ) => {
      const monthTotal = refMonthEvents.get(month) ?? 0;
      return [...(m?.values() ?? [])]
        .map((entry) => ({
          ...entry,
          share: monthTotal ? entry.events / monthTotal : 0,
        }))
        .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
        .slice(0, 12);
    };

    expect(allOther.months).toEqual({
      '2025-01': sortTop12('2025-01', refByMonth.get('2025-01')),
      '2025-02': sortTop12('2025-02', refByMonth.get('2025-02')),
    });
    // Art08 contributed 2 * 0.5 = 1.0 to 'i-tie' (folded into Other) in Jan.
    expect(
      allOther.months['2025-01']?.find((a) => a.key === 'art08')?.events,
    ).toBe(1);
    // Uncataloged artist must not appear in Other.
    expect(
      allOther.months['2025-01']?.find((a) => a.key === 'nogenre'),
    ).toBeUndefined();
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

    // Measure current flat-URI-cache genreAllocator across 100,000 plays.
    const allocate = genreAllocator(spyCatalog, new Map());
    const t0 = performance.now();
    let checksum = 0;
    for (let i = 0; i < totalPlays; i++) {
      const alloc = allocate(rows[i], artists[i]);
      checksum += alloc.length;
    }
    const twoLevelMs = performance.now() - t0;

    // Zero cache-hit lookups: snapshot.find runs once per distinct (artist, track) pair.
    expect(snapshotFindCalls).toBe(distinctPairs);

    // Compare against a flat-key baseline (artist.key + ':' + (row.uri ?? row.title)).
    const snap = catalog.snapshot();
    const flatCache = new Map<string, GenreAllocation>();
    const baselineAlloc = genreAllocator(catalog, new Map());
    // Seed baselineAlloc once per distinct pair so both compute identical allocations.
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
      baselineChecksum += alloc.length;
    }
    const flatKeyMs = performance.now() - t1;
    void snap;

    expect(checksum).toBe(baselineChecksum);
    expect(twoLevelMs).toBeGreaterThanOrEqual(0);
    expect(flatKeyMs).toBeGreaterThanOrEqual(0);
    expect(twoLevelMs).toBeLessThan(5_000);

    // Measure and verify parity for createListeningStoriesGenreArtists('other')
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
    const otherAll = genreArtists(filter(), 'other');
    const otherMs = performance.now() - t2;

    // Row-by-row reference for 'other' in 2024-06.
    const refTotals = new Map<string, { key: string; events: number }>();
    const refAlloc = genreAllocator(catalog, new Map());
    for (let i = 0; i < totalPlays; i++) {
      const alloc = refAlloc(rows[i], artists[i]);
      for (const entry of alloc) {
        const refEntry = refTotals.get(entry.key) ?? {
          key: entry.key,
          events: 0,
        };
        refEntry.events += entry.weight;
        refTotals.set(entry.key, refEntry);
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
      for (const entry of alloc) {
        if (entry.tag === unknownGenre || refVisible.has(entry.key)) continue;
        w += entry.weight;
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

    const otherJune = otherAll.months['2024-06'];
    expect(otherJune).toHaveLength(12);
    expect(otherJune.map((a) => a.key)).toEqual(expectedJune.map((a) => a.key));
    for (let i = 0; i < expectedJune.length; i++) {
      expect(otherJune[i].events).toBeCloseTo(expectedJune[i].events, 10);
    }
    expect(otherMs).toBeLessThan(5_000);
  } finally {
    db.close();
  }
});

test('createListeningStoriesOrigins handles America/New_York DST month boundaries, mixed content types, and multi-country weights', () => {
  const db = openDatabase(':memory:');
  try {
    // Save multi-country and single-country origins.
    saveArtistOrigin(db, {
      artist_key: 'dual artist',
      countries: ['AR', 'UY'],
      meaning: 'origin',
      source_url: 'https://example.org/dual',
      note: '',
    });
    saveArtistOrigin(db, {
      artist_key: 'tri artist',
      countries: ['US', 'GB', 'CA'],
      meaning: 'origin',
      source_url: 'https://example.org/tri',
      note: '',
    });
    saveArtistOrigin(db, {
      artist_key: 'mixed music last',
      countries: ['JP'],
      meaning: 'origin',
      source_url: 'https://example.org/mixed-music-last',
      note: '',
    });
    saveArtistOrigin(db, {
      artist_key: 'mixed podcast last',
      countries: ['DE'],
      meaning: 'origin',
      source_url: 'https://example.org/mixed-podcast-last',
      note: '',
    });
    saveArtistOrigin(db, {
      artist_key: 'podcast only',
      countries: ['FR'],
      meaning: 'origin',
      source_url: 'https://example.org/podcast-only',
      note: '',
    });

    const rows = [
      // 2025-03-01T04:30:00Z is 2025-02-28 23:30 EST in America/New_York -> 2025-02
      event('2025-03-01T04:30:00Z', 'Late Feb', 'Dual Artist', {
        ms_played: 100_000,
      }),
      // 2025-03-01T05:30:00Z is 2025-03-01 00:30 EST in America/New_York -> 2025-03
      event('2025-03-01T05:30:00Z', 'Early Mar', 'Dual Artist', {
        ms_played: 200_000,
      }),
      // Mid-March (after spring-forward DST on 2025-03-09, EDT = UTC-4)
      event('2025-03-15T12:00:00Z', 'Mid Mar', 'Tri Artist', {
        ms_played: 300_000,
      }),
      // 2025-04-01T03:30:00Z is 2025-03-31 23:30 EDT -> 2025-03
      event('2025-04-01T03:30:00Z', 'Late Mar EDT', 'Tri Artist', {
        ms_played: 150_000,
      }),
      // 2025-04-01T04:30:00Z is 2025-04-01 00:30 EDT -> 2025-04
      event('2025-04-01T04:30:00Z', 'Early Apr EDT', 'Unmapped Artist', {
        ms_played: 120_000,
      }),
      // Mixed content: podcast first, then music -> lastCountries should be ['JP'],
      // artist counted in both JP and unknown.
      event('2025-04-10T12:00:00Z', 'Ep 1', 'Mixed Music Last', {
        ms_played: 60_000,
        episode_name: 'Ep 1',
        episode_show_name: 'Mixed Music Last',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
      }),
      event('2025-04-11T12:00:00Z', 'Song 1', 'Mixed Music Last', {
        ms_played: 180_000,
      }),
      // Mixed content: music first, then podcast -> lastCountries should be [],
      // artist counted in both DE and unknown.
      event('2025-04-12T12:00:00Z', 'Song 2', 'Mixed Podcast Last', {
        ms_played: 180_000,
      }),
      event('2025-04-13T12:00:00Z', 'Ep 2', 'Mixed Podcast Last', {
        ms_played: 60_000,
        episode_name: 'Ep 2',
        episode_show_name: 'Mixed Podcast Last',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
      }),
      // Podcast-only artist with saved origin -> should only count under unknown, not FR.
      event('2025-04-14T12:00:00Z', 'Ep 3', 'Podcast Only', {
        ms_played: 90_000,
        episode_name: 'Ep 3',
        episode_show_name: 'Podcast Only',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
      }),
      // Fall-back DST boundary: 2025-11-01T03:30:00Z is 2025-10-31 23:30 EDT -> 2025-10
      event('2025-11-01T03:30:00Z', 'Late Oct EDT', 'Dual Artist', {
        ms_played: 100_000,
      }),
      // 2025-11-01T04:30:00Z is 2025-11-01 00:30 EDT -> 2025-11
      // 2025-12-01T04:30:00Z is 2025-11-30 23:30 EST (after fall-back on Nov 2) -> 2025-11
      event('2025-12-01T04:30:00Z', 'Late Nov EST', 'Dual Artist', {
        ms_played: 100_000,
      }),
    ];

    importHistory(db, 'origins-dst-mixed.json', rows);
    const analytics = createAnalytics(db);
    const nyFilter = filter({ timezone: 'America/New_York', content: 'all' });
    const result = createListeningStoriesOrigins(db, analytics)(nyFilter);

    // Verify DST month placement.
    const monthByKey = new Map(result.months.map((m) => [m.month, m]));
    expect(
      monthByKey.get('2025-02')?.countries.map((c) => [c.key, c.events]),
    ).toEqual([
      ['AR', 0.5],
      ['UY', 0.5],
    ]);
    expect(monthByKey.get('2025-02')?.origin_coverage).toBe(1);

    // 2025-03 has 1 Dual Artist play (0.5 AR, 0.5 UY) + 2 Tri Artist plays (2/3 each for US, GB, CA).
    const marCountries = new Map(
      monthByKey.get('2025-03')!.countries.map((c) => [c.key, c]),
    );
    expect(marCountries.get('AR')?.events).toBeCloseTo(0.5, 10);
    expect(marCountries.get('AR')?.measured_ms).toBeCloseTo(100_000, 10);
    expect(marCountries.get('US')?.events).toBeCloseTo(2 / 3, 10);
    expect(marCountries.get('US')?.measured_ms).toBeCloseTo(150_000, 10);
    expect(marCountries.get('GB')?.events).toBeCloseTo(2 / 3, 10);
    expect(marCountries.get('CA')?.events).toBeCloseTo(2 / 3, 10);
    expect(monthByKey.get('2025-03')?.origin_coverage).toBe(1);

    // 2025-04 has 6 plays: 2 mapped music (JP, DE) + 4 unknown (1 unmapped music + 3 podcasts).
    expect(monthByKey.get('2025-04')?.origin_coverage).toBeCloseTo(2 / 6, 10);
    expect(monthByKey.get('2025-10')?.countries.map((c) => c.key)).toEqual([
      'AR',
      'UY',
    ]);
    expect(monthByKey.get('2025-11')?.countries.map((c) => c.key)).toEqual([
      'AR',
      'UY',
    ]);
    expect(monthByKey.has('2025-12')).toBe(false);

    // Verify mixed-content artist countries (last row wins) and artist_count.
    const artistByKey = new Map(result.origins.artists.map((a) => [a.key, a]));
    expect(artistByKey.get('mixed music last')?.countries).toEqual(['JP']);
    expect(artistByKey.get('mixed podcast last')?.countries).toEqual([]);
    expect(artistByKey.get('podcast only')?.countries).toEqual([]);

    const countryByKey = new Map(
      result.origins.countries.map((c) => [c.key, c]),
    );
    expect(countryByKey.get('JP')?.artist_count).toBe(1);
    expect(countryByKey.get('DE')?.artist_count).toBe(1);
    expect(countryByKey.get('FR')).toBeUndefined();
    // unknown artists: Unmapped Artist, Mixed Music Last, Mixed Podcast Last, Podcast Only = 4
    expect(countryByKey.get('unknown')?.artist_count).toBe(4);
    expect(result.origins.unknown_events).toBe(4);
  } finally {
    db.close();
  }
});

test('createListeningStoriesOrigins truncates plays before the 240-month start window', () => {
  const db = openDatabase(':memory:');
  try {
    saveArtistOrigin(db, {
      artist_key: 'old artist',
      countries: ['BR'],
      meaning: 'origin',
      source_url: 'https://example.org/old',
      note: '',
    });
    saveArtistOrigin(db, {
      artist_key: 'recent artist',
      countries: ['SE'],
      meaning: 'origin',
      source_url: 'https://example.org/recent',
      note: '',
    });

    // Span 245 months: 2005-01 through 2025-05 (MAX_MONTHS = 240 -> start = 2005-06).
    const rows = [
      // Pre-start months (both inside and outside safe month bounds)
      event('2005-01-01T02:00:00Z', 'Old Boundary', 'Old Artist', {
        ms_played: 100_000,
      }),
      event('2005-01-15T12:00:00Z', 'Old Mid 1', 'Old Artist', {
        ms_played: 100_000,
      }),
      event('2005-01-20T12:00:00Z', 'Old Mid 2', 'Old Artist', {
        ms_played: 100_000,
      }),
      event('2005-05-31T23:00:00Z', 'Just Before Start', 'Old Artist', {
        ms_played: 100_000,
      }),
      // First month inside window (2005-06)
      event('2005-06-15T12:00:00Z', 'Window Start', 'Recent Artist', {
        ms_played: 200_000,
      }),
      // Last month (2025-05)
      event('2025-05-15T12:00:00Z', 'Window End', 'Recent Artist', {
        ms_played: 200_000,
      }),
    ];
    importHistory(db, 'origins-truncation.json', rows);
    const analytics = createAnalytics(db);
    const result = createListeningStoriesOrigins(
      db,
      analytics,
    )(filter({ timezone: 'UTC' }));

    expect(result.months).toHaveLength(240);
    expect(result.months[0].month).toBe('2005-06');
    expect(result.months.at(-1)?.month).toBe('2025-05');
    expect(result.origins.artists.map((a) => a.key)).toEqual(['recent artist']);
    expect(result.origins.countries.map((c) => [c.key, c.events])).toEqual([
      ['SE', 2],
    ]);
    expect(result.origins.unknown_events).toBe(0);
  } finally {
    db.close();
  }
});

test('createListeningStoriesOrigins caches active month bounds so data.local runs far fewer times than rows.length', () => {
  const db = openDatabase(':memory:');
  try {
    saveArtistOrigin(db, {
      artist_key: 'artist 0',
      countries: ['US'],
      meaning: 'origin',
      source_url: 'https://example.org/a0',
      note: '',
    });

    const totalPlays = 6_000;
    const startMs = Date.UTC(2024, 0, 1, 0, 0, 0);
    const spanMs = 365 * 86_400_000;
    const stepMs = Math.floor(spanMs / totalPlays);
    const rows: Observation[] = new Array(totalPlays);
    const artistObjs = Array.from({ length: 20 }, (_, i) => ({
      key: `artist ${i}`,
      name: `Artist ${i}`,
    }));
    const artistByRow = new WeakMap<
      Observation,
      { key: string; name: string }
    >();
    for (let i = 0; i < totalPlays; i++) {
      const a = i % 20;
      const row: Observation = {
        id: String(i + 1),
        source: 'extended',
        content_type: 'music',
        occurred_at: startMs + i * stepMs,
        timestamp_kind: 'end',
        precision: 'second',
        title: `Track ${i}`,
        artist: `Artist ${a}`,
        album: `Album ${a}`,
        uri: `spotify:track:${i}`,
        ms_played: 180_000,
        track_duration_ms: 180_000,
        skipped: 0,
        reason_end: null,
        match_key: `m:${i}`,
        identity_key: `id:${i}`,
        occurrence: 1,
        raw_json: '{}',
      };
      rows[i] = row;
      artistByRow.set(row, artistObjs[a]);
    }

    const baseAnalytics = createAnalytics(db);
    const realLocal = baseAnalytics.exploreData(
      filter({ timezone: 'America/New_York' }),
    ).local;
    let localCalls = 0;
    const stubAnalytics = {
      exploreData: () => ({
        rows,
        local: (ts: number) => {
          localCalls++;
          return realLocal(ts);
        },
        resolveArtist: (row: Observation) => artistByRow.get(row)!,
      }),
    } as unknown as Analytics;

    const result = createListeningStoriesOrigins(
      db,
      stubAnalytics,
    )(filter({ timezone: 'America/New_York' }));

    // 2 calls in loadStoryWindow (first/last) + boundary rows (~30h/month out of ~730h/month ≈ 4%).
    expect(localCalls).toBeLessThan(totalPlays * 0.1);
    expect(result.months.length).toBeGreaterThanOrEqual(12);
    const totalCountryEvents = result.origins.countries.reduce(
      (sum, c) => sum + c.events,
      0,
    );
    expect(totalCountryEvents).toBe(totalPlays);
  } finally {
    db.close();
  }
});

test('genreArtistsSelection validates metric and /api/listening-stories/genre-artists ranks by hours when requested', async () => {
  expect(
    genreArtistsSelection(new URLSearchParams('genre=genre:rock')),
  ).toEqual({ genre: 'genre:rock', metric: 'share' });
  expect(
    genreArtistsSelection(
      new URLSearchParams('genre=genre:rock&metric=events'),
    ),
  ).toEqual({ genre: 'genre:rock', metric: 'events' });
  expect(
    genreArtistsSelection(new URLSearchParams('genre=other&metric=hours')),
  ).toEqual({ genre: 'other', metric: 'hours' });
  expect(() =>
    genreArtistsSelection(new URLSearchParams('genre=genre:rock&metric=plays')),
  ).toThrow('Invalid genre artists measure.');

  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'hours-rank.json', [
      event('2025-03-01T10:00:00Z', 'Short 1', 'Short Band', {
        ms_played: 60_000,
      }),
      event('2025-03-01T10:05:00Z', 'Short 2', 'Short Band', {
        ms_played: 60_000,
      }),
      event('2025-03-01T10:10:00Z', 'Short 3', 'Short Band', {
        ms_played: 60_000,
      }),
      event('2025-03-02T10:00:00Z', 'Long Epic', 'Long Band', {
        ms_played: 3_600_000,
      }),
    ]);
    mergeCatalog(
      db,
      'artist',
      'S'.repeat(22),
      { name: 'Short Band', artist: 'Short Band', genres: ['indie rock'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      'L'.repeat(22),
      { name: 'Long Band', artist: 'Long Band', genres: ['indie rock'] },
      'spotify-api',
    );

    const cache = createAnalyticsService(db, { useWorker: false });
    const app = createApp(db, {
      publicUrl: 'http://localhost:3001',
      analyticsService: cache,
    });
    try {
      const shareRes = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/genre-artists?genre=genre:indie%20rock&metric=share',
        ),
      );
      expect(shareRes.status).toBe(200);
      const shareBody = await shareRes.json();
      expect(
        shareBody.months['2025-03'].map((a: { name: string }) => a.name),
      ).toEqual(['Short Band', 'Long Band']);

      const hoursRes = await app.handle(
        new Request(
          'http://localhost:3001/api/listening-stories/genre-artists?genre=genre:indie%20rock&metric=hours',
        ),
      );
      expect(hoursRes.status).toBe(200);
      const hoursBody = await hoursRes.json();
      expect(
        hoursBody.months['2025-03'].map((a: { name: string }) => a.name),
      ).toEqual(['Long Band', 'Short Band']);
      expect(hoursBody.months['2025-03'][0]).toMatchObject({
        name: 'Long Band',
        events: 1,
        measured_ms: 3_600_000,
        share: 0.25,
      });
    } finally {
      cache.close();
    }
  } finally {
    db.close();
  }
});

test('createListeningStoriesGenreArtists handles DST boundaries, start truncation, fallback artwork, hidden overrides, and non-music placeholders across genre, other, and unknown', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'D');
    const trackUri = (n: number) => `spotify:track:${id(n)}`;

    // 10 genres so 'genre:tail-a' and 'genre:tail-b' fold into 'other'.
    const topGenres = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8'];
    for (let i = 0; i < topGenres.length; i++) {
      mergeCatalog(
        db,
        'artist',
        id(100 + i),
        {
          name: `Top ${i}`,
          artist: `Top ${i}`,
          genres: [topGenres[i]],
          image: `https://i.scdn.co/image/top${i}`,
        },
        'spotify-api',
      );
    }
    // FallbackArtist has no direct portrait; its in-window track supplies album cover fallback.
    mergeCatalog(
      db,
      'artist',
      id(201),
      {
        name: 'FallbackArtist',
        artist: 'FallbackArtist',
        genres: ['tail-a'],
      },
      'spotify-api',
    );
    // Pre-window track cover (must not leak into in-window fallback).
    mergeCatalog(
      db,
      'track',
      id(301),
      {
        name: 'PreWindow Song',
        artist: 'FallbackArtist',
        album: 'Old Album',
        image: 'https://i.scdn.co/image/prewindow',
      },
      'spotify-api',
    );
    // In-window track cover.
    mergeCatalog(
      db,
      'track',
      id(302),
      {
        name: 'InWindow Song',
        artist: 'FallbackArtist',
        album: 'New Album',
        image: 'https://i.scdn.co/image/inwindow',
      },
      'spotify-api',
    );
    // HiddenArtist has a hidden portrait override and must stay blank even with a track cover.
    mergeCatalog(
      db,
      'artist',
      id(202),
      {
        name: 'HiddenArtist',
        artist: 'HiddenArtist',
        genres: ['tail-a'],
        image: 'https://i.scdn.co/image/hidden-portrait',
      },
      'spotify-api',
    );
    setImageOverride(db, 'artist', id(202), null);
    mergeCatalog(
      db,
      'track',
      id(303),
      {
        name: 'Hidden Song',
        artist: 'HiddenArtist',
        album: 'Hidden Album',
        image: 'https://i.scdn.co/image/hidden-track',
      },
      'spotify-api',
    );

    const rows = [
      // Pre-window play (>240 months before 2025-05 -> before start 2005-06).
      event('2005-01-15T12:00:00Z', 'PreWindow Song', 'FallbackArtist', {
        ms_played: 180_000,
        master_metadata_album_album_name: 'Old Album',
        spotify_track_uri: trackUri(301),
      }),
      // Top 8 genres in 2025-03 (3 plays each so they beat tail-a).
      ...topGenres.flatMap((_, i) =>
        [0, 1, 2].map((p) =>
          event(
            `2025-03-${String(10 + p).padStart(2, '0')}T12:00:00Z`,
            `Top Track ${i}-${p}`,
            `Top ${i}`,
            {
              ms_played: 180_000,
              spotify_track_uri: trackUri(400 + i * 10 + p),
            },
          ),
        ),
      ),
      // America/New_York DST boundary: 2025-03-01T04:30:00Z -> 2025-02-28 23:30 EST -> 2025-02
      event('2025-03-01T04:30:00Z', 'InWindow Song', 'FallbackArtist', {
        ms_played: 180_000,
        master_metadata_album_album_name: 'New Album',
        spotify_track_uri: trackUri(302),
      }),
      // 2025-04-01T03:30:00Z -> 2025-03-31 23:30 EDT -> 2025-03
      event('2025-04-01T03:30:00Z', 'Hidden Song', 'HiddenArtist', {
        ms_played: 180_000,
        master_metadata_album_album_name: 'Hidden Album',
        spotify_track_uri: trackUri(303),
      }),
      // Podcast play -> lands in 'unknown' and gets placeholder media.
      event('2025-05-15T12:00:00Z', 'Episode 1', 'Pod Host', {
        ms_played: 120_000,
        episode_name: 'Episode 1',
        episode_show_name: 'Pod Host',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
      }),
    ];

    importHistory(db, 'genre-artists-edge.json', rows);
    const analytics = createAnalytics(db);
    const genreArtists = createListeningStoriesGenreArtists(db, analytics);
    const nyFilter = filter('timezone=America/New_York&content=all');

    // 1) Specific genre tag ('genre:tail-a')
    const tailA = genreArtists(nyFilter, 'genre:tail-a');
    expect(tailA.months).toEqual({
      '2025-02': [
        {
          key: 'fallbackartist',
          name: 'FallbackArtist',
          events: 1,
          measured_ms: 180_000,
          share: 1,
        },
      ],
      '2025-03': [
        {
          key: 'hiddenartist',
          name: 'HiddenArtist',
          events: 1,
          measured_ms: 180_000,
          share: 1 / 25,
        },
      ],
    });
    expect(tailA.media['artist:fallbackartist']).toEqual({
      kind: 'artist',
      name: 'FallbackArtist',
      image: 'https://i.scdn.co/image/inwindow',
      artwork_kind: 'album',
    });
    expect(tailA.media['artist:hiddenartist']).toEqual({
      kind: 'artist',
      name: 'HiddenArtist',
      image: null,
      artwork_kind: null,
    });

    // 2) 'other' folds 'tail-a' identically and excludes pre-window plays
    const other = genreArtists(nyFilter, 'other');
    expect(other.months).toEqual(tailA.months);
    expect(other.media).toEqual(tailA.media);

    // 3) 'unknown' includes podcast placeholder media
    const unknown = genreArtists(nyFilter, 'unknown');
    expect(unknown.months).toEqual({
      '2025-05': [
        {
          key: 'pod host',
          name: 'Pod Host',
          events: 1,
          measured_ms: 120_000,
          share: 1,
        },
      ],
    });
    expect(unknown.media['artist:pod host']).toEqual({
      kind: 'artist',
      name: 'pod host',
      image: null,
      artwork_kind: null,
    });
  } finally {
    db.close();
  }
});

test('createListeningStoriesGenreArtists reuses warm genreAllocator, avoids resolveBatch rescan, skips safe-margin data.local calls, and invalidates on stamp changes', () => {
  const db = openDatabase(':memory:');
  try {
    const id = (n: number) => String(n).padStart(22, 'E');
    // Seed Artist 2 in the DB so createArtists(db).profile() validates it as a current music artist.
    importHistory(db, 'seed-artist2.json', [
      event('2024-01-10T12:00:00Z', 'Track 2', 'Artist 2', {
        ms_played: 180_000,
        master_metadata_album_album_name: 'Album 2',
        spotify_track_uri: `spotify:track:${id(102)}`,
      }),
    ]);
    const profileArtistId = id(999);
    mergeCatalog(
      db,
      'artist',
      profileArtistId,
      {
        name: 'Profile Target',
        artist: 'Profile Target',
        genres: ['shoegaze'],
        image: 'https://i.scdn.co/image/profile999',
      },
      'spotify-api',
    );
    for (let a = 0; a < 10; a++) {
      const artistId = id(a + 1);
      const name = `Artist ${a}`;
      mergeCatalog(
        db,
        'artist',
        artistId,
        {
          name,
          artist: name,
          genres: [a % 2 === 0 ? 'rock' : 'jazz'],
          // Omit direct portraits for odd artists so fallback artwork resolution is exercised.
          ...(a % 2 === 0
            ? { image: `https://i.scdn.co/image/direct${a}` }
            : {}),
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'track',
        id(100 + a),
        {
          name: `Track ${a}`,
          artist: name,
          album: `Album ${a}`,
          image: `https://i.scdn.co/image/fallback${a}`,
        },
        'spotify-api',
      );
    }

    const totalPlays = 4_000;
    const startMs = Date.UTC(2024, 0, 1, 0, 0, 0);
    const spanMs = 365 * 86_400_000;
    const stepMs = Math.floor(spanMs / totalPlays);
    const rows: Observation[] = new Array(totalPlays);
    const artistObjs = Array.from({ length: 10 }, (_, a) => ({
      key: `artist ${a}`,
      name: `Artist ${a}`,
    }));
    const artistByRow = new WeakMap<
      Observation,
      { key: string; name: string }
    >();
    for (let i = 0; i < totalPlays; i++) {
      const a = i % 10;
      const row: Observation = {
        id: String(i + 1),
        source: 'extended',
        content_type: 'music',
        occurred_at: startMs + i * stepMs,
        timestamp_kind: 'end',
        precision: 'second',
        title: `Track ${a}`,
        artist: `Artist ${a}`,
        album: `Album ${a}`,
        uri: `spotify:track:${id(100 + a)}`,
        ms_played: 180_000,
        track_duration_ms: 180_000,
        skipped: 0,
        reason_end: null,
        match_key: `m:${i}`,
        identity_key: `id:${i}`,
        occurrence: 1,
        raw_json: '{}',
      };
      rows[i] = row;
      artistByRow.set(row, artistObjs[a]);
    }

    const baseAnalytics = createAnalytics(db);
    const nyFilter = filter('timezone=America/New_York');
    const realLocal = baseAnalytics.exploreData(nyFilter).local;
    let localCalls = 0;
    let resolveArtistCalls = 0;
    const stubAnalytics = {
      exploreData: () => ({
        rows,
        local: (ts: number) => {
          localCalls++;
          return realLocal(ts);
        },
        resolveArtist: (row: Observation) => {
          resolveArtistCalls++;
          return artistByRow.get(row)!;
        },
      }),
    } as unknown as Analytics;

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

    const genreArtists = createListeningStoriesGenreArtists(
      db,
      stubAnalytics,
      spyCatalog,
    );

    // Click 1 (cold): builds genreAllocator (1 snapshot) + StoryArtwork (1 snapshot).
    const jazz = genreArtists(nyFilter, 'genre:jazz');
    expect(snapshotCalls).toBe(2);
    expect(localCalls).toBeLessThan(totalPlays * 0.1);
    // Single-pass scan: resolveArtist runs exactly once per row (no resolveBatch rescan).
    expect(resolveArtistCalls).toBe(totalPlays);
    // Odd artists still get fallback album covers from pass-1 captureCandidate.
    expect(jazz.media['artist:artist 1']).toEqual({
      kind: 'artist',
      name: 'Artist 1',
      image: 'https://i.scdn.co/image/fallback1',
      artwork_kind: 'album',
    });

    // Click 2 (warm, same stamp): reuses genreAllocator (only 1 snapshot for per-request StoryArtwork).
    snapshotCalls = 0;
    trackFindCalls = 0;
    localCalls = 0;
    resolveArtistCalls = 0;
    const rock = genreArtists(nyFilter, 'genre:rock');
    expect(snapshotCalls).toBe(1);
    // Direct portraits only -> zero track catalog lookups from warm allocator or StoryArtwork.
    expect(trackFindCalls).toBe(0);
    expect(localCalls).toBeLessThan(totalPlays * 0.1);
    expect(resolveArtistCalls).toBe(totalPlays);
    expect(rock.media['artist:artist 0']?.image).toBe(
      'https://i.scdn.co/image/direct0',
    );

    // Updating catalog genres bumps catalog_revision -> invalidates warm genreAllocator.
    mergeCatalog(
      db,
      'artist',
      id(1),
      {
        name: 'Artist 0',
        artist: 'Artist 0',
        genres: ['synthpop'],
        image: 'https://i.scdn.co/image/direct0',
      },
      'spotify-api',
    );
    snapshotCalls = 0;
    const synthpop = genreArtists(nyFilter, 'genre:synthpop');
    expect(snapshotCalls).toBe(2);
    expect(synthpop.months['2024-01']?.map((a) => a.key)).toEqual(['artist 0']);

    // Updating an artist profile bumps archive revision -> refreshes profiles & genreAllocator.
    createArtists(db).profile({
      key: 'artist 2',
      id: profileArtistId,
      revision: Number(readState(db, 'revision')),
    });
    snapshotCalls = 0;
    const shoegaze = genreArtists(nyFilter, 'genre:shoegaze');
    expect(snapshotCalls).toBe(2);
    expect(shoegaze.months['2024-01']?.map((a) => a.key)).toEqual(['artist 2']);
    expect(shoegaze.media['artist:artist 2']).toEqual({
      kind: 'artist',
      name: 'Artist 2',
      image: 'https://i.scdn.co/image/profile999',
      artwork_kind: 'artist',
    });
  } finally {
    db.close();
  }
});
