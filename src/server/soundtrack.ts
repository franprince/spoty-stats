import { isRecord } from '../shared/guards';
import { soundtrackLanguages, soundtrackThemes } from '../shared/soundtrack';
import type { Database } from 'bun:sqlite';
import type {
  SoundtrackArtist,
  SoundtrackBounds,
  SoundtrackData,
  SoundtrackOptions,
  SoundtrackSetup,
  SoundtrackStep,
} from '../shared/soundtrack';
import type { Observation } from '../shared/types';
import { sharedCalendar } from './analytics';
import { readReconciliationCounts } from './analytics/coverage';
import {
  artistProfileMap,
  artistResolver,
  exportArtistSettings,
} from './artists';
import { createCatalog } from './catalog';
import { genreAllocator, unknownGenre } from './genre-attribution';
import { readRevisionState, readState } from './database';
import { exclusionMatcher, listExclusions } from './exclusions';
import {
  buildNeighborIntervals,
  needsNeighborIntervalForSkip,
  skippedMusicEventIds,
  statisticalEvents,
} from './activity-estimates';

export class SoundtrackValidationError extends Error {}

type StatisticalEvent = ReturnType<typeof statisticalEvents>[number];
type SoundtrackEvent = Pick<
  Observation,
  'content_type' | 'occurred_at' | 'title' | 'artist' | 'uri'
>;
type PreviewMusicEvent = Pick<
  Observation,
  'content_type' | 'occurred_at' | 'title' | 'artist' | 'uri' | 'ms_played'
>;

export type SoundtrackSetupOptions = {
  statisticalEvents?: () => readonly SoundtrackEvent[];
  catalog?: ReturnType<typeof createCatalog>;
};

export type SoundtrackPreviewContext = {
  build: (input: unknown) => { data: SoundtrackData; exclusions: string };
  reset: () => void;
};

function timezone(value: unknown): string {
  if (typeof value !== 'string')
    throw new SoundtrackValidationError('Choose a valid timezone.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
  } catch {
    throw new SoundtrackValidationError('Choose a valid timezone.');
  }
  return value;
}
function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
function musicEvents(db: Database): StatisticalEvent[] {
  return statisticalEvents(db).filter(
    (event) => event.content_type === 'music',
  );
}
function boundsFromMusic(
  db: Database,
  tz: string,
  events: readonly Pick<Observation, 'occurred_at'>[],
  revision?: number,
): SoundtrackBounds {
  const first = events[0]?.occurred_at ?? null;
  const last = events.at(-1)?.occurred_at ?? null;
  const local = sharedCalendar(tz);
  return {
    revision: revision ?? Number(readState(db, 'revision')),
    timezone: tz,
    first: first === null ? null : new Date(first).toISOString(),
    last: last === null ? null : new Date(last).toISOString(),
    from: first === null ? null : local(first).day,
    to: last === null ? null : local(last).day,
  };
}
export function soundtrackOptions(
  input: unknown,
  bounds: SoundtrackBounds,
): SoundtrackOptions {
  if (!isRecord(input))
    throw new SoundtrackValidationError('Video options are required.');
  const value = input;
  if (
    Object.keys(value).some(
      (k) =>
        ![
          'period',
          'from',
          'to',
          'timezone',
          'mode',
          'metric',
          'top',
          'seconds',
          'theme',
          'title',
          'language',
          'exclude_genres',
          'exclude_artists',
        ].includes(k),
    )
  )
    throw new SoundtrackValidationError('Unknown video option.');
  if (!bounds.from || !bounds.to)
    throw new SoundtrackValidationError(
      'Import music history before creating a video.',
    );
  if (
    ['period', 'mode', 'metric', 'theme'].some(
      (key) => typeof value[key] !== 'string',
    ) ||
    !['full', 'custom'].includes(String(value.period)) ||
    !['rolling', 'year', 'cumulative'].includes(String(value.mode)) ||
    !['hours', 'events'].includes(String(value.metric)) ||
    ![5, 7, 10].includes(Number(value.top)) ||
    typeof value.top !== 'number' ||
    !Number.isInteger(value.seconds) ||
    Number(value.seconds) < 15 ||
    Number(value.seconds) > 90 ||
    !Object.hasOwn(soundtrackThemes, String(value.theme)) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.length > 70 ||
    [...value.title].some((c) => c.charCodeAt(0) < 32)
  )
    throw new SoundtrackValidationError(
      'Choose a ranking mode, metric, 5/7/10 artists, a 15–90 second duration, theme and title (up to 70 characters).',
    );
  const language = value.language ?? 'en';
  if (
    typeof language !== 'string' ||
    !Object.hasOwn(soundtrackLanguages, language)
  )
    throw new SoundtrackValidationError(
      'Choose English or Spanish for the video.',
    );
  const [excluded, excludedArtists] = [
    value.exclude_genres ?? [],
    value.exclude_artists ?? [],
  ];
  for (const list of [excluded, excludedArtists])
    if (
      !Array.isArray(list) ||
      list.length > 50 ||
      list.some(
        (item) => typeof item !== 'string' || !item.trim() || item.length > 200,
      )
    )
      throw new SoundtrackValidationError(
        'Exclude at most 50 genres and 50 artists, each up to 200 characters long.',
      );
  if (timezone(value.timezone) !== bounds.timezone)
    throw new SoundtrackValidationError(
      'Video timezone does not match its bounds.',
    );
  const from = value.period === 'full' ? bounds.from : value.from;
  const to = value.period === 'full' ? bounds.to : value.to;
  if (
    !validDate(from) ||
    !validDate(to) ||
    from > to ||
    from < bounds.from ||
    to > bounds.to
  )
    throw new SoundtrackValidationError(
      `Choose dates between ${bounds.from} and ${bounds.to}, with the start on or before the end.`,
    );
  return {
    period: value.period as SoundtrackOptions['period'],
    from,
    to,
    timezone: bounds.timezone,
    mode: value.mode as SoundtrackOptions['mode'],
    metric: value.metric as SoundtrackOptions['metric'],
    top: value.top as SoundtrackOptions['top'],
    seconds: Number(value.seconds),
    theme: value.theme as SoundtrackOptions['theme'],
    title: value.title.trim(),
    language: language as SoundtrackOptions['language'],
    exclude_genres: [
      ...new Set(
        (excluded as string[]).map((genre) => genre.trim().toLocaleLowerCase()),
      ),
    ].sort(),
    exclude_artists: [...new Set(excludedArtists as string[])].sort(),
  };
}
/** The genres of one counted music listen, by the Genres ranking's allocation. */
function genreReader(
  db: Database,
  catalog = createCatalog(db),
  profiles?: Map<string, string>,
  resolveArtist?: ReturnType<typeof artistResolver>,
) {
  const allocate = genreAllocator(
    catalog,
    profiles ??
      new Map(
        exportArtistSettings(db).artist_profiles.map((profile) => [
          profile.artist_key,
          profile.artist_id,
        ]),
      ),
  );
  const artistFor = resolveArtist ?? artistResolver(db);
  return (
    row: Pick<Observation, 'content_type' | 'title' | 'artist' | 'uri'>,
    artist = artistFor(row),
  ) => [...allocate(row, artist).keys()];
}
type Choices = Pick<SoundtrackSetup, 'genres' | 'artists'>;
const choiceLists = new WeakMap<Database, { stamp: string } & Choices>();
/**
 * What the studio offers to exclude: every known genre among the counted
 * music listens, in alphabetical order, and the 500 most played artists.
 * The studio asks on every poll, so the lists are kept until the archive or
 * the catalog changes.
 */
function choicesFromMusic(
  db: Database,
  music: readonly SoundtrackEvent[],
  catalog?: ReturnType<typeof createCatalog>,
): Choices {
  const stamp = [
    readState(db, 'revision'),
    readState(db, 'catalog_revision'),
  ].join(':');
  const kept = choiceLists.get(db);
  if (kept?.stamp === stamp)
    return { genres: kept.genres, artists: kept.artists };
  const genresOf = genreReader(db, catalog);
  const artistFor = artistResolver(db);
  const genres = new Set<string>();
  const plays = new Map<string, { key: string; name: string; count: number }>();
  for (const row of music) {
    const artist = artistFor(row);
    for (const genre of genresOf(row, artist)) genres.add(genre);
    const item = plays.get(artist.key) ?? { ...artist, count: 0 };
    item.count++;
    plays.set(artist.key, item);
  }
  genres.delete(unknownGenre);
  const choices = {
    genres: [...genres].sort((a, b) => a.localeCompare(b)),
    artists: [...plays.values()]
      .sort((a, b) => b.count - a.count || compare(a.key, b.key))
      .slice(0, 500)
      .map(({ key, name }) => ({ key, name })),
  };
  choiceLists.set(db, { stamp, ...choices });
  return choices;
}
/** Compute both bounds and choice lists from a single statisticalEvents pass. */
export function soundtrackSetup(
  db: Database,
  zone: unknown,
  options: SoundtrackSetupOptions = {},
): SoundtrackSetup {
  const tz = timezone(zone);
  const loadStatisticalEvents =
    options.statisticalEvents ?? (() => statisticalEvents(db));
  const music = loadStatisticalEvents().filter(
    (event) => event.content_type === 'music',
  );
  return {
    ...boundsFromMusic(db, tz, music),
    ...choicesFromMusic(db, music, options.catalog),
  };
}
const monthEnd = (day: string) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
const nextDay = (day: string) =>
  new Date(Date.parse(day + 'T12:00:00Z') + 86400000)
    .toISOString()
    .slice(0, 10);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type ResolvedPreviewState = {
  revision: number;
  music: readonly PreviewMusicEvent[];
  artistFor: ReturnType<typeof artistResolver>;
  artistProfiles: Map<string, string>;
  getCatalog: () => ReturnType<typeof createCatalog>;
};

function computeSoundtrack(
  db: Database,
  input: unknown,
  resolved?: ResolvedPreviewState,
): SoundtrackData {
  const tz = timezone((input as Record<string, unknown> | null)?.timezone);
  const music: readonly PreviewMusicEvent[] = resolved
    ? resolved.music
    : musicEvents(db);
  const bounds = boundsFromMusic(db, tz, music, resolved?.revision);
  const options = soundtrackOptions(input, bounds);
  const local = sharedCalendar(options.timezone);
  const artistFor = resolved ? resolved.artistFor : artistResolver(db);
  const excluded = new Set(options.exclude_genres);
  const dropped = new Set(options.exclude_artists);
  const genresOf = excluded.size
    ? genreReader(
        db,
        resolved ? resolved.getCatalog() : undefined,
        resolved?.artistProfiles,
        artistFor,
      )
    : null;
  const hasExcludedGenre = (
    row: PreviewMusicEvent,
    artist: { key: string; name: string },
  ) => Boolean(genresOf?.(row, artist).some((genre) => excluded.has(genre)));
  const fromBound = Date.parse(options.from) - 86400000;
  const toBound = Date.parse(options.to) + 2 * 86400000;

  type FilteredRow = {
    day: string;
    artistId: number;
    ms: number | null;
  };
  const artistIdByKey = new Map<string, number>();
  const artistKeys: string[] = [];
  const artistNames: string[] = [];
  function registerArtist(artist: { key: string; name: string }): number {
    let id = artistIdByKey.get(artist.key);
    if (id === undefined) {
      id = artistKeys.length;
      artistIdByKey.set(artist.key, id);
      artistKeys.push(artist.key);
      artistNames.push(artist.name);
    }
    return id;
  }

  const rows: FilteredRow[] = [];
  let totalUnknown = 0;
  let measuredMs = 0;

  if (genresOf) {
    // An artist mostly heard in an excluded genre leaves the race whole, so
    // a few listens the catalog could not place do not keep them in it.
    const tally = new Map<string, [listens: number, excluded: number]>();
    const candidates: {
      day: string;
      artist: { key: string; name: string };
      ms: number | null;
    }[] = [];
    for (const row of music) {
      const artist = artistFor(row);
      const counts = tally.get(artist.key) ?? [0, 0];
      counts[0]++;
      const isExcluded = hasExcludedGenre(row, artist);
      if (isExcluded) counts[1]++;
      tally.set(artist.key, counts);
      if (
        !isExcluded &&
        !dropped.has(artist.key) &&
        row.occurred_at >= fromBound &&
        row.occurred_at < toBound
      ) {
        const day = local(row.occurred_at).day;
        if (day >= options.from && day <= options.to)
          candidates.push({ day, artist, ms: row.ms_played });
      }
    }
    for (const [key, [listens, hits]] of tally)
      if (hits * 2 > listens) dropped.add(key);
    for (const candidate of candidates) {
      if (dropped.has(candidate.artist.key)) continue;
      rows.push({
        day: candidate.day,
        artistId: registerArtist(candidate.artist),
        ms: candidate.ms,
      });
      if (candidate.ms === null) totalUnknown++;
      else measuredMs += candidate.ms;
    }
  } else {
    for (const row of music) {
      if (row.occurred_at < fromBound || row.occurred_at >= toBound) continue;
      const artist = artistFor(row);
      if (dropped.has(artist.key)) continue;
      const day = local(row.occurred_at).day;
      if (day < options.from || day > options.to) continue;
      rows.push({
        day,
        artistId: registerArtist(artist),
        ms: row.ms_played,
      });
      if (row.ms_played === null) totalUnknown++;
      else measuredMs += row.ms_played;
    }
  }

  if (!rows.length)
    throw new SoundtrackValidationError(
      'No music records in this period. Choose a different period.',
    );
  const dates = new Set([options.from]);
  for (
    let day = options.from;
    day <= options.to;
    day = nextDay(monthEnd(day))
  ) {
    dates.add(monthEnd(day) < options.to ? monthEnd(day) : options.to);
    if (dates.size > 2400)
      throw new SoundtrackValidationError(
        'The video period must cover at most 200 years.',
      );
  }

  const artistCount = artistKeys.length;
  const rowCount = rows.length;
  const isEvents = options.metric === 'events';
  const rowArtistId = new Int32Array(rowCount);
  const rowDelta = new Float64Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    rowArtistId[i] = rows[i].artistId;
    rowDelta[i] = isEvents ? 1 : (rows[i].ms ?? 0) / 3600000;
  }

  const values = new Float64Array(artistCount);
  const counts = new Int32Array(artistCount);
  const activeIds = new Int32Array(artistCount);
  const activePos = new Int32Array(artistCount);
  let activeLen = 0;

  const topLimit = options.top + 1;
  let right = 0,
    left = 0,
    events = 0,
    unknown = 0;

  function updateAccumulated(index: number, direction: number) {
    const id = rowArtistId[index];
    const prevCount = counts[id];
    const nextCount = prevCount + direction;
    if (prevCount === 0) {
      activePos[id] = activeLen;
      activeIds[activeLen++] = id;
      values[id] = direction * rowDelta[index];
    } else if (nextCount === 0) {
      const pos = activePos[id];
      const last = activeIds[--activeLen];
      activeIds[pos] = last;
      activePos[last] = pos;
      values[id] = 0;
    } else {
      values[id] += direction * rowDelta[index];
    }
    counts[id] = nextCount;
  }

  function apply(index: number, direction: number) {
    events += direction;
    if (rows[index].ms === null) unknown += direction;
    updateAccumulated(index, direction);
  }

  const stepCount = dates.size;
  const stepMeta: Omit<SoundtrackStep, 'artists'>[] = [];
  const stepLeft = new Int32Array(stepCount);
  const stepRight = new Int32Array(stepCount);
  const stepTopIds: number[][] = [];
  const stepTops: SoundtrackArtist[][] = [];

  const topIdsBuf = new Int32Array(topLimit);
  const topValsBuf = new Float64Array(topLimit);

  // Pass 1: advance the sliding window and extract only the top (options.top + 1)
  // active artists per step using an insertion-sorted buffer.
  let stepIndex = 0;
  for (const date of dates) {
    let start = options.from;
    let naturalStart = start;
    if (options.mode === 'year') naturalStart = date.slice(0, 4) + '-01-01';
    if (options.mode === 'rolling')
      naturalStart = new Date(
        Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 12, 1),
      )
        .toISOString()
        .slice(0, 10);
    if (naturalStart > start) start = naturalStart;
    const previousRight = right;
    while (right < rowCount && rows[right].day <= date) apply(right++, 1);
    while (left < right && rows[left].day < start) apply(left++, -1);
    stepLeft[stepIndex] = left;
    stepRight[stepIndex] = right;
    stepMeta.push({
      date,
      from: start,
      events,
      new_events: right - previousRight,
      unknown_events: unknown,
      partial: naturalStart < options.from || date !== monthEnd(date),
    });

    let topLen = 0;
    for (let a = 0; a < activeLen; a++) {
      const id = activeIds[a];
      const value = values[id];
      if (value <= 1e-10) continue;
      if (topLen === topLimit) {
        const lastVal = topValsBuf[topLimit - 1];
        if (value < lastVal) continue;
        if (
          value === lastVal &&
          artistKeys[id] > artistKeys[topIdsBuf[topLimit - 1]]
        )
          continue;
      }
      let pos = topLen < topLimit ? topLen++ : topLimit - 1;
      const key = artistKeys[id];
      while (pos > 0) {
        const prevVal = topValsBuf[pos - 1];
        if (prevVal > value) break;
        if (prevVal === value && artistKeys[topIdsBuf[pos - 1]] < key) break;
        topValsBuf[pos] = prevVal;
        topIdsBuf[pos] = topIdsBuf[pos - 1];
        pos--;
      }
      topValsBuf[pos] = value;
      topIdsBuf[pos] = id;
    }

    const ids: number[] = new Array(topLen);
    const top: SoundtrackArtist[] = new Array(topLen);
    for (let rank = 0; rank < topLen; rank++) {
      const id = topIdsBuf[rank];
      ids[rank] = id;
      top[rank] = {
        key: artistKeys[id],
        name: artistNames[id],
        value: topValsBuf[rank],
        rank,
      };
    }
    stepTopIds.push(ids);
    stepTops.push(top);
    stepIndex++;
  }

  // Retain exact values and ranks for every artist entering/leaving the visible
  // rows across adjacent steps without sorting discarded artists.
  let needsPass2 = false;
  const extraIdsByStep: (number[] | null)[] = new Array(stepCount);
  for (let i = 0; i < stepCount; i++) {
    const own = stepTopIds[i];
    let extras: number[] | null = null;
    if (i > 0) {
      const prev = stepTopIds[i - 1];
      for (let j = 0; j < prev.length; j++) {
        const id = prev[j];
        if (!own.includes(id)) {
          extras ??= [];
          extras.push(id);
        }
      }
    }
    if (i + 1 < stepCount) {
      const next = stepTopIds[i + 1];
      for (let j = 0; j < next.length; j++) {
        const id = next[j];
        if (!own.includes(id) && (!extras || !extras.includes(id))) {
          extras ??= [];
          extras.push(id);
        }
      }
    }
    if (extras) {
      extraIdsByStep[i] = extras;
      needsPass2 = true;
    } else {
      extraIdsByStep[i] = null;
    }
  }

  // Pass 2: replay the sliding window to recorded boundaries and resolve exact
  // ranks for any active neighbor artists outside that step's top-k.
  if (needsPass2) {
    values.fill(0);
    counts.fill(0);
    activeLen = 0;
    right = 0;
    left = 0;
    for (let i = 0; i < stepCount; i++) {
      const targetRight = stepRight[i];
      const targetLeft = stepLeft[i];
      while (right < targetRight) updateAccumulated(right++, 1);
      while (left < targetLeft) updateAccumulated(left++, -1);
      const extras = extraIdsByStep[i];
      if (!extras) continue;
      const activeExtras: SoundtrackArtist[] = [];
      for (let j = 0; j < extras.length; j++) {
        const id = extras[j];
        if (counts[id] > 0) {
          const val = values[id];
          if (val > 1e-10) {
            activeExtras.push({
              key: artistKeys[id],
              name: artistNames[id],
              value: val,
              rank: 0,
            });
          }
        }
      }
      const extraCount = activeExtras.length;
      if (!extraCount) continue;
      for (let a = 0; a < activeLen; a++) {
        const id = activeIds[a];
        const v = values[id];
        if (v <= 1e-10) continue;
        for (let e = 0; e < extraCount; e++) {
          const extra = activeExtras[e];
          if (
            v > extra.value ||
            (v === extra.value && artistKeys[id] < extra.key)
          )
            extra.rank++;
        }
      }
      activeExtras.sort((a, b) => a.rank - b.rank);
      stepTops[i].push(...activeExtras);
    }
  }

  const steps: SoundtrackStep[] = stepMeta.map((meta, i) => ({
    ...meta,
    artists: stepTops[i],
  }));
  return {
    revision: bounds.revision,
    bounds,
    options,
    events: rows.length,
    unknown_events: totalUnknown,
    measured_ms: measuredMs,
    steps,
  };
}

type PreviewCacheState = {
  revisionKey: string | null;
  revision: number;
  music: PreviewMusicEvent[];
  artistFor: ReturnType<typeof artistResolver> | null;
  artistProfiles: Map<string, string> | null;
  exclusions: string;
  catalogLineage: string | null;
  catalog: ReturnType<typeof createCatalog> | null;
};

function emptyPreviewCacheState(): PreviewCacheState {
  return {
    revisionKey: null,
    revision: 0,
    music: [],
    artistFor: null,
    artistProfiles: null,
    exclusions: '[]',
    catalogLineage: null,
    catalog: null,
  };
}

function loadPreviewMusicEvents(
  db: Database,
  exclusionsList: ReturnType<typeof listExclusions>,
): PreviewMusicEvent[] {
  const { reconciled, review } = readReconciliationCounts(db);
  const hasReconciliation = reconciled + review > 0;
  const events = db
    .query<StatisticalEvent, []>(
      hasReconciliation
        ? 'SELECT id,source,content_type,occurred_at,timestamp_kind,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id'
        : 'SELECT id,source,content_type,occurred_at,timestamp_kind,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM observations ORDER BY occurred_at,id',
    )
    .all();
  const intervals = events.some(needsNeighborIntervalForSkip)
    ? buildNeighborIntervals(events)
    : new Map<string, number>();
  const skipped = skippedMusicEventIds(events, intervals);
  const excluded = exclusionMatcher(exclusionsList);
  const music: PreviewMusicEvent[] = [];
  for (let i = 0; i < events.length; i++) {
    const row = events[i];
    if (
      row.content_type === 'music' &&
      !skipped.has(row.id) &&
      !excluded(row)
    ) {
      music.push({
        content_type: row.content_type,
        occurred_at: row.occurred_at,
        title: row.title,
        artist: row.artist,
        uri: row.uri,
        ms_played: row.ms_played,
      });
    }
  }
  return music;
}

/**
 * Stateful preview snapshot builder that caches filtered music events, artist
 * settings, exclusions, and lazy catalog indexes by database revision and
 * lineage tokens across preview requests on the same SQLite handle.
 */
export function createSoundtrackPreviewContext(
  db: Database,
): SoundtrackPreviewContext {
  let state = emptyPreviewCacheState();
  const runInTransaction = db.transaction((input: unknown) => {
    timezone((input as Record<string, unknown> | null)?.timezone);
    const revState = readRevisionState(db);
    const revisionKey = `${revState.revision ?? ''}\0${revState.revision_lineage ?? ''}`;
    const catalogLineage = revState.catalog_lineage ?? '';

    if (state.catalog && state.catalogLineage !== catalogLineage) {
      state.catalog = null;
      state.catalogLineage = null;
    }

    if (
      state.revisionKey !== revisionKey ||
      !state.artistFor ||
      !state.artistProfiles
    ) {
      const revision = Number(revState.revision);
      const exclusionsList = listExclusions(db);
      const music = loadPreviewMusicEvents(db, exclusionsList);
      const artistFor = artistResolver(db);
      const artistProfiles = artistProfileMap(db);
      const exclusions = JSON.stringify(exclusionsList);
      state.revisionKey = revisionKey;
      state.revision = revision;
      state.music = music;
      state.artistFor = artistFor;
      state.artistProfiles = artistProfiles;
      state.exclusions = exclusions;
    }

    const data = computeSoundtrack(db, input, {
      revision: state.revision,
      music: state.music,
      artistFor: state.artistFor,
      artistProfiles: state.artistProfiles,
      getCatalog: () => {
        if (!state.catalog || state.catalogLineage !== catalogLineage) {
          state.catalog = createCatalog(db);
          state.catalogLineage = catalogLineage;
        }
        return state.catalog;
      },
    });
    return { data, exclusions: state.exclusions };
  });

  return {
    build(input: unknown) {
      try {
        return runInTransaction(input);
      } catch (error) {
        if (!(error instanceof SoundtrackValidationError)) {
          state = emptyPreviewCacheState();
        }
        throw error;
      }
    },
    reset() {
      state = emptyPreviewCacheState();
    },
  };
}

/** Compute soundtrack data and exclusion snapshot inside a single read transaction. */
export function buildSoundtrackPreviewSnapshot(
  db: Database,
  input: unknown,
): { data: SoundtrackData; exclusions: string } {
  return db.transaction(() => ({
    data: computeSoundtrack(db, input),
    exclusions: JSON.stringify(listExclusions(db)),
  }))();
}
