import type { ContentType, Observation } from '../shared/types';
import type {
  ArtistCount,
  InsightEntity,
  ListeningInsights,
} from '../shared/insights';
import { normalize } from './importer';
import {
  createPairDayTable,
  createPatternCollector,
  distinctDays,
  recordDay,
  topKIndices,
  type DayTracker,
} from './patterns';
import { topK } from './top-k';

const DAY = 86400000;
const NEARBY = 30 * 60000;
export const trackKey = (row: Observation, normalizeName = normalize) =>
  row.uri ||
  `local:${row.content_type}:${normalizeName(row.artist)}:${normalizeName(row.title)}`;
const entityOrder = (a: InsightEntity, b: InsightEntity) =>
  a.name.localeCompare(b.name) ||
  a.content_type.localeCompare(b.content_type) ||
  a.key.localeCompare(b.key);
function topArtistCounts(
  counts: Map<number, number>,
  limit: number,
  resolveEntity: (aid: number) => InsightEntity,
): ArtistCount[] {
  const bestIds: number[] = [];
  const bestCounts: number[] = [];
  for (const [aid, count] of counts) {
    let i = bestIds.length;
    if (i === limit) {
      const worstCount = bestCounts[limit - 1];
      if (count < worstCount) continue;
      if (
        count === worstCount &&
        !(
          entityOrder(resolveEntity(aid), resolveEntity(bestIds[limit - 1])) < 0
        )
      ) {
        continue;
      }
      i = limit - 1;
    }
    while (i > 0) {
      const prevCount = bestCounts[i - 1];
      if (count < prevCount) break;
      if (
        count === prevCount &&
        !(entityOrder(resolveEntity(aid), resolveEntity(bestIds[i - 1])) < 0)
      ) {
        break;
      }
      bestIds[i] = bestIds[i - 1];
      bestCounts[i] = prevCount;
      i--;
    }
    bestIds[i] = aid;
    bestCounts[i] = count;
  }
  const result = new Array<ArtistCount>(bestIds.length);
  for (let i = 0; i < bestIds.length; i++) {
    result[i] = { entity: resolveEntity(bestIds[i]), count: bestCounts[i] };
  }
  return result;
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
    isVariant: boolean;
  }

  const artistIdByKey = new Map<string, number>();
  let nextArtistId = 1;
  const artistEntityById: (InsightEntity | undefined)[] = [];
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
      return {
        isKnown: false,
        artistId,
        artistEntity: null,
        isVariant: false,
      };
    }
    const primary = artistEntityById[artistId];
    if (primary) {
      if (primary.name === artist.name) {
        return {
          isKnown: true,
          artistId,
          artistEntity: primary,
          isVariant: false,
        };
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
      return {
        isKnown: true,
        artistId,
        artistEntity: variant,
        isVariant: true,
      };
    }
    const created: InsightEntity = {
      key: artist.key,
      name: artist.name,
      artist: artist.name,
      uri: null,
      content_type: contentType,
    };
    artistEntityById[artistId] = created;
    return {
      isKnown: true,
      artistId,
      artistEntity: created,
      isVariant: false,
    };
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
    artists: new Map<number, number>(),
    variantEntities: null as Map<number, InsightEntity> | null,
  }));
  const dayparts = [
    { name: 'After midnight', hours: '00:00–05:59' },
    { name: 'Morning', hours: '06:00–11:59' },
    { name: 'Afternoon', hours: '12:00–17:59' },
    { name: 'Evening', hours: '18:00–23:59' },
  ].map((part) => ({
    ...part,
    count: 0,
  }));
  const daypartVariants: (Map<number, InsightEntity> | null)[] = [
    null,
    null,
    null,
    null,
  ];
  const trackCounts: number[] = [];
  const trackFirstRow: number[] = [];
  const days = new Map<string, { count: number }>();
  type MonthEntry = {
    month: string;
    count: number;
    first_observed_tracks: number;
    first_observed_artists: number;
    artistsByType: Record<ContentType, Map<number, number> | null>;
    variantEntities: Map<number, InsightEntity> | null;
  };
  const months = new Map<string, MonthEntry>();
  const sharedMonthsByType = new Map<
    ContentType,
    Map<string, Map<number, number>>
  >();
  interface DepthDetail extends DayTracker {
    aid: number;
    tracks: Map<number, number>;
  }
  const depthCount: number[] = [];
  const depthR0: number[] = [];
  const depthR1: number[] = [];
  const depthR2: number[] = [];
  const depthR3: number[] = [];
  const depthDetails: (DepthDetail | undefined)[] = [];
  const eligibleDepth: DepthDetail[] = [];
  let knownArtistEvents = 0;
  let measuredEvents = 0;
  let measuredMs = 0;
  const patterns = createPatternCollector({
    sharedMonths: sharedMonthsByType,
  });
  let lastDay = '';
  let lastWeekday = 0;
  let lastDayCounter: { count: number } | null = null;
  let lastMonthKey = '';
  let lastMonth: MonthEntry | null = null;
  const rowTrackIntIds = new Int32Array(rows.length);
  const rowDays = new Array<string>(rows.length);
  const rowArtistInfos = new Array<ResolvedArtistInfo>(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const { day, hour } = local(row.occurred_at);
    const info = resolveArtistInfo(row);
    rowDays[r] = day;
    rowArtistInfos[r] = info;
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
            artistsByType: {
              music: null,
              podcast: null,
              audiobook: null,
              unknown: null,
            },
            variantEntities: null,
          };
          months.set(monthKey, m);
        }
        lastMonth = m;
      }
    }
    const cell = heatmap[lastWeekday * 24 + hour];
    cell.count++;
    const dpIndex = (hour / 6) | 0;
    const part = dayparts[dpIndex];
    part.count++;
    const intId = internTrackId(row);
    rowTrackIntIds[r] = intId;
    const prevTrackCount = trackCounts[intId];
    if (prevTrackCount === undefined) {
      trackCounts[intId] = 1;
      trackFirstRow[intId] = r;
    } else {
      trackCounts[intId] = prevTrackCount + 1;
    }
    lastDayCounter!.count++;
    lastMonth!.count++;
    if (row.ms_played !== null) {
      measuredEvents++;
      measuredMs += row.ms_played;
    }
    if (info.artistEntity) {
      knownArtistEvents++;
      const aid = info.artistId;
      const aEntity = info.artistEntity;
      if (info.isVariant) {
        let dpVariants = daypartVariants[dpIndex];
        if (!dpVariants || !dpVariants.has(aid)) {
          let alreadyInDaypart = false;
          for (let w = 0; w < 7 && !alreadyInDaypart; w++) {
            const base = w * 24 + dpIndex * 6;
            for (let h = 0; h < 6; h++) {
              if (heatmap[base + h].artists.has(aid)) {
                alreadyInDaypart = true;
                break;
              }
            }
          }
          if (!dpVariants) {
            dpVariants = new Map();
            daypartVariants[dpIndex] = dpVariants;
          }
          dpVariants.set(
            aid,
            alreadyInDaypart ? artistEntityById[aid]! : aEntity,
          );
        }
      }
      const prevCellCount = cell.artists.get(aid);
      if (prevCellCount !== undefined) {
        cell.artists.set(aid, prevCellCount + 1);
      } else {
        cell.artists.set(aid, 1);
        if (info.isVariant) {
          if (!cell.variantEntities) cell.variantEntities = new Map();
          cell.variantEntities.set(aid, aEntity);
        }
      }
      let monthTypeArtists = lastMonth!.artistsByType[row.content_type];
      if (!monthTypeArtists) {
        monthTypeArtists = new Map<number, number>();
        lastMonth!.artistsByType[row.content_type] = monthTypeArtists;
        let typeMonths = sharedMonthsByType.get(row.content_type);
        if (!typeMonths) {
          typeMonths = new Map<string, Map<number, number>>();
          sharedMonthsByType.set(row.content_type, typeMonths);
        }
        typeMonths.set(lastMonthKey, monthTypeArtists);
      }
      const prevMonthCount = monthTypeArtists.get(aid);
      if (prevMonthCount !== undefined) {
        monthTypeArtists.set(aid, prevMonthCount + 1);
      } else {
        monthTypeArtists.set(aid, 1);
        if (info.isVariant) {
          if (!lastMonth!.variantEntities) {
            lastMonth!.variantEntities = new Map();
          }
          lastMonth!.variantEntities.set(aid, aEntity);
        }
      }
      const nextDepthCount = (depthCount[aid] ?? 0) + 1;
      depthCount[aid] = nextDepthCount;
      if (nextDepthCount === 1) {
        depthR0[aid] = r;
      } else if (nextDepthCount === 2) {
        depthR1[aid] = r;
      } else if (nextDepthCount === 3) {
        depthR2[aid] = r;
      } else if (nextDepthCount === 4) {
        depthR3[aid] = r;
      } else if (nextDepthCount === 5) {
        const tracks = new Map<number, number>();
        const detail: DepthDetail = {
          aid,
          tracks,
          dayCount: 0,
          lastDay: '',
          prevDay: '',
        };
        const r0 = depthR0[aid];
        const r1 = depthR1[aid];
        const r2 = depthR2[aid];
        const r3 = depthR3[aid];
        const t0 = rowTrackIntIds[r0];
        tracks.set(t0, (tracks.get(t0) ?? 0) + 1);
        recordDay(detail, rowDays[r0].slice(0, 7));
        const t1 = rowTrackIntIds[r1];
        tracks.set(t1, (tracks.get(t1) ?? 0) + 1);
        recordDay(detail, rowDays[r1].slice(0, 7));
        const t2 = rowTrackIntIds[r2];
        tracks.set(t2, (tracks.get(t2) ?? 0) + 1);
        recordDay(detail, rowDays[r2].slice(0, 7));
        const t3 = rowTrackIntIds[r3];
        tracks.set(t3, (tracks.get(t3) ?? 0) + 1);
        recordDay(detail, rowDays[r3].slice(0, 7));
        tracks.set(intId, (tracks.get(intId) ?? 0) + 1);
        recordDay(detail, lastMonthKey);
        depthDetails[aid] = detail;
        eligibleDepth.push(detail);
      } else {
        const detail = depthDetails[aid]!;
        detail.tracks.set(intId, (detail.tracks.get(intId) ?? 0) + 1);
        recordDay(detail, lastMonthKey);
      }
    }
  }

  const seenArtists = new Set<number>();
  const lastTrack: (Observation | undefined)[] = [];
  const connections = createPairDayTable();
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
    const info =
      matchedRowIndex !== -1
        ? rowArtistInfos[matchedRowIndex]
        : resolveArtistInfo(row);
    const previousTrack = lastTrack[intId];
    const isSelected = selected ? selected.has(row.id) : matchedRowIndex !== -1;
    const artistEntity = isSelected ? info.artistEntity : null;
    if (isSelected) {
      const day =
        matchedRowIndex !== -1
          ? rowDays[matchedRowIndex]
          : local(row.occurred_at).day;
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
          const leftVariant = left === artistEntityById[leftId] ? null : left;
          const rightVariant =
            right === artistEntityById[rightId] ? null : right;
          connections.record(
            pairKey,
            leftId,
            rightId,
            day,
            leftVariant,
            rightVariant,
          );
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
  const topFiveCounts: number[] = [];
  for (let aid = 1; aid < nextArtistId; aid++) {
    const c = depthCount[aid];
    if (!c) continue;
    let i = topFiveCounts.length;
    if (i === 5) {
      if (c <= topFiveCounts[4]) continue;
      i = 4;
    }
    while (i > 0 && c > topFiveCounts[i - 1]) {
      topFiveCounts[i] = topFiveCounts[i - 1];
      i--;
    }
    topFiveCounts[i] = c;
  }
  let topFiveArtistEvents = 0;
  for (let i = 0; i < topFiveCounts.length; i++) {
    topFiveArtistEvents += topFiveCounts[i];
  }
  const resolveConnLeft = (idx: number) =>
    connections.firstVariant(idx) ??
    artistEntityById[connections.firstIds[idx]]!;
  const resolveConnRight = (idx: number) =>
    connections.secondVariant(idx) ??
    artistEntityById[connections.secondIds[idx]]!;
  const resolveTrackForArtist = (aid: number, tid: number): InsightEntity => {
    let firstRow = trackFirstRow[tid];
    if (rowArtistInfos[firstRow].artistId !== aid) {
      for (let r = firstRow + 1; r < rows.length; r++) {
        if (rowTrackIntIds[r] === tid && rowArtistInfos[r].artistId === aid) {
          firstRow = r;
          break;
        }
      }
    }
    return trackEntity(rows[firstRow], trackIdByIntId[tid]);
  };
  const leaderForMonth = (month: MonthEntry): ArtistCount | null => {
    let bestAid = 0;
    let bestCount = 0;
    let bestEntity: InsightEntity | null = null;
    const resolve = (aid: number) =>
      month.variantEntities?.get(aid) ?? artistEntityById[aid]!;
    for (const typeMap of [
      month.artistsByType.music,
      month.artistsByType.podcast,
      month.artistsByType.audiobook,
      month.artistsByType.unknown,
    ]) {
      if (!typeMap) continue;
      for (const [aid, count] of typeMap) {
        if (count > bestCount) {
          bestAid = aid;
          bestCount = count;
          bestEntity = null;
        } else if (count === bestCount) {
          if (!bestEntity) bestEntity = resolve(bestAid);
          const candidate = resolve(aid);
          if (entityOrder(candidate, bestEntity) < 0) {
            bestAid = aid;
            bestEntity = candidate;
          }
        }
      }
    }
    if (bestAid === 0) return null;
    return { entity: bestEntity ?? resolve(bestAid), count: bestCount };
  };
  return {
    patterns: patterns.finish(),
    totals: {
      events: rows.length,
      unique_tracks: uniqueTracks,
      repeat_events: rows.length - uniqueTracks,
      single_play_tracks: singlePlayTracks,
      known_artist_events: knownArtistEvents,
      top_five_artist_events: topFiveArtistEvents,
      measured_events: measuredEvents,
      average_measured_ms: measuredEvents ? measuredMs / measuredEvents : null,
      events_per_active_day: days.size ? rows.length / days.size : null,
      night_events: dayparts[0].count,
      first_observed_tracks: firstObservedTracks,
      busiest_day:
        busiestCount >= 0 ? { day: busiestDay, count: busiestCount } : null,
    },
    heatmap: heatmap.map((cell) => {
      const variants = cell.variantEntities;
      const resolve = variants
        ? (aid: number) => variants.get(aid) ?? artistEntityById[aid]!
        : (aid: number) => artistEntityById[aid]!;
      return {
        weekday: cell.weekday,
        hour: cell.hour,
        count: cell.count,
        artists: topArtistCounts(cell.artists, 3, resolve),
      };
    }),
    dayparts: dayparts.map((part, partIndex) => {
      const partArtists = new Map<number, number>();
      for (let weekday = 0; weekday < 7; weekday++) {
        const base = weekday * 24 + partIndex * 6;
        for (let h = 0; h < 6; h++) {
          for (const [aid, count] of heatmap[base + h].artists) {
            partArtists.set(aid, (partArtists.get(aid) ?? 0) + count);
          }
        }
      }
      const dpVariants = daypartVariants[partIndex];
      const resolve = dpVariants
        ? (aid: number) => dpVariants.get(aid) ?? artistEntityById[aid]!
        : (aid: number) => artistEntityById[aid]!;
      return {
        ...part,
        artists: topArtistCounts(partArtists, 3, resolve),
      };
    }),
    connections: topKIndices(
      connections.size,
      12,
      (a, b) =>
        connections.counts[b] - connections.counts[a] ||
        connections.distinctDays(b) - connections.distinctDays(a) ||
        entityOrder(resolveConnLeft(a), resolveConnLeft(b)) ||
        entityOrder(resolveConnRight(a), resolveConnRight(b)),
    ).map((idx) => ({
      left: resolveConnLeft(idx),
      right: resolveConnRight(idx),
      count: connections.counts[idx],
      days: connections.distinctDays(idx),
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
      .map((month) => ({
        month: month.month,
        count: month.count,
        first_observed_tracks: month.first_observed_tracks,
        first_observed_artists: month.first_observed_artists,
        leader: leaderForMonth(month),
      }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    artist_depth: topK(
      eligibleDepth,
      12,
      (a, b) =>
        b.tracks.size - a.tracks.size ||
        depthCount[b.aid] - depthCount[a.aid] ||
        entityOrder(artistEntityById[a.aid]!, artistEntityById[b.aid]!),
    ).map((detail) => {
      let topTrackId = -1;
      let topTrackCount = -1;
      let topTrackEntity: InsightEntity | null = null;
      for (const [tid, tCount] of detail.tracks) {
        if (tCount > topTrackCount) {
          topTrackCount = tCount;
          topTrackId = tid;
          topTrackEntity = null;
        } else if (tCount === topTrackCount) {
          if (!topTrackEntity) {
            topTrackEntity = resolveTrackForArtist(detail.aid, topTrackId);
          }
          const candidateEntity = resolveTrackForArtist(detail.aid, tid);
          if (entityOrder(candidateEntity, topTrackEntity) < 0) {
            topTrackId = tid;
            topTrackEntity = candidateEntity;
          }
        }
      }
      return {
        entity: artistEntityById[detail.aid]!,
        count: depthCount[detail.aid],
        unique_tracks: detail.tracks.size,
        active_months: distinctDays(detail),
        top_track:
          topTrackEntity ?? resolveTrackForArtist(detail.aid, topTrackId),
        top_track_count: topTrackCount,
      };
    }),
  };
}
