import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import {
  storyMetrics,
  type ListeningStories,
  type ListeningStoriesEras,
  type ListeningStoriesGenreArtists,
  type ListeningStoriesOrigins,
  type StoryAlbum,
  type StoryGenreArtist,
  type StoryMetric,
  type StoryMonth,
  type StoryOriginMonth,
  type StoryValue,
  type TurningPoint,
} from '../shared/listening-stories';
import type { Analytics } from './explore/shared';
import { formatLocalDay, MS_PER_DAY } from './analytics/calendar';
import { createCatalog } from './catalog';
import {
  add,
  blank,
  compareByEvents,
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  nextMonth,
  recordStoryAlbum,
  topKByEvents,
  topValues,
  values,
  windowMonths,
  type Values,
} from './story-values';
import { createStoryArtwork } from './story-artwork';
import { createAlbumKeyMemoizer } from './importer';
import {
  allocationWeight,
  genreAllocator,
  isUnknownOnly,
  unknownGenre,
  type GenreAllocation,
} from './genre-attribution';
import { artistProfileMap } from './artists';
import { readArchiveCatalogStamp, readRevisionState } from './database';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';
import { lowerBound } from './observation-bounds';
import { topK } from './top-k';

function shareMap(items: StoryValue[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < items.length; i++) {
    const v = items[i];
    map.set(v.key, v.share);
  }
  return map;
}
const identityShare = (share: number) => share;
const countShare = (total: number) => (count: number) =>
  total ? count / total : 0;
const valueShare = (total: number) => (v: StoryValue) =>
  total ? v.events / total : 0;
function totalVariationDistance<A, B>(
  a: Map<string, A>,
  shareA: (value: A) => number,
  b: Map<string, B>,
  shareB: (value: B) => number,
  includeB = true,
): number {
  let sum = 0;
  for (const [key, av] of a) {
    const bv = b.get(key);
    sum += Math.abs(shareA(av) - (bv !== undefined ? shareB(bv) : 0));
  }
  if (includeB) {
    for (const [key, bv] of b) {
      if (!a.has(key)) sum += Math.abs(shareB(bv));
    }
  }
  return sum / 2;
}
function aggregateGenres(
  months: { events: number; measured_ms: number; genres: StoryValue[] }[],
) {
  const map: Values = new Map();
  let totalEvents = 0;
  let totalMs = 0;
  for (const m of months) {
    totalEvents += m.events;
    totalMs += m.measured_ms;
    for (const v of m.genres) add(map, v.key, v.name, v.events, v.measured_ms);
  }
  return values(map, totalEvents, totalMs);
}
function alignedDistributions(
  before: StoryValue[],
  after: StoryValue[],
): [StoryValue[], StoryValue[]] {
  const b = new Map(before.map((v) => [v.key, v])),
    a = new Map(after.map((v) => [v.key, v]));
  const allKeys = new Set<string>(b.keys());
  for (const key of a.keys()) allKeys.add(key);
  const selected = topK(
    allKeys,
    12,
    (x, y) =>
      Math.abs((a.get(y)?.share ?? 0) - (b.get(y)?.share ?? 0)) -
        Math.abs((a.get(x)?.share ?? 0) - (b.get(x)?.share ?? 0)) ||
      x.localeCompare(y),
  );
  const keys = new Set(selected);
  const fold = (source: Map<string, StoryValue>) => {
    const rest = [...source.values()].filter((v) => !keys.has(v.key));
    return [
      ...selected.map(
        (key) =>
          source.get(key) ?? blank(key, (a.get(key) ?? b.get(key))!.name),
      ),
      {
        key: 'other',
        name: 'Other',
        events: rest.reduce((n, v) => n + v.events, 0),
        measured_ms: rest.reduce((n, v) => n + v.measured_ms, 0),
        share: rest.reduce((n, v) => n + v.share, 0),
        time_share: rest.reduce((n, v) => n + v.time_share, 0),
      },
    ];
  };
  return [fold(b), fold(a)];
}
interface TurningPointCountMonth {
  month: string;
  events: number;
  measured_ms: number;
  supported: boolean;
  artists: Values;
}
interface InternalStoryMonth extends Omit<StoryMonth, 'artists'> {
  artists: Values;
}
interface RawTurningPointCandidate {
  index: number;
  month: string;
  time: number;
  distance: number;
}
const PEAK_WINDOW_MS = 93 * 86400000;
function consolidateTurningPointPeaks(
  candidates: RawTurningPointCandidate[],
): RawTurningPointCandidate[] {
  // Consolidate neighboring candidates around the strongest observed peak.
  const selected: RawTurningPointCandidate[] = [];
  for (const c of candidates.sort((a, b) => b.distance - a.distance)) {
    if (selected.every((v) => Math.abs(v.time - c.time) > PEAK_WINDOW_MS))
      selected.push(c);
  }
  return selected.sort((a, b) => a.time - b.time).slice(-30);
}
export function selectTurningPointIndices(
  months: TurningPointCountMonth[],
): RawTurningPointCandidate[] {
  if (months.length <= 3) return [];
  const windowCounts = new Map<string, number>();
  let windowEvents = 0;
  const addMonth = (m: TurningPointCountMonth) => {
    windowEvents += m.events;
    for (const [key, v] of m.artists) {
      if (!v.events) continue;
      windowCounts.set(key, (windowCounts.get(key) ?? 0) + v.events);
    }
  };
  const removeMonth = (m: TurningPointCountMonth) => {
    windowEvents -= m.events;
    for (const [key, v] of m.artists) {
      if (!v.events) continue;
      const next = (windowCounts.get(key) ?? 0) - v.events;
      if (next <= 0) windowCounts.delete(key);
      else windowCounts.set(key, next);
    }
  };
  addMonth(months[0]);
  addMonth(months[1]);
  addMonth(months[2]);
  const candidates: RawTurningPointCandidate[] = [];
  for (let i = 3; i < months.length; i++) {
    const afterMonth = months[i];
    if (
      afterMonth.supported &&
      months[i - 3].supported &&
      months[i - 2].supported &&
      months[i - 1].supported
    ) {
      const d = totalVariationDistance(
        windowCounts,
        countShare(windowEvents),
        afterMonth.artists,
        valueShare(afterMonth.events),
        Boolean(afterMonth.events),
      );
      if (d >= 0.35) {
        candidates.push({
          index: i,
          month: afterMonth.month,
          time: Date.parse(afterMonth.month + '-01'),
          distance: d,
        });
      }
    }
    if (i + 1 < months.length) {
      removeMonth(months[i - 3]);
      addMonth(afterMonth);
    }
  }
  return consolidateTurningPointPeaks(candidates);
}
function turningPoints(months: InternalStoryMonth[]): TurningPoint[] {
  return selectTurningPointIndices(months).map(({ index: i, distance: d }) => {
    const beforeMonths = months.slice(i - 3, i),
      afterMonth = months[i];
    const beforeMap: Values = new Map();
    let beforeEvents = 0;
    let beforeMs = 0;
    for (const m of beforeMonths) {
      beforeEvents += m.events;
      beforeMs += m.measured_ms;
      for (const v of m.artists.values())
        add(beforeMap, v.key, v.name, v.events, v.measured_ms);
    }
    const checkpoints: TurningPoint['checkpoints'] = [];
    const followCounts = new Map<string, number>();
    let followTotal = 0;
    let allSupported = true;
    for (let step = 1; step <= 6; step++) {
      const followMonth = months[i + step];
      if (!followMonth || !followMonth.supported) {
        allSupported = false;
      } else if (allSupported) {
        followTotal += followMonth.events;
        for (const [key, v] of followMonth.artists) {
          if (!v.events) continue;
          followCounts.set(key, (followCounts.get(key) ?? 0) + v.events);
        }
      }
      if (step === 1 || step === 3 || step === 6) {
        if (!allSupported) {
          checkpoints.push({
            months_after: step,
            month: nextMonth(afterMonth.month, step),
            supported: false,
            distance_from_before: null,
            distance_from_after: null,
          });
        } else {
          checkpoints.push({
            months_after: step,
            month: nextMonth(afterMonth.month, step),
            supported: true,
            distance_from_before: totalVariationDistance(
              beforeMap,
              valueShare(beforeEvents),
              followCounts,
              countShare(followTotal),
              Boolean(followTotal),
            ),
            distance_from_after: totalVariationDistance(
              afterMonth.artists,
              valueShare(afterMonth.events),
              followCounts,
              countShare(followTotal),
              Boolean(followTotal),
            ),
          });
        }
      }
    }
    // Three consecutive later calendar months are mandatory. Overlapping windows
    // are never counted as independent persistence observations.
    const later = months.slice(i + 1, i + 4),
      adequate = later.length === 3 && later.every((m) => m.supported);
    let persistence: TurningPoint['persistence'] = 'not enough later history';
    if (adequate) {
      const ds = later.map((m) => ({
        old: totalVariationDistance(
          beforeMap,
          valueShare(beforeEvents),
          m.artists,
          valueShare(m.events),
          Boolean(m.events),
        ),
        fresh: totalVariationDistance(
          afterMonth.artists,
          valueShare(afterMonth.events),
          m.artists,
          valueShare(m.events),
          Boolean(m.events),
        ),
      }));
      persistence = 'mixed evidence';
      if (ds.every((v) => v.fresh <= 0.25 && v.old >= 0.3))
        persistence = 'sustained shift';
      else if (ds.every((v) => v.old <= 0.2)) persistence = 'brief phase';
      else if (
        ds[2].old <= 0.25 &&
        ds[2].old < ds[0].old &&
        ds[1].old <= ds[0].old
      )
        persistence = 'gradual return';
    }
    let through: string | null = null;
    if (persistence === 'sustained shift') {
      through = later[2].month;
      for (let j = i + 4; j < months.length; j++) {
        if (!months[j].supported) break;
        if (
          totalVariationDistance(
            afterMonth.artists,
            valueShare(afterMonth.events),
            months[j].artists,
            valueShare(months[j].events),
            Boolean(months[j].events),
          ) > 0.25 ||
          totalVariationDistance(
            beforeMap,
            valueShare(beforeEvents),
            months[j].artists,
            valueShare(months[j].events),
            Boolean(months[j].events),
          ) < 0.3
        )
          break;
        through = months[j].month;
      }
    }
    const before = values(beforeMap, beforeEvents, beforeMs);
    const after = values(
      afterMonth.artists,
      afterMonth.events,
      afterMonth.measured_ms,
    );
    const a = new Map(after.map((v) => [v.key, v])),
      b = new Map(before.map((v) => [v.key, v]));
    const genreEnough = [...beforeMonths, afterMonth].every(
      (m) => m.genre_coverage >= 0.8,
    );
    const beforeGenres = genreEnough ? aggregateGenres(beforeMonths) : null;
    const gd = beforeGenres
      ? totalVariationDistance(
          shareMap(beforeGenres),
          identityShare,
          shareMap(afterMonth.genres),
          identityShare,
        )
      : null;
    const [alignedBefore, alignedAfter] = alignedDistributions(before, after);
    const [genreBefore, genreAfter] = beforeGenres
      ? alignedDistributions(beforeGenres, afterMonth.genres)
      : [[], []];
    return {
      id: afterMonth.month,
      month: afterMonth.month,
      onset_from: months[i - 1].month + '-01',
      onset_to: nextMonth(afterMonth.month) + '-01',
      distance: d,
      kind:
        totalVariationDistance(
          months[i - 1].artists,
          valueShare(months[i - 1].events),
          afterMonth.artists,
          valueShare(afterMonth.events),
          Boolean(afterMonth.events),
        ) >= 0.35
          ? 'abrupt'
          : 'gradual',
      before: alignedBefore,
      after: alignedAfter,
      contributors: [...new Set([...a.keys(), ...b.keys()])]
        .map((key) => ({
          key,
          name: (a.get(key) ?? b.get(key))!.name,
          before: b.get(key)?.share ?? 0,
          after: a.get(key)?.share ?? 0,
          change: (a.get(key)?.share ?? 0) - (b.get(key)?.share ?? 0),
        }))
        .sort((x, y) => Math.abs(y.change) - Math.abs(x.change))
        .slice(0, 8),
      genre_before: genreBefore,
      genre_after: genreAfter,
      genre_distance: gd,
      interpretation:
        gd === null
          ? 'Artist-share change; genre coverage is insufficient for a genre comparison.'
          : gd >= 0.3
            ? 'Artist and genre shares both changed.'
            : 'Artist turnover with comparatively stable genre shares.',
      checkpoints,
      persistence,
      sustained_through: through,
    };
  });
}
function foldArtistMap(
  map: Values,
  events: number,
  ms: number,
  categoryKeys: Set<string>,
): StoryValue[] {
  const keep: StoryValue[] = [];
  let keptEvents = 0;
  let keptMs = 0;
  for (const key of categoryKeys) {
    const v = map.get(key);
    if (!v) continue;
    keptEvents += v.events;
    keptMs += v.measured_ms;
    keep.push({
      ...v,
      share: events ? v.events / events : 0,
      time_share: ms ? v.measured_ms / ms : 0,
    });
  }
  keep.sort(compareByEvents);
  const otherEvents = events - keptEvents;
  const otherMs = ms - keptMs;
  keep.push({
    key: 'other',
    name: 'Other',
    events: otherEvents,
    measured_ms: otherMs,
    share: events ? otherEvents / events : 0,
    time_share: ms ? otherMs / ms : 0,
  });
  return keep;
}
interface ArtistAllocationEntry {
  key: string;
  name: string;
  firstAlloc: GenreAllocation;
  firstCount: number;
  firstMs: number;
  extra: Map<GenreAllocation, { count: number; ms: number }> | null;
}

function recordArtistAllocation(
  map: Map<string, ArtistAllocationEntry>,
  key: string,
  name: string,
  alloc: GenreAllocation,
  ms: number,
): void {
  const entry = map.get(key);
  if (!entry) {
    map.set(key, {
      key,
      name,
      firstAlloc: alloc,
      firstCount: 1,
      firstMs: ms,
      extra: null,
    });
    return;
  }
  if (entry.firstAlloc === alloc) {
    entry.firstCount++;
    entry.firstMs += ms;
    return;
  }
  let extra = entry.extra;
  if (!extra) {
    extra = new Map();
    entry.extra = extra;
  }
  const bucket = extra.get(alloc);
  if (bucket) {
    bucket.count++;
    bucket.ms += ms;
  } else {
    extra.set(alloc, { count: 1, ms });
  }
}

function addRepeated(sum: number, weight: number, count: number): number {
  for (let i = 0; i < count; i++) sum += weight;
  return sum;
}

const MS_PER_HOUR = 3_600_000;
const INITIAL_GENRE_CAPACITY = 16;

interface StoryMonthBucket {
  artists: Values;
  genreEvents: Float64Array;
  genreMs: Float64Array;
  artistAllocs: Map<string, ArtistAllocationEntry>;
  albums: Map<string, StoryAlbum> | null;
  events: number;
  ms: number;
  measured: number;
  days: Set<string>;
}

interface DenseGenreIds {
  ids: Int32Array;
  weights: Float64Array;
  maxId: number;
}

function genreValues(
  eventsArr: Float64Array,
  msArr: Float64Array,
  genreKeys: string[],
  genreNames: string[],
  totalEvents: number,
  totalMs: number,
): StoryValue[] {
  const result: StoryValue[] = [];
  const len = Math.min(eventsArr.length, genreKeys.length);
  for (let id = 0; id < len; id++) {
    const ev = eventsArr[id];
    if (ev <= 0) continue;
    const m = msArr[id];
    result.push({
      key: genreKeys[id],
      name: genreNames[id],
      events: ev,
      measured_ms: m,
      share: totalEvents ? ev / totalEvents : 0,
      time_share: totalMs ? m / totalMs : 0,
    });
  }
  result.sort(compareByEvents);
  return result;
}

export function createListeningStories(
  db: Database,
  analytics: Analytics,
  now = Date.now,
  cacheResult = true,
  catalog = createCatalog(db),
) {
  let cacheKey = '';
  let cached: ListeningStories | null = null;
  let cachedStamp: string | null = null;
  let cachedProfiles: Map<string, string> | null = null;
  let cachedAllocate: ReturnType<typeof genreAllocator> | null = null;
  let genreIdByKey = new Map<string, number>([['unknown', 0]]);
  let genreKeys: string[] = ['unknown'];
  let genreNames: string[] = [unknownGenre];
  let allocGenreIds = new Map<GenreAllocation, DenseGenreIds>();
  const registerGenreIds = (allocations: GenreAllocation): DenseGenreIds => {
    const ids = new Int32Array(allocations.length);
    const weights = new Float64Array(allocations.length);
    let maxId = 0;
    for (let j = 0; j < allocations.length; j++) {
      const alloc = allocations[j];
      let id = genreIdByKey.get(alloc.key);
      if (id === undefined) {
        id = genreKeys.length;
        genreIdByKey.set(alloc.key, id);
        genreKeys.push(alloc.key);
        genreNames.push(alloc.tag);
      }
      ids[j] = id;
      weights[j] = alloc.weight;
      if (id > maxId) maxId = id;
    }
    const entry: DenseGenreIds = { ids, weights, maxId };
    allocGenreIds.set(allocations, entry);
    return entry;
  };
  return (filters: Filters): ListeningStories => {
    const revisionState = readRevisionState(db);
    const revision = `${revisionState.revision ?? ''}:${revisionState.catalog_revision ?? ''}`;
    const ck = JSON.stringify([
      revision,
      revisionState.stories_revision ?? '',
      revisionState.stories_lineage ?? '',
      filters,
      formatLocalDay(filters.timezone, now()),
    ]);
    if (cached && cacheKey === ck) return cached;
    const { data, rows, first, last, start } = loadStoryWindow(
      analytics,
      filters,
    );
    if (!cachedProfiles || !cachedAllocate || cachedStamp !== revision) {
      cachedProfiles = artistProfileMap(db);
      cachedAllocate = genreAllocator(catalog, cachedProfiles);
      genreIdByKey = new Map<string, number>([['unknown', 0]]);
      genreKeys = ['unknown'];
      genreNames = [unknownGenre];
      allocGenreIds = new Map<GenreAllocation, DenseGenreIds>();
      cachedStamp = revision;
    }
    const profiles = cachedProfiles;
    const allocate = cachedAllocate;
    const monthData = new Map<string, StoryMonthBucket>();
    const totalArtists: Values = new Map();
    const initialGenreCap = Math.max(INITIAL_GENRE_CAPACITY, genreKeys.length);
    let totalGenreEvents = new Float64Array(initialGenreCap);
    let totalGenreMs = new Float64Array(initialGenreCap);
    // Favorites, origins, eras and full genre contributors are separate calculations.
    let total = 0,
      totalMs = 0;
    const art = createStoryArtwork(catalog, profiles);
    const albumKey = data.albumKey ?? createAlbumKeyMemoizer();
    const musicArtists = new Map<string, string>();
    const albumLabels = new Map<string, { name: string; artist: string }>();
    const isUtc =
      filters.timezone === 'UTC' ||
      new Intl.DateTimeFormat('en-CA', {
        timeZone: filters.timezone,
      }).resolvedOptions().timeZone === 'UTC';
    let cachedDay = '';
    let cachedMonth = '';
    let cachedBucket: StoryMonthBucket | undefined;
    let skipMonth = false;
    let cachedDayStartMs = Number.POSITIVE_INFINITY;
    let cachedDayEndMs = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const ts = row.occurred_at;
      let bucket: StoryMonthBucket;
      if (ts >= cachedDayStartMs && ts < cachedDayEndMs) {
        if (skipMonth) continue;
        bucket = cachedBucket!;
      } else {
        const loc = data.local(ts);
        if (isUtc) {
          const dayStart = Math.floor(ts / MS_PER_DAY) * MS_PER_DAY;
          cachedDayStartMs = dayStart;
          cachedDayEndMs = dayStart + MS_PER_DAY;
        } else if (loc.hour >= 2 && loc.hour <= 20) {
          const probeEnd = ts + (21 - loc.hour) * MS_PER_HOUR;
          const endLoc = data.local(probeEnd);
          if (endLoc.day === loc.day && endLoc.hour >= loc.hour) {
            cachedDayStartMs = ts;
            cachedDayEndMs = probeEnd;
          } else {
            cachedDayStartMs = Number.POSITIVE_INFINITY;
            cachedDayEndMs = Number.NEGATIVE_INFINITY;
          }
        } else {
          cachedDayStartMs = Number.POSITIVE_INFINITY;
          cachedDayEndMs = Number.NEGATIVE_INFINITY;
        }
        if (loc.day !== cachedDay) {
          cachedDay = loc.day;
          const month = cachedDay.slice(0, 7);
          if (month !== cachedMonth) {
            cachedMonth = month;
            skipMonth = Boolean(start && month < start);
            if (skipMonth) {
              cachedBucket = undefined;
              continue;
            }
            let existing = monthData.get(month);
            if (!existing) {
              const cap = Math.max(INITIAL_GENRE_CAPACITY, genreKeys.length);
              existing = {
                artists: new Map(),
                genreEvents: new Float64Array(cap),
                genreMs: new Float64Array(cap),
                artistAllocs: new Map(),
                albums: null,
                events: 0,
                ms: 0,
                measured: 0,
                days: new Set(),
              };
              monthData.set(month, existing);
            }
            cachedBucket = existing;
          } else if (skipMonth) {
            continue;
          }
          cachedBucket!.days.add(cachedDay);
        } else if (skipMonth) {
          continue;
        }
        bucket = cachedBucket!;
      }
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music') {
        if (!musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        let rowAlbumKey: string | null = null;
        if (row.album) {
          let albums = bucket.albums;
          if (!albums) {
            albums = new Map<string, StoryAlbum>();
            bucket.albums = albums;
          }
          rowAlbumKey = albumKey(row.artist, row.album);
          recordStoryAlbum(
            albums,
            albumLabels,
            rowAlbumKey,
            row.album,
            row.artist,
            ms,
          );
        }
        if (art.canFallback)
          art.captureCandidate(row, artist.key, undefined, rowAlbumKey);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.measured += row.ms_played === null ? 0 : 1;
      add(bucket.artists, artist.key, artist.name, 1, ms);
      // One shared rule with the Genres ranking: see genreAllocator.
      const allocations = allocate(row, artist);
      if (!isUnknownOnly(allocations)) {
        recordArtistAllocation(
          bucket.artistAllocs,
          artist.key,
          artist.name,
          allocations,
          ms,
        );
      }
      let dense = allocGenreIds.get(allocations);
      if (dense === undefined) dense = registerGenreIds(allocations);
      const maxId = dense.maxId;
      if (maxId >= bucket.genreEvents.length) {
        const nextLen = Math.max(maxId + 1, bucket.genreEvents.length * 2);
        const nextEvents = new Float64Array(nextLen);
        nextEvents.set(bucket.genreEvents);
        bucket.genreEvents = nextEvents;
        const nextMs = new Float64Array(nextLen);
        nextMs.set(bucket.genreMs);
        bucket.genreMs = nextMs;
      }
      if (maxId >= totalGenreEvents.length) {
        const nextLen = Math.max(maxId + 1, totalGenreEvents.length * 2);
        const nextEvents = new Float64Array(nextLen);
        nextEvents.set(totalGenreEvents);
        totalGenreEvents = nextEvents;
        const nextMs = new Float64Array(nextLen);
        nextMs.set(totalGenreMs);
        totalGenreMs = nextMs;
      }
      const ids = dense.ids;
      const weights = dense.weights;
      const bGenreEvents = bucket.genreEvents;
      const bGenreMs = bucket.genreMs;
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j];
        const weight = weights[j];
        const weightedMs = ms * weight;
        bGenreEvents[id] += weight;
        bGenreMs[id] += weightedMs;
        totalGenreEvents[id] += weight;
        totalGenreMs[id] += weightedMs;
      }
      total++;
      totalMs += ms;
    }
    // Artist totals are whole numbers, so a monthly roll-up is exact. Genre and
    // country weights are fractions: they keep per-row summation so the float
    // totals (and their tie order) match the row-by-row result.
    for (const bucket of monthData.values())
      for (const v of bucket.artists.values())
        add(totalArtists, v.key, v.name, v.events, v.measured_ms);
    const months: InternalStoryMonth[] = [];
    for (const month of windowMonths(start, last)) {
      const b = monthData.get(month);
      const partial = isPartialMonth(month, first, last);
      if (!b) {
        months.push({
          month,
          events: 0,
          measured_ms: 0,
          measured_events: 0,
          active_days: 0,
          partial,
          supported: isSupportedMonth(partial, 0, 0),
          artists: new Map(),
          genres: [],
          albums: [],
          leaders: [],
          genre_artists: {},
          genre_coverage: 0,
        });
        continue;
      }
      months.push({
        month,
        events: b.events,
        measured_ms: b.ms,
        measured_events: b.measured,
        active_days: b.days.size,
        partial,
        supported: isSupportedMonth(partial, b.events, b.days.size),
        artists: b.artists,
        genres: genreValues(
          b.genreEvents,
          b.genreMs,
          genreKeys,
          genreNames,
          b.events,
          b.ms,
        ),
        albums: b.albums ? topKByEvents(b.albums.values(), 6) : [],
        leaders: topValues(b.artists, b.events, b.ms, 6),
        genre_artists: {},
        genre_coverage: b.events ? 1 - (b.genreEvents[0] ?? 0) / b.events : 0,
      });
    }
    const artistCategories = topValues(totalArtists, total, totalMs, 8),
      artistCategoryKeys = new Set(artistCategories.map((v) => v.key)),
      genreCategories = genreValues(
        totalGenreEvents,
        totalGenreMs,
        genreKeys,
        genreNames,
        total,
        totalMs,
      )
        .slice(0, 9)
        .filter((v) => v.key !== 'unknown')
        .slice(0, 8);
    const points = turningPoints(months);
    const fold = (
      vs: StoryValue[],
      categories: StoryValue[],
      unknown = false,
    ) => {
      const keys = new Set(categories.map((v) => v.key));
      const keep = vs.filter(
        (v) => keys.has(v.key) || (unknown && v.key === 'unknown'),
      );
      const others = vs.filter(
        (v) => !keys.has(v.key) && !(unknown && v.key === 'unknown'),
      );
      return [
        ...keep,
        {
          key: 'other',
          name: 'Other',
          events: others.reduce((n, v) => n + v.events, 0),
          measured_ms: others.reduce((n, v) => n + v.measured_ms, 0),
          share: others.reduce((n, v) => n + v.share, 0),
          time_share: others.reduce((n, v) => n + v.time_share, 0),
        },
      ];
    };
    const foldedGenresByMonth = months.map((m) =>
      fold(m.genres, genreCategories, true),
    );
    const topVisibleGenresByMonth = foldedGenresByMonth.map((foldedGenres) => {
      const visible = foldedGenres.filter(
        (item) => item.key !== 'unknown' && item.key !== 'other',
      );
      const byShare = visible
        .toSorted(
          (a, b) =>
            b.share - a.share ||
            b.events - a.events ||
            a.name.localeCompare(b.name),
        )
        .slice(0, 3);
      const byMeasuredMs = visible
        .toSorted(
          (a, b) =>
            b.measured_ms - a.measured_ms ||
            b.events - a.events ||
            a.name.localeCompare(b.name),
        )
        .slice(0, 3);
      const seen = new Set<string>();
      const top: typeof visible = [];
      for (const genre of [...byShare, ...byMeasuredMs]) {
        if (seen.has(genre.key)) continue;
        seen.add(genre.key);
        top.push(genre);
      }
      return top;
    });
    const displayedMonths: StoryMonth[] = months.map((m, idx) => {
      const foldedGenres = foldedGenresByMonth[idx];
      const topVisible = topVisibleGenresByMonth[idx];
      const bucket = monthData.get(m.month);
      const collageGenreArtists: Record<string, StoryGenreArtist[]> = {};
      // Keep only the top 3 artists for each month's top 3 visible genres by
      // share or measured duration (used by the genre collage); full 12-artist
      // lists load on demand.
      if (bucket && topVisible.length) {
        for (const genre of topVisible) {
          const contributors: StoryGenreArtist[] = [];
          for (const entry of bucket.artistAllocs.values()) {
            let events = 0;
            let measured_ms = 0;
            const w0 = allocationWeight(entry.firstAlloc, genre.name);
            if (w0 > 0) {
              events = addRepeated(events, w0, entry.firstCount);
              measured_ms += entry.firstMs * w0;
            }
            if (entry.extra) {
              for (const [alloc, extraBucket] of entry.extra) {
                const w = allocationWeight(alloc, genre.name);
                if (w > 0) {
                  events = addRepeated(events, w, extraBucket.count);
                  measured_ms += extraBucket.ms * w;
                }
              }
            }
            if (events > 0) {
              contributors.push({
                key: entry.key,
                name: entry.name,
                events,
                measured_ms,
                share: m.events ? events / m.events : 0,
              });
            }
          }
          if (contributors.length) {
            collageGenreArtists[genre.key] = topKByEvents(contributors, 3);
          }
        }
      }
      return {
        ...m,
        artists: foldArtistMap(
          m.artists,
          m.events,
          m.measured_ms,
          artistCategoryKeys,
        ),
        genres: foldedGenres,
        genre_artists: collageGenreArtists,
      };
    });
    const mediaKeys = new Set<string>();
    const includeArtist = (key: string) => mediaKeys.add('artist:' + key);
    for (const artist of artistCategories) includeArtist(artist.key);
    for (const month of displayedMonths) {
      for (const artist of month.leaders ?? []) includeArtist(artist.key);
      for (const album of month.albums ?? [])
        mediaKeys.add('album:' + album.key);
      for (const artists of Object.values(month.genre_artists))
        for (const artist of artists) includeArtist(artist.key);
    }
    for (const point of points)
      for (const artist of point.contributors) includeArtist(artist.key);
    const boundedKeys = [...mediaKeys].slice(0, 4096);
    // The aggregate references a bounded gallery rather than shipping the saved
    // catalog. Unknown/missing images remain null and cause no provider lookups.
    const media = art.resolveKeys(
      boundedKeys,
      {
        artists: musicArtists,
        albums: albumLabels,
      },
      true,
    );
    for (const month of displayedMonths)
      month.albums = art.hydrateAlbums(month.albums ?? []);
    cached = {
      media,
      era_names: listEraNames(db),
      revision,
      mapping_revision: 'source-tags-v1',
      from: first,
      to: last,
      truncated: !!(first && start && first.slice(0, 7) < start),
      rules: [
        'Events follow the selected filters, grouped identities and existing skip rules. Shares divide by all recorded events; measured-time shares divide by known ms_played only.',
        'Genres are current artist tags from one catalog snapshot, equally allocated among supported credited artist identities and each identity’s distinct tags; unresolved identities retain their Unknown allocation. Unresolved artist metadata is Unknown; historical tags are not reconstructed. No broader-family mapping is applied (source-tags-v1).',
        'Origin means the sourced owner-selected meaning. Multi-country event/time contributions split equally. Distinct artist country counts may overlap. Listener connection country is never used.',
        'Monthly change candidates require 40 events on 7 distinct days in each of 3 preceding months and the changed month, with no partial boundary months. Total-variation distance >= 0.35 is exploratory, not probability; thresholds are provisional.',
        'Persistence requires 3 consecutive supported later months. Sustained: distance to changed distribution <=0.25 and to baseline >=0.30 each month; brief: baseline distance <=0.20 each month; gradual return: decreasing baseline distance ending <=0.25. Missing months break evidence.',
        'Favorites rank the full population over rolling 28-day windows at weekly checkpoints; ties remain co-leaders. Supported windows require 20 events over 5 days and a full observed date span. First recorded is within eligible archive history, never first ever.',
        'Favorite persistence claims use non-overlapping 28-day periods and require adequate evidence at every intervening weekly checkpoint. At most 240 calendar months, 12 ranks per window and 60 moments per timeline are returned. Archive completeness is unknown even in supported periods.',
      ],
      months: displayedMonths,
      artist_categories: [...artistCategories, blank('other', 'Other')],
      genre_categories: [
        ...genreCategories,
        blank('other', 'Other'),
        blank('unknown', 'Unknown'),
      ],
      turning_points: points,
    };
    cacheKey = ck;
    const result = cached;
    if (!cacheResult) cached = null;
    return result;
  };
}

const SAFE_MONTH_MARGIN_MS = 15 * 3_600_000;

/**
 * Compact eras payload for Life chapters and Artist details: month totals,
 * leaders, turning-point months, era names and leader-scoped artwork.
 */
export function createListeningStoriesEras(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  return (filters: Filters): ListeningStoriesEras => {
    const { data, rows, first, last, start } = loadStoryWindow(
      analytics,
      filters,
    );
    const profiles = artistProfileMap(db);
    const art = createStoryArtwork(catalog, profiles);
    const monthData = new Map<
      string,
      { artists: Values; events: number; ms: number; days: Set<string> }
    >();
    const musicArtists = new Map<string, string>();
    let startIndex = 0;
    if (start && first && first.slice(0, 7) < start) {
      const year = Number(start.slice(0, 4));
      const monthIndex = Number(start.slice(5, 7)) - 1;
      const safeStart = Date.UTC(year, monthIndex, 1) - SAFE_MONTH_MARGIN_MS;
      startIndex = lowerBound(rows, safeStart);
    }
    const isUtc =
      filters.timezone === 'UTC' ||
      new Intl.DateTimeFormat('en-CA', {
        timeZone: filters.timezone,
      }).resolvedOptions().timeZone === 'UTC';
    let cachedDay = '';
    let cachedMonth = '';
    let cachedBucket:
      | { artists: Values; events: number; ms: number; days: Set<string> }
      | undefined;
    let skipMonth = false;
    let cachedDayStartMs = Number.POSITIVE_INFINITY;
    let cachedDayEndMs = Number.NEGATIVE_INFINITY;
    for (let i = startIndex; i < rows.length; i++) {
      const row = rows[i];
      const ts = row.occurred_at;
      let bucket: {
        artists: Values;
        events: number;
        ms: number;
        days: Set<string>;
      };
      if (ts >= cachedDayStartMs && ts < cachedDayEndMs) {
        if (skipMonth) continue;
        bucket = cachedBucket!;
      } else {
        const loc = data.local(ts);
        if (isUtc) {
          const dayStart = Math.floor(ts / MS_PER_DAY) * MS_PER_DAY;
          cachedDayStartMs = dayStart;
          cachedDayEndMs = dayStart + MS_PER_DAY;
        } else if (loc.hour >= 2 && loc.hour <= 20) {
          const probeEnd = ts + (21 - loc.hour) * MS_PER_HOUR;
          const endLoc = data.local(probeEnd);
          if (endLoc.day === loc.day && endLoc.hour >= loc.hour) {
            cachedDayStartMs = ts;
            cachedDayEndMs = probeEnd;
          } else {
            cachedDayStartMs = Number.POSITIVE_INFINITY;
            cachedDayEndMs = Number.NEGATIVE_INFINITY;
          }
        } else {
          cachedDayStartMs = Number.POSITIVE_INFINITY;
          cachedDayEndMs = Number.NEGATIVE_INFINITY;
        }
        if (loc.day !== cachedDay) {
          cachedDay = loc.day;
          const month = cachedDay.slice(0, 7);
          if (month !== cachedMonth) {
            cachedMonth = month;
            skipMonth = Boolean(start && month < start);
            if (skipMonth) {
              cachedBucket = undefined;
              continue;
            }
            let existing = monthData.get(month);
            if (!existing) {
              existing = {
                artists: new Map(),
                events: 0,
                ms: 0,
                days: new Set(),
              };
              monthData.set(month, existing);
            }
            cachedBucket = existing;
          } else if (skipMonth) {
            continue;
          }
          cachedBucket!.days.add(cachedDay);
        } else if (skipMonth) {
          continue;
        }
        bucket = cachedBucket!;
      }
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music') {
        if (!musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        if (art.canFallback) art.captureCandidate(row, artist.key);
      }
      bucket.events++;
      bucket.ms += ms;
      add(bucket.artists, artist.key, artist.name, 1, ms);
    }
    const turningMonths: TurningPointCountMonth[] = [];
    const months: ListeningStoriesEras['months'] = [];
    const leaderKeys = new Set<string>();
    for (const month of windowMonths(start, last)) {
      const b = monthData.get(month) ?? {
        artists: new Map(),
        events: 0,
        ms: 0,
        days: new Set(),
      };
      const partial = isPartialMonth(month, first, last);
      const leaders = topValues(b.artists, b.events, b.ms, 6);
      if (leaders[0]) leaderKeys.add(leaders[0].key);
      turningMonths.push({
        month,
        events: b.events,
        measured_ms: b.ms,
        supported: isSupportedMonth(partial, b.events, b.days.size),
        artists: b.artists,
      });
      months.push({
        month,
        events: b.events,
        measured_ms: b.ms,
        leaders,
      });
    }
    const turning_points = selectTurningPointIndices(turningMonths).map(
      ({ month }) => ({ month }),
    );
    // Also include each turning-point era's overall leader in case no single
    // month was led by the artist who accumulated the most listens across it.
    const cuts = new Set(turning_points.map((p) => p.month));
    let eraTotals = new Map<string, number>();
    const flushEraLeader = () => {
      let bestKey = '';
      let bestEvents = -1;
      for (const [key, events] of eraTotals) {
        if (events > bestEvents || (events === bestEvents && key < bestKey)) {
          bestKey = key;
          bestEvents = events;
        }
      }
      if (bestKey) leaderKeys.add(bestKey);
      eraTotals = new Map();
    };
    for (const m of months) {
      if (cuts.has(m.month)) flushEraLeader();
      for (const leader of m.leaders) {
        eraTotals.set(
          leader.key,
          (eraTotals.get(leader.key) ?? 0) + leader.events,
        );
      }
    }
    flushEraLeader();
    const boundedKeys = [...leaderKeys]
      .map((key) => 'artist:' + key)
      .slice(0, 4096);
    const resolvedMedia = boundedKeys.length
      ? art.resolveKeys(boundedKeys, { artists: musicArtists }, true)
      : {};
    const media = Object.fromEntries(
      Object.entries(resolvedMedia).filter(([, item]) => item.image !== null),
    );
    return {
      from: first,
      to: last,
      era_names: listEraNames(db),
      months,
      turning_points,
      media,
    };
  };
}

const EMPTY_COUNTRIES: string[] = [];

type OriginMonthBucket = {
  countries: Values;
  events: number;
  ms: number;
  unknownEvents: number;
  unknownMs: number;
};

type OriginArtistAccumulator = {
  key: string;
  name: string;
  events: number;
  musicCountries: string[];
  weight: number;
  hasMusic: boolean;
  hasNonMusic: boolean;
  lastCountries: string[];
};

/**
 * Sourced artist geography payload loaded on demand when the collapsed
 * "Your music around the world" panel opens.
 */
export function createListeningStoriesOrigins(
  db: Database,
  analytics: Analytics,
) {
  return (filters: Filters): ListeningStoriesOrigins => {
    const { data, rows, last, start } = loadStoryWindow(analytics, filters);
    const entries = listArtistOrigins(db),
      origins = new Map(entries.map((o) => [o.artist_key, o]));
    const monthData = new Map<string, OriginMonthBucket>();
    const artistStats = new Map<string, OriginArtistAccumulator>();
    // Totals add up row by row: summing the month subtotals of fractional
    // weights would round differently.
    const totalCountries: Values = new Map();
    let unknownEvents = 0,
      unknownMs = 0;
    let cachedMonth = '';
    let cachedBucket: OriginMonthBucket | undefined;
    let skipMonth = false;
    let safeStartMs = Number.POSITIVE_INFINITY;
    let safeEndMs = Number.NEGATIVE_INFINITY;
    let total = 0,
      totalMs = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const ts = row.occurred_at;
      let bucket: OriginMonthBucket;
      if (ts >= safeStartMs && ts < safeEndMs) {
        if (skipMonth) continue;
        bucket = cachedBucket!;
      } else {
        const month = data.local(ts).day.slice(0, 7);
        if (month !== cachedMonth) {
          cachedMonth = month;
          const year = Number(month.slice(0, 4));
          const monthIndex = Number(month.slice(5, 7)) - 1;
          safeStartMs = Date.UTC(year, monthIndex, 1) + SAFE_MONTH_MARGIN_MS;
          safeEndMs = Date.UTC(year, monthIndex + 1, 1) - SAFE_MONTH_MARGIN_MS;
          skipMonth = Boolean(start && month < start);
          if (skipMonth) {
            cachedBucket = undefined;
            continue;
          }
          let existing = monthData.get(month);
          if (!existing) {
            existing = {
              countries: new Map(),
              events: 0,
              ms: 0,
              unknownEvents: 0,
              unknownMs: 0,
            };
            monthData.set(month, existing);
          }
          cachedBucket = existing;
        } else if (skipMonth) {
          continue;
        }
        bucket = cachedBucket!;
      }
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      bucket.events++;
      bucket.ms += ms;
      let acc = artistStats.get(artist.key);
      if (!acc) {
        const musicCountries =
          origins.get(artist.key)?.countries ?? EMPTY_COUNTRIES;
        acc = {
          key: artist.key,
          name: artist.name,
          events: 0,
          musicCountries,
          weight: 1 / (musicCountries.length || 1),
          hasMusic: false,
          hasNonMusic: false,
          lastCountries: EMPTY_COUNTRIES,
        };
        artistStats.set(artist.key, acc);
      }
      acc.events++;
      if (row.content_type === 'music') {
        acc.hasMusic = true;
        const countries = acc.musicCountries;
        acc.lastCountries = countries;
        if (countries.length === 0) {
          bucket.unknownEvents++;
          bucket.unknownMs += ms;
          unknownEvents++;
          unknownMs += ms;
        } else if (countries.length === 1) {
          const country = countries[0];
          const key = country === 'Unknown' ? 'unknown' : country;
          add(bucket.countries, key, country, 1, ms);
          add(totalCountries, key, country, 1, ms);
        } else {
          const weight = acc.weight;
          const weightedMs = ms * weight;
          for (let j = 0; j < countries.length; j++) {
            const country = countries[j];
            const key = country === 'Unknown' ? 'unknown' : country;
            add(bucket.countries, key, country, weight, weightedMs);
            add(totalCountries, key, country, weight, weightedMs);
          }
        }
      } else {
        acc.hasNonMusic = true;
        acc.lastCountries = EMPTY_COUNTRIES;
        bucket.unknownEvents++;
        bucket.unknownMs += ms;
        unknownEvents++;
        unknownMs += ms;
      }
      total++;
      totalMs += ms;
    }
    if (unknownEvents > 0)
      add(totalCountries, 'unknown', 'Unknown', unknownEvents, unknownMs);
    for (const bucket of monthData.values()) {
      if (bucket.unknownEvents > 0) {
        add(
          bucket.countries,
          'unknown',
          'Unknown',
          bucket.unknownEvents,
          bucket.unknownMs,
        );
      }
    }
    const countryArtists = new Map<string, Set<string>>();
    const addCountryArtist = (key: string, artistKey: string) => {
      let ids = countryArtists.get(key);
      if (!ids) {
        ids = new Set();
        countryArtists.set(key, ids);
      }
      ids.add(artistKey);
    };
    for (const acc of artistStats.values()) {
      if (acc.hasMusic) {
        if (acc.musicCountries.length > 0) {
          for (let j = 0; j < acc.musicCountries.length; j++) {
            const country = acc.musicCountries[j];
            addCountryArtist(
              country === 'Unknown' ? 'unknown' : country,
              acc.key,
            );
          }
        } else {
          addCountryArtist('unknown', acc.key);
        }
      }
      if (acc.hasNonMusic) {
        addCountryArtist('unknown', acc.key);
      }
    }
    const months: StoryOriginMonth[] = [];
    for (const month of windowMonths(start, last)) {
      const b = monthData.get(month);
      if (!b) {
        months.push({ month, countries: [], origin_coverage: 0 });
        continue;
      }
      months.push({
        month,
        countries: values(b.countries, b.events, b.ms),
        origin_coverage: b.events
          ? 1 - (b.countries.get('unknown')?.events ?? 0) / b.events
          : 0,
      });
    }
    return {
      months,
      origins: {
        entries,
        artists: topKByEvents(artistStats.values(), 500).map((acc) => ({
          key: acc.key,
          name: acc.name,
          events: acc.events,
          countries: acc.lastCountries,
        })),
        countries: values(totalCountries, total, totalMs).map((v) => ({
          ...v,
          artist_count: countryArtists.get(v.key)?.size ?? 0,
        })),
        unknown_events: totalCountries.get('unknown')?.events ?? 0,
      },
    };
  };
}

/** Validate parameters for /api/listening-stories/genre-artists. */
export function genreArtistsSelection(params: URLSearchParams): {
  genre: string;
  metric: StoryMetric;
} {
  const genre = params.get('genre')?.trim() ?? '';
  const validGenre =
    genre === 'unknown' ||
    genre === 'other' ||
    (genre.startsWith('genre:') && genre.length > 6 && genre.length <= 200);
  if (!validGenre) throw new Error('Invalid genre selection.');
  const metric = params.get('metric') ?? storyMetrics[0];
  if (!(storyMetrics as readonly string[]).includes(metric))
    throw new Error('Invalid genre artists measure.');
  return { genre, metric: metric as StoryMetric };
}

function compareGenreArtistsByMeasuredMs(
  a: StoryGenreArtist,
  b: StoryGenreArtist,
): number {
  return (
    b.measured_ms - a.measured_ms ||
    b.events - a.events ||
    a.key.localeCompare(b.key)
  );
}

/**
 * Full 12-artist genre contributor list loaded on demand when a user selects
 * a genre in ListeningStories.
 */
export function createListeningStoriesGenreArtists(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  let cachedStamp: string | null = null;
  let cachedProfiles: Map<string, string> | null = null;
  let cachedAllocate: ReturnType<typeof genreAllocator> | null = null;
  return (
    filters: Filters,
    genre: string,
    metric: StoryMetric = 'share',
  ): ListeningStoriesGenreArtists => {
    const { data, rows, last, start } = loadStoryWindow(analytics, filters);
    const stamp = readArchiveCatalogStamp(db);
    if (!cachedProfiles || !cachedAllocate || cachedStamp !== stamp) {
      cachedProfiles = artistProfileMap(db);
      cachedAllocate = genreAllocator(catalog, cachedProfiles);
      cachedStamp = stamp;
    }
    const profiles = cachedProfiles;
    const allocate = cachedAllocate;
    const art = createStoryArtwork(catalog, profiles);
    const musicArtists = new Map<string, string>();
    const totalGenres: Values = new Map();
    const monthlyArtistAllocs = new Map<
      string,
      Map<string, ArtistAllocationEntry>
    >();
    const monthEvents = new Map<string, number>();
    let total = 0,
      totalMs = 0;
    const isOther = genre === 'other';
    const byAlloc = isOther
      ? new Map<GenreAllocation, { events: number; ms: number }>()
      : null;
    const targetTag = isOther
      ? ''
      : genre === 'unknown'
        ? unknownGenre
        : genre.slice(6);
    let cachedMonth = '';
    let cachedMonthAllocs: Map<string, ArtistAllocationEntry> | undefined;
    let skipMonth = false;
    let safeStartMs = Number.POSITIVE_INFINITY;
    let safeEndMs = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const ts = row.occurred_at;
      let rowMonth: string;
      if (ts >= safeStartMs && ts < safeEndMs) {
        if (skipMonth) continue;
        rowMonth = cachedMonth;
      } else {
        rowMonth = data.local(ts).day.slice(0, 7);
        if (rowMonth !== cachedMonth) {
          cachedMonth = rowMonth;
          const year = Number(rowMonth.slice(0, 4));
          const monthIndex = Number(rowMonth.slice(5, 7)) - 1;
          safeStartMs = Date.UTC(year, monthIndex, 1) + SAFE_MONTH_MARGIN_MS;
          safeEndMs = Date.UTC(year, monthIndex + 1, 1) - SAFE_MONTH_MARGIN_MS;
          skipMonth = Boolean(start && rowMonth < start);
          cachedMonthAllocs = skipMonth
            ? undefined
            : monthlyArtistAllocs.get(rowMonth);
          if (skipMonth) continue;
        } else if (skipMonth) {
          continue;
        }
      }
      monthEvents.set(rowMonth, (monthEvents.get(rowMonth) ?? 0) + 1);
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music') {
        if (!musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        if (art.canFallback) art.captureCandidate(row, artist.key);
      }
      const allocations = allocate(row, artist);
      if (isOther) {
        total++;
        totalMs += ms;
        let bucket = byAlloc!.get(allocations);
        if (!bucket) {
          bucket = { events: 0, ms: 0 };
          byAlloc!.set(allocations, bucket);
        }
        bucket.events++;
        bucket.ms += ms;
      }
      if (
        isOther
          ? !isUnknownOnly(allocations)
          : allocationWeight(allocations, targetTag) > 0
      ) {
        let monthAllocs = cachedMonthAllocs;
        if (!monthAllocs) {
          monthAllocs = new Map();
          monthlyArtistAllocs.set(rowMonth, monthAllocs);
          cachedMonthAllocs = monthAllocs;
        }
        recordArtistAllocation(
          monthAllocs,
          artist.key,
          artist.name,
          allocations,
          ms,
        );
      }
    }
    if (byAlloc) {
      for (const [allocations, bucket] of byAlloc) {
        for (let j = 0; j < allocations.length; j++) {
          const entry = allocations[j];
          add(
            totalGenres,
            entry.key,
            entry.tag,
            entry.weight * bucket.events,
            bucket.ms * entry.weight,
          );
        }
      }
    }
    const visibleKeys = isOther
      ? new Set(
          topValues(totalGenres, total, totalMs, 9)
            .filter((v) => v.key !== 'unknown')
            .slice(0, 8)
            .map((v) => v.key),
        )
      : null;
    const otherWeightCache = isOther
      ? new Map<GenreAllocation, number>()
      : null;
    const getOtherWeight = (alloc: GenreAllocation): number => {
      let weight = otherWeightCache!.get(alloc);
      if (weight !== undefined) return weight;
      weight = 0;
      for (let j = 0; j < alloc.length; j++) {
        const entry = alloc[j];
        if (entry.tag === unknownGenre) continue;
        if (visibleKeys!.has(entry.key)) continue;
        weight += entry.weight;
      }
      otherWeightCache!.set(alloc, weight);
      return weight;
    };
    const getWeight = isOther
      ? getOtherWeight
      : (alloc: GenreAllocation) => allocationWeight(alloc, targetTag);
    const contributorsForMonth = (m: string): StoryGenreArtist[] => {
      const monthAllocs = monthlyArtistAllocs.get(m);
      if (!monthAllocs) return [];
      const monthTotal = monthEvents.get(m) ?? 0;
      const contributors: StoryGenreArtist[] = [];
      for (const entry of monthAllocs.values()) {
        let events = 0;
        let measured_ms = 0;
        const w0 = getWeight(entry.firstAlloc);
        if (w0 > 0) {
          events = addRepeated(events, w0, entry.firstCount);
          measured_ms += entry.firstMs * w0;
        }
        if (entry.extra) {
          for (const [alloc, extraBucket] of entry.extra) {
            const w = getWeight(alloc);
            if (w > 0) {
              events = addRepeated(events, w, extraBucket.count);
              measured_ms += extraBucket.ms * w;
            }
          }
        }
        if (events > 0) {
          contributors.push({
            key: entry.key,
            name: entry.name,
            events,
            measured_ms,
            share: monthTotal ? events / monthTotal : 0,
          });
        }
      }
      return metric === 'hours'
        ? topK(contributors, 12, compareGenreArtistsByMeasuredMs)
        : topKByEvents(contributors, 12);
    };
    const mediaArtistKeys = new Set<string>();
    const months: Record<string, StoryGenreArtist[]> = {};
    for (const m of windowMonths(start, last)) {
      const monthArtists = contributorsForMonth(m);
      if (!monthArtists.length) continue;
      months[m] = monthArtists;
      for (const artist of monthArtists) mediaArtistKeys.add(artist.key);
    }
    const boundedKeys = [...mediaArtistKeys]
      .map((key) => 'artist:' + key)
      .slice(0, 4096);
    const media = boundedKeys.length
      ? art.resolveKeys(boundedKeys, { artists: musicArtists }, true)
      : {};
    return { genre, months, media };
  };
}
