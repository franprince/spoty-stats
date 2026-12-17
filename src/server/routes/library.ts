import type { Database } from 'bun:sqlite';
import type { TrackGroupSet } from '../../shared/types';
import {
  createArtists,
  type ArtistEntriesSnapshot,
  type ArtistsOptions,
} from '../artists';
import {
  createTrackGroups,
  type TrackGroupReviewSnapshot,
  type TrackGroupsOptions,
} from '../track-groups';
import type { createCatalog } from '../catalog';
import { json } from './response';

export function createLibrary(
  db: Database,
  catalog: ReturnType<typeof createCatalog>,
  options?: TrackGroupsOptions & ArtistsOptions,
) {
  const trackGroups = createTrackGroups(db, options);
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
  { trackGroups, artists }: ReturnType<typeof createLibrary>,
  preloadArtistEntries?: (
    signal: AbortSignal,
  ) => Promise<ArtistEntriesSnapshot>,
  preloadTrackGroupReview?: (
    signal: AbortSignal,
  ) => Promise<TrackGroupReviewSnapshot>,
) {
  const path = url.pathname;
  if (path === '/api/track-groups' && req.method === 'POST') {
    const body = await req.json();
    let snapshot: TrackGroupReviewSnapshot | undefined;
    trackGroups.validateJoin(body);
    if (preloadTrackGroupReview) {
      try {
        snapshot = await preloadTrackGroupReview(req.signal);
      } catch (error) {
        // A busy or failed worker must not fail the save: without a snapshot
        // the write computes on the main thread, as it always did.
        if (req.signal.aborted) throw error;
        trackGroups.validateJoin(body);
      }
    }
    return json(trackGroups.join(body, snapshot));
  }
  if (path === '/api/track-groups' && req.method === 'DELETE')
    return json(trackGroups.undo(await req.json()));
  async function preloadForMutation(body: unknown) {
    artists.validate(body);
    if (!preloadArtistEntries) return undefined;
    try {
      return await preloadArtistEntries(req.signal);
    } catch (error) {
      // A busy or failed worker must not fail the save: without a snapshot
      // the write computes on the main thread, as it always did.
      if (req.signal.aborted) throw error;
      artists.validate(body);
      return undefined;
    }
  }
  if (
    path === '/api/artists/profile' &&
    ['POST', 'DELETE'].includes(req.method)
  ) {
    const body = await req.json();
    const snapshot = await preloadForMutation(body);
    return json(artists.profile(body, req.method === 'DELETE', snapshot));
  }
  if (path === '/api/artist-groups' && req.method === 'POST') {
    const body = await req.json();
    const snapshot = await preloadForMutation(body);
    return json(artists.group(body, snapshot));
  }
  if (path === '/api/artist-groups' && req.method === 'DELETE') {
    const body = await req.json();
    const snapshot = await preloadForMutation(body);
    return json(artists.undo(body, snapshot));
  }

  return null;
}
