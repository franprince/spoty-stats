import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import {
  compactFavoriteTimeline,
  favoriteKinds,
  favoriteMetrics,
  type FavoriteKind,
  type FavoriteMetric,
  type FavoriteTimelinePart,
} from '../shared/listening-stories-favorites';
import { MemoryCache } from './analytics-cache/memory';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { artistProfileMap } from './artists';
import { monthWindow } from './story-values';
import { createStoryArtwork } from './story-artwork';
import {
  favoriteTimelines,
  type StoryEvent,
} from './listening-stories-favorites';

type ExploreData = ReturnType<Analytics['exploreData']>;

type FirstTimestampEntry = {
  timestamps: Map<string, number>;
  byTimezone: MemoryCache<Map<string, string>>;
};

const FIRST_RECORDED_MAX_BYTES = 32 * 1024 * 1024;
const FIRST_RECORDED_MAX_ENTRIES = 12;
const FIRST_RECORDED_TZ_MAX_ENTRIES = 4;
const STORY_EVENTS_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const STORY_EVENTS_CACHE_MAX_ENTRIES = 6;

const firstRecordedBySnapshot = new WeakMap<
  ExploreData['statisticalAll'],
  MemoryCache<FirstTimestampEntry>
>();

function getSnapshotCache(snapshot: ExploreData['statisticalAll']) {
  let cache = firstRecordedBySnapshot.get(snapshot);
  if (!cache) {
    cache = new MemoryCache<FirstTimestampEntry>(
      FIRST_RECORDED_MAX_BYTES,
      FIRST_RECORDED_MAX_ENTRIES,
    );
    firstRecordedBySnapshot.set(snapshot, cache);
  }
  return cache;
}

function resolveFirstRecordedForTimezone(
  entry: FirstTimestampEntry,
  timezone: string,
  local: ExploreData['local'],
): Map<string, string> {
  let byDay = entry.byTimezone.get(timezone);
  if (!byDay) {
    byDay = new Map<string, string>();
    for (const [key, ts] of entry.timestamps) {
      byDay.set(key, local(ts).day);
    }
    entry.byTimezone.set(timezone, byDay, byDay.size * 64 + 256);
  }
  return byDay;
}

/** Absent values mean the timeline Stories opens with; anything else must be exact. */
export function favoriteSelection(params: URLSearchParams) {
  const kind = params.get('kind') ?? favoriteKinds[0];
  const metric = params.get('metric') ?? favoriteMetrics[0];
  if (!(favoriteKinds as readonly string[]).includes(kind))
    throw new Error('Invalid favorites kind.');
  if (!(favoriteMetrics as readonly string[]).includes(metric))
    throw new Error('Invalid favorites measure.');
  return { kind: kind as FavoriteKind, metric: metric as FavoriteMetric };
}

function extractFavoriteStoryEvents(
  data: ExploreData,
  filters: Filters,
  kind?: FavoriteKind,
) {
  const rows = data.rows;
  const firstRow = rows.length ? rows[0] : undefined;
  const lastRow = rows.length ? rows[rows.length - 1] : undefined;
  const firstDay = firstRow ? data.local(firstRow.occurred_at).day : null;
  const lastDay = lastRow
    ? lastRow === firstRow
      ? firstDay
      : data.local(lastRow.occurred_at).day
    : null;
  const start = monthWindow(firstDay, lastDay);
  const startDay = start ? start + '-01' : null;
  const wantArtist = !kind || kind === 'artist';
  const wantTrack = !kind || kind === 'track';
  const events: StoryEvent[] = [];
  const musicArtists = new Map<string, string>();
  const trackLabels = new Map<string, { title: string; artist: string }>();
  let firstEligible = -1;

  const minMs = filters.minimum_ms > 0 ? filters.minimum_ms : 0;
  const snapshotCache = getSnapshotCache(data.statisticalAll);
  const firstKey = `${filters.content}:${minMs}:${kind ?? 'all'}`;
  const cachedEntry = snapshotCache.get(firstKey);

  if (cachedEntry) {
    const firstRecorded = resolveFirstRecordedForTimezone(
      cachedEntry,
      filters.timezone,
      data.local,
    );
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const day =
        r === 0
          ? firstDay!
          : r === rows.length - 1
            ? lastDay!
            : data.local(row.occurred_at).day;
      // Stories shows at most the latest 240 calendar months.
      if (startDay && day < startDay) continue;
      if (firstEligible === -1) firstEligible = r;

      let artistKey = '',
        artistName = '',
        trackKey = '',
        trackName = '';
      if (wantArtist) {
        const artist = data.resolveArtist(row);
        artistKey = artist.key;
        artistName = artist.name;
        if (row.content_type === 'music' && !musicArtists.has(artistKey))
          musicArtists.set(artistKey, artistName);
      }
      if (wantTrack) {
        trackKey = data.keyForTrack(row);
        trackName = row.title + ' — ' + row.artist;
        if (row.content_type === 'music' && !trackLabels.has(trackKey))
          trackLabels.set(trackKey, { title: row.title, artist: row.artist });
      }
      events.push({
        day,
        artist_key: artistKey,
        artist_name: artistName,
        track_key: trackKey,
        track_name: trackName,
        ms: row.ms_played ?? 0,
        measured: row.ms_played !== null,
      });
    }
    return {
      data,
      events,
      firstRecorded,
      firstEligible,
      musicArtists,
      trackLabels,
    };
  }

  const firstTimestamps = new Map<string, number>();
  const firstRecorded = new Map<string, string>();
  let r = 0;

  for (let i = 0; i < data.statisticalAll.length; i++) {
    const row = data.statisticalAll[i];
    if (filters.content !== 'all' && row.content_type !== filters.content)
      continue;
    if (minMs > 0 && (row.ms_played === null || row.ms_played < minMs))
      continue;
    const inRange = r < rows.length && row === rows[r];
    const currentRowIndex = inRange ? r++ : -1;

    let day: string | null = null;
    let inWindow = false;
    if (inRange) {
      day =
        row === firstRow
          ? firstDay!
          : row === lastRow
            ? lastDay!
            : data.local(row.occurred_at).day;
      // Stories shows at most the latest 240 calendar months.
      inWindow = !startDay || day >= startDay;
      if (inWindow && firstEligible === -1) firstEligible = currentRowIndex;
    }

    let artistKey = '',
      artistName = '',
      trackKey = '',
      trackName = '';
    if (wantArtist) {
      const artist = data.resolveArtist(row);
      artistKey = artist.key;
      const prefixed = 'artist:' + artistKey;
      if (!firstTimestamps.has(prefixed)) {
        if (day === null) {
          day =
            row === firstRow
              ? firstDay!
              : row === lastRow
                ? lastDay!
                : data.local(row.occurred_at).day;
        }
        firstTimestamps.set(prefixed, row.occurred_at);
        firstRecorded.set(prefixed, day);
      }
      if (inWindow) {
        artistName = artist.name;
        if (row.content_type === 'music' && !musicArtists.has(artistKey))
          musicArtists.set(artistKey, artistName);
      }
    }
    if (wantTrack) {
      trackKey = data.keyForTrack(row);
      const prefixed = 'track:' + trackKey;
      if (!firstTimestamps.has(prefixed)) {
        if (day === null) {
          day =
            row === firstRow
              ? firstDay!
              : row === lastRow
                ? lastDay!
                : data.local(row.occurred_at).day;
        }
        firstTimestamps.set(prefixed, row.occurred_at);
        firstRecorded.set(prefixed, day);
      }
      if (inWindow) {
        trackName = row.title + ' — ' + row.artist;
        if (row.content_type === 'music' && !trackLabels.has(trackKey))
          trackLabels.set(trackKey, { title: row.title, artist: row.artist });
      }
    }
    if (inWindow) {
      events.push({
        day: day!,
        artist_key: artistKey,
        artist_name: artistName,
        track_key: trackKey,
        track_name: trackName,
        ms: row.ms_played ?? 0,
        measured: row.ms_played !== null,
      });
    }
  }

  const byTimezone = new MemoryCache<Map<string, string>>(
    FIRST_RECORDED_MAX_BYTES,
    FIRST_RECORDED_TZ_MAX_ENTRIES,
  );
  byTimezone.set(
    filters.timezone,
    firstRecorded,
    firstRecorded.size * 64 + 256,
  );
  snapshotCache.set(
    firstKey,
    { timestamps: firstTimestamps, byTimezone },
    firstTimestamps.size * 64 + 256,
  );

  return {
    data,
    events,
    firstRecorded,
    firstEligible,
    musicArtists,
    trackLabels,
  };
}

/** What the timelines rank: the events Stories counts, and each first recorded day. */
export function favoriteStoryEvents(
  db: Database,
  analytics: Analytics,
  filters: Filters,
  kind?: FavoriteKind,
) {
  void db;
  return extractFavoriteStoryEvents(
    analytics.exploreData(filters),
    filters,
    kind,
  );
}

/** One favorites timeline; Stories requests it when that stage is shown. */
export function createFavoriteStories(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  const sources = new MemoryCache<
    ReturnType<typeof extractFavoriteStoryEvents>
  >(STORY_EVENTS_CACHE_MAX_BYTES, STORY_EVENTS_CACHE_MAX_ENTRIES);
  return (
    filters: Filters,
    kind: FavoriteKind,
    metric: FavoriteMetric,
  ): FavoriteTimelinePart => {
    const data = analytics.exploreData(filters);
    const cacheKey = `${data.key}:${kind}`;
    let source = sources.get(cacheKey);
    if (!source) {
      source = extractFavoriteStoryEvents(data, filters, kind);
      const bytes =
        source.events.length * 96 +
        (source.musicArtists.size + source.trackLabels.size) * 96 +
        256;
      sources.set(cacheKey, source, bytes);
    }
    const [timeline] = favoriteTimelines(source.events, source.firstRecorded, {
      kind,
      metric,
    });
    const keys = new Set<string>();
    for (const window of timeline.windows)
      for (const rank of window.ranks) keys.add(kind + ':' + rank.key);
    const boundedKeys = [...keys].slice(0, 4096);
    if (!boundedKeys.length) return compactFavoriteTimeline(timeline, {});
    const art = createStoryArtwork(catalog, artistProfileMap(db));
    // Unknown or missing images stay null and cause no provider lookups.
    const media = art.resolveBatch({
      keys: boundedKeys,
      rows: source.data.rows,
      startIndex: source.firstEligible,
      artistNames: kind === 'artist' ? source.musicArtists : undefined,
      trackLabels: kind === 'track' ? source.trackLabels : undefined,
      resolveArtistKey:
        kind === 'artist'
          ? (row) => source.data.resolveArtist(row).key
          : undefined,
      resolveTrackKey: kind === 'track' ? source.data.keyForTrack : undefined,
      includePlaceholders: true,
    });
    return compactFavoriteTimeline(timeline, media);
  };
}
