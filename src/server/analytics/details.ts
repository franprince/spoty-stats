import type {
  CatalogKind,
  EntityDetails,
  EntityMonth,
  EntityOnThisDayPlace,
  Filters,
  Observation,
  Ranking,
} from '../../shared/types';
import { createAlbumKeyMemoizer } from '../importer';
import type { artistResolver } from '../artists';
import { computeOnThisDayYears } from '../on-this-day';
import { monthWindow, nextMonth } from '../story-values';

export type EntityOnThisDayIndex = {
  day: string;
  artists: Map<string, EntityOnThisDayPlace[]>;
  tracks: Map<string, EntityOnThisDayPlace[]>;
  estimatedBytes: number;
};

/**
 * Artwork-free per-selection index of prior-year top-three placements on
 * `day`, with tie-sharing competition ranks (`1 + entries with more events`).
 */
export function buildEntityOnThisDayIndex(
  selectedRows: readonly Observation[],
  day: string,
  local: (timestamp: number) => { day: string },
  resolveArtist: ReturnType<typeof artistResolver>,
  keyForTrack: (row: Observation) => string,
): EntityOnThisDayIndex {
  const years = computeOnThisDayYears(
    selectedRows,
    day,
    local,
    resolveArtist,
    keyForTrack,
  );
  const artists = new Map<string, EntityOnThisDayPlace[]>();
  const tracks = new Map<string, EntityOnThisDayPlace[]>();
  let totalPlaces = 0;
  const record = (
    target: Map<string, EntityOnThisDayPlace[]>,
    year: number,
    list: {
      key: string;
      events: number;
      measured_ms: number;
      measured_events: number;
    }[],
  ) => {
    for (const entry of list) {
      let higher = 0;
      for (const other of list) {
        if (other.events > entry.events) higher++;
      }
      let bucket = target.get(entry.key);
      if (!bucket) target.set(entry.key, (bucket = []));
      bucket.push({
        year,
        place: 1 + higher,
        events: entry.events,
        measured_ms: entry.measured_ms,
        measured_events: entry.measured_events,
      });
      totalPlaces++;
    }
  };
  for (const year of years) {
    record(artists, year.year, year.artists);
    record(tracks, year.year, year.songs);
  }
  const estimatedBytes =
    256 + (artists.size + tracks.size) * 64 + totalPlaces * 48;
  return { day, artists, tracks, estimatedBytes };
}

type MonthlyRankChart = {
  counts: Map<string, number>;
  rankByCount: Uint32Array;
};

export type EntityDetailsIndex = {
  selectionEvents: number;
  rowsByKey: Map<string, Observation[]>;
  months: string[];
  monthlyRanks: Map<string, MonthlyRankChart>;
  estimatedBytes: number;
};

/**
 * Single-pass per-selection index for one entity kind: groups references to
 * snapshot observations by normalized entity key and precomputes tie-sharing
 * monthly chart ranks across the selection's 240-month window.
 */
export function buildEntityDetailsIndex(
  kind: CatalogKind,
  selectedRows: Observation[],
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  local: (timestamp: number) => { day: string },
  albumKey: (
    artist: string,
    album: string,
  ) => string = createAlbumKeyMemoizer(),
): EntityDetailsIndex {
  const rowsByKey = new Map<string, Observation[]>();
  const monthlyRanks = new Map<string, MonthlyRankChart>();
  const months: string[] = [];
  if (!selectedRows.length) {
    return {
      selectionEvents: 0,
      rowsByKey,
      months,
      monthlyRanks,
      estimatedBytes: 256,
    };
  }
  const start = monthWindow(
    local(selectedRows[0].occurred_at).day,
    local(selectedRows.at(-1)!.occurred_at).day,
  );
  const end = start
    ? local(selectedRows.at(-1)!.occurred_at).day.slice(0, 7)
    : null;
  if (start && end) {
    for (let month = start; month <= end; month = nextMonth(month)) {
      months.push(month);
    }
  }
  const keyOf = (row: Observation) =>
    kind === 'track'
      ? keyForTrack(row)
      : kind === 'artist'
        ? resolveArtist(row).key
        : row.album
          ? albumKey(row.artist, row.album)
          : null;
  const charts = new Map<string, Map<string, number>>();
  let indexedRows = 0;
  let currentMonth = '';
  let currentChart: Map<string, number> | undefined;
  for (const row of selectedRows) {
    const entry = keyOf(row);
    if (entry !== null) {
      let bucket = rowsByKey.get(entry);
      if (!bucket) rowsByKey.set(entry, (bucket = []));
      bucket.push(row);
      indexedRows++;
    }
    // Songs chart among songs, as Home's months list them: episodes and
    // chapters have no place there.
    if (!start || !entry || (kind === 'track' && row.content_type !== 'music'))
      continue;
    const month = local(row.occurred_at).day.slice(0, 7);
    if (month < start || month > end!) continue;
    if (month !== currentMonth) {
      currentMonth = month;
      currentChart = charts.get(month);
      if (!currentChart) charts.set(month, (currentChart = new Map()));
    }
    currentChart!.set(entry, (currentChart!.get(entry) ?? 0) + 1);
  }
  // Precompute competition ranks per month in O(distinct entries + maxCount):
  // rank(count) = 1 + number of entries with a strictly higher count, so ties
  // share a place without sorting or mutating each month's map.
  let monthlyRankEntries = 0;
  let rankTableBytes = 0;
  for (const [month, counts] of charts) {
    monthlyRankEntries += counts.size;
    let maxCount = 0;
    for (const count of counts.values()) {
      if (count > maxCount) maxCount = count;
    }
    const rankByCount = new Uint32Array(maxCount + 1);
    for (const count of counts.values()) rankByCount[count]++;
    let above = 0;
    for (let c = maxCount; c >= 1; c--) {
      const n = rankByCount[c];
      if (n) {
        rankByCount[c] = above + 1;
        above += n;
      }
    }
    rankTableBytes += rankByCount.byteLength;
    monthlyRanks.set(month, { counts, rankByCount });
  }
  const estimatedBytes =
    256 +
    indexedRows * 8 +
    rowsByKey.size * 64 +
    months.length * 32 +
    monthlyRanks.size * 64 +
    monthlyRankEntries * 48 +
    rankTableBytes;
  return {
    selectionEvents: selectedRows.length,
    rowsByKey,
    months,
    monthlyRanks,
    estimatedBytes,
  };
}

export function buildEntityDetails(
  filters: Filters,
  kind: CatalogKind,
  key: string,
  index: EntityDetailsIndex,
  aliases: Map<string, string>,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  local: (timestamp: number) => { day: string },
  albumKey: (
    artist: string,
    album: string,
  ) => string = createAlbumKeyMemoizer(),
  onThisDay?: EntityOnThisDayIndex,
): EntityDetails | null {
  if (kind === 'track') key = aliases.get(key) ?? key;
  if (kind === 'artist' && filters.content === 'music')
    key = resolveArtist({ artist: key, content_type: 'music' }).key;
  const rows = index.rowsByKey.get(key);
  if (!rows?.length) return null;
  const tracks = new Map<string, Ranking>();
  const albums = new Map<string, Ranking>();
  const add = (
    map: Map<string, Ranking>,
    key: string,
    name: string,
    row: Observation,
  ) => {
    const item = map.get(key) ?? {
      key,
      name,
      artist: row.artist,
      uri: key.startsWith('spotify:track:') ? key : row.uri,
      count: 0,
      measured_ms: 0,
      measured_events: 0,
      first_observed: new Date(row.occurred_at).toISOString(),
    };
    item.count++;
    item.measured_ms += row.ms_played ?? 0;
    item.measured_events += Number(row.ms_played !== null);
    map.set(key, item);
  };
  for (const row of rows) {
    add(tracks, keyForTrack(row), row.title, row);
    if (row.album) add(albums, albumKey(row.artist, row.album), row.album, row);
  }
  const top = (map: Map<string, Ranking>) =>
    [...map.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.measured_ms - a.measured_ms ||
          a.key.localeCompare(b.key),
      )
      .slice(0, 50);
  const first = rows[0];
  const resolvedArtist = resolveArtist(first);
  const onThisDayPlaces =
    onThisDay && kind !== 'album'
      ? (kind === 'artist' ? onThisDay.artists : onThisDay.tracks).get(key)
      : undefined;
  return {
    kind,
    key,
    ...(kind === 'track'
      ? { music_track: rows.every((row) => row.content_type === 'music') }
      : {}),
    ...(kind === 'artist'
      ? { music_artist: rows.every((r) => r.content_type === 'music') }
      : {}),
    name:
      kind === 'artist'
        ? resolvedArtist.name
        : kind === 'album'
          ? first.album!
          : first.title,
    artist: first.artist,
    artist_key: resolvedArtist.key,
    catalog: null,
    events: rows.length,
    measured_ms: rows.reduce((sum, row) => sum + (row.ms_played ?? 0), 0),
    measured_events: rows.filter((row) => row.ms_played !== null).length,
    first: new Date(first.occurred_at).toISOString(),
    last: new Date(rows.at(-1)!.occurred_at).toISOString(),
    tracks: top(tracks),
    albums: top(albums),
    selection_events: index.selectionEvents,
    months: entityMonths(rows, index, key, local),
    ...(onThisDay && kind !== 'album'
      ? {
          on_this_day: onThisDayPlaces?.length
            ? { day: onThisDay.day, places: onThisDayPlaces }
            : null,
        }
      : {}),
  };
}

/**
 * Every local month of the selection, from its first to its last listen (the
 * latest 240 at most, as Home's timeline), with the entity's listens and its
 * precomputed place among its kind that month: one more than the entries with
 * more listens, so ties share a place; null in a month without its listens, or
 * for an entry with no chart (an episode).
 */
function entityMonths(
  rows: Observation[],
  index: EntityDetailsIndex,
  key: string,
  local: (timestamp: number) => { day: string },
): EntityMonth[] {
  if (!index.months.length) return [];
  const own = new Map<string, { events: number; ms: number }>();
  for (const row of rows) {
    const month = local(row.occurred_at).day.slice(0, 7);
    const tally = own.get(month) ?? { events: 0, ms: 0 };
    tally.events++;
    tally.ms += row.ms_played ?? 0;
    own.set(month, tally);
  }
  return index.months.map((month) => {
    const { events, ms } = own.get(month) ?? { events: 0, ms: 0 };
    const chart = index.monthlyRanks.get(month);
    const charted = chart?.counts.get(key) ?? 0;
    return {
      month,
      events,
      measured_ms: ms,
      rank: charted ? chart!.rankByCount[charted] : null,
    };
  });
}
