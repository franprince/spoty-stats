import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import {
  estimatedSessions,
  type ExploreData,
} from '../../src/server/explore/sessions';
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
    tied_events: 0,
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
  const { sessions } = estimatedSessions({
    insightArchive: rows,
    rows,
  } as ExploreData);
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

test('timestamp conventions, tied timestamps and content types never share a session', () => {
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
  // Every event stands alone: podcast between, a tied pair, a convention change.
  expect(music.sessions).toBe(8);
  expect(music.tied_events).toBe(2);
  const all = summary(db, 'content=all');
  expect(all.events).toBe(9);
  expect(all.sessions).toBe(9);
  expect(summary(db, 'content=podcast').sessions).toBe(1);
});

test('excluded and filtered-out events end a session and never bridge two; rule-skipped music does neither', () => {
  const db = database();
  importHistory(db, 'history', [
    // Day 1: an owner-excluded artist sits between two close events.
    play('2026-01-01T12:00:00Z', 'A'),
    play('2026-01-01T12:10:00Z', 'X', 'Hidden'),
    play('2026-01-01T12:20:00Z', 'B'),
    // Day 2: only the excluded event is within 30 minutes of both neighbours.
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
  // Days 1 and 2 split in two; days 3 and 4 stay whole.
  expect(after.sessions).toBe(6);
  expect(after.longest.find((s) => s.day === '2026-01-03')).toMatchObject({
    events: 2,
    measured_ms: 2 * MIN,
  });
  expect(after.longest.find((s) => s.day === '2026-01-04')).toMatchObject({
    events: 3,
  });
  const minimum = explore.sessions(filters('minimum_ms=30000')).sessions;
  expect(minimum.events).toBe(8);
  // The filtered 10-second play now ends the day 4 session as well.
  expect(minimum.sessions).toBe(7);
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
  ]);
  const { openers, sessions } = summary(db);
  expect(sessions).toBe(6);
  expect(openers).toMatchObject({
    minimum_events: 3,
    minimum_sessions: 2,
    eligible_sessions: 5,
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
      count: 3,
    },
  ]);
  expect(openers.tracks).toEqual([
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
