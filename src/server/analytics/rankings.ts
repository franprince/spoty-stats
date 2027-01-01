import type { Observation, Ranking } from '../../shared/types';
import {
  isRankingKind,
  isRankingSort,
  rankingPageLimit,
  rankingSearchLimit,
  type RankingKind,
  type RankingPage,
  type RankingSort,
} from '../../shared/rankings';
import {
  globalSearchLimit,
  globalSearchMaxLimit,
  type SearchScope,
} from '../../shared/search';
import { createAlbumKeyMemoizer, normalize } from '../importer';
import type { artistResolver } from '../artists';
import type { calendar } from './calendar';
import { parsePagination } from './filters';

export type RankedEntry = Ranking & {
  /** Artist ranking key for track and album entries, captured on first encounter. */
  artist_key?: string;
};

/** Drop the internal artist_key from track and album entries where omitted. */
export function omitArtistKey({ artist_key, ...item }: RankedEntry): Ranking {
  void artist_key;
  return item;
}

/**
 * Every ranked entry of one selection, best first. Only the kinds counted from
 * the records live here: this is cached by the archive revision alone, so the
 * catalog-dependent kinds (genres, decades) are built in ../metadata-rankings.
 */
export type RankedSelection = {
  tracks: RankedEntry[];
  artists: Ranking[];
  albums: RankedEntry[];
};

export interface RankingRequest {
  kind: RankingKind;
  offset: number;
  limit: number;
  /** Normalized like the history search; empty means no search. */
  search: string;
  sort: RankingSort;
}

export interface SearchRequest {
  q: string;
  scope: SearchScope;
  limit: number;
}

/** Validate and canonicalize global search parameters. */
export function parseSearchRequest(params: URLSearchParams): SearchRequest {
  const rawQuery = params.get('q') ?? params.get('search') ?? '';
  if (rawQuery.length > rankingSearchLimit)
    throw new Error('Search query is too long.');
  const rawScope = params.get('scope') || 'all';
  if (rawScope !== 'all' && rawScope !== 'period')
    throw new Error('Invalid search scope.');
  const rawLimit = params.get('limit');
  let limit = globalSearchLimit;
  if (rawLimit !== null && rawLimit !== '') {
    const parsed = Number(rawLimit);
    if (
      !Number.isSafeInteger(parsed) ||
      parsed < 1 ||
      parsed > globalSearchMaxLimit
    )
      throw new Error('Invalid search limit.');
    limit = parsed;
  }
  return {
    q: normalize(rawQuery),
    scope: rawScope,
    limit,
  };
}

/** Validate and canonicalize the ranking parameters of a request. */
export function parseRankingRequest(params: URLSearchParams): RankingRequest {
  const kind = params.get('kind') || '';
  if (!isRankingKind(kind)) throw new Error('Invalid ranking kind.');
  const { offset, limit } = parsePagination(params, 50, rankingPageLimit);
  const search = params.get('search') || '';
  if (search.length > rankingSearchLimit)
    throw new Error('Ranking search is too long.');
  const sort = params.get('sort') || 'events';
  if (!isRankingSort(sort)) throw new Error('Invalid ranking sort.');
  return { kind, offset, limit, search: normalize(search), sort };
}

/**
 * Events first, then measured time, then key: a total order, so ties never
 * move. Track-length estimates never affect the order.
 */
export const byEvents = (
  a: Pick<Ranking, 'count' | 'measured_ms' | 'key'>,
  b: Pick<Ranking, 'count' | 'measured_ms' | 'key'>,
) =>
  b.count - a.count ||
  b.measured_ms - a.measured_ms ||
  a.key.localeCompare(b.key);

/**
 * Measured time first, then events, then key: a total order, so ties never
 * move. Track-length estimates and unknown durations never affect the order.
 */
export const byMeasuredTime = (
  a: Pick<Ranking, 'count' | 'measured_ms' | 'key'>,
  b: Pick<Ranking, 'count' | 'measured_ms' | 'key'>,
) =>
  b.measured_ms - a.measured_ms ||
  b.count - a.count ||
  a.key.localeCompare(b.key);

/** Count every track, artist and album of a selection once, in ranking order. */
export function rankSelection({
  rows,
  contentRows,
  local,
  keyForTrack,
  resolveArtist,
  firstArtistTimestamps,
  albumKey = createAlbumKeyMemoizer(),
}: {
  rows: Observation[];
  contentRows: Observation[];
  local: ReturnType<typeof calendar>;
  keyForTrack: (row: Observation) => string;
  resolveArtist: ReturnType<typeof artistResolver>;
  firstArtistTimestamps?: ReadonlyMap<string, number>;
  albumKey?: (artist: string, album: string) => string;
}): RankedSelection {
  const tracks = new Map<string, RankedEntry>();
  const artists = new Map<string, Ranking>();
  const albums = new Map<string, RankedEntry>();
  // An artist's first recorded day ignores the date range and minimum duration.
  let firstArtist: Map<string, string> | undefined;
  if (!firstArtistTimestamps) {
    firstArtist = new Map<string, string>();
    for (const row of contentRows) {
      const artist = resolveArtist(row).key;
      if (!firstArtist.has(artist))
        firstArtist.set(artist, local(row.occurred_at).day);
    }
  }
  const rank = <T extends RankedEntry>(
    map: Map<string, T>,
    key: string,
    name: string,
    row: Observation,
    day: string,
    artistKey?: string,
  ) => {
    let item = map.get(key);
    if (!item) {
      item = {
        key,
        name,
        artist: row.artist,
        uri: key.startsWith('spotify:track:') ? key : row.uri,
        count: 0,
        measured_ms: 0,
        measured_events: 0,
        estimated_ms: 0,
        estimated_events: 0,
        first_observed: day,
        ...(artistKey !== undefined ? { artist_key: artistKey } : {}),
      } as T;
      map.set(key, item);
    }
    item.count++;
    item.measured_ms += row.ms_played ?? 0;
    item.measured_events += Number(row.ms_played !== null);
    // The report summary's rule: an unmeasured event with a known track length
    // contributes that length as an estimate, kept apart from measured time.
    if (row.ms_played === null && row.track_duration_ms !== null) {
      item.estimated_ms! += row.track_duration_ms;
      item.estimated_events!++;
    }
    return item;
  };
  for (const row of rows) {
    const { day } = local(row.occurred_at);
    const artist = resolveArtist(row);
    rank(tracks, keyForTrack(row), row.title, row, day, artist.key);
    let artistFirstDay = day;
    if (!artists.has(artist.key)) {
      if (firstArtistTimestamps) {
        const firstTs = firstArtistTimestamps.get(artist.key);
        if (firstTs !== undefined) artistFirstDay = local(firstTs).day;
      } else {
        artistFirstDay = firstArtist!.get(artist.key) || day;
      }
    }
    const artistRank = rank(
      artists,
      artist.key,
      artist.name,
      row,
      artistFirstDay,
    );
    artistRank.artist = artist.name;
    artistRank.music_artist =
      (artistRank.music_artist ?? true) && row.content_type === 'music';
    // Records without an album name are never ranked as an album.
    if (row.album)
      rank(
        albums,
        albumKey(row.artist, row.album),
        row.album,
        row,
        day,
        artist.key,
      );
  }
  const sorted = <T extends Ranking>(map: Map<string, T>) =>
    [...map.values()].sort(byEvents);
  return {
    tracks: sorted(tracks),
    artists: sorted(artists),
    albums: sorted(albums),
  };
}

/** Text a ranking search matches: the name, the credited artist and group members. */
export function rankingSearchText(
  kind: RankingKind,
  item: Ranking,
  groupMembers: Map<string, string[]>,
) {
  const members =
    kind === 'artists' && item.music_artist
      ? (groupMembers.get(item.key) ?? [])
      : [];
  return normalize([item.name, item.artist, ...members].join(' '));
}

/** One page of a ranked list. A search narrows the list without renumbering it. */
export function pageRanking<T extends object, K extends RankingKind>(
  items: T[],
  searchText: () => string[],
  { kind, offset, limit, search }: RankingRequest & { kind: K },
): Omit<RankingPage, 'kind' | 'items'> & {
  kind: K;
  items: (T & { rank: number })[];
} {
  const ranked = (index: number) => ({
    ...items[index],
    rank: index + 1,
  });
  if (!search)
    return {
      kind,
      total: items.length,
      offset,
      limit,
      items: items
        .slice(offset, offset + limit)
        .map((_, index) => ranked(offset + index)),
    };
  const text = searchText();
  const matches: number[] = [];
  for (let index = 0; index < items.length; index++)
    if (text[index].includes(search)) matches.push(index);
  return {
    kind,
    total: matches.length,
    offset,
    limit,
    items: matches.slice(offset, offset + limit).map(ranked),
  };
}
