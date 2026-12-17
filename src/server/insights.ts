import type { Observation } from '../shared/types';
import type {
  ArtistCount,
  InsightEntity,
  ListeningInsights,
} from '../shared/insights';
import { normalize } from './importer';
import { createPatternCollector } from './patterns';

const DAY = 86400000;
const NEARBY = 30 * 60000;
export const trackKey = (row: Observation, normalizeName = normalize) =>
  row.uri ||
  `local:${row.content_type}:${normalizeName(row.artist)}:${normalizeName(row.title)}`;
const entityOrder = (a: InsightEntity, b: InsightEntity) =>
  a.name.localeCompare(b.name) ||
  a.content_type.localeCompare(b.content_type) ||
  a.key.localeCompare(b.key);
interface DayTracker {
  dayCount: number;
  lastDay: string;
  prevDay: string;
  days?: Set<string>;
}
function recordDay(tracker: DayTracker, day: string) {
  if (tracker.days) {
    tracker.days.add(day);
    return;
  }
  if (day === tracker.lastDay) return;
  if (day > tracker.lastDay) {
    tracker.prevDay = tracker.lastDay;
    tracker.lastDay = day;
    tracker.dayCount++;
    return;
  }
  const set = new Set<string>();
  if (tracker.prevDay) set.add(tracker.prevDay);
  set.add(tracker.lastDay);
  tracker.dayCount -= set.size;
  set.add(day);
  tracker.days = set;
}
const distinctDays = (tracker: DayTracker) =>
  tracker.days ? tracker.dayCount + tracker.days.size : tracker.dayCount;
function topK<T>(
  items: Iterable<T>,
  limit: number,
  compare: (a: T, b: T) => number,
): T[] {
  const best: T[] = [];
  for (const item of items) {
    if (best.length < limit) {
      let i = best.length;
      while (i > 0 && compare(item, best[i - 1]) < 0) {
        best[i] = best[i - 1];
        i--;
      }
      best[i] = item;
    } else if (compare(item, best[limit - 1]) < 0) {
      let i = limit - 1;
      while (i > 0 && compare(item, best[i - 1]) < 0) {
        best[i] = best[i - 1];
        i--;
      }
      best[i] = item;
    }
  }
  return best;
}
function topArtists(map: Map<number, ArtistCount>, limit = 3) {
  return topK(
    map.values(),
    limit,
    (a, b) => b.count - a.count || entityOrder(a.entity, b.entity),
  );
}

/** Rows and archive must be in source timestamp/id order. This never changes observations. */
export function buildInsights(
  archive: Observation[],
  rows: Observation[],
  local: (timestamp: number) => { day: string; hour: number },
  resolveTrack?: (row: Observation) => string,
  resolveArtist?: (row: Observation) => { key: string; name: string },
  excludedIds?: ReadonlySet<string>,
): ListeningInsights {
  // Credited names repeat heavily in a personal archive. Normalize each distinct
  // string once per calculation, keeping the exact existing identity semantics.
  const names = new Map<string, string>();
  const norm = (value: string) => {
    let normalized = names.get(value);
    if (normalized === undefined) {
      normalized = normalize(value);
      names.set(value, normalized);
    }
    return normalized;
  };
  const keyForTrack =
    resolveTrack ?? ((row: Observation) => trackKey(row, norm));

  interface ResolvedArtistInfo {
    isKnown: boolean;
    artistId: number;
    artistEntity: InsightEntity | null;
  }

  const artistIdByKey = new Map<string, number>();
  let nextArtistId = 1;
  const artistEntityById = new Map<number, InsightEntity>();
  const artistEntityBySpelling = new Map<string, InsightEntity>();

  const internArtist = (
    contentType: Observation['content_type'],
    artist: { key: string; name: string },
    isKnown: boolean,
  ): ResolvedArtistInfo => {
    const artistKey = `${contentType}\0${artist.key}`;
    let artistId = artistIdByKey.get(artistKey);
    if (artistId === undefined) {
      artistId = nextArtistId++;
      artistIdByKey.set(artistKey, artistId);
    }
    if (!isKnown) {
      return { isKnown: false, artistId, artistEntity: null };
    }
    const primary = artistEntityById.get(artistId);
    if (primary) {
      if (primary.name === artist.name) {
        return { isKnown: true, artistId, artistEntity: primary };
      }
      const spellingKey = `${artistKey}\0${artist.name}`;
      let variant = artistEntityBySpelling.get(spellingKey);
      if (!variant) {
        variant = {
          key: artist.key,
          name: artist.name,
          artist: artist.name,
          uri: null,
          content_type: contentType,
        };
        artistEntityBySpelling.set(spellingKey, variant);
      }
      return { isKnown: true, artistId, artistEntity: variant };
    }
    const created: InsightEntity = {
      key: artist.key,
      name: artist.name,
      artist: artist.name,
      uri: null,
      content_type: contentType,
    };
    artistEntityById.set(artistId, created);
    return { isKnown: true, artistId, artistEntity: created };
  };

  // Artist resolution depends strictly on (content_type, row.artist) both by
  // default and with artistResolver(db), so cache ResolvedArtistInfo per pair.
  const artistCache: Record<
    Observation['content_type'],
    Map<string, ResolvedArtistInfo>
  > = {
    music: new Map(),
    podcast: new Map(),
    audiobook: new Map(),
    unknown: new Map(),
  };
  const resolveArtistInfo = (row: Observation): ResolvedArtistInfo => {
    const byName = artistCache[row.content_type];
    let cached = byName.get(row.artist);
    if (!cached) {
      const normalized = norm(row.artist);
      const isKnown = !!normalized && normalized !== 'unidentified artist';
      const resolved = resolveArtist
        ? resolveArtist(row)
        : { key: normalized, name: row.artist };
      cached = internArtist(row.content_type, resolved, isKnown);
      byName.set(row.artist, cached);
    }
    return cached;
  };

  const trackIdByContentType: Record<
    Observation['content_type'],
    Map<string, number>
  > = {
    music: new Map(),
    podcast: new Map(),
    audiobook: new Map(),
    unknown: new Map(),
  };
  const trackIdByIntId: string[] = [];
  let nextTrackId = 0;
  const internTrackId = (row: Observation): number => {
    const trackId = keyForTrack(row);
    const byTrackId = trackIdByContentType[row.content_type];
    let intId = byTrackId.get(trackId);
    if (intId === undefined) {
      intId = nextTrackId++;
      byTrackId.set(trackId, intId);
      trackIdByIntId[intId] = trackId;
    }
    return intId;
  };

  const trackEntity = (row: Observation, trackId: string): InsightEntity => ({
    key: trackId,
    name: row.title,
    artist: row.artist,
    uri: row.uri ? trackId : null,
    content_type: row.content_type,
  });
  const addArtist = (
    map: Map<number, ArtistCount>,
    id: number,
    artistEntity: InsightEntity,
  ) => {
    const item = map.get(id);
    if (item) {
      item.count++;
    } else {
      map.set(id, { entity: artistEntity, count: 1 });
    }
  };
  const weekdays = new Map<string, number>();
  const weekdayFor = (day: string) => {
    let weekday = weekdays.get(day);
    if (weekday === undefined) {
      weekday = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
      weekdays.set(day, weekday);
    }
    return weekday;
  };
  const allSelected = archive === rows;
  let selected: Set<string> | null = null;
  let useCursor = false;
  if (!allSelected) {
    let cursor = 0;
    for (let i = 0; i < archive.length && cursor < rows.length; i++) {
      if (archive[i] === rows[cursor]) cursor++;
    }
    if (cursor === rows.length) {
      useCursor = true;
    } else {
      selected = new Set<string>();
      for (let i = 0; i < rows.length; i++) selected.add(rows[i].id);
    }
  }
  const heatmap = Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: 0,
    artists: new Map<number, ArtistCount>(),
  }));
  const dayparts = [
    { name: 'After midnight', hours: '00:00–05:59' },
    { name: 'Morning', hours: '06:00–11:59' },
    { name: 'Afternoon', hours: '12:00–17:59' },
    { name: 'Evening', hours: '18:00–23:59' },
  ].map((part) => ({
    ...part,
    count: 0,
    artists: new Map<number, ArtistCount>(),
  }));
  const artists = new Map<number, ArtistCount>();
  const trackCounts: number[] = [];
  const days = new Map<string, { count: number }>();
  type MonthEntry = {
    month: string;
    count: number;
    first_observed_tracks: number;
    first_observed_artists: number;
    artists: Map<number, ArtistCount>;
  };
  const months = new Map<string, MonthEntry>();
  const depth = new Map<
    number,
    {
      entity: InsightEntity;
      count: number;
      tracks: Map<number, { entity: InsightEntity; count: number }>;
      months: Set<string>;
      lastMonth: string;
    }
  >();
  let measuredEvents = 0;
  let measuredMs = 0;
  const patterns = createPatternCollector();
  let lastDay = '';
  let lastWeekday = 0;
  let lastDayCounter: { count: number } | null = null;
  let lastMonthKey = '';
  let lastMonth: MonthEntry | null = null;
  const rowTrackIntIds = new Int32Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const { day, hour } = local(row.occurred_at);
    const info = resolveArtistInfo(row);
    patterns.observe(
      row.content_type,
      info.artistEntity,
      day,
      hour,
      info.artistId,
    );
    if (day !== lastDay) {
      lastDay = day;
      lastWeekday = weekdayFor(day);
      let counter = days.get(day);
      if (!counter) {
        counter = { count: 0 };
        days.set(day, counter);
      }
      lastDayCounter = counter;
      const monthKey = day.slice(0, 7);
      if (monthKey !== lastMonthKey) {
        lastMonthKey = monthKey;
        let m = months.get(monthKey);
        if (!m) {
          m = {
            month: monthKey,
            count: 0,
            first_observed_tracks: 0,
            first_observed_artists: 0,
            artists: new Map<number, ArtistCount>(),
          };
          months.set(monthKey, m);
        }
        lastMonth = m;
      }
    }
    const cell = heatmap[lastWeekday * 24 + hour];
    cell.count++;
    const part = dayparts[Math.floor(hour / 6)];
    part.count++;
    const intId = internTrackId(row);
    rowTrackIntIds[r] = intId;
    trackCounts[intId] = (trackCounts[intId] || 0) + 1;
    lastDayCounter!.count++;
    lastMonth!.count++;
    if (row.ms_played !== null) {
      measuredEvents++;
      measuredMs += row.ms_played;
    }
    if (info.artistEntity) {
      const aid = info.artistId;
      const aEntity = info.artistEntity;
      addArtist(cell.artists, aid, aEntity);
      addArtist(part.artists, aid, aEntity);
      addArtist(artists, aid, aEntity);
      addArtist(lastMonth!.artists, aid, aEntity);
      let item = depth.get(aid);
      if (!item) {
        item = {
          entity: aEntity,
          count: 0,
          tracks: new Map<number, { entity: InsightEntity; count: number }>(),
          months: new Set<string>(),
          lastMonth: '',
        };
        depth.set(aid, item);
      }
      item.count++;
      if (lastMonthKey !== item.lastMonth) {
        item.months.add(lastMonthKey);
        item.lastMonth = lastMonthKey;
      }
      let track = item.tracks.get(intId);
      if (!track) {
        track = { entity: trackEntity(row, trackIdByIntId[intId]), count: 0 };
        item.tracks.set(intId, track);
      }
      track.count++;
    }
  }

  const seenArtists = new Set<number>();
  const lastTrack: (Observation | undefined)[] = [];
  const connections = new Map<
    number,
    DayTracker & {
      left: InsightEntity;
      right: InsightEntity;
      count: number;
    }
  >();
  const rediscoveries: ListeningInsights['rediscoveries'] = [];
  const compareRediscoveries = (
    a: ListeningInsights['rediscoveries'][number],
    b: ListeningInsights['rediscoveries'][number],
  ) =>
    b.gap_days - a.gap_days ||
    b.returned.localeCompare(a.returned) ||
    entityOrder(a.entity, b.entity);
  const runs: ListeningInsights['repeat_runs'] = [];
  let run: ListeningInsights['repeat_runs'][number] | null = null;
  let connectedTransitions = 0;
  let firstObservedTracks = 0;
  const flushRun = () => {
    if (run && run.count >= 2) runs.push(run);
    run = null;
  };
  let prevValid = false;
  let prevSelected = false;
  let prevWasInRows = false;
  let prevTrackIntId = -1;
  let prevArtistId = 0;
  let prevArtistEntity: InsightEntity | null = null;
  let pass2MonthKey = '';
  let pass2Month: MonthEntry | null = null;
  let rowCursor = 0;
  for (let i = 0; i < archive.length; i++) {
    const row = archive[i];
    let matchedRowIndex = -1;
    if (allSelected) {
      matchedRowIndex = i;
    } else if (
      useCursor &&
      rowCursor < rows.length &&
      row === rows[rowCursor]
    ) {
      matchedRowIndex = rowCursor++;
    }
    if (excludedIds?.has(row.id)) {
      flushRun();
      patterns.edge(null, null, '');
      prevValid = false;
      prevSelected = false;
      prevWasInRows = matchedRowIndex !== -1;
      prevTrackIntId = -1;
      prevArtistId = 0;
      prevArtistEntity = null;
      continue;
    }
    const intId =
      matchedRowIndex !== -1
        ? rowTrackIntIds[matchedRowIndex]
        : internTrackId(row);
    const info = resolveArtistInfo(row);
    const previousTrack = lastTrack[intId];
    const isSelected = selected ? selected.has(row.id) : matchedRowIndex !== -1;
    const artistEntity = isSelected ? info.artistEntity : null;
    if (isSelected) {
      const { day } = local(row.occurred_at);
      if (!pass2Month || !day.startsWith(pass2MonthKey)) {
        pass2MonthKey = day.slice(0, 7);
        pass2Month = months.get(pass2MonthKey)!;
      }
      if (!previousTrack) {
        pass2Month.first_observed_tracks++;
        firstObservedTracks++;
      } else if (row.occurred_at - previousTrack.occurred_at >= 30 * DAY) {
        const gapDays = Math.floor(
          (row.occurred_at - previousTrack.occurred_at) / DAY,
        );
        if (rediscoveries.length < 8 || gapDays >= rediscoveries[7].gap_days) {
          const candidate = {
            entity: trackEntity(row, trackIdByIntId[intId]),
            gap_days: gapDays,
            previous: local(previousTrack.occurred_at).day,
            returned: day,
          };
          if (rediscoveries.length < 8) {
            let idx = rediscoveries.length;
            while (
              idx > 0 &&
              compareRediscoveries(candidate, rediscoveries[idx - 1]) < 0
            ) {
              rediscoveries[idx] = rediscoveries[idx - 1];
              idx--;
            }
            rediscoveries[idx] = candidate;
          } else if (compareRediscoveries(candidate, rediscoveries[7]) < 0) {
            let idx = 7;
            while (
              idx > 0 &&
              compareRediscoveries(candidate, rediscoveries[idx - 1]) < 0
            ) {
              rediscoveries[idx] = rediscoveries[idx - 1];
              idx--;
            }
            rediscoveries[idx] = candidate;
          }
        }
      }
      if (info.isKnown && !seenArtists.has(info.artistId))
        pass2Month.first_observed_artists++;

      const previous = archive[i - 1];
      // Equal timestamps cannot establish order. Exclude edges touching either
      // member of a tied timestamp group, including its first/last boundary.
      const ordered =
        previous &&
        previous.occurred_at < row.occurred_at &&
        archive[i - 2]?.occurred_at !== previous.occurred_at &&
        archive[i + 1]?.occurred_at !== row.occurred_at;
      const adjacent =
        ordered &&
        (prevValid
          ? prevSelected
          : selected
            ? selected.has(previous.id)
            : prevWasInRows) &&
        row.content_type === previous.content_type &&
        row.timestamp_kind === previous.timestamp_kind &&
        row.occurred_at - previous.occurred_at <= NEARBY;
      if (adjacent) {
        let leftEntity = prevArtistEntity;
        let leftArtistId = prevArtistId;
        let leftTrackIntId = prevTrackIntId;
        if (!prevValid) {
          const prevInfo = resolveArtistInfo(previous);
          leftEntity = prevInfo.artistEntity;
          leftArtistId = prevInfo.artistId;
          leftTrackIntId = internTrackId(previous);
        }
        patterns.edge(
          leftEntity,
          artistEntity,
          day,
          leftArtistId,
          info.artistId,
        );
        if (artistEntity && leftEntity && leftArtistId !== info.artistId) {
          const leftFirst = leftEntity.key < artistEntity.key;
          const left = leftFirst ? leftEntity : artistEntity;
          const right = leftFirst ? artistEntity : leftEntity;
          const leftId = leftFirst ? leftArtistId : info.artistId;
          const rightId = leftFirst ? info.artistId : leftArtistId;
          const pairKey = leftId * 0x1000000 + rightId;
          const pair = connections.get(pairKey);
          if (pair) {
            pair.count++;
            recordDay(pair, day);
          } else {
            connections.set(pairKey, {
              left,
              right,
              count: 1,
              dayCount: 1,
              lastDay: day,
              prevDay: '',
            });
          }
          connectedTransitions++;
        }
        if (leftTrackIntId === intId) {
          if (!run)
            run = {
              entity: trackEntity(row, trackIdByIntId[intId]),
              count: 1,
              start: new Date(previous.occurred_at).toISOString(),
              end: new Date(previous.occurred_at).toISOString(),
            };
          run.count++;
          run.end = new Date(row.occurred_at).toISOString();
        } else {
          flushRun();
        }
      } else {
        patterns.edge(null, null, '');
        flushRun();
      }
    } else {
      flushRun();
      patterns.edge(null, null, '');
    }
    lastTrack[intId] = row;
    seenArtists.add(info.artistId);
    prevValid = true;
    prevSelected = isSelected;
    prevTrackIntId = intId;
    prevArtistId = info.artistId;
    prevArtistEntity = artistEntity;
  }
  flushRun();
  let busiestDay = '';
  let busiestCount = -1;
  for (const [day, counter] of days) {
    if (
      counter.count > busiestCount ||
      (counter.count === busiestCount && day.localeCompare(busiestDay) < 0)
    ) {
      busiestDay = day;
      busiestCount = counter.count;
    }
  }
  let uniqueTracks = 0;
  let singlePlayTracks = 0;
  for (let i = 0; i < trackCounts.length; i++) {
    const c = trackCounts[i];
    if (c > 0) {
      uniqueTracks++;
      if (c === 1) singlePlayTracks++;
    }
  }
  let knownArtistEvents = 0;
  for (const a of artists.values()) knownArtistEvents += a.count;
  return {
    patterns: patterns.finish(),
    totals: {
      events: rows.length,
      unique_tracks: uniqueTracks,
      repeat_events: rows.length - uniqueTracks,
      single_play_tracks: singlePlayTracks,
      known_artist_events: knownArtistEvents,
      top_five_artist_events: topArtists(artists, 5).reduce(
        (sum, a) => sum + a.count,
        0,
      ),
      measured_events: measuredEvents,
      average_measured_ms: measuredEvents ? measuredMs / measuredEvents : null,
      events_per_active_day: days.size ? rows.length / days.size : null,
      night_events: dayparts[0].count,
      first_observed_tracks: firstObservedTracks,
      busiest_day:
        busiestCount >= 0 ? { day: busiestDay, count: busiestCount } : null,
    },
    heatmap: heatmap.map((cell) => ({
      ...cell,
      artists: topArtists(cell.artists),
    })),
    dayparts: dayparts.map((part) => ({
      ...part,
      artists: topArtists(part.artists),
    })),
    connections: topK(
      connections.values(),
      12,
      (a, b) =>
        b.count - a.count ||
        distinctDays(b) - distinctDays(a) ||
        entityOrder(a.left, b.left) ||
        entityOrder(a.right, b.right),
    ).map((pair) => ({
      left: pair.left,
      right: pair.right,
      count: pair.count,
      days: distinctDays(pair),
    })),
    connected_transitions: connectedTransitions,
    repeat_runs: topK(
      runs,
      8,
      (a, b) =>
        b.count - a.count ||
        b.start.localeCompare(a.start) ||
        entityOrder(a.entity, b.entity),
    ),
    rediscoveries,
    months: [...months.values()]
      .map(({ artists: monthArtists, ...month }) => ({
        ...month,
        leader: topArtists(monthArtists, 1)[0] || null,
      }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    artist_depth: topK(
      (function* () {
        for (const artist of depth.values()) {
          if (artist.count < 5) continue;
          const top = topK(
            artist.tracks.values(),
            1,
            (a, b) => b.count - a.count || entityOrder(a.entity, b.entity),
          )[0];
          yield {
            entity: artist.entity,
            count: artist.count,
            unique_tracks: artist.tracks.size,
            active_months: artist.months.size,
            top_track: top.entity,
            top_track_count: top.count,
          };
        }
      })(),
      12,
      (a, b) =>
        b.unique_tracks - a.unique_tracks ||
        b.count - a.count ||
        entityOrder(a.entity, b.entity),
    ),
  };
}
