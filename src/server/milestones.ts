import type { Database } from 'bun:sqlite';
import { isLeapYear } from '../shared/calendar';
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
import { artistProfileMap } from './artists';
import { createStoryArtwork } from './story-artwork';
import { identifiedArtist } from './on-this-day';

const HOUR = 3600000;
const KIND_ORDER: MilestoneKind[] = ['listens', 'hours', 'artist', 'song'];
const SONG_THRESHOLDS: ReadonlySet<number> = new Set(RULES.song);
const ARTIST_THRESHOLDS: ReadonlySet<number> = new Set(RULES.artist);
/** The listed round numbers, then one more every `every` after the last. */
const threshold = (listed: readonly number[], every: number, index: number) =>
  index < listed.length
    ? listed[index]
    : listed.at(-1)! + every * (index - listed.length + 1);
/** A 29 February start is marked on 28 February in years without one. */
const anniversaryIn = (year: number, first: string) =>
  `${year}-${first.slice(5) === '02-29' && !isLeapYear(year) ? '02-28' : first.slice(5)}`;

type Found =
  | {
      kind: 'hours';
      threshold: number;
      index: number;
      row: Observation;
    }
  | {
      kind: 'artist';
      threshold: number;
      index: number;
      row: Observation;
      artist: { key: string; name: string };
    }
  | {
      kind: 'song';
      threshold: number;
      index: number;
      row: Observation;
      artist: { key: string; name: string };
      trackKey: string;
    }
  | {
      kind: 'listens';
      threshold: number;
      index: number;
      row: Observation;
      artist?: { key: string; name: string };
      trackKey: string;
    };

/** Round-number moments in the selected period's counted history, plus upcoming anniversaries. */
export function createMilestones(
  db: Database,
  analytics: Analytics,
  clock: () => number = Date.now,
  catalog = createCatalog(db),
) {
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
    let nextListensThreshold = listensAt(nextListens);
    let nextHoursThreshold = hoursAt(nextHours);
    let nextHoursMs = nextHoursThreshold * HOUR;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      if (index + 1 === nextListensThreshold) {
        found.push({
          kind: 'listens',
          threshold: nextListensThreshold,
          index,
          row,
          artist:
            row.content_type === 'music' ? data.resolveArtist(row) : undefined,
          trackKey: data.keyForTrack(row),
        });
        nextListens++;
        nextListensThreshold = listensAt(nextListens);
      }
      // Unknown durations add nothing: only measured time reaches an hours mark.
      if (row.ms_played !== null) {
        measuredMs += row.ms_played;
        measuredEvents++;
        while (measuredMs >= nextHoursMs) {
          found.push({
            kind: 'hours',
            threshold: nextHoursThreshold,
            index,
            row,
          });
          nextHours++;
          nextHoursThreshold = hoursAt(nextHours);
          nextHoursMs = nextHoursThreshold * HOUR;
        }
      }
      if (row.content_type !== 'music') continue;
      const trackKey = data.keyForTrack(row);
      const plays = (songs.get(trackKey) ?? 0) + 1;
      songs.set(trackKey, plays);
      const artist = data.resolveArtist(row);
      if (SONG_THRESHOLDS.has(plays)) {
        found.push({
          kind: 'song',
          threshold: plays,
          index,
          row,
          artist,
          trackKey,
        });
      }
      if (!identifiedArtist(artist.key)) continue;
      let entry = artists.get(artist.key);
      if (entry === undefined) {
        entry = {
          key: artist.key,
          name: artist.name,
          events: 1,
          first: row,
        };
        artists.set(artist.key, entry);
      } else {
        entry.events++;
      }
      if (ARTIST_THRESHOLDS.has(entry.events)) {
        found.push({
          kind: 'artist',
          threshold: entry.events,
          index,
          row,
          artist,
        });
      }
    }
    const art = createStoryArtwork(catalog, artistProfileMap(db));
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
        if (item.artist) keep(item.row, item.artist, 'track:' + item.trackKey);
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
              threshold: nextListensThreshold,
              remaining: nextListensThreshold - rows.length,
            },
            hours: measuredEvents
              ? {
                  from: nextHours ? hoursAt(nextHours - 1) : 0,
                  threshold: nextHoursThreshold,
                  remaining_ms: nextHoursMs - measuredMs,
                }
              : null,
          }
        : null,
      upcoming,
      media,
    };
  };
}
