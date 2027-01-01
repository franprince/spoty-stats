import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
import type { StoryAlbum, StoryValue } from '../shared/listening-stories';
import {
  homeMonthParam,
  type HomeMonth,
  type HomeSummary,
  type HomeSong,
  type HomeTimeline,
  type HomeTimelineMonth,
  type HomeTimelineSelection,
  type HomeTimelineView,
  type HomeTimelineWall,
} from '../shared/home-timeline';
import type { Analytics } from './explore/shared';
import { formatLocalDay, MS_PER_DAY } from './analytics/calendar';
import { createCatalog } from './catalog';
import { artistProfileMap } from './artists';
import { readArchiveCatalogStamp } from './database';
import { createAlbumKeyMemoizer } from './importer';
import { lowerBound, upperBound } from './observation-bounds';
import {
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  nextMonth,
  windowMonths,
} from './story-values';
import { createStoryArtwork } from './story-artwork';

const LEADERS = 6,
  LEADER_CAP = 10,
  SONGS = 5,
  ALBUMS = 6;

type MonthDayTracker = {
  lastDay: string;
  count: number;
  mask: number;
  set: Set<string> | null;
};

function createMonthDayTracker(): MonthDayTracker {
  return { lastDay: '', count: 0, mask: 0, set: null };
}

function resetMonthDayTracker(t: MonthDayTracker) {
  t.lastDay = '';
  t.count = 0;
  t.mask = 0;
  t.set = null;
}

function activeMonthDays(t: MonthDayTracker): number {
  return t.set !== null ? t.set.size : t.count;
}

function recordMonthDay(t: MonthDayTracker, day: string, month: string) {
  if (t.set !== null) {
    t.set.add(day);
    return;
  }
  if (day === t.lastDay) return;
  const dd = day.charCodeAt(8) * 10 + day.charCodeAt(9) - 528;
  if (day > t.lastDay) {
    t.lastDay = day;
    t.count++;
    if (dd >= 1 && dd <= 31) {
      t.mask |= 1 << (dd - 1);
    } else {
      t.set = new Set<string>([day]);
    }
  } else {
    // Non-monotonic local day (e.g. DST fall-back): fall back to Set<string>.
    const set = new Set<string>();
    for (let d = 1; d <= 31; d++) {
      if (t.mask & (1 << (d - 1))) {
        set.add(d < 10 ? `${month}-0${d}` : `${month}-${d}`);
      }
    }
    set.add(day);
    t.set = set;
  }
}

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

function topK(
  source: number | readonly number[],
  counts: readonly number[],
  keys: readonly string[],
  limit: number,
): number[] {
  const isArr = typeof source !== 'number';
  const len = isArr ? source.length : source;
  const best: number[] = [];
  for (let idx = 0; idx < len; idx++) {
    const id = isArr ? source[idx] : idx;
    const c = counts[id];
    let i = best.length;
    if (i === limit) {
      const worst = best[limit - 1];
      const wc = counts[worst];
      if (c < wc) continue;
      if (c === wc && keys[id].localeCompare(keys[worst]) >= 0) continue;
      i = limit - 1;
    }
    while (i > 0) {
      const prev = best[i - 1];
      const pc = counts[prev];
      if (c > pc || (c === pc && keys[id].localeCompare(keys[prev]) < 0)) {
        best[i] = prev;
        i--;
      } else {
        break;
      }
    }
    best[i] = id;
  }
  return best;
}

export type HomeTimelineResult =
  HomeTimeline | HomeTimelineWall | HomeTimelineMonth;

/** The same monthly buckets and event shares as Listening stories, without genres, origins or favorites. */
export function createHomeTimeline(
  db: Database,
  analytics: Analytics,
  cacheResult = true,
  catalog = createCatalog(db),
) {
  let cacheKey = '';
  let cached: HomeTimelineResult | null = null;
  function compute(filters: Filters): HomeTimeline;
  function compute(
    filters: Filters,
    selection: { view: 'full'; month?: string },
  ): HomeTimeline;
  function compute(
    filters: Filters,
    selection: { view: 'overview'; month?: string },
  ): HomeTimeline;
  function compute(
    filters: Filters,
    selection: { view: 'wall'; month?: string },
  ): HomeTimelineWall;
  function compute(
    filters: Filters,
    selection: { view: 'month'; month: string },
  ): HomeTimelineMonth;
  function compute(
    filters: Filters,
    selection?: Partial<HomeTimelineSelection>,
  ): HomeTimelineResult;
  function compute(
    filters: Filters,
    selection?: Partial<HomeTimelineSelection>,
  ): HomeTimelineResult {
    const view: HomeTimelineView = selection?.view ?? 'full';
    const targetMonth =
      view === 'overview' || view === 'month'
        ? homeMonthParam(selection?.month)
        : '';
    if (view === 'month' && !targetMonth)
      throw new Error('Choose a valid month.');
    const revision = readArchiveCatalogStamp(db);
    // Rolling ranges move with the local date, as in Listening stories.
    const key = JSON.stringify([
      revision,
      filters,
      formatLocalDay(filters.timezone),
      view,
      targetMonth,
    ]);
    if (cached && cacheKey === key) return cached;
    const finish = <T extends HomeTimelineResult>(result: T): T => {
      if (cacheResult) {
        cacheKey = key;
        cached = result;
      }
      return result;
    };
    const { data, rows, first, last, start } = loadStoryWindow(
      analytics,
      filters,
    );
    const silentMonth = (month: string): HomeMonth => {
      const partial = isPartialMonth(month, first, last);
      return {
        month,
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        active_days: 0,
        partial,
        supported: isSupportedMonth(partial, 0, 0),
        leaders: [],
        songs: [],
        albums: [],
      };
    };
    const allWindowMonths = windowMonths(start, last);

    if (view === 'month') {
      if (!allWindowMonths.includes(targetMonth)) {
        return finish<HomeTimelineMonth>({
          view: 'month',
          revision,
          period: { from: data.from, to: data.to },
          from: first,
          to: last,
          month: null,
          media: {},
        });
      }
      const minMs = Date.parse(targetMonth + '-01T00:00:00Z');
      const maxMs = Date.parse(nextMonth(targetMonth) + '-01T00:00:00Z');
      const lo = Number.isFinite(minMs)
        ? lowerBound(rows, minMs - MS_PER_DAY)
        : 0;
      const hi = Number.isFinite(maxMs)
        ? upperBound(rows, maxMs + MS_PER_DAY)
        : rows.length;

      const albumKey = data.albumKey ?? createAlbumKeyMemoizer();
      const artistIds = new Map<string, number>();
      const artistKeys: string[] = [];
      const artistNames: string[] = [];
      const artistMusicNames: (string | undefined)[] = [];
      const artistEvents: number[] = [];
      const artistMs: number[] = [];

      const trackIds = new Map<string, number>();
      const trackKeys: string[] = [];
      const trackTitles: string[] = [];
      const trackArtists: string[] = [];
      const trackLastTitles: string[] = [];
      const trackLastArtists: string[] = [];
      const trackEvents: number[] = [];
      const trackMs: number[] = [];

      const albumIds = new Map<string, number>();
      const albumKeys: string[] = [];
      const albumNames: string[] = [];
      const albumArtists: string[] = [];
      const albumEvents: number[] = [];
      const albumMs: number[] = [];

      let monthEvents = 0;
      let monthMs = 0;
      let monthMeasured = 0;
      const dayTracker = createMonthDayTracker();

      for (let r = lo; r < hi; r++) {
        const row = rows[r];
        const day = data.local(row.occurred_at).day;
        if (day.slice(0, 7) !== targetMonth) continue;
        const ms = row.ms_played ?? 0;
        const isMusic = row.content_type === 'music';
        monthEvents++;
        monthMs += ms;
        if (row.ms_played !== null) monthMeasured++;
        recordMonthDay(dayTracker, day, targetMonth);

        const artist = data.resolveArtist(row);
        let artistId = artistIds.get(artist.key);
        if (artistId === undefined) {
          artistId = artistKeys.length;
          artistIds.set(artist.key, artistId);
          artistKeys.push(artist.key);
          artistNames.push(artist.name);
          artistMusicNames.push(isMusic ? artist.name : undefined);
          artistEvents.push(1);
          artistMs.push(ms);
        } else {
          artistEvents[artistId]++;
          artistMs[artistId] += ms;
          if (isMusic && artistMusicNames[artistId] === undefined) {
            artistMusicNames[artistId] = artist.name;
          }
        }

        if (isMusic) {
          const trackKey = data.keyForTrack(row);
          let tid = trackIds.get(trackKey);
          if (tid === undefined) {
            tid = trackKeys.length;
            trackIds.set(trackKey, tid);
            trackKeys.push(trackKey);
            trackTitles.push(row.title);
            trackArtists.push(row.artist);
            trackLastTitles.push(row.title);
            trackLastArtists.push(row.artist);
            trackEvents.push(1);
            trackMs.push(ms);
          } else {
            trackEvents[tid]++;
            trackMs[tid] += ms;
            trackLastTitles[tid] = row.title;
            trackLastArtists[tid] = row.artist;
          }

          if (row.album) {
            const rowAlbumKey = albumKey(row.artist, row.album);
            if (rowAlbumKey) {
              let aid = albumIds.get(rowAlbumKey);
              if (aid === undefined) {
                aid = albumKeys.length;
                albumIds.set(rowAlbumKey, aid);
                albumKeys.push(rowAlbumKey);
                albumNames.push(row.album);
                albumArtists.push(row.artist);
                albumEvents.push(1);
                albumMs.push(ms);
              } else {
                albumEvents[aid]++;
                albumMs[aid] += ms;
              }
            }
          }
        }
      }

      if (monthEvents === 0) {
        return finish<HomeTimelineMonth>({
          view: 'month',
          revision,
          period: { from: data.from, to: data.to },
          from: first,
          to: last,
          month: silentMonth(targetMonth),
          media: {},
        });
      }

      const activeDays = activeMonthDays(dayTracker);
      const partial = isPartialMonth(targetMonth, first, last);
      const leaders = withTies(
        topK(artistKeys.length, artistEvents, artistKeys, LEADER_CAP).map(
          (id): StoryValue => {
            const ev = artistEvents[id];
            const m = artistMs[id];
            return {
              key: artistKeys[id],
              name: artistNames[id],
              events: ev,
              measured_ms: m,
              share: monthEvents ? ev / monthEvents : 0,
              time_share: monthMs ? m / monthMs : 0,
            };
          },
        ),
        LEADERS,
        LEADER_CAP,
      );
      const songs: HomeSong[] = topK(
        trackKeys.length,
        trackEvents,
        trackKeys,
        SONGS,
      ).map((id) => ({
        key: trackKeys[id],
        name: trackTitles[id],
        artist: trackArtists[id],
        events: trackEvents[id],
        measured_ms: trackMs[id],
      }));
      const albums: StoryAlbum[] = topK(
        albumKeys.length,
        albumEvents,
        albumKeys,
        ALBUMS,
      ).map((id) => ({
        key: albumKeys[id],
        name: albumNames[id],
        artist: albumArtists[id],
        image: null,
        events: albumEvents[id],
        measured_ms: albumMs[id],
      }));

      const art = createStoryArtwork(catalog, artistProfileMap(db));
      const mediaKeys = new Set<string>();
      const musicArtists = new Map<string, string>();
      const missingMusicArtists = new Set<string>();
      for (const l of leaders) {
        mediaKeys.add('artist:' + l.key);
        const id = artistIds.get(l.key)!;
        const musicName = artistMusicNames[id];
        if (musicName !== undefined) {
          musicArtists.set(l.key, musicName);
        } else if (filters.content !== 'music') {
          missingMusicArtists.add(l.key);
        }
      }
      if (missingMusicArtists.size) {
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          if (row.content_type !== 'music') continue;
          const artist = data.resolveArtist(row);
          if (missingMusicArtists.has(artist.key)) {
            musicArtists.set(artist.key, artist.name);
            missingMusicArtists.delete(artist.key);
            if (!missingMusicArtists.size) break;
          }
        }
      }
      const trackLabels = new Map<string, { title: string; artist: string }>();
      for (const s of songs) {
        mediaKeys.add('track:' + s.key);
        const id = trackIds.get(s.key)!;
        trackLabels.set(
          s.key,
          art.canFallback
            ? { title: trackTitles[id], artist: trackArtists[id] }
            : { title: trackLastTitles[id], artist: trackLastArtists[id] },
        );
      }
      const albumLabels = new Map<string, { name: string; artist: string }>();
      for (const a of albums) {
        mediaKeys.add('album:' + a.key);
        albumLabels.set(a.key, { name: a.name, artist: a.artist });
      }
      const media = mediaKeys.size
        ? art.resolveBatch({
            keys: mediaKeys,
            rows,
            startIndex: art.canFallback ? 0 : -1,
            artistNames: musicArtists,
            trackLabels,
            albumLabels,
            resolveArtistKey: (row) => data.resolveArtist(row).key,
            resolveTrackKey: (row) => data.keyForTrack(row),
            resolveAlbumKey: (row) => albumKey(row.artist, row.album!) ?? '',
          })
        : {};
      const monthEntry: HomeMonth = {
        month: targetMonth,
        events: monthEvents,
        measured_ms: monthMs,
        measured_events: monthMeasured,
        active_days: activeDays,
        partial,
        supported: isSupportedMonth(partial, monthEvents, activeDays),
        leaders,
        songs,
        albums: albums.length ? art.hydrateAlbums(albums) : albums,
      };
      return finish<HomeTimelineMonth>({
        view: 'month',
        revision,
        period: { from: data.from, to: data.to },
        from: first,
        to: last,
        month: monthEntry,
        media,
      });
    }

    if (view === 'wall') {
      if (!rows.length) {
        return finish<HomeTimelineWall>({
          view: 'wall',
          revision,
          period: { from: data.from, to: data.to },
          from: first,
          to: last,
          truncated: false,
          months: [],
          media: {},
        });
      }
      const art = createStoryArtwork(catalog, artistProfileMap(db));
      const artistIds = new Map<string, number>();
      const artistKeys: string[] = [];
      const artistMusicNames: (string | undefined)[] = [];
      const artistMonthEpoch: number[] = [];
      const artistMonthEvents: number[] = [];
      const artistMonthMs: number[] = [];
      const artistMonthNames: string[] = [];
      const touchedArtists: number[] = [];

      const finalizedMonths = new Map<string, HomeMonth>();
      let outOfOrderMonths: Set<string> | null = null;
      let currentMonth = '';
      let epoch = 1;
      let monthEvents = 0;
      let monthMs = 0;
      let monthMeasured = 0;
      const dayTracker = createMonthDayTracker();

      const buildWallMonth = (month: string, activeDays: number): HomeMonth => {
        const partial = isPartialMonth(month, first, last);
        const leaders = topK(
          touchedArtists,
          artistMonthEvents,
          artistKeys,
          1,
        ).map((id): StoryValue => {
          const ev = artistMonthEvents[id];
          const m = artistMonthMs[id];
          return {
            key: artistKeys[id],
            name: artistMonthNames[id],
            events: ev,
            measured_ms: m,
            share: monthEvents ? ev / monthEvents : 0,
            time_share: monthMs ? m / monthMs : 0,
          };
        });
        return {
          month,
          events: monthEvents,
          measured_ms: monthMs,
          measured_events: monthMeasured,
          active_days: activeDays,
          partial,
          supported: isSupportedMonth(partial, monthEvents, activeDays),
          leaders,
          songs: [],
          albums: [],
        };
      };

      const resetWallMonthState = () => {
        monthEvents = 0;
        monthMs = 0;
        monthMeasured = 0;
        resetMonthDayTracker(dayTracker);
        touchedArtists.length = 0;
      };

      const accumulateWallRow = (
        row: Observation,
        artistId: number,
        artistName: string,
      ) => {
        const ms = row.ms_played ?? 0;
        monthEvents++;
        monthMs += ms;
        if (row.ms_played !== null) monthMeasured++;
        if (artistMonthEpoch[artistId] !== epoch) {
          artistMonthEpoch[artistId] = epoch;
          artistMonthEvents[artistId] = 1;
          artistMonthMs[artistId] = ms;
          artistMonthNames[artistId] = artistName;
          touchedArtists.push(artistId);
        } else {
          artistMonthEvents[artistId]++;
          artistMonthMs[artistId] += ms;
        }
      };

      const flushWallMonth = () => {
        finalizedMonths.set(
          currentMonth,
          buildWallMonth(currentMonth, activeMonthDays(dayTracker)),
        );
        epoch++;
        resetWallMonthState();
      };

      const internArtist = (
        artist: { key: string; name: string },
        isMusic: boolean,
      ) => {
        let artistId = artistIds.get(artist.key);
        if (artistId === undefined) {
          artistId = artistKeys.length;
          artistIds.set(artist.key, artistId);
          artistKeys.push(artist.key);
          artistMusicNames.push(isMusic ? artist.name : undefined);
          artistMonthEpoch.push(0);
          artistMonthEvents.push(0);
          artistMonthMs.push(0);
          artistMonthNames.push('');
        } else if (isMusic && artistMusicNames[artistId] === undefined) {
          artistMusicNames[artistId] = artist.name;
        }
        return artistId;
      };

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const day = data.local(row.occurred_at).day;
        const month = day.slice(0, 7);
        const isMusic = row.content_type === 'music';

        if (start && month < start) {
          if (isMusic) {
            const artist = data.resolveArtist(row);
            internArtist(artist, true);
            if (art.canFallback) art.captureCandidate(row, artist.key);
          }
          continue;
        }

        const artist = data.resolveArtist(row);
        const artistId = internArtist(artist, isMusic);
        if (isMusic && art.canFallback) art.captureCandidate(row, artist.key);

        if (month !== currentMonth) {
          if (currentMonth !== '') {
            if (month < currentMonth) {
              (outOfOrderMonths ??= new Set()).add(month);
              continue;
            }
            flushWallMonth();
          }
          currentMonth = month;
        }

        recordMonthDay(dayTracker, day, month);
        accumulateWallRow(row, artistId, artist.name);
      }

      if (currentMonth !== '') flushWallMonth();

      if (outOfOrderMonths !== null) {
        for (const outMonth of outOfOrderMonths) {
          const days = new Set<string>();
          resetWallMonthState();
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            const day = data.local(row.occurred_at).day;
            if (day.slice(0, 7) !== outMonth) continue;
            days.add(day);
            const artist = data.resolveArtist(row);
            const artistId = artistIds.get(artist.key)!;
            accumulateWallRow(row, artistId, artist.name);
          }
          finalizedMonths.set(outMonth, buildWallMonth(outMonth, days.size));
          epoch++;
        }
      }

      const mediaKeys = new Set<string>();
      const musicArtists = new Map<string, string>();
      const months: HomeMonth[] = [];
      for (const month of allWindowMonths) {
        const existing = finalizedMonths.get(month);
        if (existing) {
          if (existing.leaders[0]) {
            const k = existing.leaders[0].key;
            mediaKeys.add('artist:' + k);
            const id = artistIds.get(k);
            if (id !== undefined && artistMusicNames[id] !== undefined) {
              musicArtists.set(k, artistMusicNames[id]);
            }
          }
          months.push(existing);
        } else {
          months.push(silentMonth(month));
        }
      }

      const media = art.resolveKeys(mediaKeys, { artists: musicArtists });
      return finish<HomeTimelineWall>({
        view: 'wall',
        revision,
        period: { from: data.from, to: data.to },
        from: first,
        to: last,
        truncated: !!(first && start && first.slice(0, 7) < start),
        months,
        media,
      });
    }

    const wantMonthDetail = (month: string) =>
      view === 'full' || (view === 'overview' && month === targetMonth);
    const art = createStoryArtwork(catalog, artistProfileMap(db));
    const albumKey = data.albumKey ?? createAlbumKeyMemoizer();

    // Interned artist arrays
    const artistIds = new Map<string, number>();
    const artistKeys: string[] = [];
    const artistWholeNames: string[] = [];
    const artistMusicNames: (string | undefined)[] = [];
    const artistWholeEvents: number[] = [];
    const artistWholeMs: number[] = [];
    const artistMonthEpoch: number[] = [];
    const artistMonthEvents: number[] = [];
    const artistMonthMs: number[] = [];
    const artistMonthNames: string[] = [];
    const touchedArtists: number[] = [];

    // Interned track arrays (music only)
    const trackIds = new Map<string, number>();
    const trackKeys: string[] = [];
    const trackWholeTitles: string[] = [];
    const trackWholeArtists: string[] = [];
    const trackLastRows: Observation[] = [];
    const trackWholeEvents: number[] = [];
    const trackWholeMs: number[] = [];
    const trackMonthEpoch: number[] = [];
    const trackMonthEvents: number[] = [];
    const trackMonthMs: number[] = [];
    const trackMonthTitles: string[] = [];
    const trackMonthArtists: string[] = [];
    const touchedTracks: number[] = [];

    // Interned album arrays (music only, non-empty album)
    const albumIds = new Map<string, number>();
    const albumKeys: string[] = [];
    const albumWholeNames: string[] = [];
    const albumWholeArtists: string[] = [];
    const albumLatestNames: string[] = [];
    const albumLatestArtists: string[] = [];
    const albumWholeEvents: number[] = [];
    const albumWholeMs: number[] = [];
    const albumMonthEpoch: number[] = [];
    const albumMonthEvents: number[] = [];
    const albumMonthMs: number[] = [];
    const touchedAlbums: number[] = [];

    // Whole-archive accumulators
    let wholeEvents = 0;
    let wholeMs = 0;
    let wholeMeasured = 0;
    let wholeActiveDays = 0;

    // Pre-window accumulators (lazy, only allocated when truncated)
    let preWindowMonths: Set<string> | null = null;
    let preWindowDays: Set<string> | null = null;
    let preWindowAlbumsSeen: Set<number> | null = null;

    // Active in-window month state
    const finalizedMonths = new Map<string, HomeMonth>();
    let outOfOrderMonths: Set<string> | null = null;
    let hasOutOfOrder = false;
    let summaryArtistNames: readonly string[] = artistWholeNames;
    let summaryTrackTitles: readonly string[] = trackWholeTitles;
    let summaryTrackArtists: readonly string[] = trackWholeArtists;
    let summaryAlbumNames: readonly string[] = albumWholeNames;
    let summaryAlbumArtists: readonly string[] = albumWholeArtists;
    let currentMonth = '';
    let epoch = 1;
    let monthEvents = 0;
    let monthMs = 0;
    let monthMeasured = 0;
    const dayTracker = createMonthDayTracker();

    const selectRankings = (
      monthly: boolean,
      totalEvents: number,
      totalMs: number,
      albNames: readonly string[],
      albArtists: readonly string[],
    ) => {
      const aEvents = monthly ? artistMonthEvents : artistWholeEvents;
      const aMs = monthly ? artistMonthMs : artistWholeMs;
      const aNames = monthly ? artistMonthNames : summaryArtistNames;
      const tEvents = monthly ? trackMonthEvents : trackWholeEvents;
      const tMs = monthly ? trackMonthMs : trackWholeMs;
      const tTitles = monthly ? trackMonthTitles : summaryTrackTitles;
      const tArtists = monthly ? trackMonthArtists : summaryTrackArtists;
      const bEvents = monthly ? albumMonthEvents : albumWholeEvents;
      const bMs = monthly ? albumMonthMs : albumWholeMs;
      const aSrc = monthly ? touchedArtists : artistKeys.length;
      const tSrc = monthly ? touchedTracks : trackKeys.length;
      const bSrc = monthly ? touchedAlbums : albumKeys.length;
      const leaders = withTies(
        topK(aSrc, aEvents, artistKeys, LEADER_CAP).map((id): StoryValue => {
          const ev = aEvents[id];
          const m = aMs[id];
          return {
            key: artistKeys[id],
            name: aNames[id],
            events: ev,
            measured_ms: m,
            share: totalEvents ? ev / totalEvents : 0,
            time_share: totalMs ? m / totalMs : 0,
          };
        }),
        LEADERS,
        LEADER_CAP,
      );
      const songs: HomeSong[] = topK(tSrc, tEvents, trackKeys, SONGS).map(
        (id) => ({
          key: trackKeys[id],
          name: tTitles[id],
          artist: tArtists[id],
          events: tEvents[id],
          measured_ms: tMs[id],
        }),
      );
      const albums: StoryAlbum[] = topK(bSrc, bEvents, albumKeys, ALBUMS).map(
        (id) => ({
          key: albumKeys[id],
          name: albNames[id],
          artist: albArtists[id],
          image: null,
          events: bEvents[id],
          measured_ms: bMs[id],
        }),
      );
      return { leaders, songs, albums };
    };

    const selectTopLeader = (
      totalEvents: number,
      totalMs: number,
    ): StoryValue[] =>
      topK(touchedArtists, artistMonthEvents, artistKeys, 1).map((id) => {
        const ev = artistMonthEvents[id];
        const m = artistMonthMs[id];
        return {
          key: artistKeys[id],
          name: artistMonthNames[id],
          events: ev,
          measured_ms: m,
          share: totalEvents ? ev / totalEvents : 0,
          time_share: totalMs ? m / totalMs : 0,
        };
      });

    const buildMonth = (
      month: string,
      activeDays: number,
      albNames: readonly string[],
      albArtists: readonly string[],
    ): HomeMonth => {
      const partial = isPartialMonth(month, first, last);
      const rankings = wantMonthDetail(month)
        ? selectRankings(true, monthEvents, monthMs, albNames, albArtists)
        : {
            leaders: selectTopLeader(monthEvents, monthMs),
            songs: [],
            albums: [],
          };
      return {
        month,
        events: monthEvents,
        measured_ms: monthMs,
        measured_events: monthMeasured,
        active_days: activeDays,
        partial,
        supported: isSupportedMonth(partial, monthEvents, activeDays),
        ...rankings,
      };
    };

    const resetMonthState = () => {
      monthEvents = 0;
      monthMs = 0;
      monthMeasured = 0;
      resetMonthDayTracker(dayTracker);
      touchedArtists.length = 0;
      touchedTracks.length = 0;
      touchedAlbums.length = 0;
    };

    const accumulateMonthRow = (
      row: Observation,
      artistId: number,
      artistName: string,
      trackId: number,
      albumId: number,
      albNames: string[],
      albArtists: string[],
    ) => {
      const ms = row.ms_played ?? 0;
      monthEvents++;
      monthMs += ms;
      if (row.ms_played !== null) monthMeasured++;
      if (artistMonthEpoch[artistId] !== epoch) {
        artistMonthEpoch[artistId] = epoch;
        artistMonthEvents[artistId] = 1;
        artistMonthMs[artistId] = ms;
        artistMonthNames[artistId] = artistName;
        touchedArtists.push(artistId);
      } else {
        artistMonthEvents[artistId]++;
        artistMonthMs[artistId] += ms;
      }
      if (trackId !== -1) {
        if (trackMonthEpoch[trackId] !== epoch) {
          trackMonthEpoch[trackId] = epoch;
          trackMonthEvents[trackId] = 1;
          trackMonthMs[trackId] = ms;
          trackMonthTitles[trackId] = row.title;
          trackMonthArtists[trackId] = row.artist;
          touchedTracks.push(trackId);
        } else {
          trackMonthEvents[trackId]++;
          trackMonthMs[trackId] += ms;
        }
      }
      if (albumId !== -1) {
        if (albumMonthEpoch[albumId] !== epoch) {
          albumMonthEpoch[albumId] = epoch;
          albumMonthEvents[albumId] = 1;
          albumMonthMs[albumId] = ms;
          albNames[albumId] = row.album!;
          albArtists[albumId] = row.artist;
          touchedAlbums.push(albumId);
        } else {
          albumMonthEvents[albumId]++;
          albumMonthMs[albumId] += ms;
        }
      }
    };

    const flushActiveMonth = () => {
      const activeDays = activeMonthDays(dayTracker);
      wholeActiveDays += activeDays;
      finalizedMonths.set(
        currentMonth,
        buildMonth(
          currentMonth,
          activeDays,
          albumLatestNames,
          albumLatestArtists,
        ),
      );
      epoch++;
      resetMonthState();
    };

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const day = data.local(row.occurred_at).day;
      const month = day.slice(0, 7);
      const ms = row.ms_played ?? 0;
      const measured = row.ms_played === null ? 0 : 1;
      const isMusic = row.content_type === 'music';

      const artist = data.resolveArtist(row);
      let artistId = artistIds.get(artist.key);
      if (artistId === undefined) {
        artistId = artistKeys.length;
        artistIds.set(artist.key, artistId);
        artistKeys.push(artist.key);
        artistWholeNames.push(artist.name);
        artistMusicNames.push(isMusic ? artist.name : undefined);
        artistWholeEvents.push(1);
        artistWholeMs.push(ms);
        artistMonthEpoch.push(0);
        artistMonthEvents.push(0);
        artistMonthMs.push(0);
        artistMonthNames.push('');
      } else {
        artistWholeEvents[artistId]++;
        artistWholeMs[artistId] += ms;
        if (isMusic && artistMusicNames[artistId] === undefined) {
          artistMusicNames[artistId] = artist.name;
        }
      }

      wholeEvents++;
      wholeMs += ms;
      wholeMeasured += measured;

      let trackId = -1;
      let albumId = -1;
      if (isMusic) {
        const trackKey = data.keyForTrack(row);
        let tid = trackIds.get(trackKey);
        if (tid === undefined) {
          tid = trackKeys.length;
          trackIds.set(trackKey, tid);
          trackKeys.push(trackKey);
          trackWholeTitles.push(row.title);
          trackWholeArtists.push(row.artist);
          trackLastRows.push(row);
          trackWholeEvents.push(1);
          trackWholeMs.push(ms);
          trackMonthEpoch.push(0);
          trackMonthEvents.push(0);
          trackMonthMs.push(0);
          trackMonthTitles.push('');
          trackMonthArtists.push('');
        } else {
          trackWholeEvents[tid]++;
          trackWholeMs[tid] += ms;
          trackLastRows[tid] = row;
        }
        trackId = tid;

        let rowAlbumKey: string | null = null;
        if (row.album) {
          rowAlbumKey = albumKey(row.artist, row.album);
          if (rowAlbumKey) {
            let aid = albumIds.get(rowAlbumKey);
            if (aid === undefined) {
              aid = albumKeys.length;
              albumIds.set(rowAlbumKey, aid);
              albumKeys.push(rowAlbumKey);
              albumWholeNames.push(row.album);
              albumWholeArtists.push(row.artist);
              albumLatestNames.push(row.album);
              albumLatestArtists.push(row.artist);
              albumWholeEvents.push(1);
              albumWholeMs.push(ms);
              albumMonthEpoch.push(0);
              albumMonthEvents.push(0);
              albumMonthMs.push(0);
            } else {
              albumWholeEvents[aid]++;
              albumWholeMs[aid] += ms;
            }
            albumId = aid;
          }
        }

        if (art.canFallback) {
          art.captureCandidate(row, artist.key, trackKey, rowAlbumKey);
        }
      }

      // Rows before the month window still count toward the summary.
      if (start && month < start) {
        if (currentMonth !== '') hasOutOfOrder = true;
        (preWindowMonths ??= new Set()).add(month);
        (preWindowDays ??= new Set()).add(day);
        if (albumId !== -1) {
          const seen = (preWindowAlbumsSeen ??= new Set());
          if (!seen.has(albumId)) {
            seen.add(albumId);
            albumLatestNames[albumId] = row.album!;
            albumLatestArtists[albumId] = row.artist;
          }
        }
        continue;
      }

      if (month !== currentMonth) {
        if (currentMonth !== '') {
          if (month < currentMonth) {
            // Out-of-order month row: defer reconciliation without overwriting finalized months.
            hasOutOfOrder = true;
            (outOfOrderMonths ??= new Set()).add(month);
            continue;
          }
          flushActiveMonth();
        }
        currentMonth = month;
      }

      recordMonthDay(dayTracker, day, month);
      accumulateMonthRow(
        row,
        artistId,
        artist.name,
        trackId,
        albumId,
        albumLatestNames,
        albumLatestArtists,
      );
    }

    if (currentMonth !== '') flushActiveMonth();
    if (preWindowDays !== null) wholeActiveDays += preWindowDays.size;

    // Reconcile any out-of-order in-window months safely from rows.
    if (outOfOrderMonths !== null) {
      for (const targetMonth of outOfOrderMonths) {
        const existing = finalizedMonths.get(targetMonth);
        if (existing) wholeActiveDays -= existing.active_days;
        const days = new Set<string>();
        const localAlbumNames: string[] = [];
        const localAlbumArtists: string[] = [];
        resetMonthState();
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          const day = data.local(row.occurred_at).day;
          if (day.slice(0, 7) !== targetMonth) continue;
          days.add(day);
          const artist = data.resolveArtist(row);
          const artistId = artistIds.get(artist.key)!;
          const isMusic = row.content_type === 'music';
          const trackId = isMusic ? trackIds.get(data.keyForTrack(row))! : -1;
          const rowAlbumKey =
            isMusic && row.album ? albumKey(row.artist, row.album) : null;
          const albumId = rowAlbumKey ? albumIds.get(rowAlbumKey)! : -1;
          accumulateMonthRow(
            row,
            artistId,
            artist.name,
            trackId,
            albumId,
            localAlbumNames,
            localAlbumArtists,
          );
        }
        wholeActiveDays += days.size;
        finalizedMonths.set(
          targetMonth,
          buildMonth(
            targetMonth,
            days.size,
            localAlbumNames,
            localAlbumArtists,
          ),
        );
        epoch++;
      }
    }

    if (hasOutOfOrder) {
      const bucketOrderByMonth = new Map<string, number>();
      const artistBestOrder = new Int32Array(artistKeys.length).fill(
        0x7fffffff,
      );
      const trackBestOrder = new Int32Array(trackKeys.length).fill(0x7fffffff);
      const albumBestOrder = new Int32Array(albumKeys.length).fill(0x7fffffff);
      const nextArtistNames = artistWholeNames.slice();
      const nextTrackTitles = trackWholeTitles.slice();
      const nextTrackArtists = trackWholeArtists.slice();
      const nextAlbumNames = albumWholeNames.slice();
      const nextAlbumArtists = albumWholeArtists.slice();
      const seenAlbumBuckets = new Map<number, Set<number>>();
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const month = data.local(row.occurred_at).day.slice(0, 7);
        let order = 0;
        if (!(start && month < start)) {
          const existingOrder = bucketOrderByMonth.get(month);
          if (existingOrder !== undefined) {
            order = existingOrder;
          } else {
            order = bucketOrderByMonth.size + 1;
            bucketOrderByMonth.set(month, order);
          }
        }
        const artist = data.resolveArtist(row);
        const artistId = artistIds.get(artist.key)!;
        if (order < artistBestOrder[artistId]) {
          artistBestOrder[artistId] = order;
          nextArtistNames[artistId] = artist.name;
        }
        if (row.content_type !== 'music') continue;
        const trackId = trackIds.get(data.keyForTrack(row))!;
        if (order < trackBestOrder[trackId]) {
          trackBestOrder[trackId] = order;
          nextTrackTitles[trackId] = row.title;
          nextTrackArtists[trackId] = row.artist;
        }
        const rowAlbumKey = row.album ? albumKey(row.artist, row.album) : null;
        if (rowAlbumKey) {
          const albumId = albumIds.get(rowAlbumKey)!;
          if (order < albumBestOrder[albumId]) {
            albumBestOrder[albumId] = order;
            nextAlbumNames[albumId] = row.album!;
            nextAlbumArtists[albumId] = row.artist;
          }
          let seen = seenAlbumBuckets.get(order);
          if (!seen) {
            seen = new Set<number>();
            seenAlbumBuckets.set(order, seen);
          }
          if (!seen.has(albumId)) {
            seen.add(albumId);
            albumLatestNames[albumId] = row.album!;
            albumLatestArtists[albumId] = row.artist;
          }
        }
      }
      summaryArtistNames = nextArtistNames;
      summaryTrackTitles = nextTrackTitles;
      summaryTrackArtists = nextTrackArtists;
      summaryAlbumNames = nextAlbumNames;
      summaryAlbumArtists = nextAlbumArtists;
    }

    const mediaKeys = new Set<string>();
    const addMediaKeys = (
      leaders: readonly StoryValue[],
      songs: readonly HomeSong[],
      albums: readonly StoryAlbum[],
    ) => {
      for (const l of leaders) mediaKeys.add('artist:' + l.key);
      for (const s of songs) mediaKeys.add('track:' + s.key);
      for (const a of albums) mediaKeys.add('album:' + a.key);
    };
    const resolveMedia = () => {
      const musicArtists = new Map<string, string>();
      const trackLabels = new Map<string, { title: string; artist: string }>();
      const lastTrackRows = new Map<string, Observation>();
      const albumLabels = new Map<string, { name: string; artist: string }>();
      for (const mediaKey of mediaKeys) {
        if (mediaKey.startsWith('artist:')) {
          const k = mediaKey.slice(7);
          const id = artistIds.get(k);
          if (id !== undefined && artistMusicNames[id] !== undefined) {
            musicArtists.set(k, artistMusicNames[id]);
          }
        } else if (mediaKey.startsWith('track:')) {
          const k = mediaKey.slice(6);
          const id = trackIds.get(k);
          if (id !== undefined) {
            trackLabels.set(k, {
              title: trackWholeTitles[id],
              artist: trackWholeArtists[id],
            });
            lastTrackRows.set(k, trackLastRows[id]);
          }
        } else if (mediaKey.startsWith('album:')) {
          const k = mediaKey.slice(6);
          const id = albumIds.get(k);
          if (id !== undefined) {
            albumLabels.set(k, {
              name: albumLatestNames[id],
              artist: albumLatestArtists[id],
            });
          }
        }
      }
      return art.resolveKeys(mediaKeys, {
        artists: musicArtists,
        tracks: trackLabels,
        lastTracks: lastTrackRows,
        albums: albumLabels,
      });
    };

    const months: HomeMonth[] = [];
    for (const month of allWindowMonths) {
      const existing = finalizedMonths.get(month);
      if (existing) {
        if (wantMonthDetail(month)) {
          addMediaKeys(existing.leaders, existing.songs, existing.albums);
        } else if (existing.leaders[0]) {
          mediaKeys.add('artist:' + existing.leaders[0].key);
        }
        months.push(existing);
      } else {
        months.push(silentMonth(month));
      }
    }

    const summaryRankings = rows.length
      ? selectRankings(
          false,
          wholeEvents,
          wholeMs,
          summaryAlbumNames,
          summaryAlbumArtists,
        )
      : { leaders: [], songs: [], albums: [] };
    if (rows.length) {
      addMediaKeys(
        summaryRankings.leaders,
        summaryRankings.songs,
        summaryRankings.albums,
      );
    }

    const summary: HomeSummary = {
      events: wholeEvents,
      measured_ms: wholeMs,
      measured_events: wholeMeasured,
      active_days: wholeActiveDays,
      months: finalizedMonths.size + (preWindowMonths?.size ?? 0),
      ...summaryRankings,
    };

    const media = resolveMedia();
    if (view === 'full') {
      for (const month of months)
        month.albums = art.hydrateAlbums(month.albums);
    } else if (targetMonth) {
      const detail = months.find((m) => m.month === targetMonth);
      if (detail && detail.albums.length) {
        detail.albums = art.hydrateAlbums(detail.albums);
      }
    }
    summary.albums = art.hydrateAlbums(summary.albums);
    const result: HomeTimeline =
      view === 'overview'
        ? {
            view: 'overview',
            ...(targetMonth && { detail_month: targetMonth }),
            revision,
            period: { from: data.from, to: data.to },
            from: first,
            to: last,
            truncated: !!(first && start && first.slice(0, 7) < start),
            months,
            summary,
            media,
          }
        : {
            revision,
            period: { from: data.from, to: data.to },
            from: first,
            to: last,
            truncated: !!(first && start && first.slice(0, 7) < start),
            months,
            summary,
            media,
          };
    return finish(result);
  }
  return compute;
}
