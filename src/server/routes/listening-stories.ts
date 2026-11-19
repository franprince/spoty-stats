import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import type { createListeningStories } from '../listening-stories';
import {
  favoriteSelection,
  type createFavoriteStories,
} from '../favorite-stories';
import type { createHomeTimeline } from '../home-timeline';
import {
  listArtistOrigins,
  saveArtistOrigin,
  deleteArtistOrigin,
} from '../listening-stories-origins';
import { lookupArtistOrigins } from '../artist-origin-lookup';
import {
  saveEraName,
  deleteEraName,
  listEraNames,
} from '../listening-stories-eras';
import { json } from './response';
export async function routeListeningStories(
  req: Request,
  url: URL,
  db: Database,
  stories: ReturnType<typeof createListeningStories>,
  home: ReturnType<typeof createHomeTimeline>,
  favorites: ReturnType<typeof createFavoriteStories>,
): Promise<Response | null> {
  if (url.pathname === '/api/artist-origins/search' && req.method === 'GET')
    return json({
      candidates: await lookupArtistOrigins(url.searchParams.get('q') || ''),
    });
  // The names alone, for views that must not compute the whole story.
  if (url.pathname === '/api/listening-era-names' && req.method === 'GET')
    return json({ era_names: listEraNames(db) });
  if (url.pathname === '/api/listening-era-names' && req.method === 'POST')
    return json(saveEraName(db, await req.json()));
  if (url.pathname === '/api/listening-era-names' && req.method === 'DELETE')
    return json({ deleted: deleteEraName(db, (await req.json()).month) });
  if (url.pathname === '/api/listening-stories' && req.method === 'GET')
    return json(stories(parseFilters(url.searchParams)));
  if (
    url.pathname === '/api/listening-stories/favorites' &&
    req.method === 'GET'
  ) {
    const { kind, metric } = favoriteSelection(url.searchParams);
    return json(favorites(parseFilters(url.searchParams), kind, metric));
  }
  if (url.pathname === '/api/home-timeline' && req.method === 'GET')
    return json(home(parseFilters(url.searchParams)));
  if (url.pathname === '/api/artist-origins' && req.method === 'GET')
    return json({ entries: listArtistOrigins(db) });
  if (url.pathname === '/api/artist-origins' && req.method === 'POST')
    return json(saveArtistOrigin(db, await req.json()));
  if (url.pathname === '/api/artist-origins' && req.method === 'DELETE')
    return json({
      deleted: deleteArtistOrigin(db, (await req.json()).artist_key),
    });
  return null;
}
