import type { Database } from 'bun:sqlite';
import type {
  Coverage,
  Filters,
  Observation,
  Report,
  CatalogKind,
  EntityDetails,
} from '../../shared/types';
import { exclusionMatcher, listExclusions } from '../exclusions';
import { readState } from '../database';
import { normalize } from '../importer';
import { trackKey } from '../insights';
import { trackGroupAliases } from '../track-groups';
import { artistResolver } from '../artists';
import {
  buildNeighborIntervals,
  skippedMusicEventIds,
} from '../activity-estimates';
import { calendar, shiftDay, sixMonthsBefore } from './calendar';
import { getCoverage } from './coverage';
import { buildReport } from './report';
import { buildEntityDetails } from './details';

export function createAnalytics(db: Database) {
  const cache = new Map<string, { report: Report; rows: Observation[] }>();
  let lastRevision = -1;
  let all: Observation[] = [];
  let statisticalAll: Observation[] = [];
  let insightArchive: Observation[] = [];
  let includedAll: Observation[] = [];
  let excludedIds = new Set<string>();
  let neighborIntervals = new Map<string, number>();
  let archiveCoverage: Coverage;
  let aliases = new Map<string, string>();
  let resolveArtist = artistResolver(db);
  const keyForTrack = (row: Observation) =>
    (row.content_type === 'music' && row.uri && aliases.get(row.uri)) ||
    trackKey(row);
  function select(filters: Filters, now = Date.now()) {
    const revision = Number(readState(db, 'revision'));
    if (lastRevision !== revision) {
      cache.clear();
      lastRevision = revision;
      aliases = trackGroupAliases(db);
      resolveArtist = artistResolver(db);
      // Share one observation snapshot across filter caches, rather than duplicating
      // the full archive in memory for every date range and timezone.
      all = db
        .query<Observation, []>(
          'SELECT id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id',
        )
        .all();
      neighborIntervals = buildNeighborIntervals(all);
      const skipped = skippedMusicEventIds(all, neighborIntervals);
      const excluded = exclusionMatcher(listExclusions(db));
      excludedIds = new Set(all.filter(excluded).map((row) => row.id));
      includedAll = all.filter((row) => !excludedIds.has(row.id));
      insightArchive = all.filter(
        (row) => !skipped.has(row.id) || excludedIds.has(row.id),
      );
      statisticalAll = insightArchive.filter((row) => !excludedIds.has(row.id));
      archiveCoverage = getCoverage(db);
    }
    const local = calendar(filters.timezone);
    const today = local(now).day;
    const key = JSON.stringify([revision, filters, today]);
    const cached = cache.get(key);
    if (cached) return cached;
    const coverage = archiveCoverage;
    const contentRows = statisticalAll.filter(
      (r) => filters.content === 'all' || r.content_type === filters.content,
    );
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
            : null;
    const to =
      filters.range === 'custom'
        ? filters.to
        : filters.range === 'all'
          ? null
          : end;
    const rows = contentRows.filter((row) => {
      const day = local(row.occurred_at).day;
      return (
        (!from || day >= from) &&
        (!to || day <= to) &&
        (filters.minimum_ms === 0 ||
          (row.ms_played !== null && row.ms_played >= filters.minimum_ms))
      );
    });
    const report = buildReport({
      filters,
      coverage,
      statisticalAll,
      insightArchive,
      excludedIds,
      contentRows,
      rows,
      local,
      from,
      to,
      keyForTrack,
      resolveArtist,
    });
    const result = { report, rows };
    if (cache.size >= 6) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
  }
  return {
    report: (filters: Filters, now?: number) => select(filters, now).report,
    exploreData: (filters: Filters) => {
      const selected = select(filters);
      return {
        rows: selected.rows,
        statisticalAll,
        all: includedAll,
        keyForTrack,
        resolveArtist,
        local: calendar(filters.timezone),
      };
    },
    details: (
      filters: Filters,
      kind: CatalogKind,
      key: string,
    ): EntityDetails | null => {
      const selected = select(filters);
      return buildEntityDetails(
        filters,
        kind,
        key,
        selected.rows,
        aliases,
        keyForTrack,
        resolveArtist,
      );
    },
    history: (filters: Filters, offset: number, limit: number, search = '') => {
      const term = normalize(search);
      const rows = select(filters).rows.filter(
        (row) =>
          !term ||
          normalize(`${row.title} ${row.artist} ${row.album || ''}`).includes(
            term,
          ),
      );
      return {
        total: rows.length,
        items: rows
          .slice()
          .reverse()
          .slice(offset, offset + limit)
          .map((row) => ({
            ...row,
            neighbor_interval_ms: neighborIntervals.get(row.id) ?? null,
          })),
        offset,
        limit,
      };
    },
  };
}
