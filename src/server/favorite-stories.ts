import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type { StoryMedia } from '../shared/listening-stories';
import {
  compactFavoriteTimeline,
  favoriteKinds,
  favoriteMetrics,
  type FavoriteKind,
  type FavoriteMetric,
  type FavoriteTimelinePart,
} from '../shared/listening-stories-favorites';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { exportArtistSettings } from './artists';
import { monthWindow } from './story-values';
import { createStoryArtwork } from './story-artwork';
import {
  favoriteTimelines,
  type StoryEvent,
} from './listening-stories-favorites';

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

/** What the timelines rank: the events Stories counts, and each first recorded day. */
export function favoriteStoryEvents(
  db: Database,
  analytics: Analytics,
  filters: Filters,
) {
  const data = analytics.exploreData(filters),
    rows = data.rows;
  const first = rows.length ? data.local(rows[0].occurred_at).day : null,
    last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
  const start = monthWindow(first, last);
  const firstRecorded = new Map<string, string>();
  for (const row of data.statisticalAll) {
    if (filters.content !== 'all' && row.content_type !== filters.content)
      continue;
    if (
      filters.minimum_ms > 0 &&
      (row.ms_played === null || row.ms_played < filters.minimum_ms)
    )
      continue;
    const day = data.local(row.occurred_at).day;
    for (const key of [
      'artist:' + data.resolveArtist(row).key,
      'track:' + data.keyForTrack(row),
    ])
      if (!firstRecorded.has(key)) firstRecorded.set(key, day);
  }
  const art = createStoryArtwork(
    createCatalog(db),
    new Map(
      exportArtistSettings(db).artist_profiles.map((p) => [
        p.artist_key,
        p.artist_id,
      ]),
    ),
  );
  const events: StoryEvent[] = [];
  for (const row of rows) {
    const day = data.local(row.occurred_at).day;
    // Stories shows at most the latest 240 calendar months.
    if (start && day.slice(0, 7) < start) continue;
    const artist = data.resolveArtist(row),
      trackKey = data.keyForTrack(row);
    // Saved artwork accumulates in listening order, as on the monthly stage.
    if (row.content_type === 'music') art.music(row, artist, trackKey);
    events.push({
      day,
      artist_key: artist.key,
      artist_name: artist.name,
      track_key: trackKey,
      track_name: row.title + ' — ' + row.artist,
      ms: row.ms_played ?? 0,
      measured: row.ms_played !== null,
    });
  }
  return { events, firstRecorded, media: art.media };
}

/** One favorites timeline; Stories requests it when that stage is shown. */
export function createFavoriteStories(db: Database, analytics: Analytics) {
  return (
    filters: Filters,
    kind: FavoriteKind,
    metric: FavoriteMetric,
  ): FavoriteTimelinePart => {
    const source = favoriteStoryEvents(db, analytics, filters);
    const [timeline] = favoriteTimelines(source.events, source.firstRecorded, {
      kind,
      metric,
    });
    const keys = new Set<string>();
    for (const window of timeline.windows)
      for (const rank of window.ranks) keys.add(kind + ':' + rank.key);
    // Unknown or missing images stay null and cause no provider lookups.
    const media = Object.fromEntries(
      [...keys].slice(0, 4096).map((key): [string, StoryMedia] => [
        key,
        source.media.get(key) ?? {
          kind,
          name: key.slice(key.indexOf(':') + 1),
          image: null,
          artwork_kind: null,
        },
      ]),
    );
    return compactFavoriteTimeline(timeline, media);
  };
}
