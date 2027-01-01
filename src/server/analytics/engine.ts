import type { Database } from 'bun:sqlite';
import { isValidIsoDate } from '../../shared/calendar';
import { rollingRanges } from '../../shared/types';
import type {
  ContentType,
  Coverage,
  DailyTrend,
  Filters,
  HabitsReport,
  Observation,
  CatalogKind,
  DashboardReport,
  EntityDetails,
  Ranking,
} from '../../shared/types';
import {
  isMetadataRankingKind,
  type EntityRankingKind,
  type RankingKind,
  type RankingPage,
  type RankingSelectionSummary,
} from '../../shared/rankings';
import { exclusionMatcher, listExclusions } from '../exclusions';
import { readState } from '../database';
import { createAlbumKeyMemoizer, normalize } from '../importer';
import { trackKey, buildInsights } from '../insights';
import { trackGroupAliases } from '../track-groups';
import { artistResolver, exportArtistSettings } from '../artists';
import {
  buildNeighborIntervals,
  computeSkippedMusicEventIds,
  findNeighborInterval,
  loadEffectiveEvents,
  type NeighborIntervalCache,
} from '../activity-estimates';
import {
  MS_PER_DAY,
  calendar,
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from './calendar';
import { lowerBound, upperBound } from '../observation-bounds';
import { getCoverage } from './coverage';
import { MemoryCache } from '../analytics-cache/memory';
import {
  buildDailyTrend,
  buildDashboardReport,
  buildHabitsSummary,
} from './report';
import { buildWeeklyFavorites } from './weekly';
import { createHistorySearch } from './history-search';
import {
  buildEntityDetails,
  buildEntityOnThisDayIndex,
  buildMonthlyRankIndex,
  estimateEntityDetailsBytes,
  normalizeEntityKey,
  type EntityOnThisDayIndex,
  type MonthlyRankIndex,
} from './details';
import {
  byEvents,
  byMeasuredTime,
  omitArtistKey,
  pageRanking,
  rankingSearchText,
  rankSelection,
  type RankedSelection,
  type RankingRequest,
} from './rankings';

export function createAnalytics(db: Database, clock = Date.now) {
  type Selection = {
    rows: Observation[];
    contentRows: Observation[];
    from: string | null;
    to: string | null;
  };
  const cache = new MemoryCache<Selection>(8 * 1024 * 1024, 8);
  type Ranked = {
    lists: RankedSelection;
    /** Normalized search text per entry, built on the first search of a kind. */
    searchText: Partial<Record<RankingKind, string[]>>;
    /** Measured-time orderings and search text, built lazily when requested. */
    measuredLists: Partial<
      Record<EntityRankingKind, RankedSelection[EntityRankingKind]>
    >;
    measuredSearchText: Partial<Record<EntityRankingKind, string[]>>;
    /** Counted events and measured time across the selection, built lazily. */
    selection?: RankingSelectionSummary;
  };
  // Full rankings are counted once per selection, then shared by the report
  // and by every page and search of /api/rankings.
  const rankedCache = new MemoryCache<Ranked>(16 * 1024 * 1024, 4);
  // Per-entity detail responses are computed on demand and cached in a small
  // LRU so switching between artists, tracks, and albums avoids rescanning and
  // cross-kind evictions.
  const entityDetailsCache = new MemoryCache<EntityDetails>(1024 * 1024, 64);
  // Artwork-free on-this-day top-three index per selection and local date,
  // shared across artist and track detail lookups without rescanning rows.
  const onThisDayCache = new MemoryCache<EntityOnThisDayIndex>(1024 * 1024, 8);
  // Compact per-selection, per-kind monthly count distributions shared across
  // uncached entity detail clicks so monthly ranks avoid rescanning the archive.
  const monthlyRankCache = new MemoryCache<MonthlyRankIndex>(
    2 * 1024 * 1024,
    12,
  );
  const calendars = new MemoryCache<ReturnType<typeof calendar>>(2, 2);
  function localCalendar(timezone: string) {
    let local = calendars.get(timezone);
    if (!local) {
      // Report, session, and story calculations revisit archive rows across
      // multiple passes along with non-row timestamps (now, last, shifted
      // session starts). Size the two-generation cache with working-set
      // headroom above all.length so full scans stay in the current generation
      // without rotating or re-formatting dates.
      local = calendar(timezone, Math.max(32000, (all.length + 2048) * 2));
      calendars.set(timezone, local, 1);
    }
    return local;
  }
  let lastRevision = -1;
  let all: Observation[] = [];
  let statisticalAll: Observation[] = [];
  const contentSlices = new Map<ContentType, Observation[]>();
  const firstArtistTimestamps = new Map<
    Filters['content'],
    Map<string, number>
  >();
  let insightArchive: Observation[] = [];
  let includedAll: Observation[] = [];
  let excludedIds = new Set<string>();
  let neighborIntervals: Map<string, number> | null = null;
  let neighborIntervalCache: NeighborIntervalCache = {};
  let archiveCoverage: Coverage;
  let aliases = new Map<string, string>();
  let resolveArtist = artistResolver(db);
  let artistGroupMembers = new Map<string, string[]>();
  const historySearch = createHistorySearch();
  let albumKey = createAlbumKeyMemoizer();
  const getNeighborIntervals = () => {
    if (neighborIntervals === null) {
      neighborIntervals = buildNeighborIntervals(all);
    }
    return neighborIntervals;
  };
  const keyForTrack = (row: Observation) =>
    (row.content_type === 'music' && row.uri && aliases.get(row.uri)) ||
    trackKey(row);
  function loadSnapshot() {
    const revision = Number(readState(db, 'revision'));
    return lastRevision === revision ? revision : reloadSnapshot();
  }
  // One read transaction: the revision, reconciliation counts, events and the
  // coverage stamp all come from the same database snapshot, so an import that
  // commits mid-load can't leave old rows cached under its new revision.
  const reloadSnapshot = db.transaction(() => {
    const revision = Number(readState(db, 'revision'));
    cache.clear();
    contentSlices.clear();
    firstArtistTimestamps.clear();
    rankedCache.clear();
    entityDetailsCache.clear();
    onThisDayCache.clear();
    monthlyRankCache.clear();
    historySearch.clear();
    albumKey = createAlbumKeyMemoizer();
    aliases = trackGroupAliases(db);
    resolveArtist = artistResolver(db);
    artistGroupMembers = new Map(
      exportArtistSettings(db).artist_groups.map((group) => [
        group.key,
        group.members,
      ]),
    );
    // Share one observation snapshot across filter caches, rather than duplicating
    // the full archive in memory for every date range and timezone.
    const { events, reconciliation } = loadEffectiveEvents(db, {
      includePrecision: true,
    });
    all = events;
    neighborIntervals = null;
    neighborIntervalCache = {};
    const skipped = computeSkippedMusicEventIds(all, getNeighborIntervals);
    const exclusions = listExclusions(db);
    const hasExclusionRules = exclusions.length > 0;
    const hasSkipped = skipped.size > 0;
    if (!hasExclusionRules && !hasSkipped) {
      excludedIds = new Set();
      includedAll = all;
      insightArchive = all;
      statisticalAll = all;
    } else if (!hasExclusionRules) {
      excludedIds = new Set();
      includedAll = all;
      const nonSkipped: Observation[] = [];
      for (let i = 0; i < all.length; i++) {
        const row = all[i];
        if (!skipped.has(row.id)) nonSkipped.push(row);
      }
      insightArchive = nonSkipped;
      statisticalAll = nonSkipped;
    } else if (!hasSkipped) {
      const excluded = exclusionMatcher(exclusions);
      const nextExcludedIds = new Set<string>();
      const included: Observation[] = [];
      for (let i = 0; i < all.length; i++) {
        const row = all[i];
        if (excluded(row)) nextExcludedIds.add(row.id);
        else included.push(row);
      }
      excludedIds = nextExcludedIds;
      includedAll = nextExcludedIds.size === 0 ? all : included;
      insightArchive = all;
      statisticalAll = includedAll;
    } else {
      const excluded = exclusionMatcher(exclusions);
      const nextExcludedIds = new Set<string>();
      const included: Observation[] = [];
      const insight: Observation[] = [];
      const statistical: Observation[] = [];
      for (let i = 0; i < all.length; i++) {
        const row = all[i];
        if (excluded(row)) {
          nextExcludedIds.add(row.id);
          insight.push(row);
        } else {
          included.push(row);
          if (!skipped.has(row.id)) {
            insight.push(row);
            statistical.push(row);
          }
        }
      }
      excludedIds = nextExcludedIds;
      if (nextExcludedIds.size === 0) {
        includedAll = all;
        insightArchive = insight;
        statisticalAll = insight;
      } else {
        includedAll = included;
        insightArchive = insight;
        statisticalAll = statistical;
      }
    }
    archiveCoverage = getCoverage(db, {
      effectiveEvents: all,
      reconciliation,
    });
    lastRevision = revision;
    return revision;
  });
  function rowsForContent(content: Filters['content']): Observation[] {
    if (content === 'all') return statisticalAll;
    let slice = contentSlices.get(content);
    if (slice === undefined) {
      slice = statisticalAll.filter((r) => r.content_type === content);
      contentSlices.set(content, slice);
    }
    return slice;
  }
  function firstArtistForContent(
    content: Filters['content'],
  ): Map<string, number> {
    let first = firstArtistTimestamps.get(content);
    if (first === undefined) {
      first = new Map<string, number>();
      const slice = rowsForContent(content);
      for (let i = 0; i < slice.length; i++) {
        const row = slice[i];
        const artist = resolveArtist(row).key;
        if (!first.has(artist)) first.set(artist, row.occurred_at);
      }
      firstArtistTimestamps.set(content, first);
    }
    return first;
  }
  function select(filters: Filters, now = clock()) {
    const revision = loadSnapshot();
    const local = localCalendar(filters.timezone);
    const today = local(now).day;
    const key = JSON.stringify([revision, filters, today]);
    const cached = cache.get(key);
    if (cached) return { ...cached, local, key, today };
    const contentRows = rowsForContent(filters.content);
    const last = contentRows.at(-1)?.occurred_at;
    const end =
      filters.anchor === 'latest' && last !== undefined
        ? local(last).day
        : today;
    const from =
      filters.range === 'custom'
        ? filters.from
        : filters.range === '28d'
          ? shiftDay(end, -27)
          : filters.range === '6m'
            ? sixMonthsBefore(end)
            : filters.range === '12m'
              ? monthsBefore(end, 12)
              : null;
    const to =
      filters.range === 'custom'
        ? filters.to
        : filters.range === 'all'
          ? null
          : end;
    let rows: Observation[];
    if (!from && !to) {
      rows =
        filters.minimum_ms === 0
          ? contentRows
          : contentRows.filter(
              (row) =>
                row.ms_played !== null && row.ms_played >= filters.minimum_ms,
            );
    } else if (from && to && from > to) {
      rows = [];
    } else {
      let lo = 0;
      let hi = contentRows.length;
      let innerLo = 0;
      let innerHi = contentRows.length;
      const fromMs =
        from && isValidIsoDate(from)
          ? Date.parse(from + 'T00:00:00Z')
          : Number.NaN;
      const toMs =
        to && isValidIsoDate(to) ? Date.parse(to + 'T00:00:00Z') : Number.NaN;
      const validBounds =
        (!from || !Number.isNaN(fromMs)) && (!to || !Number.isNaN(toMs));
      if (validBounds) {
        if (from) {
          lo = lowerBound(contentRows, fromMs - MS_PER_DAY);
          innerLo = lowerBound(contentRows, fromMs + MS_PER_DAY);
        }
        if (to) {
          innerHi = lowerBound(contentRows, toMs);
          hi = upperBound(contentRows, toMs + 2 * MS_PER_DAY);
        }
      }
      if (!validBounds || innerLo >= innerHi) {
        rows = [];
        for (let i = lo; i < hi; i++) {
          const row = contentRows[i];
          if (
            filters.minimum_ms !== 0 &&
            (row.ms_played === null || row.ms_played < filters.minimum_ms)
          )
            continue;
          const day = local(row.occurred_at).day;
          if ((!from || day >= from) && (!to || day <= to)) rows.push(row);
        }
      } else if (filters.minimum_ms === 0) {
        let sliceStart = innerLo;
        let leftMatches: Observation[] | null = null;
        if (from) {
          for (let i = lo; i < innerLo; i++) {
            const row = contentRows[i];
            if (local(row.occurred_at).day >= from) {
              if (leftMatches !== null) leftMatches.push(row);
              else if (sliceStart === innerLo) sliceStart = i;
            } else if (sliceStart !== innerLo && leftMatches === null) {
              leftMatches = contentRows.slice(sliceStart, i);
            }
          }
        }
        let rightEnd = innerHi;
        let rightEnded = false;
        let rightMatches: Observation[] | null = null;
        if (to) {
          for (let i = innerHi; i < hi; i++) {
            const row = contentRows[i];
            if (local(row.occurred_at).day <= to) {
              if (rightMatches !== null) {
                rightMatches.push(row);
              } else if (!rightEnded) {
                rightEnd = i + 1;
              } else {
                rightMatches = contentRows.slice(innerHi, rightEnd);
                rightMatches.push(row);
              }
            } else {
              rightEnded = true;
            }
          }
        }
        if (leftMatches === null && rightMatches === null) {
          rows = contentRows.slice(sliceStart, rightEnd);
        } else {
          const leftCount = leftMatches
            ? leftMatches.length
            : innerLo - sliceStart;
          const innerCount = innerHi - innerLo;
          const rightCount = rightMatches
            ? rightMatches.length
            : rightEnd - innerHi;
          rows = new Array<Observation>(leftCount + innerCount + rightCount);
          let out = 0;
          if (leftMatches) {
            for (let i = 0; i < leftMatches.length; i++) {
              rows[out++] = leftMatches[i];
            }
          } else {
            for (let i = sliceStart; i < innerLo; i++) {
              rows[out++] = contentRows[i];
            }
          }
          for (let i = innerLo; i < innerHi; i++) {
            rows[out++] = contentRows[i];
          }
          if (rightMatches) {
            for (let i = 0; i < rightMatches.length; i++) {
              rows[out++] = rightMatches[i];
            }
          } else {
            for (let i = innerHi; i < rightEnd; i++) {
              rows[out++] = contentRows[i];
            }
          }
        }
      } else {
        const minMs = filters.minimum_ms;
        rows = [];
        if (from) {
          for (let i = lo; i < innerLo; i++) {
            const row = contentRows[i];
            if (
              row.ms_played !== null &&
              row.ms_played >= minMs &&
              local(row.occurred_at).day >= from
            ) {
              rows.push(row);
            }
          }
        }
        for (let i = innerLo; i < innerHi; i++) {
          const row = contentRows[i];
          if (row.ms_played !== null && row.ms_played >= minMs) {
            rows.push(row);
          }
        }
        if (to) {
          for (let i = innerHi; i < hi; i++) {
            const row = contentRows[i];
            if (
              row.ms_played !== null &&
              row.ms_played >= minMs &&
              local(row.occurred_at).day <= to
            ) {
              rows.push(row);
            }
          }
        }
      }
    }
    const result = { rows, contentRows, from, to };
    cache.set(key, result, (rows === contentRows ? 0 : rows.length * 8) + 256);
    return { ...result, local, key, today };
  }
  function ranked(filters: Filters, now?: number) {
    const selected = select(filters, now);
    let entry = rankedCache.get(selected.key);
    if (!entry) {
      const lists = rankSelection({
        ...selected,
        keyForTrack,
        resolveArtist,
        firstArtistTimestamps: firstArtistForContent(filters.content),
        albumKey,
      });
      entry = {
        lists,
        searchText: {},
        measuredLists: {},
        measuredSearchText: {},
      };
      // Entries mostly reference strings held by the observation snapshot; the
      // weight covers the objects, album keys and the lazily built search text.
      const entries = Object.values(lists).reduce(
        (sum, list) => sum + list.length,
        0,
      );
      rankedCache.set(selected.key, entry, entries * 320 + 256);
    }
    return { selected, entry };
  }
  function dashboard(filters: Filters, now?: number): DashboardReport {
    const { selected, entry } = ranked(filters, now);
    return buildDashboardReport({
      filters,
      coverage: archiveCoverage,
      rankings: entry.lists,
      rows: selected.rows,
      local: selected.local,
      from: selected.from,
      to: selected.to,
    });
  }
  function onRepeat(filters: Filters, now?: number) {
    const { selected, entry } = ranked(filters, now);
    const artistKeys = new Map(
      entry.lists.artists.map((artist) => [artist.name, artist.key]),
    );
    return {
      filters,
      period: { from: selected.from, to: selected.to },
      empty: selected.rows.length === 0,
      tracks: entry.lists.tracks.slice(0, 10).map((track) => ({
        ...track,
        artist_key: artistKeys.get(track.artist) ?? track.artist,
      })),
      artists: entry.lists.artists.slice(0, 3),
      albums: entry.lists.albums.slice(0, 3).map(omitArtistKey),
    };
  }
  function habits(filters: Filters, now?: number): HabitsReport {
    const selected = select(filters, now);
    const cachedRankings = rankedCache.get(selected.key)?.lists;
    const { summary, hours } = buildHabitsSummary({
      rows: selected.rows,
      contentRows: selected.contentRows,
      local: selected.local,
      from: selected.from,
      to: selected.to,
      keyForTrack,
      resolveArtist,
      rankings: cachedRankings,
      firstArtistTimestamps:
        cachedRankings || (!selected.from && !selected.to)
          ? undefined
          : firstArtistForContent(filters.content),
    });
    return {
      filters,
      period: { from: selected.from, to: selected.to },
      coverage: archiveCoverage,
      summary,
      hours,
      insights: buildInsights(
        insightArchive,
        selected.rows,
        selected.local,
        keyForTrack,
        resolveArtist,
        excludedIds,
      ),
    };
  }
  function dailyTrend(filters: Filters, now?: number): DailyTrend {
    const selected = select(filters, now);
    return buildDailyTrend({
      filters,
      rows: selected.rows,
      local: selected.local,
      from: selected.from,
      to: selected.to,
    });
  }
  function weeklyFavorites(
    filters: Filters,
    limit?: number,
    fullFirst?: boolean,
    now?: number,
  ) {
    const selected = select(filters, now);
    return buildWeeklyFavorites({
      rows: selected.rows,
      local: selected.local,
      from: selected.from,
      to: selected.to,
      keyForTrack,
      resolveArtist,
      limit,
      fullFirst,
    });
  }
  function chapterSummary(filters: Filters, artistLimit = 5, now?: number) {
    const selected = select(filters, now);
    let measured_ms = 0;
    const artists = new Map<
      string,
      {
        key: string;
        name: string;
        artist: string;
        count: number;
        measured_ms: number;
        music_artist: boolean;
      }
    >();
    for (const row of selected.rows) {
      if (row.ms_played !== null) measured_ms += row.ms_played;
      const resolved = resolveArtist(row);
      let entry = artists.get(resolved.key);
      if (!entry) {
        entry = {
          key: resolved.key,
          name: resolved.name,
          artist: resolved.name,
          count: 0,
          measured_ms: 0,
          music_artist: true,
        };
        artists.set(resolved.key, entry);
      }
      entry.artist = resolved.name;
      entry.count++;
      entry.measured_ms += row.ms_played ?? 0;
      entry.music_artist = entry.music_artist && row.content_type === 'music';
    }
    return {
      summary: {
        events: selected.rows.length,
        measured_ms,
      },
      artists: [...artists.values()].sort(byEvents).slice(0, artistLimit),
    };
  }
  return {
    cachedCoverage: (): Coverage | null => {
      const revision = Number(readState(db, 'revision'));
      return lastRevision === revision && archiveCoverage
        ? {
            ...archiveCoverage,
            sources: archiveCoverage.sources.map((s) => ({ ...s })),
          }
        : null;
    },
    statisticalEvents: (): readonly Observation[] => {
      loadSnapshot();
      return statisticalAll;
    },
    dependsOnClock: (filters: Filters) =>
      (rollingRanges as readonly string[]).includes(filters.range) &&
      (filters.anchor === 'today' || select(filters).contentRows.length === 0),
    dashboard,
    onRepeat,
    habits,
    dailyTrend,
    weeklyFavorites,
    chapterSummary,
    /** One page of a selection's full ranking, searched across every entry. */
    rankings: (filters: Filters, request: RankingRequest): RankingPage => {
      const { kind, sort } = request;
      // Genres and decades follow the catalog revision as well; they are
      // never held in the ranked selection (see ../metadata-rankings).
      if (isMetadataRankingKind(kind))
        throw new Error('This ranking is counted from the saved catalog.');
      const { selected, entry } = ranked(filters);
      const measured = sort === 'measured_time';
      const source = measured
        ? (entry.measuredLists[kind] ??= [...entry.lists[kind]].sort(
            byMeasuredTime,
          ))
        : entry.lists[kind];
      const searchCache = measured
        ? entry.measuredSearchText
        : entry.searchText;
      const page = pageRanking(
        source,
        () =>
          (searchCache[kind] ??= source.map((item) =>
            rankingSearchText(kind, item, artistGroupMembers),
          )),
        { ...request, kind },
      );
      const selection = (entry.selection ??= {
        events: selected.rows.length,
        measured_ms: entry.lists.artists.reduce((s, a) => s + a.measured_ms, 0),
      });
      return {
        ...page,
        period: { from: selected.from, to: selected.to },
        selection,
      };
    },
    /** Grouped top matches across artists, tracks, and albums from rankedCache. */
    search: (
      filters: Filters,
      request: { q: string; limit: number },
    ): {
      artists: Ranking[];
      tracks: Ranking[];
      albums: Ranking[];
      totals: { artists: number; tracks: number; albums: number };
    } => {
      if (!request.q) {
        return {
          artists: [],
          tracks: [],
          albums: [],
          totals: { artists: 0, tracks: 0, albums: 0 },
        };
      }
      const { entry } = ranked(filters);
      const matchKind = (kind: EntityRankingKind) => {
        const items = entry.lists[kind];
        return pageRanking(
          items,
          () =>
            (entry.searchText[kind] ??= items.map((item) =>
              rankingSearchText(kind, item, artistGroupMembers),
            )),
          {
            kind,
            offset: 0,
            limit: request.limit,
            search: request.q,
            sort: 'events',
          },
        );
      };
      const artists = matchKind('artists');
      const tracks = matchKind('tracks');
      const albums = matchKind('albums');
      return {
        artists: artists.items,
        tracks: tracks.items,
        albums: albums.items,
        totals: {
          artists: artists.total,
          tracks: tracks.total,
          albums: albums.total,
        },
      };
    },
    exploreData: (filters: Filters) => {
      const selected = select(filters);
      return {
        key: selected.key,
        rows: selected.rows,
        from: selected.from,
        to: selected.to,
        statisticalAll,
        all: includedAll,
        keyForTrack,
        resolveArtist,
        albumKey,
        local: localCalendar(filters.timezone),
      };
    },
    details: (
      filters: Filters,
      kind: CatalogKind,
      key: string,
    ): EntityDetails | null => {
      const selected = select(filters);
      const normalizedKey = normalizeEntityKey(
        filters,
        kind,
        key,
        aliases,
        resolveArtist,
      );
      const cacheKey = `${kind}:${normalizedKey}:${selected.key}`;
      const cached = entityDetailsCache.get(cacheKey);
      if (cached) return cached;
      const getOnThisDay =
        kind !== 'album'
          ? () => {
              let onThisDay = onThisDayCache.get(selected.key);
              if (!onThisDay) {
                onThisDay = buildEntityOnThisDayIndex(
                  selected.rows,
                  selected.today,
                  selected.local,
                  resolveArtist,
                  keyForTrack,
                );
                onThisDayCache.set(
                  selected.key,
                  onThisDay,
                  onThisDay.estimatedBytes,
                );
              }
              return onThisDay;
            }
          : undefined;
      const monthlyRankKey = `${kind}:${selected.key}`;
      const getMonthlyRanks = () => {
        let monthlyRanks = monthlyRankCache.get(monthlyRankKey);
        if (!monthlyRanks) {
          monthlyRanks = buildMonthlyRankIndex(
            selected.rows,
            kind,
            keyForTrack,
            resolveArtist,
            selected.local,
            albumKey,
          );
          monthlyRankCache.set(
            monthlyRankKey,
            monthlyRanks,
            monthlyRanks.estimatedBytes,
          );
        }
        return monthlyRanks;
      };
      const detail = buildEntityDetails(
        filters,
        kind,
        normalizedKey,
        selected.rows,
        aliases,
        keyForTrack,
        resolveArtist,
        selected.local,
        albumKey,
        getOnThisDay,
        getMonthlyRanks,
      );
      if (detail) {
        entityDetailsCache.set(
          cacheKey,
          detail,
          estimateEntityDetailsBytes(detail),
        );
      }
      return detail;
    },
    history: (filters: Filters, offset: number, limit: number, search = '') => {
      const term = normalize(search);
      const selected = select(filters);
      const source = selected.rows;
      const start = Math.max(0, offset);
      const end = offset + limit;
      const page: Observation[] = [];
      let total = 0;
      if (!term) {
        total = source.length;
        if (end > start && start < total) {
          for (
            let i = total - 1 - start, stop = Math.max(0, total - end);
            i >= stop;
            i--
          ) {
            page.push(source[i]);
          }
        }
      } else if (source.length > 0) {
        const metadataKey =
          source.length === statisticalAll.length
            ? `all:${lastRevision}`
            : selected.key;
        const matches = historySearch.matchIndices(
          selected.key,
          metadataKey,
          source,
          term,
        );
        total = matches.length;
        if (end > start && start < total) {
          const stop = Math.min(total, end);
          for (let i = start; i < stop; i++) {
            page.push(source[matches[i]]);
          }
        }
      }
      const intervals = neighborIntervals;
      return {
        total,
        items: page.map((row) => ({
          ...row,
          neighbor_interval_ms:
            intervals !== null
              ? (intervals.get(row.id) ?? null)
              : findNeighborInterval(all, row, neighborIntervalCache),
        })),
        offset,
        limit,
      };
    },
  };
}
