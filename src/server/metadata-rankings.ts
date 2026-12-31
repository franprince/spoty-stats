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
import { exportArtistSettings } from './artists';
import { readArchiveCatalogStamp } from './database';
import { createAlbumKeyMemoizer, normalize } from './importer';
import { genreAllocator, unknownGenre } from './genre-attribution';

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
function leaders(map: Map<string, LeaderTally>): DualLeaders {
  const all: MetadataLeader[] = [...map.values()].map((item) => ({
    ...item,
    count: round(item.count),
    measured_ms: Math.round(item.measured_ms),
  }));
  return {
    events: [...all].sort(byEvents).slice(0, metadataLeaderLimit),
    measured_time: all.sort(byMeasuredTime).slice(0, metadataLeaderLimit),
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
  function genres(rows: Observation[], data: Selection): Omit<Built, 'period'> {
    const profiles = new Map(
      exportArtistSettings(db).artist_profiles.map((profile) => [
        profile.artist_key,
        profile.artist_id,
      ]),
    );
    const allocate = genreAllocator(catalog, profiles);
    const all = tally(),
      unknown = tally();
    const byGenre = new Map<
      string,
      {
        key: string;
        name: string;
        totals: Tally;
        artists: Map<string, LeaderTally>;
      }
    >();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const artist = data.resolveArtist(row);
      count(all, row);
      const allocations = allocate(row, artist);
      for (let j = 0; j < allocations.length; j++) {
        const entry = allocations[j];
        if (entry.tag === unknownGenre) {
          count(unknown, row, entry.weight);
          continue;
        }
        let genre = byGenre.get(entry.tag);
        if (!genre) {
          genre = {
            key: entry.key,
            name: entry.tag,
            totals: tally(),
            artists: new Map(),
          };
          byGenre.set(entry.tag, genre);
        }
        count(genre.totals, row, entry.weight);
        lead(
          genre.artists,
          artist.key,
          artist.name,
          artist.name,
          row,
          entry.weight,
          true,
        );
      }
    }
    const buckets: GenreBucket[] = [...byGenre.values()].map((genre) => {
      const totals = rounded(genre.totals);
      return {
        kind: 'genres',
        base: {
          key: genre.key,
          name: genre.name,
          ...totals,
          share: round(totals.count / all.count),
          artist_count: genre.artists.size,
        },
        leaders: leaders(genre.artists),
        searchText: normalize(genre.name),
      };
    });
    return {
      coverage: coverage(all, unknown),
      buckets,
      views: {},
    };
  }
  function decades(rows: Observation[]): Omit<Built, 'period'> {
    const all = tally(),
      unknown = tally();
    const source =
      typeof catalog.snapshot === 'function' ? catalog.snapshot() : catalog;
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
    type TrackRelease = {
      year: number | null;
      /** The album name saved with the track, for records that name none. */
      album: string | null;
    };
    const trackByUri = new Map<string, TrackRelease>();
    const trackByTitle = new Map<string, Map<string, TrackRelease>>();
    const albumYears = new Map<string, Map<string, number | null>>();
    const albumKey = createAlbumKeyMemoizer();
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
      const inYear = decade.years.get(year) ?? { count: 0, measured_ms: 0 };
      inYear.count++;
      inYear.measured_ms += row.ms_played ?? 0;
      decade.years.set(year, inYear);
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
        ...(request.kind === 'genres' ? genres(rows, data) : decades(rows)),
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
