import { afterEach, expect, test } from 'bun:test';
import { importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { createAnalytics } from '../../src/server/analytics';
import { createArtists } from '../../src/server/artists';
import { createTrackGroups } from '../../src/server/track-groups';
import { createMetadataRankings } from '../../src/server/metadata-rankings';
import { routeReports } from '../../src/server/routes/reports';
import type {
  DashboardReport,
  OnRepeatResponse,
  SlimCatalogItem,
} from '../../src/shared/types';
import {
  closeDatabases,
  event as baseEvent,
  memory,
  onBeforeDatabaseClose,
} from './fixtures/database';

afterEach(closeDatabases);

const SLIM_CATALOG_KEYS = new Set([
  'kind',
  'id',
  'name',
  'image',
  'overrides',
  'fetched_at',
  'recovered_at',
]);

function trackEvent(
  ts: string,
  id: string,
  title: string,
  artist: string,
  album: string | null = 'Album',
  ms_played = 120000,
) {
  return baseEvent(ts, title, artist, {
    ms_played,
    skipped: undefined,
    master_metadata_album_album_name: album,
    spotify_track_uri: `spotify:track:${id.padStart(22, '0')}`,
  });
}

function projectSlim(
  item: SlimCatalogItem | null | undefined,
): SlimCatalogItem | null | undefined {
  if (!item) return item;
  const slim: SlimCatalogItem = {
    kind: item.kind,
    id: item.id,
    name: item.name,
    image: item.image,
  };
  if (item.recovered_at !== undefined) slim.recovered_at = item.recovered_at;
  if (item.fetched_at !== undefined) slim.fetched_at = item.fetched_at;
  if (item.overrides !== undefined) slim.overrides = item.overrides;
  return slim;
}

test('/api/on-repeat matches /api/report?insights=0 for period, top 10 tracks, top 3 artists, top 3 albums, artist_key, and slim catalog across filters', async () => {
  const db = memory();
  const events: ReturnType<typeof trackEvent>[] = [];
  let minute = 0;
  const push = (
    day: string,
    id: string,
    title: string,
    artist: string,
    album: string | null,
    count: number,
    ms_played = 120000,
  ) => {
    for (let i = 0; i < count; i++) {
      const hour = String(Math.floor(minute / 60) % 24).padStart(2, '0');
      const min = String(minute % 60).padStart(2, '0');
      minute++;
      events.push(
        trackEvent(
          `${day}T${hour}:${min}:00Z`,
          id,
          title,
          artist,
          album,
          ms_played,
        ),
      );
    }
  };

  // Top 3 artists each have many plays spread across albums/tracks.
  push('2026-09-10', '101', 'Alpha Hit', 'Artist 1', 'Album 1', 15);
  push('2026-09-11', '102', 'Alpha B-Side', 'Artist 1', 'Album 1', 12);
  push('2026-09-12', '201', 'Beta Hit', 'Artist 2', 'Album 2', 14);
  push('2026-09-13', '202', 'Beta B-Side', 'Artist 2', 'Album 2', 10);
  push('2026-09-14', '301', 'Gamma Hit', 'Artist 3', 'Album 3', 13);
  push('2026-09-15', '302', 'Gamma B-Side', 'Artist 3', 'Album 3', 9);

  // Artist 4 ranks outside the top 3 artists, but its single track ranks in top 10 tracks.
  // Also create a tie on count=8 to verify tie-aware rank parity.
  push('2026-09-16', '401', 'Solo Smash', 'Artist 4', 'Album 4', 11);
  push('2026-09-17', '501', 'Tied Track A', 'Artist 5', 'Album 5', 8);
  push('2026-09-18', '601', 'Tied Track B', 'Artist 6', 'Album 6', 8);
  push('2026-09-19', '701', 'Tenth Track', 'Artist 7', 'Album 7', 7);
  push('2026-09-20', '801', 'Eleventh Track', 'Artist 8', 'Album 8', 6);
  push('2026-09-21', '901', 'Short Play', 'Artist 9', 'Album 9', 5, 10000);

  importHistory(db, 'repeat.json', events);

  // Add rich catalog entries with heavy fields (genres, fields, artists, release_date)
  // to verify slim catalog projection strips them while preserving required fields.
  const track101 = '101'.padStart(22, '0');
  const track401 = '401'.padStart(22, '0');
  const artist1 = 'a1'.padStart(22, '0');
  const album1 = 'b1'.padStart(22, '0');
  mergeCatalog(
    db,
    'track',
    track101,
    {
      name: 'Alpha Hit',
      artist: 'Artist 1',
      album: 'Album 1',
      image: 'https://i.scdn.co/image/alpha-hit',
      genres: ['indie', 'synthpop'],
      release_date: '2026-01-15',
      duration_ms: 210000,
      artists: [{ id: artist1, name: 'Artist 1' }],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    track401,
    {
      name: 'Solo Smash',
      artist: 'Artist 4',
      album: 'Album 4',
      image: 'https://i.scdn.co/image/solo-smash',
      genres: ['rock'],
      release_date: '2025-11-01',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    artist1,
    {
      name: 'Artist 1',
      image: 'https://i.scdn.co/image/artist-1',
      genres: ['indie', 'dream pop'],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'album',
    album1,
    {
      name: 'Album 1',
      artist: 'Artist 1',
      image: 'https://i.scdn.co/image/album-1',
      release_date: '2026-01-15',
    },
    'spotify-api',
  );

  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  onBeforeDatabaseClose(() => app.close());

  const fetchJson = async <T>(path: string): Promise<T> => {
    const res = await app.handle(new Request('http://127.0.0.1:3005' + path));
    expect(res.status).toBe(200);
    return res.json();
  };

  for (const query of [
    'range=all&timezone=UTC',
    'range=all&timezone=UTC&minimum_ms=30000',
    'range=custom&from=2026-09-10&to=2026-09-19&timezone=UTC',
    'range=custom&from=2025-01-01&to=2025-01-07&timezone=UTC',
  ]) {
    const report = await fetchJson<DashboardReport>(
      `/api/report?${query}&insights=0`,
    );
    const repeat = await fetchJson<OnRepeatResponse>(`/api/on-repeat?${query}`);

    expect(repeat.filters).toEqual(report.filters);
    expect(repeat.period).toEqual(report.period);
    expect(repeat.empty).toBe(report.summary.events === 0);

    const artistKeys = new Map(report.artists.map((a) => [a.name, a.key]));
    expect(repeat.tracks).toEqual(
      report.tracks.slice(0, 10).map((t) => ({
        ...t,
        artist_key: artistKeys.get(t.artist) ?? t.artist,
        catalog: projectSlim(t.catalog),
      })),
    );
    expect(repeat.artists).toEqual(
      report.artists.slice(0, 3).map((a) => ({
        ...a,
        catalog: projectSlim(a.catalog),
      })),
    );
    expect(repeat.albums).toEqual(
      report.albums.slice(0, 3).map((a) => ({
        ...a,
        catalog: projectSlim(a.catalog),
      })),
    );

    // Every non-null catalog object contains only slim fields.
    for (const entry of [
      ...repeat.tracks,
      ...repeat.artists,
      ...repeat.albums,
    ]) {
      if (entry.catalog) {
        for (const key of Object.keys(entry.catalog)) {
          expect(SLIM_CATALOG_KEYS.has(key)).toBe(true);
        }
        expect('genres' in entry.catalog).toBe(false);
        expect('fields' in entry.catalog).toBe(false);
        expect('release_date' in entry.catalog).toBe(false);
        expect('artists' in entry.catalog).toBe(false);
      }
    }
  }

  // Verify Artist 4 is outside top 3 artists, yet Solo Smash carries Artist 4's exact artist_key.
  const full = await fetchJson<OnRepeatResponse>(
    '/api/on-repeat?range=all&timezone=UTC',
  );
  expect(full.tracks).toHaveLength(10);
  expect(full.artists).toHaveLength(3);
  expect(full.albums).toHaveLength(3);
  expect(full.artists.some((a) => a.name === 'Artist 4')).toBe(false);
  const soloSmash = full.tracks.find((t) => t.name === 'Solo Smash')!;
  expect(soloSmash).toBeDefined();
  const fullReport = await fetchJson<DashboardReport>(
    '/api/report?range=all&timezone=UTC&insights=0',
  );
  const artist4 = fullReport.artists.find((a) => a.name === 'Artist 4')!;
  expect(soloSmash.artist_key).toBe(artist4.key);

  // Tie-aware rank parity on top 10 tracks.
  const tiedB = full.tracks.find((t) => t.name === 'Tied Track B')!;
  const repeatRank =
    1 + full.tracks.filter((other) => other.count > tiedB.count).length;
  const reportRank =
    1 + fullReport.tracks.filter((other) => other.count > tiedB.count).length;
  expect(repeatRank).toBe(reportRank);

  // Artwork override hiding propagates to /api/on-repeat and invalidates cache.
  setImageOverride(db, 'track', track101, null);
  const afterHide = await fetchJson<OnRepeatResponse>(
    '/api/on-repeat?range=all&timezone=UTC',
  );
  const hiddenTrack = afterHide.tracks.find((t) => t.name === 'Alpha Hit')!;
  expect(hiddenTrack.catalog?.overrides).toEqual({ image: null });
});

test('/api/on-repeat caches by canonical filter parameters and invalidates on archive and catalog revisions', async () => {
  const db = memory();
  const trackId = '1'.padStart(22, '0');
  importHistory(db, 'cache.json', [
    trackEvent(
      '2026-09-10T10:00:00Z',
      '1',
      'Song One',
      'Artist One',
      'Album One',
    ),
  ]);
  const cache = createAnalyticsService(db);
  onBeforeDatabaseClose(() => cache.close());
  const app = createApp(db, {
    publicUrl: 'http://127.0.0.1:3005',
    analyticsService: cache,
  });
  onBeforeDatabaseClose(() => app.close());

  const cold = await app.handle(
    new Request('http://127.0.0.1:3005/api/on-repeat'),
  );
  expect(cold.status).toBe(200);
  expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');

  // Canonical equivalent query hits the same cache entry.
  const warm = await app.handle(
    new Request(
      'http://127.0.0.1:3005/api/on-repeat?timezone=UTC&range=all&content=music&minimum_ms=0',
    ),
  );
  expect(warm.status).toBe(200);
  expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');

  // Catalog revision invalidates /api/on-repeat.
  mergeCatalog(
    db,
    'track',
    trackId,
    {
      name: 'Song One',
      artist: 'Artist One',
      image: 'https://i.scdn.co/image/new',
    },
    'spotify-api',
  );
  const afterCatalog = await app.handle(
    new Request('http://127.0.0.1:3005/api/on-repeat'),
  );
  expect(afterCatalog.headers.get('X-Analytics-Cache')).toBe('miss');
  const catalogBody: OnRepeatResponse = await afterCatalog.json();
  expect(catalogBody.tracks[0].catalog?.image).toBe(
    'https://i.scdn.co/image/new',
  );

  // Archive revision invalidates /api/on-repeat.
  importHistory(db, 'cache-2.json', [
    trackEvent(
      '2026-09-11T10:00:00Z',
      '2',
      'Song Two',
      'Artist Two',
      'Album Two',
    ),
    trackEvent(
      '2026-09-11T10:05:00Z',
      '2',
      'Song Two',
      'Artist Two',
      'Album Two',
    ),
  ]);
  const afterArchive = await app.handle(
    new Request('http://127.0.0.1:3005/api/on-repeat'),
  );
  expect(afterArchive.headers.get('X-Analytics-Cache')).toBe('miss');
  const archiveBody: OnRepeatResponse = await afterArchive.json();
  expect(archiveBody.tracks[0].name).toBe('Song Two');
});

test('/api/on-repeat decorates at most 16 items per uncached request', async () => {
  const db = memory();
  const events: ReturnType<typeof trackEvent>[] = [];
  for (let i = 1; i <= 25; i++) {
    events.push(
      trackEvent(
        `2026-09-${String(Math.min(28, i)).padStart(2, '0')}T12:00:00Z`,
        String(i),
        `Track ${i}`,
        `Artist ${i}`,
        `Album ${i}`,
      ),
    );
  }
  importHistory(db, 'many.json', events);

  const analytics = createAnalytics(db);
  const artists = createArtists(db);
  const trackGroups = createTrackGroups(db);
  const metadataRankings = createMetadataRankings(db, analytics, artists);

  let decoratedTracks = 0;
  let decoratedAlbums = 0;
  let artistLookups = 0;

  const realCatalog = createCatalog(db);
  const spyCatalog = {
    ...realCatalog,
    snapshot: () => {
      const snap = realCatalog.snapshot();
      return {
        ...snap,
        find: (...args: Parameters<typeof snap.find>) => {
          if (args[0] === 'artist') artistLookups++;
          return snap.find(...args);
        },
      };
    },
    decorate: ((kind, items, snapshot) => {
      if (kind === 'track') decoratedTracks += items.length;
      if (kind === 'album') decoratedAlbums += items.length;
      return realCatalog.decorate(kind, items, snapshot);
    }) as ReturnType<typeof createCatalog>['decorate'],
  } as ReturnType<typeof createCatalog>;

  const url = new URL('http://127.0.0.1:3005/api/on-repeat');
  const res = routeReports(new Request(url), url, {
    analytics,
    catalog: spyCatalog,
    artists,
    trackGroups,
    decorateGroup: (g) => g,
    metadataRankings,
  });
  expect(res).not.toBeNull();
  expect(res!.status).toBe(200);
  expect(decoratedTracks).toBe(10);
  expect(decoratedAlbums).toBe(3);
  expect(artistLookups).toBe(3);
  expect(decoratedTracks + decoratedAlbums + artistLookups).toBeLessThanOrEqual(
    16,
  );
});
