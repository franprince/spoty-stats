import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import type { createExplore } from '../explore';
import { parseComparePeriods } from '../explore/compare';
import {
  parseCoverageCompact,
  parseOptionalCoverageYear,
} from '../explore/coverage';
import { parseJourneyRequest } from '../explore/journeys';
import {
  slimCatalog,
  type CatalogSnapshot,
  type createCatalog,
} from '../catalog';
import type { ArtistLookupSnapshot, createArtists } from '../artists';
import { deleteChapter, listChapters, saveChapter } from '../chapters';
import { json } from './response';
import { findArtistCatalog } from './ranking-decoration';
import { contextView } from '../../shared/explore-context';

export function routeExploreReports(
  req: Request,
  url: URL,
  explore: ReturnType<typeof createExplore>,
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
): Response | null {
  const path = url.pathname;
  const artistArtwork = (
    key: string,
    name: string,
    musicArtist: boolean,
    snapshot?: CatalogSnapshot,
    artistSnapshot?: ArtistLookupSnapshot,
  ) =>
    musicArtist
      ? slimCatalog(
          findArtistCatalog(
            { key, name, artist: name, music_artist: true },
            catalog,
            artists,
            snapshot,
            artistSnapshot,
          ),
        )
      : null;
  if (path === '/api/explore/compare' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const { earlier_from, earlier_to, later_from, later_to } =
      parseComparePeriods(url.searchParams);
    const comparison = explore.compare(
      filters,
      earlier_from,
      earlier_to,
      later_from,
      later_to,
    );
    const hasMusicArtist = comparison.leaders.some((item) => item.music_artist);
    const snap = hasMusicArtist ? catalog.snapshot() : undefined;
    const artistSnap = hasMusicArtist ? artists.lookupSnapshot() : undefined;
    return json({
      ...comparison,
      leaders: comparison.leaders.map((item) => ({
        ...item,
        catalog: artistArtwork(
          item.key,
          item.name,
          item.music_artist,
          snap,
          artistSnap,
        ),
      })),
    });
  }
  if (path === '/api/explore/rediscovery' && req.method === 'GET') {
    const result = explore.rediscovery(parseFilters(url.searchParams));
    const snap = result.items.length ? catalog.snapshot() : undefined;
    return json({
      ...result,
      items: result.items.map((item) => ({
        ...item,
        catalog: slimCatalog(
          snap!.find('track', item.title, item.artist, item.uri),
        ),
      })),
    });
  }
  if (path === '/api/explore/coverage' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const year = parseOptionalCoverageYear(url.searchParams);
    const compact = parseCoverageCompact(url.searchParams);
    return json(
      compact
        ? explore.coverageCompact(filters.timezone, year)
        : year !== undefined
          ? explore.coverage(filters.timezone, year)
          : explore.coverage(filters.timezone),
    );
  }
  if (path === '/api/explore/journeys' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const { key, search } = parseJourneyRequest(url.searchParams);
    const result = explore.journeys(filters, key || undefined, search);
    const hasMusicArtist =
      result.choices.some((item) => item.music_artist) ||
      Boolean(result.journey?.music_artist);
    const snap = hasMusicArtist ? catalog.snapshot() : undefined;
    const artistSnap = hasMusicArtist ? artists.lookupSnapshot() : undefined;
    return json({
      choices: result.choices.map((item) => ({
        ...item,
        catalog: artistArtwork(
          item.key,
          item.name,
          item.music_artist,
          snap,
          artistSnap,
        ),
      })),
      journey: result.journey
        ? {
            ...result.journey,
            catalog: artistArtwork(
              result.journey.key,
              result.journey.name,
              result.journey.music_artist,
              snap,
              artistSnap,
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
    const snap = result.album_runs.top.length ? catalog.snapshot() : undefined;
    return json({
      ...result,
      album_runs: {
        ...result.album_runs,
        top: result.album_runs.top.map((item) => ({
          ...item,
          album_artwork: snap!.albumArtwork(item.name, item.artist),
          catalog: slimCatalog(snap!.find('album', item.name, item.artist)),
        })),
      },
    });
  }
  return null;
}

export async function routeChapters(
  req: Request,
  url: URL,
  db: Database,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/chapters' && req.method === 'GET')
    return json({ chapters: listChapters(db) });
  if (path === '/api/chapters' && req.method === 'POST')
    return json(saveChapter(db, await req.json()));
  if (path === '/api/chapters' && req.method === 'DELETE')
    return json({ deleted: deleteChapter(db, (await req.json()).id) });
  return null;
}
