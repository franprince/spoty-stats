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
import { lowerBound, upperBound } from '../observation-bounds';
import { computeOnThisDayYears } from '../on-this-day';
import { monthWindow, nextMonth } from '../story-values';
import { MS_PER_DAY } from './calendar';

export type EntityOnThisDayIndex = {
  day: string;
  artists: Map<string, EntityOnThisDayPlace[]>;
  tracks: Map<string, EntityOnThisDayPlace[]>;
  estimatedBytes: number;
};

type MonthRankDistribution =
  | { mode: 'threshold'; higherThan: Uint32Array }
  | { mode: 'sorted'; countsDesc: Uint32Array };

export type MonthlyRankIndex = {
  start: string | null;
  end: string | null;
  months: Map<string, MonthRankDistribution>;
  estimatedBytes: number;
};

function entityKeyOf(
  kind: CatalogKind,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  albumKey: (artist: string, album: string) => string,
): (row: Observation) => string | null {
  return (row: Observation) =>
    kind === 'track'
      ? keyForTrack(row)
      : kind === 'artist'
        ? resolveArtist(row).key
        : row.album
          ? albumKey(row.artist, row.album)
          : null;
}

function compressMonthCounts(
  counts: Map<string, number>,
): MonthRankDistribution {
  let maxCount = 0;
  for (const count of counts.values()) {
    if (count > maxCount) maxCount = count;
  }
  if (maxCount <= counts.size) {
    const higherThan = new Uint32Array(maxCount);
    for (const count of counts.values()) {
      higherThan[count - 1]++;
    }
    for (let c = maxCount - 2; c >= 0; c--) {
      higherThan[c] += higherThan[c + 1];
    }
    return { mode: 'threshold', higherThan };
  }
  const countsDesc = new Uint32Array(counts.size);
  let i = 0;
  for (const count of counts.values()) {
    countsDesc[i++] = count;
  }
  countsDesc.sort();
  countsDesc.reverse();
  return { mode: 'sorted', countsDesc };
}

function rankFromDistribution(
  dist: MonthRankDistribution | undefined,
  ownCount: number,
): number {
  if (!dist) return 1;
  if (dist.mode === 'threshold') {
    return ownCount < dist.higherThan.length
      ? 1 + dist.higherThan[ownCount]
      : 1;
  }
  const counts = dist.countsDesc;
  let lo = 0;
  let hi = counts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (counts[mid] > ownCount) lo = mid + 1;
    else hi = mid;
  }
  return 1 + lo;
}

/**
 * Compact per-selection, per-kind monthly count distribution across the
 * 240-month window. Scans `selectedRows` once without +/-1 day month overlap
 * and discards all entity key strings as each month finishes.
 */
export function buildMonthlyRankIndex(
  selectedRows: readonly Observation[],
  kind: CatalogKind,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  local: (timestamp: number) => { day: string },
  albumKey: (
    artist: string,
    album: string,
  ) => string = createAlbumKeyMemoizer(),
): MonthlyRankIndex {
  if (!selectedRows.length) {
    return { start: null, end: null, months: new Map(), estimatedBytes: 256 };
  }
  const firstDay = local(selectedRows[0].occurred_at).day;
  const lastDay = local(selectedRows[selectedRows.length - 1].occurred_at).day;
  const start = monthWindow(firstDay, lastDay);
  const end = start ? lastDay.slice(0, 7) : null;
  if (!start || !end) {
    return { start: null, end: null, months: new Map(), estimatedBytes: 256 };
  }
  const keyOf = entityKeyOf(kind, keyForTrack, resolveArtist, albumKey);
  const startMs = Date.parse(start + '-01T00:00:00Z');
  const lo =
    firstDay.slice(0, 7) < start && Number.isFinite(startMs)
      ? lowerBound(selectedRows, startMs - MS_PER_DAY)
      : 0;
  const months = new Map<string, MonthRankDistribution>();
  const pending = new Map<string, Map<string, number>>();
  let arrayBytes = 0;
  const flushMonth = (month: string, counts: Map<string, number>) => {
    const dist = compressMonthCounts(counts);
    months.set(month, dist);
    arrayBytes +=
      dist.mode === 'threshold'
        ? dist.higherThan.byteLength
        : dist.countsDesc.byteLength;
    pending.delete(month);
  };
  let prevDay = '';
  let prevMonth = '';
  let prevCounts: Map<string, number> | undefined;
  for (let i = lo; i < selectedRows.length; i++) {
    const row = selectedRows[i];
    if (kind === 'track' && row.content_type !== 'music') continue;
    if (kind === 'album' && !row.album) continue;
    const day = local(row.occurred_at).day;
    let counts = prevCounts;
    if (day !== prevDay) {
      prevDay = day;
      const pastFirstDay = day.charCodeAt(8) > 48 || day.charCodeAt(9) > 49;
      if (!prevMonth || !day.startsWith(prevMonth)) {
        const month = day.slice(0, 7);
        if (month < start || month > end) {
          prevMonth = '';
          prevCounts = undefined;
          continue;
        }
        if (pending.size > 0 && pastFirstDay) {
          for (const [openMonth, openCounts] of pending) {
            if (openMonth < month) flushMonth(openMonth, openCounts);
          }
        }
        prevMonth = month;
        counts = pending.get(month);
        if (!counts) pending.set(month, (counts = new Map()));
        prevCounts = counts;
      } else if (pending.size > 1 && pastFirstDay) {
        for (const [openMonth, openCounts] of pending) {
          if (openMonth < prevMonth) flushMonth(openMonth, openCounts);
        }
      }
    }
    if (!counts) continue;
    const entry = keyOf(row);
    if (!entry) continue;
    counts.set(entry, (counts.get(entry) ?? 0) + 1);
  }
  for (const [openMonth, counts] of pending) {
    flushMonth(openMonth, counts);
  }
  const estimatedBytes = 256 + months.size * 96 + arrayBytes;
  return { start, end, months, estimatedBytes };
}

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

export function normalizeEntityKey(
  filters: Filters,
  kind: CatalogKind,
  key: string,
  aliases: Map<string, string>,
  resolveArtist: ReturnType<typeof artistResolver>,
): string {
  if (kind === 'track') return aliases.get(key) ?? key;
  if (kind === 'artist' && filters.content === 'music')
    return resolveArtist({ artist: key, content_type: 'music' }).key;
  return key;
}

export function estimateEntityDetailsBytes(detail: EntityDetails): number {
  return (
    512 +
    detail.tracks.length * 200 +
    detail.albums.length * 200 +
    (detail.months?.length ?? 0) * 64 +
    (detail.on_this_day?.places.length ?? 0) * 48
  );
}

/**
 * Computes details for a single entity directly from `selectedRows`:
 * 1. Scans `selectedRows` once to collect only rows matching the normalized key
 *    and returns `null` immediately when none match.
 * 2. Tallies top tracks/albums and monthly counts for the matching rows.
 * 3. Runs a targeted second pass only over the entity's active charted months
 *    within the 240-month window to compute exact tie-sharing competition ranks.
 */
export function buildEntityDetails(
  filters: Filters,
  kind: CatalogKind,
  key: string,
  selectedRows: readonly Observation[],
  aliases: Map<string, string>,
  keyForTrack: (row: Observation) => string,
  resolveArtist: ReturnType<typeof artistResolver>,
  local: (timestamp: number) => { day: string },
  albumKey: (
    artist: string,
    album: string,
  ) => string = createAlbumKeyMemoizer(),
  onThisDay?: EntityOnThisDayIndex | (() => EntityOnThisDayIndex),
  monthlyRanks?: MonthlyRankIndex | (() => MonthlyRankIndex),
): EntityDetails | null {
  const normalizedKey = normalizeEntityKey(
    filters,
    kind,
    key,
    aliases,
    resolveArtist,
  );
  if (!selectedRows.length) return null;
  const keyOf = entityKeyOf(kind, keyForTrack, resolveArtist, albumKey);
  const rows: Observation[] = [];
  for (let i = 0; i < selectedRows.length; i++) {
    const row = selectedRows[i];
    if (keyOf(row) === normalizedKey) rows.push(row);
  }
  if (!rows.length) return null;
  const start = monthWindow(
    local(selectedRows[0].occurred_at).day,
    local(selectedRows[selectedRows.length - 1].occurred_at).day,
  );
  const end = start
    ? local(selectedRows[selectedRows.length - 1].occurred_at).day.slice(0, 7)
    : null;
  const tracks = new Map<string, Ranking>();
  const albums = new Map<string, Ranking>();
  const own = new Map<string, { events: number; ms: number }>();
  const chartedOwn = new Map<string, number>();
  let measured_ms = 0;
  let measured_events = 0;
  let allMusic = true;
  const add = (
    map: Map<string, Ranking>,
    itemKey: string,
    name: string,
    row: Observation,
  ) => {
    const item = map.get(itemKey) ?? {
      key: itemKey,
      name,
      artist: row.artist,
      uri: itemKey.startsWith('spotify:track:') ? itemKey : row.uri,
      count: 0,
      measured_ms: 0,
      measured_events: 0,
      first_observed: new Date(row.occurred_at).toISOString(),
    };
    item.count++;
    item.measured_ms += row.ms_played ?? 0;
    item.measured_events += Number(row.ms_played !== null);
    map.set(itemKey, item);
  };
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    add(tracks, keyForTrack(row), row.title, row);
    if (row.album) add(albums, albumKey(row.artist, row.album), row.album, row);
    if (row.ms_played !== null) {
      measured_ms += row.ms_played;
      measured_events++;
    }
    if (row.content_type !== 'music') allMusic = false;
    if (start && end) {
      const month = local(row.occurred_at).day.slice(0, 7);
      if (month >= start && month <= end) {
        let tally = own.get(month);
        if (!tally) own.set(month, (tally = { events: 0, ms: 0 }));
        tally.events++;
        tally.ms += row.ms_played ?? 0;
        // Songs chart among songs, as Home's months list them: episodes and
        // chapters have no place there.
        if (
          normalizedKey &&
          (kind !== 'track' || row.content_type === 'music')
        ) {
          chartedOwn.set(month, (chartedOwn.get(month) ?? 0) + 1);
        }
      }
    }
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
  const onThisDayIndex =
    kind !== 'album'
      ? typeof onThisDay === 'function'
        ? onThisDay()
        : onThisDay
      : undefined;
  const onThisDayPlaces = onThisDayIndex
    ? (kind === 'artist' ? onThisDayIndex.artists : onThisDayIndex.tracks).get(
        normalizedKey,
      )
    : undefined;
  return {
    kind,
    key: normalizedKey,
    ...(kind === 'track' ? { music_track: allMusic } : {}),
    ...(kind === 'artist' ? { music_artist: allMusic } : {}),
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
    measured_ms,
    measured_events,
    first: new Date(first.occurred_at).toISOString(),
    last: new Date(rows[rows.length - 1].occurred_at).toISOString(),
    tracks: top(tracks),
    albums: top(albums),
    selection_events: selectedRows.length,
    months: entityMonths(
      selectedRows,
      kind,
      normalizedKey,
      start,
      end,
      own,
      chartedOwn,
      keyOf,
      local,
      monthlyRanks,
    ),
    ...(onThisDayIndex && kind !== 'album'
      ? {
          on_this_day: onThisDayPlaces?.length
            ? { day: onThisDayIndex.day, places: onThisDayPlaces }
            : null,
        }
      : {}),
  };
}

/**
 * Every local month of the selection, from its first to its last listen (the
 * latest 240 at most, as Home's timeline), with the entity's listens and its
 * place among its kind that month: one more than the entries with more listens,
 * so ties share a place; null in a month without its listens, or for an entry
 * with no chart (an episode).
 */
function entityMonths(
  selectedRows: readonly Observation[],
  kind: CatalogKind,
  normalizedKey: string,
  start: string | null,
  end: string | null,
  own: Map<string, { events: number; ms: number }>,
  chartedOwn: Map<string, number>,
  keyOf: (row: Observation) => string | null,
  local: (timestamp: number) => { day: string },
  monthlyRanks?: MonthlyRankIndex | (() => MonthlyRankIndex),
): EntityMonth[] {
  if (!start || !end) return [];
  const ranks = new Map<string, number>();
  if (chartedOwn.size > 0) {
    const index =
      typeof monthlyRanks === 'function' ? monthlyRanks() : monthlyRanks;
    if (index) {
      for (const [month, ownCount] of chartedOwn) {
        ranks.set(
          month,
          rankFromDistribution(index.months.get(month), ownCount),
        );
      }
    } else {
      const counts = new Map<string, number>();
      for (const [month, ownCount] of chartedOwn) {
        counts.clear();
        const minMs = Date.parse(month + '-01T00:00:00Z');
        const maxMs = Date.parse(nextMonth(month) + '-01T00:00:00Z');
        const lo = Number.isFinite(minMs)
          ? lowerBound(selectedRows, minMs - MS_PER_DAY)
          : 0;
        const hi = Number.isFinite(maxMs)
          ? upperBound(selectedRows, maxMs + MS_PER_DAY)
          : selectedRows.length;
        for (let i = lo; i < hi; i++) {
          const row = selectedRows[i];
          if (kind === 'track' && row.content_type !== 'music') continue;
          if (!local(row.occurred_at).day.startsWith(month)) continue;
          const entry = keyOf(row);
          if (!entry || entry === normalizedKey) continue;
          counts.set(entry, (counts.get(entry) ?? 0) + 1);
        }
        let higher = 0;
        for (const count of counts.values()) {
          if (count > ownCount) higher++;
        }
        ranks.set(month, 1 + higher);
      }
    }
  }
  const months: EntityMonth[] = [];
  for (let month = start; month <= end; month = nextMonth(month)) {
    const tally = own.get(month);
    months.push({
      month,
      events: tally?.events ?? 0,
      measured_ms: tally?.ms ?? 0,
      rank: ranks.get(month) ?? null,
    });
  }
  return months;
}
