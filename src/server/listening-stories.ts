import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type {
  ListeningStories,
  ListeningStoriesEras,
  ListeningStoriesGenreArtists,
  ListeningStoriesOrigins,
  StoryAlbum,
  StoryGenreArtist,
  StoryMedia,
  StoryMonth,
  StoryOriginMonth,
  StoryValue,
  TurningPoint,
} from '../shared/listening-stories';
import type { Analytics } from './explore/shared';
import { formatLocalDay } from './analytics/calendar';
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
import { genreAllocator, unknownGenre } from './genre-attribution';
import { artistProfileMap } from './artists';
import { readArchiveCatalogStamp } from './database';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';
import { topK } from './top-k';

function shareMap(items: StoryValue[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < items.length; i++) {
    const v = items[i];
    map.set(v.key, v.share);
  }
  return map;
}
function distanceShareMaps(
  a: Map<string, number>,
  b: Map<string, number>,
): number {
  let sum = 0;
  for (const [key, aShare] of a) {
    sum += Math.abs(aShare - (b.get(key) ?? 0));
  }
  for (const [key, bShare] of b) {
    if (!a.has(key)) sum += Math.abs(bShare);
  }
  return sum / 2;
}
function distanceShareMapToCountMap(
  a: Map<string, number>,
  bCounts: Map<string, number>,
  totalB: number,
): number {
  let sum = 0;
  for (const [key, aShare] of a) {
    const bCount = bCounts.get(key);
    const bShare = bCount && totalB ? bCount / totalB : 0;
    sum += Math.abs(aShare - bShare);
  }
  if (totalB) {
    for (const [key, bCount] of bCounts) {
      if (!a.has(key)) sum += Math.abs(bCount / totalB);
    }
  }
  return sum / 2;
}
function distanceCountMapToValues(
  aCounts: Map<string, number>,
  totalA: number,
  b: Values,
  totalB: number,
): number {
  let sum = 0;
  for (const [key, aCount] of aCounts) {
    const aShare = totalA ? aCount / totalA : 0;
    const bv = b.get(key);
    const bShare = bv && totalB ? bv.events / totalB : 0;
    sum += Math.abs(aShare - bShare);
  }
  if (totalB) {
    for (const [key, bv] of b) {
      if (!aCounts.has(key)) sum += Math.abs(bv.events / totalB);
    }
  }
  return sum / 2;
}
function distanceValuesToCountMap(
  a: Values,
  totalA: number,
  bCounts: Map<string, number>,
  totalB: number,
): number {
  let sum = 0;
  for (const [key, v] of a) {
    const aShare = totalA ? v.events / totalA : 0;
    const bCount = bCounts.get(key);
    const bShare = bCount && totalB ? bCount / totalB : 0;
    sum += Math.abs(aShare - bShare);
  }
  if (totalB) {
    for (const [key, bCount] of bCounts) {
      if (!a.has(key)) sum += Math.abs(bCount / totalB);
    }
  }
  return sum / 2;
}
function distanceValuesMaps(
  a: Values,
  totalA: number,
  b: Values,
  totalB: number,
): number {
  let sum = 0;
  for (const [key, av] of a) {
    const aShare = totalA ? av.events / totalA : 0;
    const bv = b.get(key);
    const bShare = bv && totalB ? bv.events / totalB : 0;
    sum += Math.abs(aShare - bShare);
  }
  if (totalB) {
    for (const [key, bv] of b) {
      if (!a.has(key)) sum += Math.abs(bv.events / totalB);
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
interface TurningPointMonth {
  month: string;
  events: number;
  measured_ms: number;
  supported: boolean;
  artists: StoryValue[];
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
interface TurningPointCandidate {
  index: number;
  month: string;
  distance: number;
  before: StoryValue[];
  after: StoryValue[];
}
function aggregateArtists(months: TurningPointMonth[]) {
  const map: Values = new Map();
  for (const m of months)
    for (const v of m.artists) add(map, v.key, v.name, v.events, v.measured_ms);
  return values(
    map,
    months.reduce((n, m) => n + m.events, 0),
    months.reduce((n, m) => n + m.measured_ms, 0),
  );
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
function selectTurningPointIndices(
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
      const d = distanceCountMapToValues(
        windowCounts,
        windowEvents,
        afterMonth.artists,
        afterMonth.events,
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
export function selectTurningPointCandidates(
  months: TurningPointMonth[],
): TurningPointCandidate[] {
  if (months.length <= 3) return [];
  const windowCounts = new Map<string, number>();
  let windowEvents = 0;
  const addMonth = (m: TurningPointMonth) => {
    windowEvents += m.events;
    for (let j = 0; j < m.artists.length; j++) {
      const v = m.artists[j];
      if (!v.events) continue;
      windowCounts.set(v.key, (windowCounts.get(v.key) ?? 0) + v.events);
    }
  };
  const removeMonth = (m: TurningPointMonth) => {
    windowEvents -= m.events;
    for (let j = 0; j < m.artists.length; j++) {
      const v = m.artists[j];
      if (!v.events) continue;
      const next = (windowCounts.get(v.key) ?? 0) - v.events;
      if (next <= 0) windowCounts.delete(v.key);
      else windowCounts.set(v.key, next);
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
      const d = distanceShareMapToCountMap(
        shareMap(afterMonth.artists),
        windowCounts,
        windowEvents,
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
  return consolidateTurningPointPeaks(candidates).map(({ index, month }) => {
    const before = aggregateArtists(months.slice(index - 3, index));
    const after = months[index].artists;
    return {
      index,
      month,
      distance: distanceShareMaps(shareMap(before), shareMap(after)),
      before,
      after,
    };
  });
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
            distance_from_before: distanceValuesToCountMap(
              beforeMap,
              beforeEvents,
              followCounts,
              followTotal,
            ),
            distance_from_after: distanceValuesToCountMap(
              afterMonth.artists,
              afterMonth.events,
              followCounts,
              followTotal,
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
        old: distanceValuesMaps(beforeMap, beforeEvents, m.artists, m.events),
        fresh: distanceValuesMaps(
          afterMonth.artists,
          afterMonth.events,
          m.artists,
          m.events,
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
          distanceValuesMaps(
            afterMonth.artists,
            afterMonth.events,
            months[j].artists,
            months[j].events,
          ) > 0.25 ||
          distanceValuesMaps(
            beforeMap,
            beforeEvents,
            months[j].artists,
            months[j].events,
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
      ? distanceShareMaps(shareMap(beforeGenres), shareMap(afterMonth.genres))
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
        distanceValuesMaps(
          months[i - 1].artists,
          months[i - 1].events,
          afterMonth.artists,
          afterMonth.events,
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
function resolveArtistMedia(
  artistKeys: Iterable<string>,
  musicArtists: Map<string, string>,
  data: ReturnType<Analytics['exploreData']>,
  firstEligible: number,
  catalog: ReturnType<typeof createCatalog>,
  profiles: Map<string, string>,
): Record<string, StoryMedia> {
  const boundedKeys = [...new Set(artistKeys)]
    .map((key) => 'artist:' + key)
    .slice(0, 4096);
  if (!boundedKeys.length) return {};
  return createStoryArtwork(catalog, profiles).resolveBatch({
    keys: boundedKeys,
    rows: data.rows,
    startIndex: firstEligible,
    artistNames: musicArtists,
    resolveArtistKey: (row) => data.resolveArtist(row).key,
    includePlaceholders: true,
  });
}
interface ArtistAllocationEntry {
  key: string;
  name: string;
  firstAlloc: Map<string, number>;
  firstCount: number;
  extra: Map<Map<string, number>, number> | null;
}

function recordArtistAllocation(
  map: Map<string, ArtistAllocationEntry>,
  key: string,
  name: string,
  alloc: Map<string, number>,
): void {
  const entry = map.get(key);
  if (!entry) {
    map.set(key, {
      key,
      name,
      firstAlloc: alloc,
      firstCount: 1,
      extra: null,
    });
    return;
  }
  if (entry.firstAlloc === alloc) {
    entry.firstCount++;
    return;
  }
  let extra = entry.extra;
  if (!extra) {
    extra = new Map();
    entry.extra = extra;
  }
  extra.set(alloc, (extra.get(alloc) ?? 0) + 1);
}

function addRepeated(sum: number, weight: number, count: number): number {
  for (let i = 0; i < count; i++) sum += weight;
  return sum;
}

function isUnknownOnly(alloc: Map<string, number>): boolean {
  return alloc.size === 1 && alloc.has(unknownGenre);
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
  return (filters: Filters): ListeningStories => {
    const revision = readArchiveCatalogStamp(db);
    const ck = JSON.stringify([
      revision,
      filters,
      formatLocalDay(filters.timezone, now()),
    ]);
    if (cached && cacheKey === ck) return cached;
    const { data, rows, first, last, start } = loadStoryWindow(
      analytics,
      filters,
    );
    const profiles = artistProfileMap(db);
    const monthData = new Map<
      string,
      {
        artists: Values;
        genres: Values;
        artistAllocs: Map<string, ArtistAllocationEntry>;
        events: number;
        ms: number;
        measured: number;
        days: Set<string>;
      }
    >();
    const totalArtists: Values = new Map(),
      totalGenres: Values = new Map();
    // Favorites, origins, eras and full genre contributors are separate calculations.
    let total = 0,
      totalMs = 0;
    const art = createStoryArtwork(catalog, profiles);
    const albumKey = data.albumKey ?? createAlbumKeyMemoizer();
    const musicArtists = new Map<string, string>();
    const albumLabels = new Map<string, { name: string; artist: string }>();
    const monthlyAlbums = new Map<string, Map<string, StoryAlbum>>();
    const allocate = genreAllocator(catalog, profiles);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music') {
        if (!musicArtists.has(artist.key))
          musicArtists.set(artist.key, artist.name);
        let rowAlbumKey: string | null = null;
        if (row.album) {
          let albums = monthlyAlbums.get(month);
          if (!albums) {
            albums = new Map<string, StoryAlbum>();
            monthlyAlbums.set(month, albums);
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
          art.captureCandidate(row, {
            artistKey: artist.key,
            albumKey: rowAlbumKey,
          });
      }
      let bucket = monthData.get(month);
      if (!bucket) {
        bucket = {
          artists: new Map(),
          genres: new Map(),
          artistAllocs: new Map(),
          events: 0,
          ms: 0,
          measured: 0,
          days: new Set(),
        };
        monthData.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.measured += row.ms_played === null ? 0 : 1;
      bucket.days.add(day);
      add(bucket.artists, artist.key, artist.name, 1, ms);
      // One shared rule with the Genres ranking: see genreAllocator.
      const allocations = allocate(row, artist);
      if (!isUnknownOnly(allocations)) {
        recordArtistAllocation(
          bucket.artistAllocs,
          artist.key,
          artist.name,
          allocations,
        );
      }
      for (const [tag, weight] of allocations) {
        const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
        add(bucket.genres, key, tag, weight, ms * weight);
        add(totalGenres, key, tag, weight, ms * weight);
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
      const b = monthData.get(month) ?? {
        artists: new Map(),
        genres: new Map(),
        events: 0,
        ms: 0,
        measured: 0,
        days: new Set(),
      };
      const partial = isPartialMonth(month, first, last);
      const monthAlbums = monthlyAlbums.get(month);
      months.push({
        month,
        events: b.events,
        measured_ms: b.ms,
        measured_events: b.measured,
        active_days: b.days.size,
        partial,
        supported: isSupportedMonth(partial, b.events, b.days.size),
        artists: b.artists,
        genres: values(b.genres, b.events, b.ms),
        albums: monthAlbums ? topKByEvents(monthAlbums.values(), 6) : [],
        leaders: topValues(b.artists, b.events, b.ms, 6),
        genre_artists: {},
        genre_coverage: b.events
          ? 1 - (b.genres.get('unknown')?.events ?? 0) / b.events
          : 0,
      });
    }
    const artistCategories = topValues(totalArtists, total, totalMs, 8),
      artistCategoryKeys = new Set(artistCategories.map((v) => v.key)),
      genreCategories = topValues(totalGenres, total, totalMs, 9)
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
    const topVisibleGenresByMonth = foldedGenresByMonth.map((foldedGenres) =>
      foldedGenres
        .filter((item) => item.key !== 'unknown' && item.key !== 'other')
        .sort((a, b) => b.share - a.share)
        .slice(0, 3),
    );
    const displayedMonths: StoryMonth[] = months.map((m, idx) => {
      const foldedGenres = foldedGenresByMonth[idx];
      const topVisible = topVisibleGenresByMonth[idx];
      const bucket = monthData.get(m.month);
      const collageGenreArtists: Record<string, StoryGenreArtist[]> = {};
      // Keep only the top 3 artists for each month's top 3 visible genres
      // (used by the genre collage); full 12-artist lists load on demand.
      if (bucket && topVisible.length) {
        for (const genre of topVisible) {
          const contributors: StoryGenreArtist[] = [];
          for (const entry of bucket.artistAllocs.values()) {
            let events = 0;
            const w0 = entry.firstAlloc.get(genre.name);
            if (w0 !== undefined)
              events = addRepeated(events, w0, entry.firstCount);
            if (entry.extra) {
              for (const [alloc, count] of entry.extra) {
                const w = alloc.get(genre.name);
                if (w !== undefined) events = addRepeated(events, w, count);
              }
            }
            if (events > 0) {
              contributors.push({ key: entry.key, name: entry.name, events });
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
    const monthData = new Map<
      string,
      { artists: Values; events: number; ms: number; days: Set<string> }
    >();
    const musicArtists = new Map<string, string>();
    let firstEligible = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      if (start && month < start) continue;
      if (firstEligible === -1) firstEligible = i;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (row.content_type === 'music' && !musicArtists.has(artist.key))
        musicArtists.set(artist.key, artist.name);
      let bucket = monthData.get(month);
      if (!bucket) {
        bucket = { artists: new Map(), events: 0, ms: 0, days: new Set() };
        monthData.set(month, bucket);
      }
      bucket.events++;
      bucket.ms += ms;
      bucket.days.add(day);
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
    const resolvedMedia = resolveArtistMedia(
      leaderKeys,
      musicArtists,
      data,
      firstEligible,
      catalog,
      profiles,
    );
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
const SAFE_MONTH_MARGIN_MS = 15 * 3_600_000;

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

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Validate parameters for /api/listening-stories/genre-artists. */
export function genreArtistsSelection(params: URLSearchParams): {
  genre: string;
  month?: string;
} {
  const genre = params.get('genre')?.trim() ?? '';
  const validGenre =
    genre === 'unknown' ||
    genre === 'other' ||
    (genre.startsWith('genre:') && genre.length > 6 && genre.length <= 200);
  if (!validGenre) throw new Error('Invalid genre selection.');
  const month = params.get('month');
  if (month !== null) {
    if (!MONTH_PATTERN.test(month)) throw new Error('Invalid month selection.');
    return { genre, month };
  }
  return { genre };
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
  return (
    filters: Filters,
    genre: string,
    month?: string,
  ): ListeningStoriesGenreArtists => {
    const { data, rows, last, start } = loadStoryWindow(analytics, filters);
    const profiles = artistProfileMap(db);
    const allocate = genreAllocator(catalog, profiles);
    const musicArtists = new Map<string, string>();
    const totalGenres: Values = new Map();
    const monthlyArtistAllocs = new Map<
      string,
      Map<string, ArtistAllocationEntry>
    >();
    let total = 0,
      totalMs = 0,
      firstEligible = -1;
    const isOther = genre === 'other';
    const byAlloc = isOther
      ? new Map<Map<string, number>, { events: number; ms: number }>()
      : null;
    const targetTag = isOther
      ? ''
      : genre === 'unknown'
        ? unknownGenre
        : genre.slice(6);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const day = data.local(row.occurred_at).day,
        rowMonth = day.slice(0, 7);
      if (start && rowMonth < start) continue;
      if (firstEligible === -1) firstEligible = i;
      const inTargetMonth = !month || rowMonth === month;
      if (!isOther && !inTargetMonth) continue;
      const artist = data.resolveArtist(row),
        ms = row.ms_played ?? 0;
      if (
        inTargetMonth &&
        row.content_type === 'music' &&
        !musicArtists.has(artist.key)
      )
        musicArtists.set(artist.key, artist.name);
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
          ? inTargetMonth && !isUnknownOnly(allocations)
          : allocations.has(targetTag)
      ) {
        let monthAllocs = monthlyArtistAllocs.get(rowMonth);
        if (!monthAllocs) {
          monthAllocs = new Map();
          monthlyArtistAllocs.set(rowMonth, monthAllocs);
        }
        recordArtistAllocation(
          monthAllocs,
          artist.key,
          artist.name,
          allocations,
        );
      }
    }
    if (byAlloc) {
      for (const [allocations, bucket] of byAlloc) {
        for (const [tag, weight] of allocations) {
          const key = tag === unknownGenre ? 'unknown' : 'genre:' + tag;
          add(
            totalGenres,
            key,
            tag,
            weight * bucket.events,
            bucket.ms * weight,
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
      ? new Map<Map<string, number>, number>()
      : null;
    const getOtherWeight = (alloc: Map<string, number>): number => {
      let weight = otherWeightCache!.get(alloc);
      if (weight !== undefined) return weight;
      weight = 0;
      for (const [tag, w] of alloc) {
        if (tag === unknownGenre) continue;
        if (visibleKeys!.has('genre:' + tag)) continue;
        weight += w;
      }
      otherWeightCache!.set(alloc, weight);
      return weight;
    };
    const getWeight = isOther
      ? getOtherWeight
      : (alloc: Map<string, number>) => alloc.get(targetTag) ?? 0;
    const contributorsForMonth = (m: string): StoryGenreArtist[] => {
      const monthAllocs = monthlyArtistAllocs.get(m);
      if (!monthAllocs) return [];
      const contributors: StoryGenreArtist[] = [];
      for (const entry of monthAllocs.values()) {
        let events = 0;
        const w0 = getWeight(entry.firstAlloc);
        if (w0 > 0) events = addRepeated(events, w0, entry.firstCount);
        if (entry.extra) {
          for (const [alloc, count] of entry.extra) {
            const w = getWeight(alloc);
            if (w > 0) events = addRepeated(events, w, count);
          }
        }
        if (events > 0) {
          contributors.push({ key: entry.key, name: entry.name, events });
        }
      }
      return topKByEvents(contributors, 12);
    };
    const mediaArtistKeys = new Set<string>();
    let artists: StoryGenreArtist[] = [];
    const months: Record<string, StoryGenreArtist[]> = {};
    if (month) {
      artists = contributorsForMonth(month);
      for (const artist of artists) mediaArtistKeys.add(artist.key);
    } else {
      for (const m of windowMonths(start, last)) {
        const monthArtists = contributorsForMonth(m);
        if (!monthArtists.length) continue;
        months[m] = monthArtists;
        for (const artist of monthArtists) mediaArtistKeys.add(artist.key);
      }
    }
    const media = resolveArtistMedia(
      mediaArtistKeys,
      musicArtists,
      data,
      firstEligible,
      catalog,
      profiles,
    );
    return month ? { genre, month, artists, media } : { genre, months, media };
  };
}
