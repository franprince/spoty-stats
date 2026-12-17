import { soundtrackLanguages, soundtrackThemes } from '../shared/soundtrack';
import type { Database } from 'bun:sqlite';
import type {
  SoundtrackBounds,
  SoundtrackData,
  SoundtrackOptions,
  SoundtrackSetup,
  SoundtrackStep,
} from '../shared/soundtrack';
import type { Observation } from '../shared/types';
import { sharedCalendar } from './analytics';
import { artistResolver, exportArtistSettings } from './artists';
import { createCatalog } from './catalog';
import { genreAllocator, unknownGenre } from './genre-attribution';
import { readState } from './database';
import { listExclusions } from './exclusions';
import { statisticalEvents } from './activity-estimates';

export class SoundtrackValidationError extends Error {}

type StatisticalEvent = ReturnType<typeof statisticalEvents>[number];
type SoundtrackEvent = Pick<
  Observation,
  'content_type' | 'occurred_at' | 'title' | 'artist' | 'uri'
>;

export type SoundtrackSetupOptions = {
  statisticalEvents?: () => readonly SoundtrackEvent[];
  catalog?: ReturnType<typeof createCatalog>;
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
): SoundtrackBounds {
  const first = events[0]?.occurred_at ?? null;
  const last = events.at(-1)?.occurred_at ?? null;
  const local = sharedCalendar(tz);
  return {
    revision: Number(readState(db, 'revision')),
    timezone: tz,
    first: first === null ? null : new Date(first).toISOString(),
    last: last === null ? null : new Date(last).toISOString(),
    from: first === null ? null : local(first).day,
    to: last === null ? null : local(last).day,
  };
}
export function soundtrackBounds(
  db: Database,
  zone: unknown,
): SoundtrackBounds {
  const tz = timezone(zone);
  return boundsFromMusic(db, tz, musicEvents(db));
}
export function soundtrackOptions(
  input: unknown,
  bounds: SoundtrackBounds,
): SoundtrackOptions {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new SoundtrackValidationError('Video options are required.');
  const value = input as Record<string, unknown>;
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
function genreReader(db: Database, catalog = createCatalog(db)) {
  const allocate = genreAllocator(
    catalog,
    new Map(
      exportArtistSettings(db).artist_profiles.map((profile) => [
        profile.artist_key,
        profile.artist_id,
      ]),
    ),
  );
  const artistFor = artistResolver(db);
  return (
    row: Pick<Observation, 'content_type' | 'title' | 'artist' | 'uri'>,
    artist = artistFor(row),
  ) => [...allocate(row, artist).keys()];
}
type Choices = Pick<SoundtrackSetup, 'genres' | 'artists'>;
const choiceLists = new WeakMap<Database, { stamp: string } & Choices>();
function choicesFromMusic(
  db: Database,
  music?: readonly SoundtrackEvent[],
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
  for (const row of music ?? musicEvents(db)) {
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
/**
 * What the studio offers to exclude: every known genre among the counted
 * music listens, in alphabetical order, and the 500 most played artists.
 * The studio asks on every poll, so the lists are kept until the archive or
 * the catalog changes.
 */
export function soundtrackChoices(db: Database): Choices {
  return choicesFromMusic(db);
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

function computeSoundtrack(db: Database, input: unknown): SoundtrackData {
  const tz = timezone((input as Record<string, unknown> | null)?.timezone);
  const music = musicEvents(db);
  const bounds = boundsFromMusic(db, tz, music);
  const options = soundtrackOptions(input, bounds);
  const local = sharedCalendar(options.timezone);
  const artistFor = artistResolver(db);
  const excluded = new Set(options.exclude_genres);
  const dropped = new Set(options.exclude_artists);
  const genresOf = excluded.size ? genreReader(db) : null;
  const hasExcludedGenre = (row: StatisticalEvent) =>
    Boolean(genresOf?.(row).some((genre) => excluded.has(genre)));
  // An artist mostly heard in an excluded genre leaves the race whole, so
  // a few listens the catalog could not place do not keep them in it.
  if (genresOf) {
    const tally = new Map<string, [listens: number, excluded: number]>();
    for (const row of music) {
      const key = artistFor(row).key;
      const counts = tally.get(key) ?? [0, 0];
      counts[0]++;
      if (hasExcludedGenre(row)) counts[1]++;
      tally.set(key, counts);
    }
    for (const [key, [listens, hits]] of tally)
      if (hits * 2 > listens) dropped.add(key);
  }
  const rows = music
    .filter(
      (row) =>
        row.occurred_at >= Date.parse(options.from) - 86400000 &&
        row.occurred_at < Date.parse(options.to) + 2 * 86400000 &&
        !dropped.has(artistFor(row).key) &&
        !hasExcludedGenre(row),
    )
    .map((row) => ({
      day: local(row.occurred_at).day,
      artist: artistFor({ artist: row.artist, content_type: 'music' }),
      ms: row.ms_played,
    }))
    .filter((row) => row.day >= options.from && row.day <= options.to);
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
  const accumulated = new Map<
    string,
    { name: string; value: number; events: number }
  >();
  let right = 0,
    left = 0,
    events = 0,
    unknown = 0;
  const raw: SoundtrackStep[] = [];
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
    function apply(index: number, direction: number) {
      const row = rows[index];
      events += direction;
      if (row.ms === null) unknown += direction;
      const item = accumulated.get(row.artist.key) ?? {
        name: row.artist.name,
        value: 0,
        events: 0,
      };
      item.value +=
        direction * (options.metric === 'events' ? 1 : (row.ms ?? 0) / 3600000);
      item.events += direction;
      if (!item.events) accumulated.delete(row.artist.key);
      else accumulated.set(row.artist.key, item);
    }
    while (right < rows.length && rows[right].day <= date) apply(right++, 1);
    while (left < right && rows[left].day < start) apply(left++, -1);
    raw.push({
      date,
      from: start,
      events,
      new_events: right - previousRight,
      unknown_events: unknown,
      partial: naturalStart < options.from || date !== monthEnd(date),
      artists: [...accumulated]
        .filter(([, a]) => a.value > 1e-10)
        .map(([key, a]) => ({
          key,
          name: a.name,
          value: Math.max(0, a.value),
          rank: 0,
        }))
        .sort((a, b) => b.value - a.value || compare(a.key, b.key))
        .map((a, rank) => ({ ...a, rank })),
    });
  }
  // Retain exact values for every artist entering/leaving the visible rows.
  // This bounds the payload without making disappearing artists drop to zero.
  const steps = raw.map((step, index) => {
    const keys = new Set(
      raw
        .slice(Math.max(0, index - 1), index + 2)
        .flatMap((s) => s.artists.slice(0, options.top + 1).map((a) => a.key)),
    );
    return { ...step, artists: step.artists.filter((a) => keys.has(a.key)) };
  });
  return {
    revision: bounds.revision,
    bounds,
    options,
    events: rows.length,
    unknown_events: rows.filter((r) => r.ms === null).length,
    measured_ms: rows.reduce((sum, r) => sum + (r.ms ?? 0), 0),
    steps,
  };
}

/** Freeze presentation aggregates from one read snapshot. Never export raw observations. */
export function buildSoundtrack(db: Database, input: unknown): SoundtrackData {
  return db.transaction(() => computeSoundtrack(db, input))();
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
