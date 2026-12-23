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
import { slimCatalog, type createCatalog } from '../catalog';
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
  const decorateGroup = (group: TrackGroupSet): TrackGroupSet => {
    if (!group.members.length) return { ...group, members: [] };
    const snap = catalog.snapshot();
    return {
      ...group,
      members: group.members.map((member) => ({
        ...member,
        catalog: slimCatalog(
          snap.find('track', member.name, member.artist, member.uri),
        ),
      })),
    };
  };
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
  async function preloadForMutation<T>(
    validate: () => void,
    preload?: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> {
    validate();
    if (!preload) return undefined;
    try {
      return await preload(req.signal);
    } catch (error) {
      // A busy or failed worker must not fail the save: without a snapshot
      // the write computes on the main thread, as it always did.
      if (req.signal.aborted) throw error;
      validate();
      return undefined;
    }
  }
  if (path === '/api/track-groups' && req.method === 'POST') {
    const body = await req.json();
    const snapshot = await preloadForMutation(
      () => trackGroups.validateJoin(body),
      preloadTrackGroupReview,
    );
    return json(trackGroups.join(body, snapshot));
  }
  if (path === '/api/track-groups' && req.method === 'DELETE')
    return json(trackGroups.undo(await req.json()));
  if (
    path === '/api/artists/profile' &&
    ['POST', 'DELETE'].includes(req.method)
  ) {
    const body = await req.json();
    const snapshot = await preloadForMutation(
      () => artists.validate(body),
      preloadArtistEntries,
    );
    return json(artists.profile(body, req.method === 'DELETE', snapshot));
  }
  if (path === '/api/artist-groups' && req.method === 'POST') {
    const body = await req.json();
    const snapshot = await preloadForMutation(
      () => artists.validate(body),
      preloadArtistEntries,
    );
    return json(artists.group(body, snapshot));
  }
  if (path === '/api/artist-groups' && req.method === 'DELETE') {
    const body = await req.json();
    const snapshot = await preloadForMutation(
      () => artists.validate(body),
      preloadArtistEntries,
    );
    return json(artists.undo(body, snapshot));
  }

  return null;
}
