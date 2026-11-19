import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import type {
  HomeMonth,
  HomeSummary,
  HomeSong,
  HomeTimeline,
} from '../shared/home-timeline';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { exportArtistSettings } from './artists';
import { readState } from './database';
import { normalize } from './importer';
import {
  add,
  isPartialMonth,
  monthWindow,
  nextMonth,
  values,
  type Values,
} from './story-values';
import { createStoryArtwork } from './story-artwork';

const LEADERS = 6,
  LEADER_CAP = 10,
  SONGS = 5,
  ALBUMS = 6;

export function withTies<T extends { events: number }>(
  items: T[],
  limit: number,
  cap: number,
) {
  if (items.length <= limit) return items;
  const last = items[limit - 1].events;
  let end = limit;
  while (end < items.length && end < cap && items[end].events === last) end++;
  return items.slice(0, end);
}

/** The same monthly buckets and event shares as Listening stories, without genres, origins or favorites. */
export function createHomeTimeline(
  db: Database,
  analytics: Analytics,
  cacheResult = true,
) {
  const catalog = createCatalog(db);
  let cacheKey = '';
  let cached: HomeTimeline | null = null;
  return (filters: Filters): HomeTimeline => {
    const revision = [
      readState(db, 'revision'),
      readState(db, 'catalog_revision'),
    ].join(':');
    // Rolling ranges move with the local date, as in Listening stories.
    const key = JSON.stringify([
      revision,
      filters,
      new Intl.DateTimeFormat('en-CA', {
        timeZone: filters.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(Date.now()),
    ]);
    if (cached && cacheKey === key) return cached;
    const data = analytics.exploreData(filters),
      rows = data.rows;
    const first = rows.length ? data.local(rows[0].occurred_at).day : null,
      last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
    const start = monthWindow(first, last);
    const profiles = new Map(
      exportArtistSettings(db).artist_profiles.map((p) => [
        p.artist_key,
        p.artist_id,
      ]),
    );
    const art = createStoryArtwork(catalog, profiles);
    type Bucket = {
      artists: Values;
      songs: Map<string, HomeSong>;
      albums: Map<string, StoryAlbum>;
      events: number;
      ms: number;
      measured: number;
      days: Set<string>;
    };
    const newBucket = (): Bucket => ({
      artists: new Map(),
      songs: new Map(),
      albums: new Map(),
      events: 0,
      ms: 0,
      measured: 0,
      days: new Set(),
    });
    const record = (
      bucket: Bucket,
      row: (typeof rows)[number],
      day: string,
      artist: { key: string; name: string },
      trackKey: string,
      sourceTrack: ReturnType<typeof art.music>,
    ) => {
      const ms = row.ms_played ?? 0;
      bucket.events++;
      bucket.ms += ms;
      bucket.measured += row.ms_played === null ? 0 : 1;
      bucket.days.add(day);
      add(bucket.artists, artist.key, artist.name, 1, ms);
      if (row.content_type !== 'music') return;
      const song = bucket.songs.get(trackKey) ?? {
        key: trackKey,
        name: row.title,
        artist: row.artist,
        events: 0,
        measured_ms: 0,
      };
      song.events++;
      song.measured_ms += ms;
      bucket.songs.set(trackKey, song);
      if (row.album) {
        const albumKey = `${normalize(row.artist)}:${normalize(row.album)}`;
        const album = art.album(row, sourceTrack, bucket.albums.get(albumKey));
        bucket.albums.set(albumKey, album);
        album.events++;
        album.measured_ms += ms;
      }
    };
    const buckets = new Map<string, Bucket>();
    const whole = newBucket(),
      wholeMonths = new Set<string>();
    for (const row of rows) {
      const day = data.local(row.occurred_at).day,
        month = day.slice(0, 7);
      const artist = data.resolveArtist(row),
        trackKey = data.keyForTrack(row);
      // Rows before the month window still count toward the summary.
      const sourceTrack =
        row.content_type === 'music' ? art.music(row, artist, trackKey) : null;
      wholeMonths.add(month);
      record(whole, row, day, artist, trackKey, sourceTrack);
      if (start && month < start) continue;
      let bucket = buckets.get(month);
      if (!bucket) {
        bucket = newBucket();
        buckets.set(month, bucket);
      }
      record(bucket, row, day, artist, trackKey, sourceTrack);
    }
    const mediaKeys = new Set<string>();
    const shown = (b: Bucket | undefined) => {
      const leaders = b
        ? withTies(values(b.artists, b.events, b.ms), LEADERS, LEADER_CAP)
        : [];
      const songs = b
        ? [...b.songs.values()]
            .sort((x, y) => y.events - x.events || x.key.localeCompare(y.key))
            .slice(0, SONGS)
        : [];
      const albums = b
        ? [...b.albums.values()]
            .sort((x, y) => y.events - x.events || x.key.localeCompare(y.key))
            .slice(0, ALBUMS)
            .map((album) => ({
              ...album,
              image: art.hidden.has('album:' + album.key)
                ? null
                : (art.media.get('album:' + album.key)?.image ?? album.image),
            }))
        : [];
      for (const l of leaders) mediaKeys.add('artist:' + l.key);
      for (const s of songs) mediaKeys.add('track:' + s.key);
      for (const a of albums) mediaKeys.add('album:' + a.key);
      return { leaders, songs, albums };
    };
    const months: HomeMonth[] = [];
    if (start && last)
      for (
        let month = start;
        month <= last.slice(0, 7);
        month = nextMonth(month)
      ) {
        const b = buckets.get(month);
        const partial = isPartialMonth(month, first, last);
        const { leaders, songs, albums } = shown(b);
        months.push({
          month,
          events: b?.events ?? 0,
          measured_ms: b?.ms ?? 0,
          measured_events: b?.measured ?? 0,
          active_days: b?.days.size ?? 0,
          partial,
          supported:
            !partial && (b?.events ?? 0) >= 40 && (b?.days.size ?? 0) >= 7,
          leaders,
          songs,
          albums,
        });
      }
    const summary: HomeSummary = {
      events: whole.events,
      measured_ms: whole.ms,
      measured_events: whole.measured,
      active_days: whole.days.size,
      months: wholeMonths.size,
      ...shown(rows.length ? whole : undefined),
    };
    const media: Record<string, StoryMedia> = {};
    for (const k of mediaKeys) {
      const item = art.media.get(k);
      if (item) media[k] = item;
    }
    const result: HomeTimeline = {
      revision,
      period: { from: data.from, to: data.to },
      from: first,
      to: last,
      truncated: !!(first && start && first.slice(0, 7) < start),
      months,
      summary,
      media,
    };
    if (cacheResult) {
      cacheKey = key;
      cached = result;
    }
    return result;
  };
}
