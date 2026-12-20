import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import {
  calculationFor,
  type Calculation,
} from '../../src/server/analytics-cache/request';
import { exportArtistSettings } from '../../src/server/artists';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import {
  createFavoriteStories,
  favoriteStoryEvents,
} from '../../src/server/favorite-stories';
import { importHistory } from '../../src/server/importer';
import { favoriteTimelines } from '../../src/server/listening-stories-favorites';
import { createStoryArtwork } from '../../src/server/story-artwork';
import { monthWindow } from '../../src/server/story-values';
import { seedArtworkEdgeCases } from './fixtures/artwork-dataset';
import {
  favoriteKinds,
  favoriteMetrics,
} from '../../src/shared/listening-stories-favorites';
import type { StoryMedia } from '../../src/shared/listening-stories';

const uri = (n: number) => 'spotify:track:' + String(n).padStart(22, '0');
const id = (n: number) => String(n).padStart(22, '0');
const filters = (query = '') =>
  parseFilters(new URLSearchParams('range=all&timezone=UTC' + query));

test('createCalculator scans catalog at most once across all analytics endpoints on one revision', async () => {
  const db = openDatabase(':memory:');
  try {
    const events = [];
    // Multi-year history on matching calendar days so On This Day, Milestones,
    // Stories, Favorites, Home Timeline, Report, and Metadata Rankings all read catalog.
    for (const year of [2023, 2024, 2025]) {
      for (let day = 1; day <= 10; day++) {
        const d = String(day).padStart(2, '0');
        for (let n = 0; n < 3; n++) {
          events.push({
            ts: `${year}-03-${d}T1${n}:00:00Z`,
            ms_played: 180000,
            master_metadata_track_name: `Song ${n}`,
            master_metadata_album_artist_name: `Artist ${n}`,
            master_metadata_album_album_name: `Album ${n}`,
            spotify_track_uri: uri(n + 1),
            skipped: false,
          });
        }
      }
    }
    importHistory(db, 'shared-catalog.json', events);
    for (let n = 0; n < 3; n++) {
      mergeCatalog(
        db,
        'artist',
        id(100 + n),
        {
          name: `Artist ${n}`,
          image: `https://i.scdn.co/image/artist${n}`,
          genres: ['indie rock'],
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'album',
        id(200 + n),
        {
          name: `Album ${n}`,
          artist: `Artist ${n}`,
          image: `https://i.scdn.co/image/album${n}`,
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'track',
        id(n + 1),
        {
          name: `Song ${n}`,
          artist: `Artist ${n}`,
          album: `Album ${n}`,
          album_id: id(200 + n),
          image: `https://i.scdn.co/image/track${n}`,
          release_date: '2022-01-01',
        },
        'spotify-api',
      );
    }

    let catalogScans = 0;
    const origQuery = db.query.bind(db);
    (db as unknown as { query: typeof db.query }).query = ((sql: string) => {
      if (sql.includes('SELECT data_json FROM catalog')) catalogScans++;
      return origQuery(sql);
    }) as typeof db.query;

    const calc = createCalculator(db);
    const now = Date.UTC(2025, 2, 5, 12, 0, 0);
    const paths = [
      '/api/report?range=all&timezone=UTC',
      '/api/listening-stories?range=all&timezone=UTC',
      '/api/listening-stories/favorites?range=all&timezone=UTC&kind=artist&metric=events',
      '/api/listening-stories/favorites?range=all&timezone=UTC&kind=artist&metric=hours',
      '/api/listening-stories/favorites?range=all&timezone=UTC&kind=track&metric=events',
      '/api/listening-stories/favorites?range=all&timezone=UTC&kind=track&metric=hours',
      '/api/home-timeline?range=all&timezone=UTC',
      '/api/rankings?range=all&timezone=UTC&kind=genres',
      '/api/on-this-day?range=all&timezone=UTC',
      '/api/milestones?range=all&timezone=UTC',
    ];
    for (const path of paths) {
      const request = calculationFor(new URL(path, 'http://analytics.local'));
      expect(request).not.toBeNull();
      const result = await calc(request!, now);
      expect(result.status).toBe(200);
    }
    expect(catalogScans).toBe(1);

    // Updating catalog_revision automatically refreshes the shared catalog.
    setImageOverride(db, 'artist', id(100), null);
    const scansBeforeReload = catalogScans;
    const favReq = calculationFor(
      new URL(
        '/api/listening-stories/favorites?range=all&timezone=UTC&kind=artist&metric=events',
        'http://analytics.local',
      ),
    )!;
    const updated = await calc(favReq, now);
    expect(updated.status).toBe(200);
    expect(catalogScans).toBe(scansBeforeReload + 1);
    const payload = JSON.parse(new TextDecoder().decode(updated.bytes));
    expect(payload.media['artist:artist 0'].image).toBeNull();

    // Transaction error isolation: a failed calculation replaces current services cleanly.
    const invalid = {
      kind: '/api/unknown' as Calculation['kind'],
      query: '',
      timezone: 'UTC',
      catalog: true,
      clock: false,
    };
    await expect(calc(invalid, now)).rejects.toThrow(
      'Unknown analytical calculation.',
    );
    const scansAfterFailure = catalogScans;
    const afterFailure = await calc(favReq, now);
    expect(afterFailure.status).toBe(200);
    expect(catalogScans).toBe(scansAfterFailure + 1);
  } finally {
    db.close();
  }
});

test('createFavoriteStories matches eager art.music for hidden overrides, aliased tracks, grouped artists, non-music rows, and pre-window rows', () => {
  const db = openDatabase(':memory:');
  try {
    const { groupKey } = seedArtworkEdgeCases(db, {
      filename: 'favorites-edge-cases.json',
      includeJanuaryDirectSong: true,
      includeAliasedRepCatalog: true,
    });

    const analytics = createAnalytics(db);
    const f = filters('&content=all');
    const data = analytics.exploreData(f);
    const first = data.rows.length
      ? data.local(data.rows[0].occurred_at).day
      : null;
    const last = data.rows.length
      ? data.local(data.rows.at(-1)!.occurred_at).day
      : null;
    const start = monthWindow(first, last);
    const eagerArt = createStoryArtwork(
      createCatalog(db),
      new Map(
        exportArtistSettings(db).artist_profiles.map((p) => [
          p.artist_key,
          p.artist_id,
        ]),
      ),
    );
    for (const row of data.rows) {
      const day = data.local(row.occurred_at).day;
      if (start && day.slice(0, 7) < start) continue;
      if (row.content_type === 'music')
        eagerArt.music(row, data.resolveArtist(row), data.keyForTrack(row));
    }

    const source = favoriteStoryEvents(db, analytics, f);
    const favorite = createFavoriteStories(db, analytics);
    for (const kind of favoriteKinds) {
      for (const metric of favoriteMetrics) {
        const part = favorite(f, kind, metric);
        const [timeline] = favoriteTimelines(
          source.events,
          source.firstRecorded,
          { kind, metric },
        );
        const keys = new Set<string>();
        for (const window of timeline.windows)
          for (const rank of window.ranks) keys.add(kind + ':' + rank.key);
        const expectedMedia = Object.fromEntries(
          [...keys].slice(0, 4096).map((key): [string, StoryMedia] => [
            key,
            eagerArt.media.get(key) ?? {
              kind,
              name: key.slice(key.indexOf(':') + 1),
              image: null,
              artwork_kind: null,
            },
          ]),
        );
        expect(part.media).toEqual(expectedMedia);
      }
    }

    const artistPart = favorite(f, 'artist', 'events');
    // Pre-window oldfallback1 must not be picked; in-window newfallback2 wins.
    expect(artistPart.media['artist:fallbackartist']).toEqual({
      kind: 'artist',
      name: 'FallbackArtist',
      image: 'https://i.scdn.co/image/newfallback2',
      artwork_kind: 'album',
    });
    // Hidden artist override remains null.
    expect(artistPart.media['artist:hiddenartist'].image).toBeNull();
    // Grouped artist receives member B's album cover fallback.
    expect(artistPart.media['artist:' + groupKey]).toEqual({
      kind: 'artist',
      name: 'The Group',
      image: 'https://i.scdn.co/image/groupcover7',
      artwork_kind: 'album',
    });
    // Podcast-only artist gets null placeholder.
    expect(artistPart.media['artist:podcast host']).toEqual({
      kind: 'artist',
      name: 'podcast host',
      image: null,
      artwork_kind: null,
    });
    // Direct artist portrait.
    expect(artistPart.media['artist:directartist']).toEqual({
      kind: 'artist',
      name: 'DirectArtist',
      image: 'https://i.scdn.co/image/directartist90',
      artwork_kind: 'artist',
    });

    const trackPart = favorite(f, 'track', 'events');
    // Hidden track override remains null.
    expect(trackPart.media['track:' + uri(3)].image).toBeNull();
    // Aliased track resolves fallback cover from alias row.
    expect(trackPart.media['track:' + uri(4)]).toEqual({
      kind: 'track',
      name: 'Aliased Remaster',
      artist: 'AliasArtist',
      image: 'https://i.scdn.co/image/aliascover5',
      artwork_kind: 'album',
    });
    // Direct track cover.
    expect(trackPart.media['track:' + uri(9)]).toEqual({
      kind: 'track',
      name: 'Direct Song',
      artist: 'DirectArtist',
      image: 'https://i.scdn.co/image/directtrack9',
      artwork_kind: 'album',
    });
  } finally {
    db.close();
  }
});

test('createFavoriteStories resolves artwork only for ranked keys rather than all music rows', () => {
  const db = openDatabase(':memory:');
  try {
    // 30 distinct artists and tracks in one 28-day window; favorites ranks at most 12.
    const events = [];
    for (let i = 0; i < 30; i++) {
      const plays = i < 12 ? 20 - i : 1;
      for (let p = 0; p < plays; p++) {
        events.push({
          ts: new Date(
            Date.UTC(2025, 0, 1) + (i * 30 + p) * 60000,
          ).toISOString(),
          ms_played: 180000,
          master_metadata_track_name: `Song ${i}`,
          master_metadata_album_artist_name: `Artist ${i}`,
          master_metadata_album_album_name: `Album ${i}`,
          spotify_track_uri: uri(i + 1),
          skipped: false,
        });
      }
      mergeCatalog(
        db,
        'artist',
        id(1000 + i),
        { name: `Artist ${i}`, image: `https://i.scdn.co/image/artist${i}` },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'track',
        id(i + 1),
        {
          name: `Song ${i}`,
          artist: `Artist ${i}`,
          album: `Album ${i}`,
          image: `https://i.scdn.co/image/track${i}`,
        },
        'spotify-api',
      );
    }
    importHistory(db, 'ranked-only.json', events);
    const analytics = createAnalytics(db);

    const makeCountingCatalog = () => {
      const base = createCatalog(db);
      const counts = { album: 0, artist: 0, track: 0 };
      const wrapped = {
        ...base,
        find: ((kind, name, artist, trackUri) => {
          counts[kind]++;
          return base.find(kind, name, artist, trackUri);
        }) as typeof base.find,
        snapshot: () => {
          const snap = base.snapshot();
          return {
            ...snap,
            find: ((kind, name, artist, trackUri) => {
              counts[kind]++;
              return snap.find(kind, name, artist, trackUri);
            }) as typeof snap.find,
          };
        },
      };
      return { wrapped, counts };
    };

    const artistCat = makeCountingCatalog();
    const artistPart = createFavoriteStories(db, analytics, artistCat.wrapped)(
      filters(),
      'artist',
      'events',
    );
    const rankedArtists = Object.keys(artistPart.media).length;
    expect(rankedArtists).toBe(12);
    expect(artistCat.counts.artist).toBe(rankedArtists);
    expect(artistCat.counts.track).toBe(0);

    const trackCat = makeCountingCatalog();
    const trackPart = createFavoriteStories(db, analytics, trackCat.wrapped)(
      filters(),
      'track',
      'events',
    );
    const rankedTracks = Object.keys(trackPart.media).length;
    expect(rankedTracks).toBe(12);
    expect(trackCat.counts.track).toBe(rankedTracks);
    expect(trackCat.counts.artist).toBe(0);
  } finally {
    db.close();
  }
});
