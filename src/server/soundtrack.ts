import type { Database } from 'bun:sqlite';
import type {
  SoundtrackBounds,
  SoundtrackData,
  SoundtrackOptions,
  SoundtrackStep,
} from '../shared/soundtrack';
import { calendar } from './analytics';
import { artistResolver } from './artists';
import { readState } from './database';

function timezone(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Choose a valid timezone.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
  } catch {
    throw new Error('Choose a valid timezone.');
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
export function soundtrackBounds(
  db: Database,
  zone: unknown,
): SoundtrackBounds {
  const tz = timezone(zone);
  const row = db
    .query<{ first: number | null; last: number | null }, []>(
      "SELECT MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM effective_events WHERE content_type='music'",
    )
    .get()!;
  const local = calendar(tz);
  return {
    revision: Number(readState(db, 'revision')),
    timezone: tz,
    first: row.first === null ? null : new Date(row.first).toISOString(),
    last: row.last === null ? null : new Date(row.last).toISOString(),
    from: row.first === null ? null : local(row.first).day,
    to: row.last === null ? null : local(row.last).day,
  };
}
export function soundtrackOptions(
  input: unknown,
  bounds: SoundtrackBounds,
): SoundtrackOptions {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Video options are required.');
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
        ].includes(k),
    )
  )
    throw new Error('Unknown video option.');
  if (!bounds.from || !bounds.to)
    throw new Error('Import music history before creating a video.');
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
    !['light', 'dark'].includes(String(value.theme)) ||
    typeof value.title !== 'string' ||
    !value.title.trim() ||
    value.title.length > 70 ||
    [...value.title].some((c) => c.charCodeAt(0) < 32)
  )
    throw new Error(
      'Choose a ranking mode, metric, 5/7/10 artists, a 15–90 second duration, theme and title (up to 70 characters).',
    );
  if (timezone(value.timezone) !== bounds.timezone)
    throw new Error('Video timezone does not match its bounds.');
  const from = value.period === 'full' ? bounds.from : value.from;
  const to = value.period === 'full' ? bounds.to : value.to;
  if (
    !validDate(from) ||
    !validDate(to) ||
    from > to ||
    from < bounds.from ||
    to > bounds.to
  )
    throw new Error(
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

/** Freeze presentation aggregates from one read snapshot. Never export raw observations. */
export function buildSoundtrack(db: Database, input: unknown): SoundtrackData {
  return db.transaction(() => {
    const bounds = soundtrackBounds(
      db,
      (input as Record<string, unknown> | null)?.timezone,
    );
    const options = soundtrackOptions(input, bounds);
    const local = calendar(options.timezone);
    const artistFor = artistResolver(db);
    const rows = db
      .query<
        { artist: string; occurred_at: number; ms_played: number | null },
        [number, number]
      >(
        "SELECT artist,occurred_at,ms_played FROM effective_events WHERE content_type='music' AND occurred_at>=? AND occurred_at<? ORDER BY occurred_at,id",
      )
      .all(
        Date.parse(options.from) - 86400000,
        Date.parse(options.to) + 2 * 86400000,
      )
      .map((row) => ({
        day: local(row.occurred_at).day,
        artist: artistFor({ artist: row.artist, content_type: 'music' }),
        ms: row.ms_played,
      }))
      .filter((row) => row.day >= options.from && row.day <= options.to);
    if (!rows.length)
      throw new Error(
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
        throw new Error('The video period must cover at most 200 years.');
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
          direction *
          (options.metric === 'events' ? 1 : (row.ms ?? 0) / 3600000);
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
          .flatMap((s) =>
            s.artists.slice(0, options.top + 1).map((a) => a.key),
          ),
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
  })();
}
