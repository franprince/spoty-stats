import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
  createListeningStoriesOrigins,
} from '../../src/server/listening-stories';
import { importHistory } from '../../src/server/importer';
import { mergeCatalog } from '../../src/server/catalog';
import { saveEraName } from '../../src/server/listening-stories-eras';
import { saveArtistOrigin } from '../../src/server/listening-stories-origins';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import {
  pressRecords,
  readStories,
} from '../../src/components/explore/discography/eras';

const filter = () =>
  parseFilters(new URLSearchParams('range=all&timezone=UTC'));

const makeEvent = (
  day: string,
  artist: string,
  minute: number,
  album = `${artist} Album`,
) => ({
  ts: `${day}T10:${String(minute % 60).padStart(2, '0')}:00Z`,
  ms_played: 180000,
  master_metadata_track_name: `${artist} Track ${minute}`,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: album,
  spotify_track_uri: `spotify:track:${artist.replace(/\s+/g, '')}${minute}`,
  skipped: false,
  conn_country: 'US',
});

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
