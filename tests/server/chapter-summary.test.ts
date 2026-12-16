import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog, setImageOverride } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import { calculationFor } from '../../src/server/analytics-cache/request';
import type { ChapterSummary, DashboardReport } from '../../src/shared/types';

const databases: ReturnType<typeof openDatabase>[] = [];
const apps: ReturnType<typeof createApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const db of databases.splice(0)) db.close();
});
const memory = () => {
  const db = openDatabase(':memory:');
  databases.push(db);
  return db;
};
const id = (ch: string) => ch.repeat(22);
const music = (
  ts: string,
  artist: string,
  ms_played: number | null = 60000,
  trackId = 'a',
) => ({
  ts,
  ms_played,
  master_metadata_track_name: `Song by ${artist}`,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${id(trackId)}`,
});
const podcast = (ts: string, show: string, ms_played = 120000) => ({
  ts,
  ms_played,
  episode_name: `Episode of ${show}`,
  episode_show_name: show,
  spotify_episode_uri: `spotify:episode:${id('p')}`,
});

function expectedFromReport(report: DashboardReport): ChapterSummary {
  return {
    summary: {
      events: report.summary.events,
      measured_ms: report.summary.measured_ms,
    },
    artists: report.artists.slice(0, 5).map(({ key, name, catalog }) => ({
      key,
      name,
      catalog,
    })),
  };
}

test('/api/chapter-summary matches /api/report?insights=0 across filters, ties, artist groups, non-music artists, catalog overrides, and empty chapters', async () => {
  const db = memory();
  importHistory(db, 'chapters.json', [
    // Grouped artist: Alpha + アルファ (3 plays total)
    music('2025-02-01T01:00:00Z', 'Alpha', 90000, '1'), // Jan 31 in Buenos Aires
    music('2025-02-02T12:00:00Z', 'アルファ', 90000, '2'),
    music('2025-02-03T12:00:00Z', 'Alpha', 20000, '3'), // filtered out when minimum_ms=30000
    // Tie on count=2, broken by measured_ms: Beta (200s) > Gamma (120s)
    music('2025-02-04T12:00:00Z', 'Beta', 100000, '4'),
    music('2025-02-05T12:00:00Z', 'Beta', 100000, '4'),
    music('2025-02-06T12:00:00Z', 'Gamma', 60000, '5'),
    music('2025-02-07T12:00:00Z', 'Gamma', 60000, '5'),
    // Tie on count=2 AND measured_ms=120s, broken by key localeCompare: Delta < Echo
    music('2025-02-08T12:00:00Z', 'Echo', 60000, '6'),
    music('2025-02-09T12:00:00Z', 'Echo', 60000, '6'),
    music('2025-02-10T12:00:00Z', 'Delta', 60000, '7'),
    music('2025-02-11T12:00:00Z', 'Delta', 60000, '7'),
    // 6th music artist (outside top 5 unless filtered)
    music('2025-02-12T12:00:00Z', 'Foxtrot', 50000, '8'),
    // Podcast show (non-music artist)
    podcast('2025-02-13T12:00:00Z', 'Talk Show', 180000),
    podcast('2025-02-14T12:00:00Z', 'Talk Show', 180000),
    // Mixed music + podcast under the same artist name (tests music_artist ownership check)
    music('2025-02-15T12:00:00Z', 'Hybrid', 60000, '9'),
    podcast('2025-02-16T12:00:00Z', 'Hybrid', 60000),
    // Outside the February chapter window
    music('2025-03-10T12:00:00Z', 'March Only', 60000, '0'),
  ]);

  const alphaId = id('a');
  const betaId = id('b');
  const hybridId = id('h');
  const talkId = id('k');
  mergeCatalog(
    db,
    'artist',
    alphaId,
    { name: 'Alpha', image: 'https://i.scdn.co/image/alpha' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    betaId,
    { name: 'Beta', image: 'https://i.scdn.co/image/beta' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    hybridId,
    { name: 'Hybrid', image: 'https://i.scdn.co/image/hybrid' },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    talkId,
    { name: 'Talk Show', image: 'https://i.scdn.co/image/talk' },
    'spotify-api',
  );

  // Group Alpha + アルファ and assign an owner-selected artist profile.
  const artists = createArtists(db);
  const grouped = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Alpha Collective',
    members: ['alpha', 'アルファ'],
  });
  artists.profile({
    key: grouped.key,
    revision: artists.configuration(grouped.key).revision,
    id: alphaId,
  });

  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const fetchJson = async <T>(
    path: string,
  ): Promise<{ data: T; res: Response }> => {
    const res = await app.handle(new Request('http://127.0.0.1:3005' + path));
    expect(res.status).toBe(200);
    return { data: (await res.json()) as T, res };
  };

  const queries = [
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC',
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=America/Argentina/Buenos_Aires',
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC&minimum_ms=30000',
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC&content=music',
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC&content=podcast',
    'range=custom&from=2025-02-15&to=2025-02-16&timezone=UTC&content=all',
    'range=custom&from=2025-02-15&to=2025-02-16&timezone=UTC&content=music',
    'range=custom&from=2024-01-01&to=2024-01-31&timezone=UTC', // empty chapter
  ];

  for (const query of queries) {
    const { data: report } = await fetchJson<DashboardReport>(
      `/api/report?${query}&insights=0`,
    );
    const { data: summary } = await fetchJson<ChapterSummary>(
      `/api/chapter-summary?${query}`,
    );
    expect(summary).toEqual(expectedFromReport(report));
    expect(Object.keys(summary).sort()).toEqual(['artists', 'summary']);
    expect(summary.artists.length).toBeLessThanOrEqual(5);
    for (const artist of summary.artists)
      expect(Object.keys(artist).sort()).toEqual(['catalog', 'key', 'name']);
  }

  // Verify exact top-5 tie-breaking and artist group name on the full Feb window.
  const { data: febMusic } = await fetchJson<ChapterSummary>(
    '/api/chapter-summary?range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC&content=music',
  );
  expect(febMusic.artists.map((a) => a.name)).toEqual([
    'Alpha Collective',
    'Beta',
    'Delta',
    'Echo',
    'Gamma',
  ]);
  expect(febMusic.artists[0].catalog?.image).toBe(
    'https://i.scdn.co/image/alpha',
  );

  // Verify empty chapter shape.
  const { data: empty } = await fetchJson<ChapterSummary>(
    '/api/chapter-summary?range=custom&from=2024-01-01&to=2024-01-31&timezone=UTC',
  );
  expect(empty).toEqual({
    summary: { events: 0, measured_ms: 0 },
    artists: [],
  });

  // Verify cache hit and catalog override invalidation.
  const customQuery =
    'range=custom&from=2025-02-01&to=2025-02-28&timezone=UTC&content=music';
  const calc = calculationFor(
    new URL(`http://127.0.0.1:3005/api/chapter-summary?${customQuery}`),
  );
  expect(calc).not.toBeNull();
  expect(calc!.catalog).toBe(true);
  expect(calc!.clock).toBe(false);

  const { res: cachedRes } = await fetchJson<ChapterSummary>(
    `/api/chapter-summary?${customQuery}`,
  );
  expect(cachedRes.headers.get('X-Analytics-Cache')).toBe('hit');

  setImageOverride(db, 'artist', alphaId, null);
  const { data: reportAfterOverride } = await fetchJson<DashboardReport>(
    `/api/report?${customQuery}&insights=0`,
  );
  const { data: summaryAfterOverride, res: invalidatedRes } =
    await fetchJson<ChapterSummary>(`/api/chapter-summary?${customQuery}`);
  expect(invalidatedRes.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(summaryAfterOverride).toEqual(expectedFromReport(reportAfterOverride));
  expect(summaryAfterOverride.artists[0].catalog?.image).toBeNull();
});
