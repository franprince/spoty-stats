import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import type { createExplore } from '../explore';
import type { createCatalog } from '../catalog';
import type { createArtists } from '../artists';
import { deleteChapter, listChapters, saveChapter } from '../chapters';
import { json } from './response';
import { contextView } from '../../shared/explore-context';

export function routeExploreReports(
  req: Request,
  url: URL,
  explore: ReturnType<typeof createExplore>,
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
): Response | null {
  const path = url.pathname;
  const artistArtwork = (key: string, name: string, musicArtist: boolean) =>
    musicArtist
      ? artists.has(key)
        ? artists.find(key)
        : catalog.find('artist', name, name)
      : null;
  if (path === '/api/explore/compare' && req.method === 'GET') {
    const comparison = explore.compare(
      parseFilters(url.searchParams),
      url.searchParams.get('earlier_from') || '',
      url.searchParams.get('earlier_to') || '',
      url.searchParams.get('later_from') || '',
      url.searchParams.get('later_to') || '',
    );
    return json({
      ...comparison,
      leaders: comparison.leaders.map((item) => ({
        ...item,
        catalog: artistArtwork(item.key, item.name, item.music_artist),
      })),
    });
  }
  if (path === '/api/explore/rediscovery' && req.method === 'GET') {
    const result = explore.rediscovery(parseFilters(url.searchParams));
    return json({
      ...result,
      items: result.items.map((item) => ({
        ...item,
        catalog: catalog.find('track', item.title, item.artist, item.uri),
      })),
    });
  }
  if (path === '/api/explore/coverage' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    return json(
      explore.coverage(filters.timezone, Number(url.searchParams.get('year'))),
    );
  }
  if (path === '/api/explore/journeys' && req.method === 'GET') {
    const result = explore.journeys(
      parseFilters(url.searchParams),
      url.searchParams.get('key') || undefined,
      url.searchParams.get('search') || '',
    );
    return json({
      choices: result.choices.map((item) => ({
        ...item,
        catalog: artistArtwork(item.key, item.name, item.music_artist),
      })),
      journey: result.journey
        ? {
            ...result.journey,
            catalog: artistArtwork(
              result.journey.key,
              result.journey.name,
              result.journey.music_artist,
            ),
          }
        : null,
    });
  }
  if (path === '/api/explore/context' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const view = contextView(url.searchParams);
    return json(
      view === 'starts'
        ? explore.contextStarts(filters)
        : view === 'places'
          ? explore.contextPlaces(filters)
          : explore.context(filters),
    );
  }
  if (path === '/api/explore/sessions' && req.method === 'GET') {
    const result = explore.sessions(parseFilters(url.searchParams));
    return json({
      ...result,
      album_runs: {
        ...result.album_runs,
        top: result.album_runs.top.map((item) => ({
          ...item,
          album_artwork: catalog.albumArtwork(item.name, item.artist),
          catalog: catalog.find('album', item.name, item.artist),
        })),
      },
    });
  }
  return null;
}

export async function routeExplore(
  req: Request,
  url: URL,
  db: Database,
  explore: ReturnType<typeof createExplore>,
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
): Promise<Response | null> {
  const response = routeExploreReports(req, url, explore, catalog, artists);
  if (response) return response;
  const path = url.pathname;
  if (path === '/api/chapters' && req.method === 'GET')
    return json({ chapters: listChapters(db) });
  if (path === '/api/chapters' && req.method === 'POST')
    return json(saveChapter(db, await req.json()));
  if (path === '/api/chapters' && req.method === 'DELETE')
    return json({ deleted: deleteChapter(db, (await req.json()).id) });
  return null;
}
