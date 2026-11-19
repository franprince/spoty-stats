import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
import type { StoryMedia } from '../shared/listening-stories';
import {
  MILESTONE_RULES as RULES,
  type Anniversary,
  type Milestone,
  type MilestoneKind,
  type Milestones,
} from '../shared/milestones';
import { daysBetween, type Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { exportArtistSettings } from './artists';
import { createStoryArtwork } from './story-artwork';
import { identifiedArtist } from './on-this-day';

const HOUR = 3600000;
const KIND_ORDER: MilestoneKind[] = ['listens', 'hours', 'artist', 'song'];
/** The listed round numbers, then one more every `every` after the last. */
const threshold = (listed: readonly number[], every: number, index: number) =>
  index < listed.length
    ? listed[index]
    : listed.at(-1)! + every * (index - listed.length + 1);
const leap = (year: number) =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
/** A 29 February start is marked on 28 February in years without one. */
const anniversaryIn = (year: number, first: string) =>
  `${year}-${first.slice(5) === '02-29' && !leap(year) ? '02-28' : first.slice(5)}`;

type Found = {
  kind: MilestoneKind;
  threshold: number;
  index: number;
  row: Observation;
  artist: { key: string; name: string };
  trackKey: string;
};

/** Round-number moments in the selected period's counted history, plus upcoming anniversaries. */
export function createMilestones(
  db: Database,
  analytics: Analytics,
  clock: () => number = Date.now,
) {
  const catalog = createCatalog(db);
  return (filters: Filters): Milestones => {
    const data = analytics.exploreData(filters);
    const rows = data.rows;
    const today = data.local(clock()).day;
    const found: Found[] = [];
    const songs = new Map<string, number>();
    const artists = new Map<
      string,
      { key: string; name: string; events: number; first: Observation }
    >();
    let measuredMs = 0,
      measuredEvents = 0,
      nextListens = 0,
      nextHours = 0;
    const listensAt = (index: number) =>
      threshold(RULES.listens, RULES.listensEvery, index);
    const hoursAt = (index: number) =>
      threshold(RULES.hours, RULES.hoursEvery, index);
    for (const [index, row] of rows.entries()) {
      const artist = data.resolveArtist(row);
      const trackKey = data.keyForTrack(row);
      const reach = (kind: MilestoneKind, value: number) =>
        found.push({ kind, threshold: value, index, row, artist, trackKey });
      if (index + 1 === listensAt(nextListens))
        reach('listens', listensAt(nextListens++));
      // Unknown durations add nothing: only measured time reaches an hours mark.
      if (row.ms_played !== null) {
        measuredMs += row.ms_played;
        measuredEvents++;
        while (measuredMs >= hoursAt(nextHours) * HOUR)
          reach('hours', hoursAt(nextHours++));
      }
      if (row.content_type !== 'music') continue;
      const plays = (songs.get(trackKey) ?? 0) + 1;
      songs.set(trackKey, plays);
      if ((RULES.song as readonly number[]).includes(plays))
        reach('song', plays);
      if (!identifiedArtist(artist.key)) continue;
      const entry = artists.get(artist.key) ?? {
        ...artist,
        events: 0,
        first: row,
      };
      entry.events++;
      artists.set(artist.key, entry);
      if ((RULES.artist as readonly number[]).includes(entry.events))
        reach('artist', entry.events);
    }
    const art = createStoryArtwork(
      catalog,
      new Map(
        exportArtistSettings(db).artist_profiles.map((p) => [
          p.artist_key,
          p.artist_id,
        ]),
      ),
    );
    const media: Record<string, StoryMedia> = {};
    const keep = (
      row: Observation,
      artist: { key: string; name: string },
      mediaKey: string,
    ) => {
      if (row.content_type !== 'music') return;
      art.music(row, artist, data.keyForTrack(row));
      const item = art.media.get(mediaKey);
      if (item) media[mediaKey] = item;
    };
    // Only song marks are capped; every headline milestone is always returned.
    let keptSongs = 0;
    const reached = found
      .sort(
        (a, b) =>
          b.index - a.index ||
          KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
      )
      .filter((item) => item.kind !== 'song' || keptSongs++ < RULES.kept)
      .map((item): Milestone => {
        const base = {
          kind: item.kind,
          threshold: item.threshold,
          day: data.local(item.row.occurred_at).day,
        };
        if (item.kind === 'hours')
          return { id: `hours:${item.threshold}`, ...base };
        if (item.kind === 'artist') {
          keep(item.row, item.artist, 'artist:' + item.artist.key);
          return {
            id: `artist:${item.threshold}:${item.artist.key}`,
            ...base,
            artist: item.artist,
          };
        }
        keep(item.row, item.artist, 'track:' + item.trackKey);
        return {
          id:
            item.kind === 'song'
              ? `song:${item.threshold}:${item.trackKey}`
              : `listens:${item.threshold}`,
          ...base,
          track: {
            key: item.trackKey,
            name: item.row.title,
            artist: item.row.artist,
          },
        };
      });
    const year = Number(today.slice(0, 4));
    // Anniversaries look at the whole archive, so they only suit All history.
    const allHistory = filters.range === 'all';
    const upcoming = (allHistory ? [...artists.values()] : [])
      .filter((item) => item.events >= RULES.anniversaryMinimumListens)
      .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key))
      .slice(0, RULES.anniversaryArtists)
      .flatMap((item): (Anniversary & { first: Observation })[] => {
        const first = data.local(item.first.occurred_at).day;
        // The window can cross a year end, so look at this year and the next.
        return [year, year + 1]
          .map((y) => ({
            years: y - Number(first.slice(0, 4)),
            day: anniversaryIn(y, first),
          }))
          .filter(
            ({ years, day }) =>
              years >= 1 &&
              day >= today &&
              daysBetween(today, day) <= RULES.anniversaryDays,
          )
          .map(({ years, day }) => ({
            key: item.key,
            name: item.name,
            first_day: first,
            day,
            years,
            days_until: daysBetween(today, day),
            events: item.events,
            first: item.first,
          }));
      })
      .sort(
        (a, b) =>
          a.days_until - b.days_until ||
          b.events - a.events ||
          a.key.localeCompare(b.key),
      )
      .map(({ first, ...item }): Anniversary => {
        keep(first, item, 'artist:' + item.key);
        return item;
      });
    return {
      today,
      content: filters.content,
      events: rows.length,
      measured_ms: measuredMs,
      measured_events: measuredEvents,
      first_day: rows.length ? data.local(rows[0].occurred_at).day : null,
      total: found.filter((item) => item.kind === 'song').length,
      reached,
      next: allHistory
        ? {
            listens: {
              from: nextListens ? listensAt(nextListens - 1) : 0,
              threshold: listensAt(nextListens),
              remaining: listensAt(nextListens) - rows.length,
            },
            hours: measuredEvents
              ? {
                  from: nextHours ? hoursAt(nextHours - 1) : 0,
                  threshold: hoursAt(nextHours),
                  remaining_ms: hoursAt(nextHours) * HOUR - measuredMs,
                }
              : null,
          }
        : null,
      upcoming,
      media,
    };
  };
}
