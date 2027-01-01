import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
import type { MetadataRankingKind, RankingSort } from '../shared/rankings';
import {
  metadataLeaderLimit,
  type DecadeRankedItem,
  type GenreRankedItem,
  type MetadataCoverage,
  type MetadataLeader,
  type MetadataRankingPage,
} from '../shared/metadata-rankings';
import type { Analytics } from './explore/shared';
import { formatLocalDay } from './analytics/calendar';
import {
  byEvents,
  byMeasuredTime,
  pageRanking,
  type RankingRequest,
} from './analytics/rankings';
import { createCatalog } from './catalog';
import { artistProfileMap } from './artists';
import { readArchiveCatalogStamp } from './database';
import { createAlbumKeyMemoizer, normalize } from './importer';
import {
  genreAllocator,
  unknownGenre,
  type GenreAllocation,
} from './genre-attribution';
import { topK } from './top-k';

type Unranked<T> = Omit<T, 'rank'>;
type DualLeaders = Record<RankingSort, MetadataLeader[]>;
type GenreBucket = {
  kind: 'genres';
  base: Omit<Unranked<GenreRankedItem>, 'artists'>;
  leaders: DualLeaders;
  searchText: string;
};
type DecadeBucket = {
  kind: 'decades';
  base: Omit<Unranked<DecadeRankedItem>, 'albums' | 'years'>;
  leaders: DualLeaders;
  years: DecadeRankedItem['years'];
  searchText: string;
};
type Bucket = GenreBucket | DecadeBucket;
type SortedView = {
  items: (Unranked<GenreRankedItem> | Unranked<DecadeRankedItem>)[];
  /** Normalized search text per entry, in ranking order. */
  searchText: string[];
};
type Built = {
  period: { from: string | null; to: string | null };
  coverage: MetadataCoverage;
  buckets: Bucket[];
  views: Partial<Record<RankingSort, SortedView>>;
};
type Tally = {
  count: number;
  measured_ms: number;
  measured_events: number;
  estimated_ms: number;
  estimated_events: number;
};
type LeaderTally = Omit<MetadataLeader, 'detail'> & { detail: boolean };
type DenseGenreIds = {
  ids: Int32Array;
  weights: Float64Array;
  maxId: number;
};
type TrackRelease = {
  year: number | null;
  /** The album name saved with the track, for records that name none. */
  album: string | null;
};

const INITIAL_GENRE_CAPACITY = 16;

const tally = (): Tally => ({
  count: 0,
  measured_ms: 0,
  measured_events: 0,
  estimated_ms: 0,
  estimated_events: 0,
});
/** One listen, or the part of it a genre receives, by the ranked-selection rule. */
function count(into: Tally, row: Observation, weight = 1) {
  into.count += weight;
  into.measured_ms += (row.ms_played ?? 0) * weight;
  if (row.ms_played !== null) into.measured_events += weight;
  else if (row.track_duration_ms !== null) {
    into.estimated_ms += row.track_duration_ms * weight;
    into.estimated_events += weight;
  }
}
/** Split listens add up through fractions; drop the floating-point residue. */
const round = (value: number) => Math.round(value * 10000) / 10000;
const rounded = (value: Tally): Tally => ({
  count: round(value.count),
  measured_ms: Math.round(value.measured_ms),
  measured_events: round(value.measured_events),
  estimated_ms: Math.round(value.estimated_ms),
  estimated_events: round(value.estimated_events),
});
const comparatorFor = (sort: RankingSort) =>
  sort === 'measured_time' ? byMeasuredTime : byEvents;
function leaders<K>(map: Map<K, LeaderTally>): DualLeaders {
  const all: MetadataLeader[] = [];
  for (const item of map.values()) {
    all.push({
      ...item,
      count: round(item.count),
      measured_ms: Math.round(item.measured_ms),
    });
  }
  return {
    events: topK(all, metadataLeaderLimit, byEvents),
    measured_time: topK(all, metadataLeaderLimit, byMeasuredTime),
  };
}
function project(entry: Built, sort: RankingSort): SortedView {
  let view = entry.views[sort];
  if (view) return view;
  const compare = comparatorFor(sort);
  const ordered = [...entry.buckets].sort((a, b) => compare(a.base, b.base));
  view = {
    items: ordered.map((bucket) =>
      bucket.kind === 'genres'
        ? { ...bucket.base, artists: bucket.leaders[sort] }
        : {
            ...bucket.base,
            albums: bucket.leaders[sort],
            years: bucket.years,
          },
    ),
    searchText: ordered.map((bucket) => bucket.searchText),
  };
  entry.views[sort] = view;
  return view;
}
function lead(
  map: Map<string, LeaderTally>,
  key: string,
  name: string,
  artist: string,
  row: Observation,
  weight: number,
  detail: boolean,
) {
  let item = map.get(key);
  if (!item) {
    item = { key, name, artist, count: 0, measured_ms: 0, detail };
    map.set(key, item);
  }
  item.count += weight;
  item.measured_ms += (row.ms_played ?? 0) * weight;
  // A record that names the album makes its listening details available, and
  // its spelling is the one those details use.
  if (detail && !item.detail) Object.assign(item, { name, artist, detail });
}
/** The year of a saved release date; `0000` is the provider's "not known". */
export function releaseYear(date: string | null | undefined) {
  const year = Number(/^(\d{4})(?:-|$)/.exec(date ?? '')?.[1]);
  return year >= 1000 ? year : null;
}

/**
 * Genres and release decades of a selection's counted music listens.
 *
 * Both lists read the saved catalog, so they change when the catalog changes
 * although the listening history did not. They are therefore built here and
 * retained under the archive revision *and* the catalog revision, like
 * Stories — never in the engine's ranked selection, which only the archive
 * revision invalidates.
 */
export function createMetadataRankings(
  db: Database,
  analytics: Analytics,
  now = Date.now,
  catalog = createCatalog(db),
) {
  const built = new Map<string, Built>();
  let stamp = '';
  let cachedAllocate: ReturnType<typeof genreAllocator> | null = null;
  let genreIdByTag = new Map<string, number>([[unknownGenre, 0]]);
  let genreKeys: string[] = ['unknown'];
  let genreNames: string[] = [unknownGenre];
  let genreSearchText: string[] = [normalize(unknownGenre)];
  let allocGenreIds = new Map<GenreAllocation, DenseGenreIds>();
  let cachedSource:
    ReturnType<typeof catalog.snapshot> | typeof catalog | null = null;
  const trackByUri = new Map<string, TrackRelease>();
  const trackByTitle = new Map<string, Map<string, TrackRelease>>();
  const albumYears = new Map<string, Map<string, number | null>>();

  const registerGenreIds = (allocations: GenreAllocation): DenseGenreIds => {
    const ids = new Int32Array(allocations.length);
    const weights = new Float64Array(allocations.length);
    let maxId = 0;
    for (let j = 0; j < allocations.length; j++) {
      const alloc = allocations[j];
      let id = genreIdByTag.get(alloc.tag);
      if (id === undefined) {
        id = genreKeys.length;
        genreIdByTag.set(alloc.tag, id);
        genreKeys.push(alloc.key);
        genreNames.push(alloc.tag);
        genreSearchText.push(normalize(alloc.tag));
      }
      ids[j] = id;
      weights[j] = alloc.weight;
      if (id > maxId) maxId = id;
    }
    const entry: DenseGenreIds = { ids, weights, maxId };
    allocGenreIds.set(allocations, entry);
    return entry;
  };

  function genres(rows: Observation[], data: Selection): Omit<Built, 'period'> {
    const allocate =
      cachedAllocate ??
      (cachedAllocate = genreAllocator(catalog, artistProfileMap(db)));
    const all = tally();
    const initialCap = Math.max(INITIAL_GENRE_CAPACITY, genreKeys.length);
    let genreCount = new Float64Array(initialCap);
    let genreMeasuredMs = new Float64Array(initialCap);
    let genreMeasuredEvents = new Float64Array(initialCap);
    let genreEstimatedMs = new Float64Array(initialCap);
    let genreEstimatedEvents = new Float64Array(initialCap);
    const genreArtists: (Map<number, LeaderTally> | undefined)[] = new Array(
      initialCap,
    );
    const artistIdByKey = new Map<string, number>();
    let nextArtistId = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const artist = data.resolveArtist(row);
      count(all, row);
      const allocations = allocate(row, artist);
      let dense = allocGenreIds.get(allocations);
      if (dense === undefined) dense = registerGenreIds(allocations);
      const maxId = dense.maxId;
      if (maxId >= genreCount.length) {
        const nextLen = Math.max(maxId + 1, genreCount.length * 2);
        const grow = (arr: Float64Array) => {
          const next = new Float64Array(nextLen);
          next.set(arr);
          return next;
        };
        genreCount = grow(genreCount);
        genreMeasuredMs = grow(genreMeasuredMs);
        genreMeasuredEvents = grow(genreMeasuredEvents);
        genreEstimatedMs = grow(genreEstimatedMs);
        genreEstimatedEvents = grow(genreEstimatedEvents);
      }
      const ms = row.ms_played ?? 0;
      const hasMeasured = row.ms_played !== null;
      const estMs = !hasMeasured ? (row.track_duration_ms ?? -1) : -1;
      const hasEstimated = !hasMeasured && row.track_duration_ms !== null;
      const ids = dense.ids;
      const weights = dense.weights;
      let artistId = -1;
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j];
        const weight = weights[j];
        const weightedMs = ms * weight;
        genreCount[id] += weight;
        genreMeasuredMs[id] += weightedMs;
        if (hasMeasured) genreMeasuredEvents[id] += weight;
        else if (hasEstimated) {
          genreEstimatedMs[id] += estMs * weight;
          genreEstimatedEvents[id] += weight;
        }
        if (id === 0) continue;
        if (artistId < 0) {
          const existingId = artistIdByKey.get(artist.key);
          if (existingId !== undefined) {
            artistId = existingId;
          } else {
            artistId = nextArtistId++;
            artistIdByKey.set(artist.key, artistId);
          }
        }
        let artists = genreArtists[id];
        if (!artists) {
          artists = new Map<number, LeaderTally>();
          genreArtists[id] = artists;
        }
        let leader = artists.get(artistId);
        if (!leader) {
          leader = {
            key: artist.key,
            name: artist.name,
            artist: artist.name,
            count: 0,
            measured_ms: 0,
            detail: true,
          };
          artists.set(artistId, leader);
        }
        leader.count += weight;
        leader.measured_ms += weightedMs;
      }
    }
    const buckets: GenreBucket[] = [];
    const len = Math.min(genreCount.length, genreKeys.length);
    for (let id = 1; id < len; id++) {
      const rawCount = genreCount[id];
      if (rawCount <= 0) continue;
      const totals: Tally = {
        count: round(rawCount),
        measured_ms: Math.round(genreMeasuredMs[id]),
        measured_events: round(genreMeasuredEvents[id]),
        estimated_ms: Math.round(genreEstimatedMs[id]),
        estimated_events: round(genreEstimatedEvents[id]),
      };
      const artists = genreArtists[id]!;
      buckets.push({
        kind: 'genres',
        base: {
          key: genreKeys[id],
          name: genreNames[id],
          ...totals,
          share: round(totals.count / all.count),
          artist_count: artists.size,
        },
        leaders: leaders(artists),
        searchText: genreSearchText[id],
      });
    }
    return {
      coverage: coverage(all, {
        count: genreCount[0],
        measured_ms: genreMeasuredMs[0],
        measured_events: genreMeasuredEvents[0],
        estimated_ms: genreEstimatedMs[0],
        estimated_events: genreEstimatedEvents[0],
      }),
      buckets,
      views: {},
    };
  }
  function decades(
    rows: Observation[],
    data: Selection,
  ): Omit<Built, 'period'> {
    const all = tally(),
      unknown = tally();
    const source =
      cachedSource ??
      (cachedSource =
        typeof catalog.snapshot === 'function' ? catalog.snapshot() : catalog);
    if ('isEmpty' in source && source.isEmpty) {
      for (const row of rows) {
        count(all, row);
        count(unknown, row);
      }
      return {
        coverage: coverage(all, unknown),
        buckets: [],
        views: {},
      };
    }
    const albumKey = data.albumKey ?? createAlbumKeyMemoizer();
    // The saved track's release date wins; the saved album matched by the
    // record's album name only dates a listen whose track has none.
    const trackRelease = (row: Observation): TrackRelease => {
      const uri = row.uri;
      if (uri && !uri.startsWith('local:music:')) {
        let found = trackByUri.get(uri);
        if (!found) {
          const track = source.find('track', row.title, row.artist, uri);
          found = {
            year: releaseYear(track?.release_date),
            album: track?.album?.trim() || null,
          };
          trackByUri.set(uri, found);
        }
        return found;
      }
      let byTitle = trackByTitle.get(row.artist);
      if (!byTitle) trackByTitle.set(row.artist, (byTitle = new Map()));
      let found = byTitle.get(row.title);
      if (!found) {
        const track = source.find('track', row.title, row.artist, uri);
        found = {
          year: releaseYear(track?.release_date),
          album: track?.album?.trim() || null,
        };
        byTitle.set(row.title, found);
      }
      return found;
    };
    const fallbackAlbumYear = (
      artist: string,
      album: string,
    ): number | null => {
      let byAlbum = albumYears.get(artist);
      if (!byAlbum) albumYears.set(artist, (byAlbum = new Map()));
      let year = byAlbum.get(album);
      if (year === undefined) {
        year = releaseYear(source.find('album', album, artist)?.release_date);
        byAlbum.set(album, year);
      }
      return year;
    };
    const byDecade = new Map<
      number,
      {
        totals: Tally;
        album_events: number;
        albums: Map<string, LeaderTally>;
        years: Map<number, { count: number; measured_ms: number }>;
      }
    >();
    for (const row of rows) {
      count(all, row);
      const track = trackRelease(row);
      const year =
        track.year ??
        (row.album ? fallbackAlbumYear(row.artist, row.album) : null);
      if (year === null) {
        count(unknown, row);
        continue;
      }
      const start = Math.floor(year / 10) * 10;
      let decade = byDecade.get(start);
      if (!decade) {
        decade = {
          totals: tally(),
          album_events: 0,
          albums: new Map(),
          years: new Map(),
        };
        byDecade.set(start, decade);
      }
      count(decade.totals, row);
      let inYear = decade.years.get(year);
      if (!inYear) {
        inYear = { count: 0, measured_ms: 0 };
        decade.years.set(year, inYear);
      }
      inYear.count++;
      inYear.measured_ms += row.ms_played ?? 0;
      // Album identity is the Albums ranking's: credited artist and album
      // name. Records that name no album join through the saved track's album.
      const album = row.album || track.album;
      if (album) {
        decade.album_events++;
        lead(
          decade.albums,
          albumKey(row.artist, album),
          album,
          row.artist,
          row,
          1,
          !!row.album,
        );
      }
    }
    const buckets: DecadeBucket[] = [...byDecade].map(([start, decade]) => {
      const totals = rounded(decade.totals);
      const name = start + 's';
      const years = [...decade.years]
        .map(([year, value]) => ({ year, ...value }))
        .sort((a, b) => a.year - b.year);
      return {
        kind: 'decades',
        base: {
          key: 'decade:' + start,
          name,
          ...totals,
          share: round(totals.count / all.count),
          album_count: decade.albums.size,
          album_events: decade.album_events,
        },
        leaders: leaders(decade.albums),
        years,
        // A decade is found by its name or by any release year it holds.
        searchText: normalize(
          [name, ...years.map((entry) => entry.year)].join(' '),
        ),
      };
    });
    return {
      coverage: coverage(all, unknown),
      buckets,
      views: {},
    };
  }
  type Selection = ReturnType<Analytics['exploreData']>;
  function coverage(all: Tally, unknown: Tally): MetadataCoverage {
    const unknownEvents = round(unknown.count);
    return {
      music_events: all.count,
      known_events: round(all.count - unknownEvents),
      unknown_events: unknownEvents,
      measured_ms: all.measured_ms,
      unknown_measured_ms: Math.round(unknown.measured_ms),
    };
  }
  return (
    filters: Filters,
    request: RankingRequest & { kind: MetadataRankingKind },
  ): MetadataRankingPage => {
    const current = readArchiveCatalogStamp(db);
    if (current !== stamp) {
      built.clear();
      cachedAllocate = null;
      genreIdByTag = new Map<string, number>([[unknownGenre, 0]]);
      genreKeys = ['unknown'];
      genreNames = [unknownGenre];
      genreSearchText = [normalize(unknownGenre)];
      allocGenreIds = new Map<GenreAllocation, DenseGenreIds>();
      cachedSource = null;
      trackByUri.clear();
      trackByTitle.clear();
      albumYears.clear();
      stamp = current;
    }
    // Music only. "All content" keeps its own period and drops the rest; any
    // other content filter is read as the music of the same period settings.
    const selection: Filters =
      filters.content === 'music' || filters.content === 'all'
        ? filters
        : { ...filters, content: 'music' };
    const key = JSON.stringify([
      request.kind,
      selection,
      formatLocalDay(filters.timezone, now()),
    ]);
    let entry = built.get(key);
    if (!entry) {
      const data = analytics.exploreData(selection);
      const rows = data.rows.filter((row) => row.content_type === 'music');
      entry = {
        ...(request.kind === 'genres'
          ? genres(rows, data)
          : decades(rows, data)),
        period: { from: data.from, to: data.to },
      };
      // A handful of selections at most: both lists are small aggregates.
      if (built.size >= 16) built.delete(built.keys().next().value!);
      built.set(key, entry);
    }
    const { items, searchText } = project(entry, request.sort);
    return {
      ...pageRanking(items, () => searchText, request),
      coverage: entry.coverage,
      period: entry.period,
    } as MetadataRankingPage;
  };
}
