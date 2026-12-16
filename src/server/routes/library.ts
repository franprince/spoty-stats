import type { Database } from 'bun:sqlite';
import type { TrackGroupSet } from '../../shared/types';
import { createArtists, type ArtistsOptions } from '../artists';
import { createTrackGroups } from '../track-groups';
import type { createCatalog } from '../catalog';
import { json } from './response';

export function createLibrary(
  db: Database,
  catalog: ReturnType<typeof createCatalog>,
  options?: ArtistsOptions,
) {
  const trackGroups = createTrackGroups(db);
  const artists = createArtists(db, {
    ...options,
    catalog: options?.catalog ?? catalog,
  });
  const decorateGroup = (group: TrackGroupSet): TrackGroupSet => ({
    ...group,
    members: group.members.map((member) => ({
      ...member,
      catalog: catalog.find('track', member.name, member.artist, member.uri),
    })),
  });
  return { trackGroups, artists, decorateGroup };
}

export async function routeLibrary(
  req: Request,
  url: URL,
  { trackGroups, artists, decorateGroup }: ReturnType<typeof createLibrary>,
) {
  const path = url.pathname;
  if (path === '/api/track-groups' && req.method === 'GET') {
    const review = trackGroups.review();
    const uri = url.searchParams.get('uri');
    const relevant = (group: TrackGroupSet) =>
      !uri || group.members.some((member) => member.uri === uri);
    return json({
      ...review,
      suggestions: review.suggestions.filter(relevant).map(decorateGroup),
      groups: review.groups.filter(relevant).map(decorateGroup),
    });
  }
  if (path === '/api/track-groups' && req.method === 'POST')
    return json(trackGroups.join(await req.json()));
  if (path === '/api/track-groups' && req.method === 'DELETE')
    return json(trackGroups.undo(await req.json()));
  if (path === '/api/artists' && req.method === 'GET')
    return json(artists.list(url.searchParams.get('search') || ''));
  if (
    path === '/api/artists/profile' &&
    ['POST', 'DELETE'].includes(req.method)
  )
    return json(artists.profile(await req.json(), req.method === 'DELETE'));
  if (path === '/api/artist-groups' && req.method === 'POST')
    return json(artists.group(await req.json()));
  if (path === '/api/artist-groups' && req.method === 'DELETE')
    return json(artists.undo(await req.json()));

  return null;
}
