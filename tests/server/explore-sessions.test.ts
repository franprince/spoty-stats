import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { estimatedSessions } from '../../src/server/explore/sessions';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { createApp } from '../../src/server/http';
import type { Observation } from '../../src/shared/types';

const dbs: ReturnType<typeof openDatabase>[] = [];
const database = () => {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
};
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
const filters = (query = '') => parseFilters(new URLSearchParams(query));
const MIN = 60000;
/** An extended-export play that ENDS at `ts` after `ms` of measured listening. */
const play = (
  ts: string,
  title = 'A',
  artist = 'Alpha',
  ms = MIN,
  extra: Record<string, unknown> = {},
) => ({
  ts,
  ms_played: ms,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  spotify_track_uri: `spotify:track:${title}`,
  ...extra,
});
const recent = (played_at: string, name = 'R', artist = 'Rho') => ({
  played_at,
  track: { name, uri: `spotify:track:${name}`, artists: [{ name: artist }] },
});
const summary = (db: ReturnType<typeof openDatabase>, query = '') =>
  createExplore(db, createAnalytics(db)).sessions(filters(query)).sessions;

test('a gap of exactly 30 minutes to the derived start continues a session; one second more starts another', () => {
  const db = database();
  importHistory(db, 'history', [
    play('2026-01-01T12:00:00Z', 'A'),
    // Starts 12:30:00, exactly 30 minutes after the previous event ended.
    play('2026-01-01T12:32:00Z', 'B', 'Alpha', 2 * MIN),
    // Starts 13:02:01, 30 minutes and one second after 12:32:00.
    play('2026-01-01T13:04:01Z', 'C', 'Alpha', 2 * MIN),
  ]);
  const result = summary(db);
  expect(result).toMatchObject({
    gap_minutes: 30,
    events: 3,
    sessions: 2,
    measured_sessions: 2,
    median_events: 1.5,
    average_events: 1.5,
    median_measured_ms: 2.5 * MIN,
    average_measured_ms: 2.5 * MIN,
  });
  expect(result.longest.map((s) => [s.start, s.events, s.measured_ms])).toEqual(
    [
      ['2026-01-01T11:59:00.000Z', 2, 3 * MIN],
      ['2026-01-01T13:02:01.000Z', 1, 2 * MIN],
    ],
  );
});

test('a derived start joins a long event that end timestamps alone would split', () => {
  const db = database();
  importHistory(db, 'history', [
    play('2026-01-01T12:00:00Z', 'A'),
    // Ends an hour later but started at 12:15.
    play('2026-01-01T13:00:00Z', 'Long', 'Alpha', 45 * MIN),
  ]);
  expect(summary(db).sessions).toBe(1);
  expect(summary(db).longest[0]).toMatchObject({
    events: 2,
    measured_ms: 46 * MIN,
    measured_events: 2,
    start_derived: true,
  });
});

test('events without a derivable start fall back to timestamp gaps and add no measured time', () => {
  const db = database();
  importHistory(db, 'recent', [
    recent('2026-01-01T12:00:00Z', 'R1'),
    recent('2026-01-01T12:30:00Z', 'R2'),
    recent('2026-01-01T13:00:01Z', 'R3'),
  ]);
  const result = summary(db);
  expect(result).toMatchObject({
    events: 3,
    sessions: 2,
    measured_sessions: 0,
    median_measured_ms: null,
    average_measured_ms: null,
    median_events: 1.5,
  });
  // Unknown time is not a zero-length session: no bucket and no ranking.
  expect(result.lengths.every((bucket) => bucket.count === 0)).toBe(true);
  expect(result.longest).toEqual([]);
  expect(result.start_hours[12]).toBe(1);
  expect(result.start_hours[13]).toBe(1);

  // An end timestamp without measured time uses the same fallback.
  const row = (id: string, at: string, ms: number | null) =>
    ({
      id,
      content_type: 'music',
      timestamp_kind: 'end',
      occurred_at: Date.parse(at),
      ms_played: ms,
    }) as Observation;
  const rows = [
    row('a', '2026-01-01T12:00:00Z', MIN),
    row('b', '2026-01-01T12:31:00Z', 5 * MIN),
    row('c', '2026-01-01T13:02:00Z', null),
  ];
  const sessions = estimatedSessions(rows);
  expect(sessions.map((group) => group.map((item) => item.id))).toEqual([
    ['a', 'b'],
    ['c'],
  ]);
});

test('a session crossing midnight belongs to the local day and hour it started', () => {
  const db = database();
  importHistory(db, 'history', [
    // 23:50–00:10 in Buenos Aires (UTC−3), then one more song after midnight.
    play('2026-01-02T03:10:00Z', 'Late', 'Alpha', 20 * MIN),
    play('2026-01-02T03:14:00Z', 'Later', 'Alpha', 3 * MIN),
  ]);
  const local = summary(db, 'timezone=America/Argentina/Buenos_Aires');
  expect(local.sessions).toBe(1);
  expect(local.longest[0]).toMatchObject({
    day: '2026-01-01',
    start: '2026-01-02T02:50:00.000Z',
    events: 2,
  });
  expect(local.start_hours[23]).toBe(1);
  expect(local.start_hours.reduce((sum, n) => sum + n, 0)).toBe(1);
  // The events are selected by their recorded day; the start day is not moved.
  const nextDay = summary(
    db,
    'timezone=America/Argentina/Buenos_Aires&range=custom&from=2026-01-02&to=2026-01-02',
  );
  expect(nextDay.longest[0]).toMatchObject({ day: '2026-01-01', events: 2 });
  expect(summary(db).longest[0].day).toBe('2026-01-02');
});

test('content types and timestamp conventions never share a session; tied timestamps stay in theirs', () => {
  const db = database();
  importHistory(db, 'extended', [
    play('2026-01-01T12:00:00Z', 'A'),
    {
      ts: '2026-01-01T12:05:00Z',
      ms_played: MIN,
      episode_name: 'Episode',
      episode_show_name: 'Show',
    },
    play('2026-01-01T12:10:00Z', 'B', 'Beta'),
    play('2026-01-02T12:00:00Z', 'A'),
    play('2026-01-02T12:05:00Z', 'B', 'Beta'),
    play('2026-01-02T12:05:00Z', 'C', 'Gamma'),
    play('2026-01-02T12:10:00Z', 'A'),
    play('2026-01-03T12:00:00Z', 'A'),
  ]);
  importHistory(db, 'recent', [recent('2026-01-03T12:05:00Z')]);
  const music = summary(db);
  expect(music.events).toBe(8);
  // Day 1: the podcast is not seen, so its neighbours share a session.
  // Day 2: the tied pair stays inside one session of four.
  // Day 3: the export event and the recent play stay apart.
  expect(music.sessions).toBe(4);
  expect(music.longest.map((s) => [s.day, s.events])).toEqual([
    ['2026-01-02', 4],
    ['2026-01-01', 2],
    ['2026-01-03', 1],
  ]);
  // With every content type counted, the podcast ends the day 1 session.
  const all = summary(db, 'content=all');
  expect(all.events).toBe(9);
  expect(all.sessions).toBe(6);
  expect(summary(db, 'content=podcast').sessions).toBe(1);
});

test('minute-precision ties keep one session and its earliest start', () => {
  const db = database();
  importHistory(
    db,
    'StreamingHistory_music_0.json',
    [
      ['2025-06-01 12:03', 'a', 3 * MIN],
      ['2025-06-01 12:03', 'b', 20000],
      ['2025-06-01 12:06', 'c', 3 * MIN],
      ['2025-06-01 12:06', 'd', 10000],
      ['2025-06-01 12:06', 'e', 5000],
      ['2025-06-01 12:09', 'f', 3 * MIN],
    ].map(([endTime, trackName, msPlayed]) => ({
      endTime,
      artistName: 'Alpha',
      trackName,
      msPlayed,
    })),
  );
  const result = summary(db);
  expect(result).toMatchObject({ events: 6, sessions: 1, median_events: 6 });
  expect(result.longest[0]).toMatchObject({
    // The earlier start among the two events tied at 12:03.
    start: '2025-06-01T12:00:00.000Z',
    start_derived: true,
    events: 6,
    measured_ms: 9 * MIN + 35000,
  });
  expect(result.start_hours[12]).toBe(1);
  // Six events, but which came first is unknown.
  expect(result.openers).toMatchObject({
    eligible_sessions: 0,
    undetermined_sessions: 1,
    artists: [],
    tracks: [],
  });
});

test('left-out events neither end a session nor bridge two: only the gap between counted events decides', () => {
  const db = database();
  importHistory(db, 'history', [
    // Day 1: an owner-excluded artist sits between two close events.
    play('2026-01-01T12:00:00Z', 'A'),
    play('2026-01-01T12:10:00Z', 'X', 'Hidden'),
    play('2026-01-01T12:20:00Z', 'B'),
    // Day 2: only the excluded event is within 30 minutes of both neighbours;
    // without it the counted events are 50 minutes apart.
    play('2026-01-02T12:00:00Z', 'A'),
    play('2026-01-02T12:25:00Z', 'X', 'Hidden'),
    play('2026-01-02T12:51:00Z', 'B'),
    // Day 3: a source-flagged skip between two close events.
    play('2026-01-03T12:00:00Z', 'A'),
    play('2026-01-03T12:01:00Z', 'S', 'Alpha', 2000, { skipped: true }),
    play('2026-01-03T12:05:00Z', 'B'),
    // Day 4: a 10-second play that only the 30-second filter removes.
    play('2026-01-04T12:00:00Z', 'A'),
    play('2026-01-04T12:01:00Z', 'Short', 'Alpha', 10000),
    play('2026-01-04T12:05:00Z', 'B'),
  ]);
  const analytics = createAnalytics(db);
  const explore = createExplore(db, analytics);
  const before = explore.sessions(filters()).sessions;
  expect(before.events).toBe(11);
  expect(before.sessions).toBe(4);
  addExclusion(db, { kind: 'artist', key: 'hidden' });
  const after = explore.sessions(filters()).sessions;
  expect(after.events).toBe(9);
  // Day 1 stays whole (a 19-minute gap); day 2 splits through its 50-minute
  // gap; the skip on day 3 was never counted.
  expect(after.sessions).toBe(5);
  expect(
    after.longest.map((s) => [s.day, s.events, s.measured_ms]).sort(),
  ).toEqual([
    ['2026-01-01', 2, 2 * MIN],
    ['2026-01-02', 1, MIN],
    ['2026-01-02', 1, MIN],
    ['2026-01-03', 2, 2 * MIN],
    ['2026-01-04', 3, 2 * MIN + 10000],
  ]);
  const minimum = explore.sessions(filters('minimum_ms=30000')).sessions;
  expect(minimum.events).toBe(8);
  // Filtering out the 10-second play changes no boundary, only day 4's sum.
  expect(minimum.sessions).toBe(5);
  expect(minimum.longest.find((s) => s.day === '2026-01-04')).toMatchObject({
    events: 2,
    measured_ms: 2 * MIN,
  });
  expect(minimum.median_events).toBe(after.median_events);
  // A date filter cuts a session at its boundary without touching the rest.
  expect(
    explore.sessions(filters('range=custom&from=2026-01-03&to=2026-01-03'))
      .sessions,
  ).toMatchObject({ events: 2, sessions: 1 });
});

test('summaries state measured denominators, length buckets and leading artists', () => {
  const db = database();
  const artists = createArtists(db);
  importHistory(db, 'history', [
    // 10 measured minutes.
    play('2026-01-01T08:05:00Z', 'A', 'Alpha', 5 * MIN),
    play('2026-01-01T08:10:00Z', 'B', 'Alias', 5 * MIN),
    // 20 measured minutes.
    play('2026-01-02T09:20:00Z', 'C', 'Beta', 20 * MIN),
    // 100 measured minutes across three events.
    play('2026-01-03T10:40:00Z', 'D', 'Beta', 40 * MIN),
    play('2026-01-03T11:20:00Z', 'E', 'Alpha', 40 * MIN),
    play('2026-01-03T11:40:00Z', 'F', 'Beta', 20 * MIN),
    // 5 measured hours in one event.
    play('2026-01-04T20:00:00Z', 'G', 'Unidentified artist', 300 * MIN),
  ]);
  importHistory(db, 'recent', [recent('2026-01-05T12:00:00Z')]);
  artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const result = summary(db);
  expect(result).toMatchObject({
    events: 8,
    sessions: 5,
    measured_sessions: 4,
    median_measured_ms: 60 * MIN,
    average_measured_ms: 107.5 * MIN,
    median_events: 1,
    average_events: 1.6,
  });
  expect(result.lengths).toEqual([
    { label: 'Under 15 min', count: 1 },
    { label: '15–30 min', count: 1 },
    { label: '30–60 min', count: 0 },
    { label: '1–2 hours', count: 1 },
    { label: '2–4 hours', count: 0 },
    { label: '4 hours or more', count: 1 },
  ]);
  expect(result.start_hours[8]).toBe(1);
  expect(result.start_hours[15]).toBe(1);
  expect(result.start_hours.reduce((sum, n) => sum + n, 0)).toBe(5);
  expect(result.longest.map((s) => [s.day, s.measured_ms, s.events])).toEqual([
    ['2026-01-04', 300 * MIN, 1],
    ['2026-01-03', 100 * MIN, 3],
    ['2026-01-02', 20 * MIN, 1],
    ['2026-01-01', 10 * MIN, 2],
  ]);
  // Unidentified credits never lead a session.
  expect(result.longest[0].artists).toEqual([]);
  expect(
    result.longest[1].artists.map((a) => [a.entity.name, a.count]),
  ).toEqual([
    ['Beta', 2],
    ['Combined', 1],
  ]);
  // Grouped credits are one artist.
  expect(
    result.longest[3].artists.map((a) => [a.entity.name, a.count]),
  ).toEqual([['Combined', 2]]);
});

test('openers count the first event of sessions with at least three events and need two such sessions', () => {
  const db = database();
  const day = (d: number, first: string, artist: string, length = 3) =>
    Array.from({ length }, (_, i) =>
      play(
        `2026-01-0${d}T12:0${i}:00Z`,
        i ? `Filler ${i}` : first,
        i ? 'Other' : artist,
      ),
    );
  importHistory(db, 'history', [
    ...day(1, 'Intro', 'Alpha'),
    ...day(2, 'Intro', 'Alpha'),
    ...day(3, 'Second', 'Alpha'),
    ...day(4, 'Once', 'Beta'),
    // Two events: too short to count, even with a familiar opener.
    ...day(5, 'Intro', 'Alpha', 2),
    ...day(6, 'Nameless', 'Unidentified artist'),
    // Two events share the earliest timestamp: the first event is unknown, so
    // this session is in neither the ranking nor its denominator.
    play('2026-01-07T12:00:00Z', 'Intro', 'Alpha'),
    play('2026-01-07T12:00:00Z', 'Tie', 'Other'),
    play('2026-01-07T12:01:00Z', 'Filler 1', 'Other'),
    play('2026-01-07T12:02:00Z', 'Filler 2', 'Other'),
    // A tie later in the session leaves its opener known.
    play('2026-01-08T12:00:00Z', 'Second', 'Alpha'),
    play('2026-01-08T12:01:00Z', 'Tie 1', 'Other'),
    play('2026-01-08T12:01:00Z', 'Tie 2', 'Other'),
    play('2026-01-08T12:02:00Z', 'Filler 2', 'Other'),
  ]);
  const { openers, sessions } = summary(db);
  expect(sessions).toBe(8);
  expect(openers).toMatchObject({
    minimum_events: 3,
    minimum_sessions: 2,
    eligible_sessions: 6,
    undetermined_sessions: 1,
  });
  expect(openers.artists).toEqual([
    {
      entity: {
        key: 'alpha',
        name: 'Alpha',
        artist: 'Alpha',
        uri: null,
        content_type: 'music',
      },
      count: 4,
    },
  ]);
  expect(openers.tracks.map((t) => [t.entity.name, t.count])).toEqual([
    ['Intro', 2],
    ['Second', 2],
  ]);
  expect(openers.tracks.slice(0, 1)).toEqual([
    {
      entity: {
        key: 'spotify:track:Intro',
        name: 'Intro',
        artist: 'Alpha',
        uri: 'spotify:track:Intro',
        content_type: 'music',
      },
      count: 2,
    },
  ]);
});

test('the sessions route is empty-safe, validates filters and follows the archive', async () => {
  const db = database();
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  const get = (query = '') =>
    app.handle(
      new Request('http://127.0.0.1:3005/api/explore/sessions' + query),
    );
  try {
    const empty = await (await get()).json();
    expect(empty.sessions).toMatchObject({
      events: 0,
      sessions: 0,
      median_measured_ms: null,
      average_events: null,
      longest: [],
    });
    expect(empty.sessions.start_hours).toHaveLength(24);
    expect((await get('?minimum_ms=5')).status).toBe(400);
    importHistory(db, 'history', [play('2026-01-01T12:00:00Z')]);
    expect((await (await get()).json()).sessions.sessions).toBe(1);
  } finally {
    app.close();
  }
});

test('medians handle single-element, odd, even, and duplicate-heavy session distributions', () => {
  // Single session: odd length of 1.
  const singleDb = database();
  importHistory(singleDb, 'single', [
    play('2026-01-01T12:00:00Z', 'A', 'Alpha', 7 * MIN),
  ]);
  expect(summary(singleDb)).toMatchObject({
    sessions: 1,
    measured_sessions: 1,
    median_events: 1,
    average_events: 1,
    median_measured_ms: 7 * MIN,
    average_measured_ms: 7 * MIN,
  });

  // Odd count (5 sessions) with unsorted sizes [5, 1, 3, 2, 4] and ms [50, 10, 30, 20, 40] * MIN.
  const oddDb = database();
  const makeSession = (day: number, events: number, totalMs: number) => {
    const perEvent = Math.floor(totalMs / events);
    const remainder = totalMs - perEvent * events;
    return Array.from({ length: events }, (_, i) =>
      play(
        `2026-01-${String(day).padStart(2, '0')}T12:${String(i).padStart(2, '0')}:00Z`,
        `T${day}-${i}`,
        'Alpha',
        perEvent + (i === 0 ? remainder : 0),
      ),
    );
  };
  importHistory(oddDb, 'odd', [
    ...makeSession(1, 5, 50 * MIN),
    ...makeSession(2, 1, 10 * MIN),
    ...makeSession(3, 3, 30 * MIN),
    ...makeSession(4, 2, 20 * MIN),
    ...makeSession(5, 4, 40 * MIN),
  ]);
  expect(summary(oddDb)).toMatchObject({
    sessions: 5,
    measured_sessions: 5,
    median_events: 3,
    average_events: 3,
    median_measured_ms: 30 * MIN,
    average_measured_ms: 30 * MIN,
  });

  // Even count (6 sessions) with unsorted sizes [6, 1, 9, 2, 4, 10] -> sorted [1, 2, 4, 6, 9, 10], median 5.
  // Durations [60, 10, 90, 20, 40, 100] * MIN -> sorted [10, 20, 40, 60, 90, 100], median 50 * MIN.
  const evenDb = database();
  importHistory(evenDb, 'even', [
    ...makeSession(1, 6, 60 * MIN),
    ...makeSession(2, 1, 10 * MIN),
    ...makeSession(3, 9, 90 * MIN),
    ...makeSession(4, 2, 20 * MIN),
    ...makeSession(5, 4, 40 * MIN),
    ...makeSession(6, 10, 100 * MIN),
  ]);
  expect(summary(evenDb)).toMatchObject({
    sessions: 6,
    measured_sessions: 6,
    median_events: 5,
    average_events: 32 / 6,
    median_measured_ms: 50 * MIN,
    average_measured_ms: (320 / 6) * MIN,
  });

  // Duplicate-heavy distribution: 200 sessions with mostly 1-event and 2-event sessions.
  const dupDb = database();
  const dupRecords = [];
  let ts = Date.parse('2026-02-01T00:00:00Z');
  const expectedSizes: number[] = [];
  const expectedTimes: number[] = [];
  for (let i = 0; i < 200; i++) {
    const count = i < 90 ? 1 : i < 190 ? 2 : 5;
    const ms = i < 90 ? MIN : i < 190 ? 2 * MIN : 10 * MIN;
    expectedSizes.push(count);
    expectedTimes.push(ms * count);
    for (let j = 0; j < count; j++) {
      ts += j === 0 ? 60 * MIN : MIN;
      dupRecords.push(
        play(new Date(ts).toISOString(), `D${i}-${j}`, 'Alpha', ms),
      );
    }
  }
  importHistory(dupDb, 'dup', dupRecords);
  expectedSizes.sort((a, b) => a - b);
  expectedTimes.sort((a, b) => a - b);
  expect(summary(dupDb)).toMatchObject({
    sessions: 200,
    measured_sessions: 200,
    median_events: (expectedSizes[99] + expectedSizes[100]) / 2,
    median_measured_ms: (expectedTimes[99] + expectedTimes[100]) / 2,
  });
});

test('longest selects top 8 with exact duration, event-count, and start-time tie-breaking', () => {
  const db = database();
  const makeSession = (isoStart: string, events: number, totalMs: number) => {
    const base = Date.parse(isoStart);
    const perEvent = Math.floor(totalMs / events);
    const remainder = totalMs - perEvent * events;
    return Array.from({ length: events }, (_, i) => {
      const ms = perEvent + (i === 0 ? remainder : 0);
      // First event ends at base + ms so its derived start is exactly base.
      const end = base + ms + i * 2 * MIN;
      return play(
        new Date(end).toISOString(),
        `L-${isoStart}-${i}`,
        'Alpha',
        ms,
      );
    });
  };
  // 11 sessions exercising all tie-break levels and eviction beyond top 8.
  importHistory(db, 'longest-ties', [
    // #10 (evicted): 5 min
    ...makeSession('2026-01-01T10:00:00Z', 1, 5 * MIN),
    // #7: 20 min, 2 events, later start
    ...makeSession('2026-01-02T14:00:00Z', 2, 20 * MIN),
    // #6: 20 min, 2 events, earlier start
    ...makeSession('2026-01-02T10:00:00Z', 2, 20 * MIN),
    // #5: 20 min, 3 events
    ...makeSession('2026-01-03T10:00:00Z', 3, 20 * MIN),
    // #1: 50 min, 1 event
    ...makeSession('2026-01-04T10:00:00Z', 1, 50 * MIN),
    // #8: 20 min, 1 event, earlier start
    ...makeSession('2026-01-05T08:00:00Z', 1, 20 * MIN),
    // #9 (evicted): 20 min, 1 event, later start
    ...makeSession('2026-01-05T12:00:00Z', 1, 20 * MIN),
    // #3: 30 min, 2 events, earlier start
    ...makeSession('2026-01-06T08:00:00Z', 2, 30 * MIN),
    // #4: 30 min, 2 events, later start
    ...makeSession('2026-01-06T12:00:00Z', 2, 30 * MIN),
    // #2: 30 min, 4 events
    ...makeSession('2026-01-07T10:00:00Z', 4, 30 * MIN),
    // #11 (evicted): 3 min
    ...makeSession('2026-01-08T10:00:00Z', 5, 3 * MIN),
  ]);
  const result = summary(db);
  expect(result.sessions).toBe(11);
  expect(result.longest).toHaveLength(8);
  expect(
    result.longest.map((s) => [s.measured_ms / MIN, s.events, s.start]),
  ).toEqual([
    [50, 1, '2026-01-04T10:00:00.000Z'],
    [30, 4, '2026-01-07T10:00:00.000Z'],
    [30, 2, '2026-01-06T08:00:00.000Z'],
    [30, 2, '2026-01-06T12:00:00.000Z'],
    [20, 3, '2026-01-03T10:00:00.000Z'],
    [20, 2, '2026-01-02T10:00:00.000Z'],
    [20, 2, '2026-01-02T14:00:00.000Z'],
    [20, 1, '2026-01-05T08:00:00.000Z'],
  ]);
});

test('openers select top 8 with exact tie-breaking and keys containing quotes or special characters', () => {
  const db = database();
  let ts = Date.parse('2026-03-01T00:00:00Z');
  const records: Record<string, unknown>[] = [];
  const addOpenerSessions = (
    sessionsCount: number,
    title: string,
    artist: string,
    uri: string,
  ) => {
    for (let s = 0; s < sessionsCount; s++) {
      ts += 60 * MIN;
      records.push(
        play(new Date(ts).toISOString(), title, artist, MIN, {
          spotify_track_uri: uri,
        }),
      );
      ts += MIN;
      records.push(
        play(new Date(ts).toISOString(), 'Filler 1', 'Filler Artist', MIN),
      );
      ts += MIN;
      records.push(
        play(new Date(ts).toISOString(), 'Filler 2', 'Filler Artist', MIN),
      );
    }
  };

  // 10 distinct track openers with >= 2 sessions (plus 1 below minimum).
  // Includes identical track names differentiated only by URI (testing identity tie-breaker)
  // and keys containing quotes, backslashes, and colons.
  addOpenerSessions(5, 'Alpha', 'Artist A', 'spotify:track:alpha');
  addOpenerSessions(4, 'Echo "Live"', 'Artist "Q"', 'spotify:track:quote"b');
  addOpenerSessions(4, 'Echo "Live"', 'Artist \\B\\', 'spotify:track:quote"a');
  addOpenerSessions(3, 'Delta', 'Artist D', 'spotify:track:delta');
  addOpenerSessions(3, 'Charlie', 'Artist C', 'spotify:track:charlie');
  addOpenerSessions(2, 'Zulu', 'Artist Z', 'spotify:track:zulu');
  addOpenerSessions(2, 'Bravo', 'Artist B', 'spotify:track:bravo:2');
  addOpenerSessions(2, 'Bravo', 'Artist B2', 'spotify:track:bravo:1');
  addOpenerSessions(2, 'Foxtrot', 'Artist F', 'spotify:track:foxtrot');
  addOpenerSessions(2, 'Golf', 'Artist G', 'spotify:track:golf');
  addOpenerSessions(1, 'Once', 'Artist Once', 'spotify:track:once');

  importHistory(db, 'opener-ties', records);
  const { openers } = summary(db);
  expect(openers.tracks).toHaveLength(8);
  expect(
    openers.tracks.map((t) => [t.entity.name, t.entity.key, t.count]),
  ).toEqual([
    ['Alpha', 'spotify:track:alpha', 5],
    ['Echo "Live"', 'spotify:track:quote"a', 4],
    ['Echo "Live"', 'spotify:track:quote"b', 4],
    ['Charlie', 'spotify:track:charlie', 3],
    ['Delta', 'spotify:track:delta', 3],
    ['Bravo', 'spotify:track:bravo:1', 2],
    ['Bravo', 'spotify:track:bravo:2', 2],
    ['Foxtrot', 'spotify:track:foxtrot', 2],
  ]);
  expect(openers.artists).toHaveLength(8);
  expect(openers.artists.map((a) => [a.entity.name, a.count])).toEqual([
    ['Artist A', 5],
    ['Artist "Q"', 4],
    ['Artist \\B\\', 4],
    ['Artist C', 3],
    ['Artist D', 3],
    ['Artist B', 2],
    ['Artist B2', 2],
    ['Artist F', 2],
  ]);
});
