import type { Database } from 'bun:sqlite';
import type {
  Coverage,
  Filters,
  Observation,
  Ranking,
  Report,
  Source,
  CatalogKind,
  EntityDetails,
} from '../shared/types';
import { readState } from './database';
import { normalize } from './importer';
import { buildInsights, trackKey } from './insights';
import { trackGroupAliases } from './track-groups';
import { artistResolver } from './artists';

export function parseFilters(params: URLSearchParams): Filters {
  const timezone = params.get('timezone') || 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new Error('Invalid timezone.');
  }
  const range = params.get('range') || 'all';
  const anchor = params.get('anchor') || 'latest';
  const content = params.get('content') || 'music';
  if (
    !['all', '28d', '6m', 'custom'].includes(range) ||
    !['latest', 'today'].includes(anchor) ||
    !['all', 'music', 'podcast', 'audiobook', 'unknown'].includes(content)
  )
    throw new Error('Invalid report filter.');
  const minimum = Number(params.get('minimum_ms') || 0);
  if (![0, 30000].includes(minimum))
    throw new Error('Minimum duration must be 0 or 30000.');
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if (range === 'custom') {
    for (const date of [from, to]) {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      )
        throw new Error('Custom dates must be valid YYYY-MM-DD values.');
    }
    if (from > to) throw new Error('Start date must precede end date.');
  }
  return {
    timezone,
    range: range as Filters['range'],
    anchor: anchor as Filters['anchor'],
    content: content as Filters['content'],
    minimum_ms: minimum,
    from,
    to,
  };
}

export function getCoverage(db: Database): Coverage {
  const counts = db
    .query<
      {
        observations: number;
        effective: number;
        first: number | null;
        last: number | null;
        reconciled: number;
        review: number;
        rejected: number;
      },
      []
    >(
      `
    SELECT (SELECT COUNT(*) FROM observations) AS observations,
      COUNT(*) AS effective,MIN(occurred_at) AS first,MAX(occurred_at) AS last,
      (SELECT COUNT(*) FROM reconciliation WHERE status!='review') AS reconciled,
      (SELECT COUNT(*) FROM reconciliation WHERE status='review') AS review,
      (SELECT COUNT(*) FROM rejected_records) AS rejected FROM effective_events
  `,
    )
    .get()!;
  const sources = db
    .query<{ source: Source; count: number; first: number; last: number }, []>(
      `
    SELECT source,COUNT(*) AS count,MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM effective_events GROUP BY source
  `,
    )
    .all();
  return {
    ...counts,
    first: counts.first === null ? null : new Date(counts.first).toISOString(),
    last: counts.last === null ? null : new Date(counts.last).toISOString(),
    sources: sources.map((s) => ({
      ...s,
      first: new Date(s.first).toISOString(),
      last: new Date(s.last).toISOString(),
    })),
    revision: Number(readState(db, 'revision')),
  };
}

export function calendar(timezone: string) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const cache = new Map<number, { day: string; hour: number }>();
  return (timestamp: number) => {
    // 15-minute buckets also handle half/quarter-hour timezone offsets and DST transitions.
    const bucket = Math.floor(timestamp / 900000);
    let result = cache.get(bucket);
    if (!result) {
      const parts = Object.fromEntries(
        format.formatToParts(timestamp).map((p) => [p.type, p.value]),
      );
      result = {
        day: `${parts.year}-${parts.month}-${parts.day}`,
        hour: Number(parts.hour),
      };
      cache.set(bucket, result);
    }
    return result;
  };
}
function shiftDay(day: string, amount: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
function sixMonthsBefore(day: string) {
  const date = new Date(day + 'T12:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 6);
  const last = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}

export function createAnalytics(db: Database) {
  const cache = new Map<string, { report: Report; rows: Observation[] }>();
  let lastRevision = -1;
  let all: Observation[] = [];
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
      neighborIntervals = new Map();
      const timestampCounts = new Map<string, number>();
      const timestampKey = (row: Observation) =>
        `${row.timestamp_kind}:${row.occurred_at}`;
      for (const row of all) {
        const key = timestampKey(row);
        timestampCounts.set(key, (timestampCounts.get(key) ?? 0) + 1);
      }
      const previousByKind = new Map<
        Observation['timestamp_kind'],
        Observation
      >();
      for (const row of all) {
        const previous = previousByKind.get(row.timestamp_kind);
        if (
          row.timestamp_kind === 'end' &&
          previous !== undefined &&
          row.occurred_at > previous.occurred_at &&
          timestampCounts.get(timestampKey(row)) === 1 &&
          timestampCounts.get(timestampKey(previous)) === 1
        )
          neighborIntervals.set(row.id, row.occurred_at - previous.occurred_at);
        previousByKind.set(row.timestamp_kind, row);
      }
      const nextByKind = new Map<Observation['timestamp_kind'], Observation>();
      for (let index = all.length - 1; index >= 0; index--) {
        const row = all[index];
        const next = nextByKind.get(row.timestamp_kind);
        if (
          row.timestamp_kind === 'reported' &&
          next !== undefined &&
          next.occurred_at > row.occurred_at &&
          timestampCounts.get(timestampKey(row)) === 1 &&
          timestampCounts.get(timestampKey(next)) === 1
        )
          neighborIntervals.set(row.id, next.occurred_at - row.occurred_at);
        nextByKind.set(row.timestamp_kind, row);
      }
      archiveCoverage = getCoverage(db);
    }
    const local = calendar(filters.timezone);
    const today = local(now).day;
    const key = JSON.stringify([revision, filters, today]);
    const cached = cache.get(key);
    if (cached) return cached;
    const coverage = archiveCoverage;
    const contentRows = all.filter(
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
    const tracks = new Map<string, Ranking>();
    const artists = new Map<string, Ranking>();
    const albums = new Map<string, Ranking>();
    const firstArtist = new Map<string, string>();
    for (const row of contentRows) {
      const artist = resolveArtist(row).key;
      if (!firstArtist.has(artist))
        firstArtist.set(artist, local(row.occurred_at).day);
    }
    const days = new Map<
      string,
      { date: string; count: number; measured_ms: number }
    >();
    const weeks = new Map<
      string,
      Map<string, { title: string; artist: string; count: number }>
    >();
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
    const summary: Report['summary'] = {
      events: rows.length,
      measured_ms: 0,
      measured_events: 0,
      estimated_ms: 0,
      estimated_events: 0,
      known_skips: 0,
      skipped: 0,
      unique_tracks: 0,
      unique_artists: 0,
      active_days: 0,
      longest_observed_streak: 0,
      first_observed_artists: 0,
    };
    const rank = (
      map: Map<string, Ranking>,
      key: string,
      name: string,
      row: Observation,
      day: string,
    ) => {
      const item = map.get(key) || {
        key,
        name,
        artist: row.artist,
        uri: key.startsWith('spotify:track:') ? key : row.uri,
        count: 0,
        measured_ms: 0,
        measured_events: 0,
        first_observed: day,
      };
      item.count++;
      item.measured_ms += row.ms_played ?? 0;
      item.measured_events += Number(row.ms_played !== null);
      map.set(key, item);
    };
    for (const row of rows) {
      const { day, hour } = local(row.occurred_at);
      if (row.ms_played !== null) {
        summary.measured_ms += row.ms_played;
        summary.measured_events++;
      } else if (row.track_duration_ms !== null) {
        summary.estimated_ms += row.track_duration_ms;
        summary.estimated_events++;
      }
      if (row.skipped !== null) {
        summary.known_skips++;
        summary.skipped += row.skipped;
      }
      rank(tracks, keyForTrack(row), row.title, row, day);
      const artist = resolveArtist(row);
      rank(
        artists,
        artist.key,
        artist.name,
        row,
        firstArtist.get(artist.key) || day,
      );
      const artistRank = artists.get(artist.key)!;
      artistRank.artist = artist.name;
      artistRank.music_artist =
        (artistRank.music_artist ?? true) && row.content_type === 'music';
      if (row.album)
        rank(
          albums,
          `${normalize(row.artist)}:${normalize(row.album)}`,
          row.album,
          row,
          day,
        );
      const daily = days.get(day) || { date: day, count: 0, measured_ms: 0 };
      daily.count++;
      daily.measured_ms += row.ms_played ?? 0;
      days.set(day, daily);
      hours[hour].count++;
      const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
      const week = shiftDay(day, -((weekday + 6) % 7));
      const items = weeks.get(week) || new Map();
      const item = items.get(keyForTrack(row)) || {
        title: row.title,
        artist: row.artist,
        count: 0,
      };
      item.count++;
      items.set(keyForTrack(row), item);
      weeks.set(week, items);
    }
    const observedDays = [...days.keys()].sort();
    let streak = 0;
    observedDays.forEach((day, i) => {
      streak =
        i > 0 && shiftDay(observedDays[i - 1], 1) === day ? streak + 1 : 1;
      summary.longest_observed_streak = Math.max(
        summary.longest_observed_streak,
        streak,
      );
    });
    summary.active_days = days.size;
    summary.unique_tracks = tracks.size;
    summary.unique_artists = artists.size;
    summary.first_observed_artists = [...artists.values()].filter(
      (a) =>
        (!from || a.first_observed >= from) && (!to || a.first_observed <= to),
    ).length;
    const sorted = (map: Map<string, Ranking>) =>
      [...map.values()]
        .sort(
          (a, b) =>
            b.count - a.count ||
            b.measured_ms - a.measured_ms ||
            a.key.localeCompare(b.key),
        )
        .slice(0, 100);
    const daily = [...days.values()];
    // Include zero-event days in charts; absence means no records, not proven silence.
    if (observedDays.length) {
      daily.length = 0;
      for (
        let day = from || observedDays[0];
        day <= (to || observedDays.at(-1)!);
        day = shiftDay(day, 1)
      )
        daily.push(days.get(day) || { date: day, count: 0, measured_ms: 0 });
    }
    const report: Report = {
      insights: buildInsights(all, rows, local, keyForTrack, resolveArtist),
      filters,
      period: { from, to },
      coverage,
      summary,
      tracks: sorted(tracks),
      artists: sorted(artists),
      albums: sorted(albums),
      daily,
      hours,
      weekly: [...weeks.entries()]
        .map(([week, items]) => ({
          week,
          ...[...items.values()].sort(
            (a, b) => b.count - a.count || a.title.localeCompare(b.title),
          )[0],
        }))
        .reverse()
        .slice(0, 12),
    };
    const result = { report, rows };
    if (cache.size >= 6) cache.delete(cache.keys().next().value!);
    cache.set(key, result);
    return result;
  }
  return {
    report: (filters: Filters, now?: number) => select(filters, now).report,
    details: (
      filters: Filters,
      kind: CatalogKind,
      key: string,
    ): EntityDetails | null => {
      const selected = select(filters);
      if (kind === 'track') key = aliases.get(key) ?? key;
      if (kind === 'artist' && filters.content === 'music')
        key = resolveArtist({ artist: key, content_type: 'music' }).key;
      const rows = selected.rows.filter(
        (row) =>
          (kind === 'track'
            ? keyForTrack(row)
            : kind === 'artist'
              ? resolveArtist(row).key
              : row.album
                ? `${normalize(row.artist)}:${normalize(row.album)}`
                : null) === key,
      );
      if (!rows.length) return null;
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
        if (row.album)
          add(
            albums,
            `${normalize(row.artist)}:${normalize(row.album)}`,
            row.album,
            row,
          );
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
      return {
        kind,
        key,
        ...(kind === 'artist'
          ? { music_artist: rows.every((r) => r.content_type === 'music') }
          : {}),
        name:
          kind === 'artist'
            ? resolveArtist(first).name
            : kind === 'album'
              ? first.album!
              : first.title,
        artist: first.artist,
        catalog: null,
        events: rows.length,
        measured_ms: rows.reduce((sum, row) => sum + (row.ms_played ?? 0), 0),
        measured_events: rows.filter((row) => row.ms_played !== null).length,
        first: new Date(first.occurred_at).toISOString(),
        last: new Date(rows.at(-1)!.occurred_at).toISOString(),
        tracks: top(tracks),
        albums: top(albums),
      };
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
