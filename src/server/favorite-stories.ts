import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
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
  kind?: FavoriteKind,
) {
  void db;
  const data = analytics.exploreData(filters),
    rows = data.rows;
  const first = rows.length ? data.local(rows[0].occurred_at).day : null,
    last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
  const start = monthWindow(first, last);
  const wantArtist = !kind || kind === 'artist';
  const wantTrack = !kind || kind === 'track';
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
    if (wantArtist) {
      const artistKey = 'artist:' + data.resolveArtist(row).key;
      if (!firstRecorded.has(artistKey)) firstRecorded.set(artistKey, day);
    }
    if (wantTrack) {
      const trackKey = 'track:' + data.keyForTrack(row);
      if (!firstRecorded.has(trackKey)) firstRecorded.set(trackKey, day);
    }
  }
  const events: StoryEvent[] = [];
  const musicArtists = new Map<string, string>();
  const trackLabels = new Map<string, { title: string; artist: string }>();
  let firstEligible = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const day = data.local(row.occurred_at).day;
    // Stories shows at most the latest 240 calendar months.
    if (start && day.slice(0, 7) < start) continue;
    if (firstEligible === -1) firstEligible = i;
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

/** One favorites timeline; Stories requests it when that stage is shown. */
export function createFavoriteStories(
  db: Database,
  analytics: Analytics,
  catalog = createCatalog(db),
) {
  return (
    filters: Filters,
    kind: FavoriteKind,
    metric: FavoriteMetric,
  ): FavoriteTimelinePart => {
    const source = favoriteStoryEvents(db, analytics, filters, kind);
    const [timeline] = favoriteTimelines(source.events, source.firstRecorded, {
      kind,
      metric,
    });
    const keys = new Set<string>();
    for (const window of timeline.windows)
      for (const rank of window.ranks) keys.add(kind + ':' + rank.key);
    const boundedKeys = [...keys].slice(0, 4096);
    if (!boundedKeys.length) return compactFavoriteTimeline(timeline, {});
    const art = createStoryArtwork(
      catalog,
      new Map(
        exportArtistSettings(db).artist_profiles.map((p) => [
          p.artist_key,
          p.artist_id,
        ]),
      ),
    );
    const unresolved = new Set<string>();
    for (const key of boundedKeys) {
      const entityKey = key.slice(key.indexOf(':') + 1);
      if (kind === 'artist') {
        const name = source.musicArtists.get(entityKey);
        if (name !== undefined && art.resolveArtist(entityKey, name))
          unresolved.add(entityKey);
      } else {
        const label = source.trackLabels.get(entityKey);
        if (
          label &&
          art.resolveTrackDirect(entityKey, label.title, label.artist)
        )
          unresolved.add(entityKey);
      }
    }
    if (source.firstEligible !== -1 && unresolved.size && !art.canFallback) {
      // No saved track has a cover or a hidden-cover override, so no row can
      // supply artwork: skip the catalog probes. Artists keep their media and
      // tracks keep the latest spelling, exactly what the full scan leaves.
      if (kind === 'track') {
        const rows = source.data.rows;
        const latest = new Map<string, Observation>();
        for (let i = source.firstEligible; i < rows.length; i++) {
          const row = rows[i];
          if (row.content_type !== 'music') continue;
          const trackKey = source.data.keyForTrack(row);
          if (unresolved.has(trackKey)) latest.set(trackKey, row);
        }
        for (const [trackKey, row] of latest)
          art.media.set('track:' + trackKey, {
            kind: 'track',
            name: row.title,
            artist: row.artist,
            image: null,
            artwork_kind: null,
          });
      }
    } else if (source.firstEligible !== -1 && unresolved.size) {
      const rows = source.data.rows;
      for (let i = source.firstEligible; i < rows.length; i++) {
        const row = rows[i];
        if (row.content_type !== 'music') continue;
        if (kind === 'artist') {
          const artistKey = source.data.resolveArtist(row).key;
          if (!unresolved.has(artistKey)) continue;
          if (art.fallbackArtist(artistKey, art.track(row)))
            unresolved.delete(artistKey);
        } else {
          const trackKey = source.data.keyForTrack(row);
          if (!unresolved.has(trackKey)) continue;
          if (art.fallbackTrack(row, trackKey, art.track(row)))
            unresolved.delete(trackKey);
        }
        if (!unresolved.size) break;
      }
    }
    // Unknown or missing images stay null and cause no provider lookups.
    const media = Object.fromEntries(
      boundedKeys.map((key): [string, StoryMedia] => [
        key,
        art.media.get(key) ?? {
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
