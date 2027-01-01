import { parseEntityRequest, parseHistoryRequest } from '../analytics/filters';
import type { TrackGroupSet, WeeklyFavorite } from '../../shared/types';
import { parseFilters, type createAnalytics } from '../analytics';
import {
  isImageHidden,
  slimCatalog,
  type CatalogSnapshot,
  type createCatalog,
} from '../catalog';
import type { ArtistLookupSnapshot, createArtists } from '../artists';
import type { createTrackGroups } from '../track-groups';
import { parseRankingRequest, parseSearchRequest } from '../analytics/rankings';
import { parseWeeklyFavoritesRequest } from '../analytics/weekly';
import { json } from './response';
import { findArtistCatalog, rankingDecorators } from './ranking-decoration';
import { isMetadataRankingKind } from '../../shared/rankings';
import type { createMetadataRankings } from '../metadata-rankings';

type Services = {
  analytics: ReturnType<typeof createAnalytics>;
  catalog: ReturnType<typeof createCatalog>;
  artists: ReturnType<typeof createArtists>;
  trackGroups: ReturnType<typeof createTrackGroups>;
  decorateGroup: (group: TrackGroupSet) => TrackGroupSet;
  metadataRankings: ReturnType<typeof createMetadataRankings>;
};

export function decorateWeeklyFavorites(
  weekly: WeeklyFavorite[],
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
  snapshot?: CatalogSnapshot,
  artistSnapshot?: ArtistLookupSnapshot,
): WeeklyFavorite[] {
  if (!weekly.some((week) => week.music)) return weekly;
  const snap = snapshot ?? catalog.snapshot();
  const artistSnap = artistSnapshot ?? artists.lookupSnapshot();
  return weekly.map((week) => {
    if (!week.music) return week;
    const track = snap.find('track', week.title, week.artist, week.key);
    const album = week.album
      ? snap.find('album', week.album, week.artist)
      : null;
    const artist = findArtistCatalog(
      {
        key: week.artist_key,
        name: week.artist,
        artist: week.artist,
        music_artist: true,
      },
      catalog,
      artists,
      snap,
      artistSnap,
    );
    const hidden = isImageHidden(track);
    const albumImage = isImageHidden(album)
      ? null
      : album?.image ||
        (week.album ? snap.albumArtwork(week.album, week.artist)?.image : null);
    const image = hidden
      ? null
      : track?.image || albumImage || artist?.image || null;
    return {
      ...week,
      image,
      spotify_url: track
        ? `https://open.spotify.com/track/${track.id}`
        : /^spotify:track:[a-zA-Z0-9]{22}$/.test(week.key)
          ? `https://open.spotify.com/track/${week.key.slice(14)}`
          : null,
    };
  });
}

export function routeReports(
  req: Request,
  url: URL,
  services: Services,
): Response | null {
  const { analytics, catalog, artists, trackGroups, decorateGroup } = services;
  const path = url.pathname;
  const decorate = rankingDecorators(catalog, artists);
  if (path === '/api/rankings' && req.method === 'GET') {
    const request = parseRankingRequest(url.searchParams);
    const filters = parseFilters(url.searchParams);
    const { kind } = request;
    // Genres and decades read the saved catalog and are built apart from the
    // ranked selection, which only the archive revision invalidates.
    if (isMetadataRankingKind(kind))
      return json(services.metadataRankings(filters, { ...request, kind }));
    const page = analytics.rankings(filters, request);
    return json({ ...page, items: decorate[kind](page.items) });
  }
  if (path === '/api/search' && req.method === 'GET') {
    const request = parseSearchRequest(url.searchParams);
    const filters = parseFilters(url.searchParams);
    const effectiveFilters =
      request.scope === 'all'
        ? {
            ...filters,
            range: 'all' as const,
            anchor: 'latest' as const,
            from: '',
            to: '',
            minimum_ms: 0,
          }
        : filters;
    const result = analytics.search(effectiveFilters, request);
    const hasItems =
      result.artists.length > 0 ||
      result.tracks.length > 0 ||
      result.albums.length > 0;
    if (!hasItems) {
      return json({
        query: request.q,
        scope: request.scope,
        ...result,
      });
    }
    const snap = catalog.snapshot();
    const artistSnap = result.artists.some((item) => item.music_artist)
      ? artists.lookupSnapshot()
      : undefined;
    const searchDecorate = rankingDecorators(
      catalog,
      artists,
      snap,
      artistSnap,
    );
    return json({
      query: request.q,
      scope: request.scope,
      artists: searchDecorate.artists(result.artists),
      tracks: searchDecorate.tracks(result.tracks),
      albums: searchDecorate.albums(result.albums),
      totals: result.totals,
    });
  }
  if (path === '/api/on-repeat' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const result = analytics.onRepeat(filters);
    const hasItems =
      result.tracks.length > 0 ||
      result.artists.length > 0 ||
      result.albums.length > 0;
    if (!hasItems) return json(result);
    const snap = catalog.snapshot();
    const artistSnap = result.artists.some((item) => item.music_artist)
      ? artists.lookupSnapshot()
      : undefined;
    const repeatDecorate = rankingDecorators(
      catalog,
      artists,
      snap,
      artistSnap,
    );
    return json({
      ...result,
      tracks: repeatDecorate.tracks(result.tracks),
      artists: repeatDecorate.artists(result.artists),
      albums: repeatDecorate.albums(result.albums),
    });
  }
  if (path === '/api/weekly-favorites' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const { limit, fullFirst } = parseWeeklyFavoritesRequest(url.searchParams);
    return json({
      weekly: decorateWeeklyFavorites(
        analytics.weeklyFavorites(filters, limit, fullFirst),
        catalog,
        artists,
      ),
    });
  }
  if (path === '/api/chapter-summary' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const result = analytics.chapterSummary(filters);
    const snap = result.artists.length ? catalog.snapshot() : undefined;
    const artistSnap = result.artists.some((item) => item.music_artist)
      ? artists.lookupSnapshot()
      : undefined;
    return json({
      summary: result.summary,
      artists: result.artists.map((item) => ({
        key: item.key,
        name: item.name,
        catalog: slimCatalog(
          findArtistCatalog(item, catalog, artists, snap, artistSnap),
        ),
      })),
    });
  }
  if (path === '/api/explore/habits' && req.method === 'GET') {
    return json(analytics.habits(parseFilters(url.searchParams)));
  }
  if (path === '/api/explore/daily-trend' && req.method === 'GET') {
    return json(analytics.dailyTrend(parseFilters(url.searchParams)));
  }
  if (path === '/api/report' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    const report = analytics.dashboard(filters);
    const snap = catalog.snapshot();
    const artistSnap = report.artists.some((item) => item.music_artist)
      ? artists.lookupSnapshot()
      : undefined;
    const reportDecorate = rankingDecorators(
      catalog,
      artists,
      snap,
      artistSnap,
    );
    return json({
      ...report,
      tracks: reportDecorate.tracks(report.tracks),
      artists: reportDecorate.artists(report.artists),
      albums: reportDecorate.albums(report.albums),
    });
  }
  if (path === '/api/entity' && req.method === 'GET') {
    const { kind, key } = parseEntityRequest(url.searchParams);
    const detail = analytics.details(parseFilters(url.searchParams), kind, key);
    if (!detail)
      return json(
        { error: 'No events for this entity in the selected period.' },
        404,
      );
    const artistConfig =
      detail.kind === 'artist' && detail.music_artist && artists.has(detail.key)
        ? artists.configuration(detail.key)
        : null;
    return json({
      ...detail,
      ...(detail.kind === 'album'
        ? { album_artwork: catalog.albumArtwork(detail.name, detail.artist) }
        : {}),
      artist_config: artistConfig,
      grouping:
        detail.kind === 'track'
          ? (() => {
              const group = trackGroups.findGroup(detail.key);
              return group ? decorateGroup(group) : null;
            })()
          : null,
      catalog:
        detail.kind === 'artist'
          ? findArtistCatalog(detail, catalog, artists)
          : catalog.find(
              detail.kind,
              detail.name,
              detail.artist,
              detail.kind === 'track' ? detail.key : null,
            ),
      candidates:
        detail.kind === 'track' && detail.key.startsWith('local:music:')
          ? catalog.candidates(detail.name, detail.artist)
          : [],
      association:
        detail.kind === 'track' && detail.key.startsWith('local:music:')
          ? catalog.association(detail.name, detail.artist)
          : null,
      tracks: catalog.decorate('track', detail.tracks),
      albums: catalog.decorate('album', detail.albums),
    });
  }
  if (path === '/api/history' && req.method === 'GET') {
    const { offset, limit, search } = parseHistoryRequest(url.searchParams);
    const history = analytics.history(
      parseFilters(url.searchParams),
      offset,
      limit,
      search,
    );
    const snap = history.items.some((row) => row.content_type === 'music')
      ? catalog.snapshot()
      : undefined;
    return json({
      ...history,
      items: history.items.map((row) => {
        const { neighbor_interval_ms, ...observation } = row;
        const trackCatalog =
          row.content_type === 'music'
            ? snap!.find('track', row.title, row.artist, row.uri)
            : null;
        const trackDuration =
          row.track_duration_ms ?? trackCatalog?.duration_ms ?? null;
        let activity_listen_ms: number | null = null;
        let activity_time_source:
          'measured' | 'estimated' | 'track-duration' | 'unknown' = 'unknown';
        if (row.ms_played !== null) {
          activity_listen_ms = row.ms_played;
          activity_time_source = 'measured';
        } else if (
          row.content_type === 'music' &&
          trackDuration !== null &&
          trackDuration > 0 &&
          neighbor_interval_ms !== null
        ) {
          activity_listen_ms = Math.min(neighbor_interval_ms, trackDuration);
          activity_time_source = 'estimated';
        } else if (
          row.source === 'recent' &&
          row.content_type === 'music' &&
          trackDuration !== null
        ) {
          activity_listen_ms = trackDuration;
          activity_time_source = 'track-duration';
        }
        return {
          ...observation,
          catalog: slimCatalog(trackCatalog, { includeDuration: true }),
          activity_listen_ms,
          activity_time_source,
        };
      }),
    });
  }
  return null;
}
