import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
import type { StoryAlbum, StoryValue } from '../shared/listening-stories';
import type {
  HomeMonth,
  HomeSummary,
  HomeSong,
  HomeTimeline,
} from '../shared/home-timeline';
import type { Analytics } from './explore/shared';
import { formatLocalDay } from './analytics/calendar';
import { createCatalog } from './catalog';
import { artistProfileMap } from './artists';
import { readArchiveCatalogStamp } from './database';
import { createAlbumKeyMemoizer } from './importer';
import {
  isPartialMonth,
  isSupportedMonth,
  loadStoryWindow,
  windowMonths,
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

function topKIds(
  ids: readonly number[],
  len: number,
  counts: readonly number[],
  keys: readonly string[],
  limit: number,
): number[] {
  const best: number[] = [];
  for (let idx = 0; idx < len; idx++) {
    const id = ids[idx];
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

function topKRange(
  total: number,
  counts: readonly number[],
  keys: readonly string[],
  limit: number,
): number[] {
  const best: number[] = [];
  for (let id = 0; id < total; id++) {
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

/** The same monthly buckets and event shares as Listening stories, without genres, origins or favorites. */
export function createHomeTimeline(
  db: Database,
  analytics: Analytics,
  cacheResult = true,
  catalog = createCatalog(db),
) {
  let cacheKey = '';
  let cached: HomeTimeline | null = null;
  return (filters: Filters): HomeTimeline => {
    const revision = readArchiveCatalogStamp(db);
    // Rolling ranges move with the local date, as in Listening stories.
    const key = JSON.stringify([
      revision,
      filters,
      formatLocalDay(filters.timezone),
    ]);
    if (cached && cacheKey === key) return cached;
    const { data, rows, first, last, start } = loadStoryWindow(
      analytics,
      filters,
    );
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
    let currentMonth = '';
    let epoch = 1;
    let monthEvents = 0;
    let monthMs = 0;
    let monthMeasured = 0;
    let monthLastDay = '';
    let monthActiveDays = 0;
    let monthDayMask = 0;
    let monthDaysSet: Set<string> | null = null;

    const buildMonth = (
      month: string,
      activeDays: number,
      albNames: readonly string[],
      albArtists: readonly string[],
    ): HomeMonth => {
      const partial = isPartialMonth(month, first, last);
      const leaderIds = topKIds(
        touchedArtists,
        touchedArtists.length,
        artistMonthEvents,
        artistKeys,
        LEADER_CAP,
      );
      const rawLeaders: StoryValue[] = new Array(leaderIds.length);
      for (let i = 0; i < leaderIds.length; i++) {
        const id = leaderIds[i];
        const ev = artistMonthEvents[id];
        const m = artistMonthMs[id];
        rawLeaders[i] = {
          key: artistKeys[id],
          name: artistMonthNames[id],
          events: ev,
          measured_ms: m,
          share: monthEvents ? ev / monthEvents : 0,
          time_share: monthMs ? m / monthMs : 0,
        };
      }
      const leaders = withTies(rawLeaders, LEADERS, LEADER_CAP);

      const songIds = topKIds(
        touchedTracks,
        touchedTracks.length,
        trackMonthEvents,
        trackKeys,
        SONGS,
      );
      const songs: HomeSong[] = new Array(songIds.length);
      for (let i = 0; i < songIds.length; i++) {
        const id = songIds[i];
        songs[i] = {
          key: trackKeys[id],
          name: trackMonthTitles[id],
          artist: trackMonthArtists[id],
          events: trackMonthEvents[id],
          measured_ms: trackMonthMs[id],
        };
      }

      const albIds = topKIds(
        touchedAlbums,
        touchedAlbums.length,
        albumMonthEvents,
        albumKeys,
        ALBUMS,
      );
      const albums: StoryAlbum[] = new Array(albIds.length);
      for (let i = 0; i < albIds.length; i++) {
        const id = albIds[i];
        albums[i] = {
          key: albumKeys[id],
          name: albNames[id],
          artist: albArtists[id],
          image: null,
          events: albumMonthEvents[id],
          measured_ms: albumMonthMs[id],
        };
      }

      return {
        month,
        events: monthEvents,
        measured_ms: monthMs,
        measured_events: monthMeasured,
        active_days: activeDays,
        partial,
        supported: isSupportedMonth(partial, monthEvents, activeDays),
        leaders,
        songs,
        albums,
      };
    };

    const flushActiveMonth = () => {
      const activeDays =
        monthDaysSet !== null ? monthDaysSet.size : monthActiveDays;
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
      monthEvents = 0;
      monthMs = 0;
      monthMeasured = 0;
      monthLastDay = '';
      monthActiveDays = 0;
      monthDayMask = 0;
      monthDaysSet = null;
      touchedArtists.length = 0;
      touchedTracks.length = 0;
      touchedAlbums.length = 0;
    };

    const recordMonthDay = (day: string, month: string) => {
      if (monthDaysSet !== null) {
        monthDaysSet.add(day);
        return;
      }
      if (day === monthLastDay) return;
      const dd = day.charCodeAt(8) * 10 + day.charCodeAt(9) - 528;
      if (day > monthLastDay) {
        monthLastDay = day;
        monthActiveDays++;
        if (dd >= 1 && dd <= 31) {
          monthDayMask |= 1 << (dd - 1);
        } else {
          monthDaysSet = new Set<string>([day]);
        }
      } else {
        // Non-monotonic local day (e.g. DST fall-back): fall back to Set<string>.
        monthDaysSet = new Set<string>();
        for (let d = 1; d <= 31; d++) {
          if (monthDayMask & (1 << (d - 1))) {
            monthDaysSet.add(d < 10 ? `${month}-0${d}` : `${month}-${d}`);
          }
        }
        monthDaysSet.add(day);
      }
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
            (outOfOrderMonths ??= new Set()).add(month);
            continue;
          }
          flushActiveMonth();
        }
        currentMonth = month;
      }

      monthEvents++;
      monthMs += ms;
      monthMeasured += measured;
      recordMonthDay(day, month);

      if (artistMonthEpoch[artistId] !== epoch) {
        artistMonthEpoch[artistId] = epoch;
        artistMonthEvents[artistId] = 1;
        artistMonthMs[artistId] = ms;
        artistMonthNames[artistId] = artist.name;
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
          albumLatestNames[albumId] = row.album!;
          albumLatestArtists[albumId] = row.artist;
          touchedAlbums.push(albumId);
        } else {
          albumMonthEvents[albumId]++;
          albumMonthMs[albumId] += ms;
        }
      }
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
        monthEvents = 0;
        monthMs = 0;
        monthMeasured = 0;
        touchedArtists.length = 0;
        touchedTracks.length = 0;
        touchedAlbums.length = 0;
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          const day = data.local(row.occurred_at).day;
          if (day.slice(0, 7) !== targetMonth) continue;
          const ms = row.ms_played ?? 0;
          monthEvents++;
          monthMs += ms;
          monthMeasured += row.ms_played === null ? 0 : 1;
          days.add(day);
          const artist = data.resolveArtist(row);
          const artistId = artistIds.get(artist.key)!;
          if (artistMonthEpoch[artistId] !== epoch) {
            artistMonthEpoch[artistId] = epoch;
            artistMonthEvents[artistId] = 1;
            artistMonthMs[artistId] = ms;
            artistMonthNames[artistId] = artist.name;
            touchedArtists.push(artistId);
          } else {
            artistMonthEvents[artistId]++;
            artistMonthMs[artistId] += ms;
          }
          if (row.content_type === 'music') {
            const trackId = trackIds.get(data.keyForTrack(row))!;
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
            if (row.album) {
              const rowAlbumKey = albumKey(row.artist, row.album);
              if (rowAlbumKey) {
                const albumId = albumIds.get(rowAlbumKey)!;
                if (albumMonthEpoch[albumId] !== epoch) {
                  albumMonthEpoch[albumId] = epoch;
                  albumMonthEvents[albumId] = 1;
                  albumMonthMs[albumId] = ms;
                  localAlbumNames[albumId] = row.album;
                  localAlbumArtists[albumId] = row.artist;
                  touchedAlbums.push(albumId);
                } else {
                  albumMonthEvents[albumId]++;
                  albumMonthMs[albumId] += ms;
                }
              }
            }
          }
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

    const mediaKeys = new Set<string>();
    const addMediaKeys = (
      leaders: readonly StoryValue[],
      songs: readonly HomeSong[],
      albums: readonly StoryAlbum[],
    ) => {
      for (let i = 0; i < leaders.length; i++)
        mediaKeys.add('artist:' + leaders[i].key);
      for (let i = 0; i < songs.length; i++)
        mediaKeys.add('track:' + songs[i].key);
      for (let i = 0; i < albums.length; i++)
        mediaKeys.add('album:' + albums[i].key);
    };

    const months: HomeMonth[] = [];
    for (const month of windowMonths(start, last)) {
      const existing = finalizedMonths.get(month);
      if (existing) {
        addMediaKeys(existing.leaders, existing.songs, existing.albums);
        months.push(existing);
      } else {
        const partial = isPartialMonth(month, first, last);
        months.push({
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
        });
      }
    }

    let summaryLeaders: StoryValue[] = [];
    let summarySongs: HomeSong[] = [];
    let summaryAlbums: StoryAlbum[] = [];
    if (rows.length) {
      const leaderIds = topKRange(
        artistKeys.length,
        artistWholeEvents,
        artistKeys,
        LEADER_CAP,
      );
      const rawLeaders: StoryValue[] = new Array(leaderIds.length);
      for (let i = 0; i < leaderIds.length; i++) {
        const id = leaderIds[i];
        const ev = artistWholeEvents[id];
        const m = artistWholeMs[id];
        rawLeaders[i] = {
          key: artistKeys[id],
          name: artistWholeNames[id],
          events: ev,
          measured_ms: m,
          share: wholeEvents ? ev / wholeEvents : 0,
          time_share: wholeMs ? m / wholeMs : 0,
        };
      }
      summaryLeaders = withTies(rawLeaders, LEADERS, LEADER_CAP);

      const songIds = topKRange(
        trackKeys.length,
        trackWholeEvents,
        trackKeys,
        SONGS,
      );
      summarySongs = new Array(songIds.length);
      for (let i = 0; i < songIds.length; i++) {
        const id = songIds[i];
        summarySongs[i] = {
          key: trackKeys[id],
          name: trackWholeTitles[id],
          artist: trackWholeArtists[id],
          events: trackWholeEvents[id],
          measured_ms: trackWholeMs[id],
        };
      }

      const albIds = topKRange(
        albumKeys.length,
        albumWholeEvents,
        albumKeys,
        ALBUMS,
      );
      summaryAlbums = new Array(albIds.length);
      for (let i = 0; i < albIds.length; i++) {
        const id = albIds[i];
        summaryAlbums[i] = {
          key: albumKeys[id],
          name: albumWholeNames[id],
          artist: albumWholeArtists[id],
          image: null,
          events: albumWholeEvents[id],
          measured_ms: albumWholeMs[id],
        };
      }

      addMediaKeys(summaryLeaders, summarySongs, summaryAlbums);
    }

    const summary: HomeSummary = {
      events: wholeEvents,
      measured_ms: wholeMs,
      measured_events: wholeMeasured,
      active_days: wholeActiveDays,
      months: finalizedMonths.size + (preWindowMonths?.size ?? 0),
      leaders: summaryLeaders,
      songs: summarySongs,
      albums: summaryAlbums,
    };

    const musicArtists = new Map<string, string>();
    const trackLabels = new Map<string, { title: string; artist: string }>();
    const lastTrackRows = new Map<string, Observation>();
    const albumLabels = new Map<string, { name: string; artist: string }>();
    for (const mediaKey of mediaKeys) {
      if (mediaKey.startsWith('artist:')) {
        const k = mediaKey.slice(7);
        const id = artistIds.get(k);
        if (id !== undefined) {
          const name = artistMusicNames[id];
          if (name !== undefined) musicArtists.set(k, name);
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

    const media = art.resolveKeys(mediaKeys, {
      artists: musicArtists,
      tracks: trackLabels,
      lastTracks: lastTrackRows,
      albums: albumLabels,
    });
    for (const month of months) month.albums = art.hydrateAlbums(month.albums);
    summary.albums = art.hydrateAlbums(summary.albums);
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
