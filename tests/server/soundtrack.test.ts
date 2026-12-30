import { addExclusion } from '../../src/server/exclusions';
import { afterEach, expect, test } from 'bun:test';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, readState } from '../../src/server/database';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
  soundtrackEvent as event,
  trackDatabase,
} from './fixtures/database';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';
import { importHistory } from '../../src/server/importer';
import {
  artistResolver,
  createArtists,
  exportArtistSettings,
} from '../../src/server/artists';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { statisticalEvents } from '../../src/server/activity-estimates';
import { sharedCalendar } from '../../src/server/analytics';
import { genreAllocator } from '../../src/server/genre-attribution';
import {
  buildSoundtrackPreviewSnapshot,
  createSoundtrackPreviewContext,
  soundtrackBounds,
  soundtrackChoices,
  soundtrackOptions,
  SoundtrackValidationError,
} from '../../src/server/soundtrack';
import { createVideos } from '../../src/server/videos';
import { createApp } from '../../src/server/http';
import { raceFrame } from '../../src/video/race';
import type {
  SoundtrackData,
  SoundtrackMode,
  SoundtrackOptions,
  SoundtrackStep,
} from '../../src/shared/soundtrack';

afterEach(closeDatabases);
afterEach(removeTempDirs);
const options: SoundtrackOptions = {
  period: 'full',
  from: '',
  to: '',
  timezone: 'UTC',
  mode: 'cumulative',
  metric: 'events',
  top: 5,
  seconds: 15,
  theme: 'mixtape',
  title: 'My soundtrack',
  language: 'en',
  exclude_genres: [],
  exclude_artists: [],
};
function fixture(path = ':memory:') {
  const db = trackDatabase(openDatabase(path));
  for (const row of [
    event('2023-01-01'),
    event('2023-06-12', 'Beta'),
    event('2024-03-15', 'Beta'),
  ])
    importHistory(db, row.ts, [row]);
  importHistory(db, 'recent.json', [
    {
      played_at: '2024-01-02T12:00:00Z',
      track: {
        name: 'Song',
        uri: 'spotify:track:' + 'a'.repeat(22),
        artists: [{ name: 'アルファ' }],
        duration_ms: 3600000,
      },
    },
  ]);
  return db;
}

test('bounds follow effective music records and timezone, including unknown durations and single-day periods', () => {
  const db = fixture();
  importHistory(db, 'more.json', [
    event('2024-03-16T01:00:00Z', 'Alpha'),
    {
      ts: '2025-01-01T12:00:00Z',
      ms_played: 1000,
      episode_name: 'Podcast',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'p'.repeat(22),
    },
  ]);
  expect(soundtrackBounds(db, 'UTC')).toMatchObject({
    from: '2023-01-01',
    to: '2024-03-16',
    last: '2024-03-16T01:00:00.000Z',
  });
  const bounds = soundtrackBounds(db, 'America/Argentina/Buenos_Aires');
  expect(bounds.to).toBe('2024-03-15');
  const { data } = buildSoundtrackPreviewSnapshot(db, {
    ...options,
    period: 'custom',
    timezone: bounds.timezone,
    from: '2024-03-15',
    to: '2024-03-15',
  });
  expect(data.events).toBe(2);
  expect(data.steps).toHaveLength(1);
  expect(raceFrame(data, 449).finished).toBe(true);
  expect(raceFrame(data, 449).artists).toHaveLength(2);
});
test('all modes respect selected boundaries and represent missing months and unknown listening time', () => {
  const db = fixture();
  const custom = {
    ...options,
    period: 'custom',
    from: '2023-06-12',
    to: '2024-03-15',
  };
  const cumulative = buildSoundtrackPreviewSnapshot(db, custom).data;
  expect(cumulative.events).toBe(3);
  expect(cumulative.steps.at(-1)?.events).toBe(3);
  expect(
    cumulative.steps.find((step) => step.date === '2023-07-31'),
  ).toMatchObject({ events: 1, new_events: 0 });
  expect(cumulative.steps.every((step) => step.from >= custom.from)).toBe(true);
  const year = buildSoundtrackPreviewSnapshot(db, {
    ...custom,
    mode: 'year',
  }).data;
  expect(year.steps.at(-1)).toMatchObject({
    from: '2024-01-01',
    events: 2,
    partial: true,
  });
  const rolling = buildSoundtrackPreviewSnapshot(db, {
    ...options,
    mode: 'rolling',
  }).data;
  expect(rolling.steps.at(-1)).toMatchObject({ from: '2023-04-01', events: 3 });
  const hours = buildSoundtrackPreviewSnapshot(db, {
    ...custom,
    metric: 'hours',
  }).data;
  expect(hours).toMatchObject({ unknown_events: 1 });
  expect(hours.steps.at(-1)?.artists).toEqual([
    { key: 'beta', name: 'Beta', value: 2, rank: 0 },
  ]);
});
test('every video theme preserves the same frozen rankings', () => {
  const db = fixture();
  const original = buildSoundtrackPreviewSnapshot(db, options).data;
  for (const theme of ['mixtape', 'phase-shift', 'night-drive']) {
    const snapshot = buildSoundtrackPreviewSnapshot(db, {
      ...options,
      theme,
    }).data;
    expect(snapshot.options.theme).toBe(theme);
    expect(snapshot.steps).toEqual(original.steps);
  }
});

test('excluded genres drop their listens, keep unknown genres and are canonical in the frozen options', () => {
  const db = fixture();
  mergeCatalog(
    db,
    'artist',
    'b'.repeat(22),
    { name: 'Beta', genres: ['Rock', ' indie '] },
    'spotify-api',
  );
  expect(soundtrackChoices(db)).toMatchObject({
    genres: ['indie', 'rock'],
    // Most played first.
    artists: [
      { key: 'beta', name: 'Beta' },
      { key: 'alpha', name: 'Alpha' },
      { key: 'アルファ', name: 'アルファ' },
    ],
  });
  const all = buildSoundtrackPreviewSnapshot(db, options).data;
  const data = buildSoundtrackPreviewSnapshot(db, {
    ...options,
    language: 'es',
    exclude_genres: [' ROCK', 'rock', 'ambient'],
  }).data;
  expect(data.options).toMatchObject({
    language: 'es',
    exclude_genres: ['ambient', 'rock'],
  });
  expect(data.events).toBe(all.events - 2);
  expect(
    data.steps.flatMap((step) => step.artists.map((artist) => artist.name)),
  ).not.toContain('Beta');
  // An excluded artist leaves whatever their genre is.
  const noAlpha = buildSoundtrackPreviewSnapshot(db, {
    ...options,
    exclude_artists: ['alpha', 'alpha'],
  }).data;
  expect(noAlpha.options.exclude_artists).toEqual(['alpha']);
  expect(noAlpha.events).toBe(all.events - 1);
  expect(
    noAlpha.steps.flatMap((step) => step.artists.map((artist) => artist.key)),
  ).not.toContain('alpha');
  // Older clients send none of these options.
  const { language, exclude_genres, exclude_artists, ...legacy } = options;
  expect(buildSoundtrackPreviewSnapshot(db, legacy).data.options).toMatchObject(
    {
      language,
      exclude_genres,
      exclude_artists,
    },
  );
  for (const patch of [
    { language: 'fr' },
    { exclude_genres: 'rock' },
    { exclude_genres: [''] },
    { exclude_artists: [7] },
    { exclude_genres: Array.from({ length: 51 }, (_, i) => 'g' + i) },
  ])
    expect(() =>
      buildSoundtrackPreviewSnapshot(db, { ...options, ...patch }),
    ).toThrow();
  expect(() =>
    buildSoundtrackPreviewSnapshot(db, {
      ...options,
      period: 'custom',
      from: '2023-06-01',
      to: '2023-06-30',
      exclude_genres: ['indie'],
    }),
  ).toThrow('No music records');
});
test('artist groups aggregate into stable chosen names without rewriting source observations', () => {
  const db = fixture();
  const artists = createArtists(db);
  const source = db.query('SELECT * FROM observations ORDER BY id').all();
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: '植田真梨恵',
    members: ['alpha', 'アルファ'],
  });
  const data = buildSoundtrackPreviewSnapshot(db, options).data;
  expect(
    data.steps.at(-1)?.artists.find((item) => item.key === group.key),
  ).toMatchObject({ name: '植田真梨恵', value: 2 });
  expect(db.query('SELECT * FROM observations ORDER BY id').all()).toEqual(
    source,
  );
  for (const frame of [0, 60, 110, 240, 449]) {
    const current = raceFrame(data, frame);
    expect(current).toEqual(raceFrame(data, frame));
    expect(
      current.artists.every(
        (a) => Number.isFinite(a.value) && Number.isFinite(a.rank),
      ),
    ).toBe(true);
  }
  expect(raceFrame(data, 449)).toMatchObject({ finished: true, progress: 1 });
});
test('options reject malformed dates, ranges, enums and empty periods while full history follows new imports', () => {
  const db = fixture();
  const bounds = soundtrackBounds(db, 'UTC');
  for (const patch of [
    { period: ['full'] },
    { mode: ['rolling'] },
    { theme: 'toString' },
    { theme: 'unknown' },
    { theme: 'dark' },
    { seconds: 14 },
    { seconds: 15.5 },
    { top: '5' },
    { title: '' },
    { title: 'x'.repeat(71) },
    { surprise: true },
    { timezone: 'Not/AZone' },
    { period: 'custom', from: '2023-02-30', to: '2023-03-01' },
    { period: 'custom', from: '2022-01-01', to: '2024-03-15' },
    { period: 'custom', from: '2024-03-15', to: '2023-01-01' },
  ]) {
    expect(() => soundtrackOptions({ ...options, ...patch }, bounds)).toThrow();
  }
  expect(() =>
    buildSoundtrackPreviewSnapshot(db, {
      ...options,
      period: 'custom',
      from: '2023-02-01',
      to: '2023-02-28',
    }),
  ).toThrow('No music records');
  importHistory(db, 'new.json', [event('2026-01-01')]);
  expect(buildSoundtrackPreviewSnapshot(db, options).data.options.to).toBe(
    '2026-01-01',
  );
  const empty = memory();
  expect(soundtrackBounds(empty, 'UTC').first).toBeNull();
  expect(() => buildSoundtrackPreviewSnapshot(empty, options)).toThrow(
    'Import music history',
  );
});

async function manager(settings: Parameters<typeof createVideos>[2] = {}) {
  const dir = createTempDir('spotystats-video-test-');
  const path = join(dir, 'archive.db');
  const db = fixture(path);
  const videos = await createVideos(db, path, settings);
  onBeforeDatabaseClose(() => videos.close());
  return { db, videos, dir, path };
}
async function finished(
  videos: Awaited<ReturnType<typeof createVideos>>,
  id: string,
) {
  for (let i = 0; i < 100 && videos.get(id).status === 'rendering'; i++)
    await Bun.sleep(5);
  return videos.get(id);
}
test('exports freeze preview data, report progress, cap concurrent work, and clean up private artifacts', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { db, videos, dir } = await manager({
    render: async ({ input, output, progress }) => {
      const data = await Bun.file(input).json();
      expect(data.events).toBe(4);
      expect(data).not.toHaveProperty('observations');
      progress(0.5);
      await gate;
      await Bun.write(output, 'synthetic mp4');
    },
  });
  const preview = await videos.preview(options);
  importHistory(db, 'later.json', [event('2025-01-01')]);
  const job = await videos.start(preview.id);
  try {
    await expect(videos.start(preview.id)).rejects.toThrow('already rendering');
  } finally {
    release();
  }
  expect(await finished(videos, job.id)).toMatchObject({
    status: 'done',
    progress: 1,
  });
  const response = await videos.download(job.id);
  expect(response.headers.get('Content-Type')).toBe('video/mp4');
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(await response.text()).toBe('synthetic mp4');
  const output = join(dir, 'soundtrack-videos', job.id + '.mp4');
  expect(statSync(output).mode & 0o777).toBe(0o600);
  expect(readdirSync(join(dir, 'soundtrack-videos'))).toEqual([
    job.id + '.mp4',
  ]);
  await videos.cancel(job.id);
  expect(readdirSync(join(dir, 'soundtrack-videos'))).toEqual([]);
  await expect(videos.start('../archive.db')).rejects.toThrow(
    'Preview expired',
  );
});
test('cancel and timeout stop work and remove partial output; stale artifacts are removed on restart', async () => {
  const { videos, dir, db, path } = await manager({
    timeout: 40,
    render: async ({ signal }) => {
      if (signal.aborted) signal.throwIfAborted();
      await new Promise<void>((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  });
  const preview = await videos.preview(options);
  const job = await videos.start(preview.id);
  expect((await videos.cancel(job.id)).status).toBe('cancelled');
  const timed = await videos.start(preview.id);
  expect(await finished(videos, timed.id)).toMatchObject({
    status: 'failed',
    error: 'Rendering took too long. Try a shorter video.',
  });
  // Failure status is published before the asynchronous file cleanup finishes.
  for (
    let i = 0;
    i < 100 && readdirSync(join(dir, 'soundtrack-videos')).length;
    i++
  )
    await Bun.sleep(5);
  expect(readdirSync(join(dir, 'soundtrack-videos'))).toEqual([]);
  await videos.close();
  writeFileSync(join(dir, 'soundtrack-videos', job.id + '.mp4'), 'abandoned');
  writeFileSync(join(dir, 'soundtrack-videos', 'keep.txt'), 'unrelated');
  const next = await createVideos(db, path);
  onBeforeDatabaseClose(() => next.close());
  expect(readdirSync(join(dir, 'soundtrack-videos'))).toEqual(['keep.txt']);
});
test('video HTTP routes enforce sign-in and origin checks, and bound full history independently of dashboard filters', async () => {
  const { db, videos } = await manager();
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005', videos });
  const request = (path: string, init?: RequestInit) =>
    app.handle(new Request('http://127.0.0.1:3005' + path, init));
  expect(
    await (
      await request('/api/soundtrack?timezone=UTC&from=2024-01-01')
    ).json(),
  ).toMatchObject({ from: '2023-01-01', to: '2024-03-15' });
  const body = JSON.stringify(options);
  expect(
    (
      await request('/api/soundtrack/previews', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
        body,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await request('/api/soundtrack/previews', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:3005' },
        body,
      })
    ).status,
  ).toBe(200);
  const privateApp = createApp(db, {
    publicUrl: 'https://archive.example',
    password: 'secret',
    videos,
  });
  for (const path of [
    '/api/soundtrack',
    '/api/soundtrack/choices',
    '/api/soundtrack/jobs/00000000-0000-4000-8000-000000000000/download',
  ]) {
    expect(
      (await privateApp.handle(new Request('https://archive.example' + path)))
        .status,
    ).toBe(401);
  }
});

test('stats expose merged names with combined totals and canonical drilldowns after cached reports refresh', async () => {
  const db = fixture();
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  const get = (path: string) =>
    app.handle(new Request('http://127.0.0.1:3005' + path));
  await get('/api/report?range=all&timezone=UTC');
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: '植田真梨恵',
    members: ['alpha', 'アルファ'],
  });
  const report = await (await get('/api/report?range=all&timezone=UTC')).json();
  expect(report.artists).toHaveLength(2);
  expect(
    report.artists.find((item: { key: string }) => item.key === group.key),
  ).toMatchObject({
    name: '植田真梨恵',
    count: 2,
    measured_events: 1,
    measured_ms: 3600000,
    artist_names: ['Alpha', 'アルファ'],
  });
  const detail = await (
    await get(
      '/api/entity?kind=artist&key=' +
        encodeURIComponent(group.key) +
        '&range=all&timezone=UTC',
    )
  ).json();
  expect(detail).toMatchObject({
    name: '植田真梨恵',
    events: 2,
    artist_config: { group: { key: group.key } },
  });
});

test('new video exports reject previews frozen before an exclusion change', async () => {
  const { db, videos } = await manager({
    render: async () => {
      throw new Error('Must not render stale data');
    },
  });
  const preview = await videos.preview(options);
  addExclusion(db, { kind: 'artist', key: 'alpha' });
  await expect(videos.start(preview.id)).rejects.toThrow('Exclusions changed');
  const fresh = await videos.preview(options);
  expect(fresh.data.events).toBeLessThan(preview.data.events);
  expect(
    fresh.data.steps
      .flatMap((step) => step.artists)
      .some((artist) => artist.key === 'alpha'),
  ).toBe(false);
});

function referenceFullSortSoundtrack(
  db: ReturnType<typeof openDatabase>,
  input: SoundtrackOptions,
): SoundtrackData {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const monthEnd = (day: string) =>
    new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0))
      .toISOString()
      .slice(0, 10);
  const nextDay = (day: string) =>
    new Date(Date.parse(day + 'T12:00:00Z') + 86400000)
      .toISOString()
      .slice(0, 10);

  const music = statisticalEvents(db).filter((e) => e.content_type === 'music');
  const first = music[0]?.occurred_at ?? null;
  const last = music.at(-1)?.occurred_at ?? null;
  const local = sharedCalendar(input.timezone);
  const bounds = {
    revision: Number(readState(db, 'revision')),
    timezone: input.timezone,
    first: first === null ? null : new Date(first).toISOString(),
    last: last === null ? null : new Date(last).toISOString(),
    from: first === null ? null : local(first).day,
    to: last === null ? null : local(last).day,
  };
  const opts = soundtrackOptions(input, bounds);
  const artistFor = artistResolver(db);
  const excluded = new Set(opts.exclude_genres);
  const dropped = new Set(opts.exclude_artists);
  const allocate = excluded.size
    ? genreAllocator(
        createCatalog(db),
        new Map(
          exportArtistSettings(db).artist_profiles.map((p) => [
            p.artist_key,
            p.artist_id,
          ]),
        ),
      )
    : null;
  const hasExcludedGenre = (row: (typeof music)[number]) =>
    Boolean(
      allocate &&
      allocate(row, artistFor(row)).some((entry) => excluded.has(entry.tag)),
    );
  if (allocate) {
    const tally = new Map<string, [number, number]>();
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
        row.occurred_at >= Date.parse(opts.from) - 86400000 &&
        row.occurred_at < Date.parse(opts.to) + 2 * 86400000 &&
        !dropped.has(artistFor(row).key) &&
        !hasExcludedGenre(row),
    )
    .map((row) => ({
      day: local(row.occurred_at).day,
      artist: artistFor(row),
      ms: row.ms_played,
    }))
    .filter((row) => row.day >= opts.from && row.day <= opts.to);

  const dates = new Set([opts.from]);
  for (let day = opts.from; day <= opts.to; day = nextDay(monthEnd(day)))
    dates.add(monthEnd(day) < opts.to ? monthEnd(day) : opts.to);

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
    let start = opts.from;
    let naturalStart = start;
    if (opts.mode === 'year') naturalStart = date.slice(0, 4) + '-01-01';
    if (opts.mode === 'rolling')
      naturalStart = new Date(
        Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 12, 1),
      )
        .toISOString()
        .slice(0, 10);
    if (naturalStart > start) start = naturalStart;
    const previousRight = right;
    const apply = (index: number, direction: number) => {
      const row = rows[index];
      events += direction;
      if (row.ms === null) unknown += direction;
      const item = accumulated.get(row.artist.key) ?? {
        name: row.artist.name,
        value: 0,
        events: 0,
      };
      item.value +=
        direction * (opts.metric === 'events' ? 1 : (row.ms ?? 0) / 3600000);
      item.events += direction;
      if (!item.events) accumulated.delete(row.artist.key);
      else accumulated.set(row.artist.key, item);
    };
    while (right < rows.length && rows[right].day <= date) apply(right++, 1);
    while (left < right && rows[left].day < start) apply(left++, -1);
    raw.push({
      date,
      from: start,
      events,
      new_events: right - previousRight,
      unknown_events: unknown,
      partial: naturalStart < opts.from || date !== monthEnd(date),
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
  const steps = raw.map((step, index) => {
    const keys = new Set(
      raw
        .slice(Math.max(0, index - 1), index + 2)
        .flatMap((s) => s.artists.slice(0, opts.top + 1).map((a) => a.key)),
    );
    return { ...step, artists: step.artists.filter((a) => keys.has(a.key)) };
  });
  return {
    revision: bounds.revision,
    bounds,
    options: opts,
    events: rows.length,
    unknown_events: rows.filter((r) => r.ms === null).length,
    steps,
  };
}

test('optimized computeSoundtrack matches reference full-sort across modes, metrics, ties, exclusions, and timezones', () => {
  const db = memory();
  const records: ReturnType<typeof event>[] = [];
  // 14 artists with shifting leaders, exact ties (both inside top-k and among
  // exiting/entering neighbors), zero/null durations, and midnight-crossing UTC times.
  const artists = Array.from(
    { length: 14 },
    (_, i) => `Artist-${String(i).padStart(2, '0')}`,
  );
  for (let month = 0; month < 18; month++) {
    const year = 2023 + Math.floor(month / 12);
    const m = String((month % 12) + 1).padStart(2, '0');
    // Rotating wave of leaders so top-k membership changes every month.
    for (let i = 0; i < artists.length; i++) {
      const distance = (i - month + artists.length * 4) % artists.length;
      const plays = distance < 4 ? 3 : distance < 9 ? 2 : 1;
      for (let p = 0; p < plays; p++) {
        const day = String(1 + ((i * 2 + p * 5) % 27)).padStart(2, '0');
        const hour = p % 2 === 0 ? '01:30:00Z' : '23:30:00Z';
        // Force exact ms ties across pairs of artists and include null/zero ms.
        const ms =
          i === 13 && month % 2 === 0
            ? 0
            : i === 12 && p === 0
              ? null
              : (1 + (i % 4)) * 900_000;
        records.push({
          ...event(`${year}-${m}-${day}T${hour}`, artists[i], ms),
          spotify_track_uri: `spotify:track:${String(i).padStart(22, '0')}`,
        });
      }
    }
  }
  importHistory(db, 'parity.json', records);
  // Assign catalog genres so Artist-00 is majority-excluded ('rock') and
  // Artist-01 has a non-excluded genre ('jazz').
  mergeCatalog(
    db,
    'artist',
    'a'.repeat(22),
    { name: 'Artist-00', genres: ['Rock'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    'b'.repeat(22),
    { name: 'Artist-01', genres: ['Jazz'] },
    'spotify-api',
  );
  // Give Artist-02 one track-level excluded genre so <=50% of listens match.
  mergeCatalog(
    db,
    'track',
    String(2).padStart(22, '0'),
    { name: 'Song', artist_ids: ['a'.repeat(22)] },
    'spotify-api',
  );

  const cases: Partial<SoundtrackOptions>[] = [];
  for (const mode of ['cumulative', 'rolling', 'year'] as SoundtrackMode[]) {
    for (const metric of ['hours', 'events'] as const) {
      cases.push({ mode, metric, top: 5, timezone: 'UTC' });
      cases.push({
        mode,
        metric,
        top: 7,
        timezone: 'America/Argentina/Buenos_Aires',
        exclude_genres: ['rock'],
        exclude_artists: ['artist-03'],
      });
      cases.push({
        mode,
        metric,
        top: 10,
        timezone: 'Asia/Tokyo',
        period: 'custom',
        from: '2023-03-10',
        to: '2024-04-20',
      });
    }
  }

  for (const patch of cases) {
    const input: SoundtrackOptions = { ...options, ...patch };
    const actual = buildSoundtrackPreviewSnapshot(db, input).data;
    const expected = referenceFullSortSoundtrack(db, input);
    expect(actual).toEqual(expected);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  }
});

const podcastEvent = (ts: string, index: number) => ({
  ts,
  ms_played: 600_000,
  episode_name: `Episode ${index}`,
  episode_show_name: 'Show',
  spotify_episode_uri: `spotify:episode:${String(index).padStart(22, '0')}`,
});

test('soundtrackBounds and soundtrackChoices handle leading/trailing podcasts, podcast-only and single-play archives, warm cache reuse, and timezone switches without scanning middle events', () => {
  // 1. Podcast-only archive returns null bounds and empty choices.
  const podcastOnly = memory();
  importHistory(podcastOnly, 'podcasts.json', [
    podcastEvent('2023-01-01T10:00:00Z', 1),
    podcastEvent('2023-06-01T10:00:00Z', 2),
  ]);
  expect(soundtrackBounds(podcastOnly, 'UTC')).toMatchObject({
    timezone: 'UTC',
    first: null,
    last: null,
    from: null,
    to: null,
  });
  expect(soundtrackChoices(podcastOnly)).toEqual({
    genres: [],
    artists: [],
  });

  // 2. Single music play surrounded by leading and trailing podcasts.
  const singlePlay = memory();
  importHistory(singlePlay, 'single.json', [
    podcastEvent('2023-01-01T10:00:00Z', 1),
    event('2023-05-10T23:30:00Z', 'Solo Artist'),
    podcastEvent('2024-01-01T10:00:00Z', 2),
  ]);
  expect(soundtrackBounds(singlePlay, 'UTC')).toMatchObject({
    timezone: 'UTC',
    first: '2023-05-10T23:30:00.000Z',
    last: '2023-05-10T23:30:00.000Z',
    from: '2023-05-10',
    to: '2023-05-10',
  });
  expect(soundtrackBounds(singlePlay, 'Asia/Tokyo')).toMatchObject({
    timezone: 'Asia/Tokyo',
    first: '2023-05-10T23:30:00.000Z',
    last: '2023-05-10T23:30:00.000Z',
    from: '2023-05-11',
    to: '2023-05-11',
  });
  expect(soundtrackChoices(singlePlay)).toMatchObject({
    artists: [{ key: 'solo artist', name: 'Solo Artist' }],
  });

  // 3. Multi-play archive with leading/trailing podcasts, warm choiceLists reuse, and boundary-only bounds scans.
  const db = memory();
  importHistory(db, 'mixed.json', [
    podcastEvent('2022-12-31T12:00:00Z', 1),
    event('2023-01-01T01:30:00Z', 'Alpha'),
    event('2023-03-01T12:00:00Z', 'Beta'),
    event('2023-06-01T12:00:00Z', 'Beta'),
    event('2023-09-01T12:00:00Z', 'Gamma'),
    event('2024-03-16T01:00:00Z', 'Alpha'),
    podcastEvent('2024-12-31T12:00:00Z', 2),
  ]);
  mergeCatalog(
    db,
    'artist',
    'b'.repeat(22),
    { name: 'Beta', genres: ['Rock'] },
    'spotify-api',
  );

  const rawEvents = statisticalEvents(db);
  const trackedAccesses: number[] = [];
  const trackedEvents = new Proxy(rawEvents, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        trackedAccesses.push(Number(prop));
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  // Cold soundtrackChoices populates choiceLists and scans all events.
  const coldChoices = soundtrackChoices(db, {
    statisticalEvents: () => trackedEvents,
  });
  expect(coldChoices).toEqual({
    genres: ['rock'],
    artists: [
      { key: 'alpha', name: 'Alpha' },
      { key: 'beta', name: 'Beta' },
      { key: 'gamma', name: 'Gamma' },
    ],
  });

  // Warm soundtrackChoices hits choiceLists without calling statisticalEvents.
  trackedAccesses.length = 0;
  let warmChoiceLoaderCalls = 0;
  const warmChoices = soundtrackChoices(db, {
    statisticalEvents: () => {
      warmChoiceLoaderCalls++;
      return trackedEvents;
    },
  });
  expect(warmChoices).toEqual(coldChoices);
  expect(warmChoiceLoaderCalls).toBe(0);
  expect(trackedAccesses).toEqual([]);

  // soundtrackBounds only reads boundary elements across timezones.
  for (const [tz, expectedBounds] of [
    [
      'UTC',
      {
        timezone: 'UTC',
        first: '2023-01-01T01:30:00.000Z',
        last: '2024-03-16T01:00:00.000Z',
        from: '2023-01-01',
        to: '2024-03-16',
      },
    ],
    [
      'America/Argentina/Buenos_Aires',
      {
        timezone: 'America/Argentina/Buenos_Aires',
        first: '2023-01-01T01:30:00.000Z',
        last: '2024-03-16T01:00:00.000Z',
        from: '2022-12-31',
        to: '2024-03-15',
      },
    ],
  ] as const) {
    trackedAccesses.length = 0;
    const bounds = soundtrackBounds(db, tz, {
      statisticalEvents: () => trackedEvents,
    });
    expect(bounds).toMatchObject(expectedBounds);
    // Only indices 0, 1 (leading podcast + first music) and 6, 5 (trailing podcast + last music)
    // should be read; middle indices 2, 3, 4 must remain untouched.
    expect(trackedAccesses).not.toContain(2);
    expect(trackedAccesses).not.toContain(3);
    expect(trackedAccesses).not.toContain(4);
  }
});

test('computeSoundtrack custom windows handle exact fromBound/toBound edges, empty windows, and cached genre exclusions', () => {
  const db = memory();
  // Custom window under test: from = '2024-06-10', to = '2024-06-10'.
  // fromBound = 2024-06-09T00:00:00.000Z (included in [fromBound, toBound)).
  // toBound   = 2024-06-12T00:00:00.000Z (excluded from [fromBound, toBound)).
  const track = (ts: string, artist: string, id: number) => ({
    ...event(ts, artist, 1_800_000),
    spotify_track_uri: `spotify:track:${String(id).padStart(22, '0')}`,
  });
  importHistory(db, 'bounds.json', [
    // Anchor outside the window on both sides so bounds span 2024-01-01..2024-12-31.
    track('2024-01-01T12:00:00Z', 'Anchor', 1),
    // Just before fromBound.
    track('2024-06-08T23:59:59.999Z', 'BeforeBound', 2),
    // Exact fromBound (duplicate timestamps).
    track('2024-06-09T00:00:00.000Z', 'ExactFromA', 3),
    track('2024-06-09T00:00:00.000Z', 'ExactFromB', 4),
    // Inside [fromBound, toBound) and on 2024-06-10 in Pacific/Kiritimati (UTC+14).
    track('2024-06-09T10:00:00.000Z', 'KiritimatiStart', 5),
    // Inside on 2024-06-10 UTC.
    track('2024-06-10T12:00:00.000Z', 'MiddayRock', 6),
    track('2024-06-10T15:00:00.000Z', 'MiddayJazz', 7),
    // Inside [fromBound, toBound) and on 2024-06-10 in Pacific/Niue (UTC-11).
    track('2024-06-11T10:59:59.000Z', 'NiueEnd', 8),
    // Just before toBound.
    track('2024-06-11T23:59:59.999Z', 'JustBeforeTo', 9),
    // Exact toBound (duplicate timestamps) — must be excluded.
    track('2024-06-12T00:00:00.000Z', 'ExactToA', 10),
    track('2024-06-12T00:00:00.000Z', 'ExactToB', 11),
    // DST transition window in America/New_York (spring forward 2024-03-10).
    track('2024-03-10T04:59:59.000Z', 'DstBefore', 12),
    track('2024-03-10T05:00:00.000Z', 'DstStart', 13),
    track('2024-03-11T03:59:59.000Z', 'DstEnd', 14),
    track('2024-03-11T04:00:00.000Z', 'DstAfter', 15),
    track('2024-12-31T12:00:00Z', 'Anchor', 16),
  ]);
  mergeCatalog(
    db,
    'artist',
    'r'.repeat(22),
    { name: 'MiddayRock', genres: ['Rock'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    'j'.repeat(22),
    { name: 'MiddayJazz', genres: ['Jazz'] },
    'spotify-api',
  );

  const context = createSoundtrackPreviewContext(db);

  // Warm the cached majority-exclusion entry for ['rock'] with a full-period build,
  // so subsequent custom-window queries with exclude_genres: ['rock'] execute the
  // cached-genre-exclusion branch using lowerBound.
  expect(context.build({ ...options, exclude_genres: ['rock'] }).data).toEqual(
    referenceFullSortSoundtrack(db, { ...options, exclude_genres: ['rock'] }),
  );

  const windowCases: Partial<SoundtrackOptions>[] = [
    // Unfiltered custom windows across extreme timezones and DST.
    { period: 'custom', from: '2024-06-10', to: '2024-06-10', timezone: 'UTC' },
    {
      period: 'custom',
      from: '2024-06-10',
      to: '2024-06-10',
      timezone: 'Pacific/Kiritimati',
    },
    {
      period: 'custom',
      from: '2024-06-10',
      to: '2024-06-10',
      timezone: 'Pacific/Niue',
    },
    {
      period: 'custom',
      from: '2024-03-10',
      to: '2024-03-10',
      timezone: 'America/New_York',
    },
    // Cached genre-exclusion custom windows.
    {
      period: 'custom',
      from: '2024-06-10',
      to: '2024-06-10',
      timezone: 'UTC',
      exclude_genres: ['rock'],
    },
    {
      period: 'custom',
      from: '2024-06-09',
      to: '2024-06-11',
      timezone: 'UTC',
      exclude_genres: ['rock'],
    },
  ];

  for (const patch of windowCases) {
    const input: SoundtrackOptions = { ...options, ...patch };
    const expected = referenceFullSortSoundtrack(db, input);
    const uncached = buildSoundtrackPreviewSnapshot(db, input).data;
    const cached = context.build(input).data;
    expect(uncached).toEqual(expected);
    expect(cached).toEqual(expected);
  }

  // Empty custom windows throw SoundtrackValidationError in both unfiltered and cached-exclusion paths.
  for (const exclude_genres of [[], ['rock']]) {
    const emptyWindow: SoundtrackOptions = {
      ...options,
      period: 'custom',
      from: '2024-04-01',
      to: '2024-04-30',
      exclude_genres,
    };
    expect(() => buildSoundtrackPreviewSnapshot(db, emptyWindow)).toThrow(
      SoundtrackValidationError,
    );
    expect(() => context.build(emptyWindow)).toThrow(SoundtrackValidationError);
  }
});

test('computeSoundtrack custom windows avoid full-archive scans for both unfiltered and cached genre-exclusion previews', () => {
  const db = memory();
  const records: ReturnType<typeof event>[] = [];
  const startMs = Date.parse('2024-01-01T12:00:00Z');
  for (let dayOffset = 0; dayOffset < 366; dayOffset++) {
    const ts = new Date(startMs + dayOffset * 86_400_000).toISOString();
    // Leave April empty so we can also verify empty-window binary-search bounds.
    if (ts.startsWith('2024-04-')) continue;
    const isRock = dayOffset % 2 === 0;
    records.push({
      ...event(ts, isRock ? 'RockBand' : 'JazzTrio', 1_800_000),
      spotify_track_uri: `spotify:track:${String(dayOffset + 1).padStart(22, '0')}`,
    });
  }
  importHistory(db, 'year.json', records);
  mergeCatalog(
    db,
    'artist',
    'r'.repeat(22),
    { name: 'RockBand', genres: ['Rock'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    'j'.repeat(22),
    { name: 'JazzTrio', genres: ['Jazz'] },
    'spotify-api',
  );

  let rawMusicLength = 0;
  let windowCount = 0;
  const accessedIndices = new Set<number>();
  let accessCount = 0;
  const resetTracking = () => {
    accessedIndices.clear();
    accessCount = 0;
  };

  const context = createSoundtrackPreviewContext(db, {
    musicEvents: (exclusions) => {
      const rawMusic = statisticalEvents(db, { exclusions }).filter(
        (row) => row.content_type === 'music',
      );
      rawMusicLength = rawMusic.length;
      const fromBound = Date.parse('2024-06-10') - 86_400_000;
      const toBound = Date.parse('2024-06-10') + 2 * 86_400_000;
      windowCount = rawMusic.filter(
        (row) => row.occurred_at >= fromBound && row.occurred_at < toBound,
      ).length;
      return new Proxy(rawMusic, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) {
            accessedIndices.add(Number(prop));
            accessCount++;
          }
          return Reflect.get(target, prop, receiver);
        },
      });
    },
  });

  // 1. Unfiltered small custom window: only boundary endpoints, two binary searches,
  // and the rows inside [fromBound, toBound) should be read.
  const unfilteredWindow: SoundtrackOptions = {
    ...options,
    period: 'custom',
    from: '2024-06-10',
    to: '2024-06-10',
    timezone: 'UTC',
  };
  const unfilteredResult = context.build(unfilteredWindow).data;
  expect(unfilteredResult).toEqual(
    referenceFullSortSoundtrack(db, unfilteredWindow),
  );
  expect(rawMusicLength).toBeGreaterThan(300);
  const maxBoundedReads =
    2 + 2 * Math.ceil(Math.log2(rawMusicLength + 1)) + windowCount;
  expect(accessedIndices.size).toBeLessThanOrEqual(maxBoundedReads);
  expect(accessCount).toBeLessThanOrEqual(maxBoundedReads);

  // 2. Warm the cached majority-exclusion entry for ['rock'] (cold miss scans all music).
  resetTracking();
  const coldGenreInput: SoundtrackOptions = {
    ...options,
    exclude_genres: ['rock'],
  };
  expect(context.build(coldGenreInput).data).toEqual(
    referenceFullSortSoundtrack(db, coldGenreInput),
  );
  expect(accessedIndices.size).toBe(rawMusicLength);

  // 3. Cached genre-exclusion small custom window must also avoid scanning the full archive.
  resetTracking();
  const cachedGenreWindow: SoundtrackOptions = {
    ...unfilteredWindow,
    exclude_genres: ['rock'],
  };
  const cachedGenreResult = context.build(cachedGenreWindow).data;
  expect(cachedGenreResult).toEqual(
    referenceFullSortSoundtrack(db, cachedGenreWindow),
  );
  expect(accessedIndices.size).toBeLessThanOrEqual(maxBoundedReads);
  expect(accessCount).toBeLessThanOrEqual(maxBoundedReads);

  // 4. Empty custom windows also stay bounded to endpoint + binary-search reads.
  const maxEmptyReads = 2 + 2 * Math.ceil(Math.log2(rawMusicLength + 1));
  for (const exclude_genres of [[], ['rock']]) {
    resetTracking();
    expect(() =>
      context.build({
        ...options,
        period: 'custom',
        from: '2024-04-10',
        to: '2024-04-10',
        timezone: 'UTC',
        exclude_genres,
      }),
    ).toThrow(SoundtrackValidationError);
    expect(accessedIndices.size).toBeLessThanOrEqual(maxEmptyReads);
    expect(accessCount).toBeLessThanOrEqual(maxEmptyReads);
  }
});
