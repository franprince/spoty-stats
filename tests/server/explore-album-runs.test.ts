import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'bun:test';
import ts from 'typescript';
import type { Observation } from '../../src/shared/types';
import type { openDatabase } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { summarizeAlbumRuns } from '../../src/server/explore/album-runs';
import { estimatedSessions } from '../../src/server/explore/sessions';
import { importHistory, normalize } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import {
  closeDatabases,
  filters,
  memory as database,
} from './fixtures/database';

afterEach(closeDatabases);
const MIN = 60000;
/** Back-to-back three-minute plays of `titles`, the first starting at `start`. */
const album = (
  start: string,
  name: string | null,
  titles: string[],
  artist = 'Alpha',
) =>
  titles.map((title, i) => ({
    ts: new Date(Date.parse(start) + (i + 1) * 3 * MIN)
      .toISOString()
      .replace('.000Z', 'Z'),
    ms_played: 3 * MIN,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: artist,
    spotify_track_uri: `spotify:track:${title}`,
    ...(name === null ? {} : { master_metadata_album_album_name: name }),
  }));
const albumRuns = (db: ReturnType<typeof openDatabase>, query = '') =>
  createExplore(db, createAnalytics(db)).sessions(filters(query)).album_runs;

test('an album run needs five different songs in a row; a repeat neither adds a song nor ends the run', () => {
  const db = database();
  importHistory(db, 'history', [
    // Six events, five songs: one run of five.
    ...album('2026-01-01T12:00:00Z', 'LP', ['a', 'b', 'b', 'c', 'd', 'e']),
    // Five events, four songs: not a run.
    ...album('2026-01-02T12:00:00Z', 'LP', ['a', 'b', 'c', 'd', 'd']),
    // Seven songs in shuffled order still count once.
    ...album('2026-02-03T12:00:00Z', 'LP', ['g', 'c', 'a', 'f', 'b', 'e', 'd']),
    ...album('2026-02-04T12:00:00Z', 'Other', ['o1', 'o2', 'o3', 'o4', 'o5']),
  ]);
  const result = albumRuns(db);
  expect(result).toMatchObject({
    minimum_tracks: 5,
    music_events: 23,
    album_events: 23,
    runs: 3,
    albums: 2,
    years: [{ year: '2026', runs: 3, album_events: 23 }],
  });
  expect(result.top).toEqual([
    {
      key: 'alpha:lp',
      name: 'LP',
      artist: 'Alpha',
      artist_name: 'Alpha',
      artist_key: 'alpha',
      runs: 2,
      longest_run_tracks: 7,
      last_day: '2026-02-03',
    },
    {
      key: 'alpha:other',
      name: 'Other',
      artist: 'Alpha',
      artist_name: 'Alpha',
      artist_key: 'alpha',
      runs: 1,
      longest_run_tracks: 5,
      last_day: '2026-02-04',
    },
  ]);
  // Runs follow the dashboard filters like the sessions around them.
  expect(
    albumRuns(db, 'range=custom&from=2026-01-01&to=2026-01-31'),
  ).toMatchObject({ music_events: 11, runs: 1 });
  expect(albumRuns(db, 'content=podcast')).toMatchObject({
    music_events: 0,
    album_events: 0,
    runs: 0,
    top: [],
    years: [],
  });
});

test('another album or a session boundary interrupts an album run; a left-out event does not', () => {
  const db = database();
  importHistory(db, 'history', [
    // Another album in the middle: three and three, no run.
    ...album('2026-01-01T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-01T12:09:00Z', 'Other', ['x']),
    ...album('2026-01-01T12:12:00Z', 'LP', ['d', 'e', 'f']),
    // More than 30 minutes without an event in the middle: no run.
    ...album('2026-01-02T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-02T12:40:00Z', 'LP', ['d', 'e', 'f']),
    // A song that an exclusion will remove sits inside six songs.
    ...album('2026-01-03T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-03T12:09:00Z', 'LP', ['hidden']),
    ...album('2026-01-03T12:12:00Z', 'LP', ['d', 'e']),
  ]);
  const explore = createExplore(db, createAnalytics(db));
  const before = explore.sessions(filters()).album_runs;
  expect(before.runs).toBe(1);
  expect(before.top[0]).toMatchObject({
    name: 'LP',
    runs: 1,
    longest_run_tracks: 6,
    last_day: '2026-01-03',
  });
  // The excluded song is no longer seen: the run goes on with five songs.
  addExclusion(db, { kind: 'track', key: 'spotify:track:hidden' });
  const after = explore.sessions(filters()).album_runs;
  expect(after).toMatchObject({ music_events: 18, runs: 1 });
  expect(after.top[0]).toMatchObject({ runs: 1, longest_run_tracks: 5 });
  // Leaving out the other album's song joins day 1 into a run of six.
  addExclusion(db, { kind: 'track', key: 'spotify:track:x' });
  const joined = explore.sessions(filters()).album_runs;
  expect(joined).toMatchObject({ music_events: 17, runs: 2 });
  expect(joined.top[0]).toMatchObject({ runs: 2, longest_run_tracks: 6 });
});

test('tied timestamps continue a run within one album and end it across albums', () => {
  const db = database();
  const song = (ts: string, name: string, title: string) => ({
    ts,
    ms_played: 3 * MIN,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: 'Alpha',
    master_metadata_album_album_name: name,
    spotify_track_uri: `spotify:track:${title}`,
  });
  importHistory(db, 'history', [
    // Two songs of the album share a timestamp: still five different songs.
    song('2026-01-01T12:03:00Z', 'LP', 'a'),
    song('2026-01-01T12:06:00Z', 'LP', 'b'),
    song('2026-01-01T12:09:00Z', 'LP', 'c'),
    song('2026-01-01T12:09:00Z', 'LP', 'd'),
    song('2026-01-01T12:12:00Z', 'LP', 'e'),
    // A tie between the album and another one: the order is unknown, so the
    // run of three ends and the tied album song starts none (four follow).
    song('2026-01-02T12:03:00Z', 'LP', 'a'),
    song('2026-01-02T12:06:00Z', 'LP', 'b'),
    song('2026-01-02T12:09:00Z', 'LP', 'c'),
    song('2026-01-02T12:12:00Z', 'LP', 'd'),
    song('2026-01-02T12:12:00Z', 'Other', 'x'),
    song('2026-01-02T12:15:00Z', 'LP', 'e'),
    song('2026-01-02T12:18:00Z', 'LP', 'f'),
    song('2026-01-02T12:21:00Z', 'LP', 'g'),
    song('2026-01-02T12:24:00Z', 'LP', 'h'),
  ]);
  const explore = createExplore(db, createAnalytics(db));
  const result = explore.sessions(filters());
  // Both days are single sessions; ties never split them.
  expect(result.sessions).toMatchObject({ events: 14, sessions: 2 });
  expect(result.album_runs).toMatchObject({ runs: 1, albums: 1 });
  expect(result.album_runs.top[0]).toMatchObject({
    name: 'LP',
    runs: 1,
    longest_run_tracks: 5,
    last_day: '2026-01-01',
  });
});

test('events without a recorded album cannot form runs and stay visible in the denominator', () => {
  const db = database();
  importHistory(
    db,
    'StreamingHistory_music_0.json',
    ['a', 'b', 'c', 'd', 'e', 'f'].map((trackName, i) => ({
      endTime: `2025-06-01 12:0${i}`,
      artistName: 'Alpha',
      trackName,
      msPlayed: MIN,
    })),
  );
  importHistory(db, 'history', [
    ...album('2026-01-01T12:00:00Z', null, ['a', 'b', 'c', 'd', 'e']),
    ...album('2026-01-02T12:00:00Z', 'LP', ['a', 'b', 'c', 'd', 'e']),
    // A song without an album name splits five named songs.
    ...album('2026-01-03T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-03T12:09:00Z', null, ['x']),
    ...album('2026-01-03T12:12:00Z', 'LP', ['d', 'e']),
  ]);
  const result = albumRuns(db);
  expect(result).toMatchObject({
    music_events: 22,
    album_events: 10,
    runs: 1,
    albums: 1,
  });
  // A year without recorded album names says so instead of a bare zero.
  expect(result.years).toEqual([
    { year: '2025', runs: 0, album_events: 0 },
    { year: '2026', runs: 1, album_events: 10 },
  ]);
});

test('an artist group joins credits into one album run and keeps a credited album key', () => {
  const db = database();
  importHistory(db, 'history', [
    ...album('2026-01-01T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-01T12:09:00Z', 'lp', ['d', 'e'], 'Alias'),
    // Another artist's album of the same name is a different album.
    ...album('2026-01-02T12:00:00Z', 'LP', ['a', 'b', 'c']),
    ...album('2026-01-02T12:09:00Z', 'LP', ['d', 'e'], 'Beta'),
  ]);
  const explore = createExplore(db, createAnalytics(db));
  expect(explore.sessions(filters()).album_runs.runs).toBe(0);
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const grouped = explore.sessions(filters()).album_runs;
  expect(grouped.runs).toBe(1);
  expect(grouped.top).toEqual([
    {
      // The most frequent credited spelling opens the album's details.
      key: 'alpha:lp',
      name: 'LP',
      artist: 'Alpha',
      artist_name: 'Combined',
      artist_key: group.key,
      runs: 1,
      longest_run_tracks: 5,
      last_day: '2026-01-01',
    },
  ]);
});

test('album runs list up to twelve albums and resolve saved covers without depending on them', async () => {
  const db = database();
  const albumId = 'A'.repeat(22);
  const trackId = 'T'.repeat(22);
  const songs = ['a', 'b', 'c', 'd', 'e'];
  importHistory(db, 'history', [
    ...Array.from({ length: 13 }, (_, i) =>
      album(
        `2026-01-${String(i + 1).padStart(2, '0')}T12:00:00Z`,
        `Album ${String(i).padStart(2, '0')}`,
        songs.map((song) => `${i}-${song}`),
      ),
    ).flat(),
    ...album('2026-02-01T12:00:00Z', 'Album 12', [...songs, 'f']),
    ...album('2026-02-02T12:00:00Z', 'Album 11', songs),
    ...album('2026-03-01T12:00:00Z', 'Album 11', songs, 'Beta'),
  ]);
  mergeCatalog(
    db,
    'album',
    albumId,
    {
      name: 'Album 12',
      artist: 'Alpha',
      image: 'https://i.scdn.co/image/album',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    'S'.repeat(22),
    { name: 'f', artist: 'Alpha', album: 'Album 12', album_id: albumId },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    trackId,
    {
      name: 'a',
      artist: 'Alpha',
      album: 'Album 11',
      image: 'https://i.scdn.co/image/track',
    },
    'spotify-api',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  try {
    const body = await (
      await app.handle(
        new Request('http://127.0.0.1:3005/api/explore/sessions'),
      )
    ).json();
    const runs = body.album_runs;
    expect(runs).toMatchObject({ runs: 16, albums: 14 });
    expect(runs.top).toHaveLength(12);
    expect(
      runs.top
        .slice(0, 3)
        .map((item: { name: string; artist: string }) => [
          item.name,
          item.artist,
        ]),
    ).toEqual([
      ['Album 12', 'Alpha'],
      ['Album 11', 'Alpha'],
      ['Album 11', 'Beta'],
    ]);
    expect(runs.top[0]).toMatchObject({
      artist_key: 'alpha',
      runs: 2,
      longest_run_tracks: 6,
      last_day: '2026-02-01',
      catalog: { id: albumId, image: 'https://i.scdn.co/image/album' },
    });
    // No saved album: the cover of a saved track with that exact credit.
    expect(runs.top[1]).toMatchObject({
      runs: 2,
      longest_run_tracks: 5,
      catalog: null,
      album_artwork: {
        image: 'https://i.scdn.co/image/track',
        source_track_id: trackId,
      },
    });
    expect(runs.top[2]).toMatchObject({
      runs: 1,
      last_day: '2026-03-01',
      catalog: null,
      album_artwork: null,
    });
  } finally {
    app.close();
  }
});

test('tied timestamps at a run start use the earliest derived start within the opening group', () => {
  const db = database();
  const song = (ts: string, ms: number, title: string) => ({
    ts,
    ms_played: ms,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: 'Alpha',
    master_metadata_album_album_name: 'Midnight LP',
    spotify_track_uri: `spotify:track:${title}`,
  });
  importHistory(db, 'history', [
    // Opening timestamp group has two tied events; the second has a longer
    // duration whose derived start crosses back into 2025-12-31.
    song('2026-01-01T00:02:00Z', 1 * MIN, 'a'),
    song('2026-01-01T00:02:00Z', 5 * MIN, 'b'),
    song('2026-01-01T00:05:00Z', 3 * MIN, 'c'),
    song('2026-01-01T00:08:00Z', 3 * MIN, 'd'),
    // A later event with a very long duration must not shift the opening start.
    song('2026-01-01T00:11:00Z', 20 * MIN, 'e'),
  ]);
  const result = albumRuns(db);
  expect(result).toMatchObject({
    runs: 1,
    albums: 1,
    years: [
      { year: '2025', runs: 1, album_events: 0 },
      { year: '2026', runs: 0, album_events: 5 },
    ],
  });
  expect(result.top[0]).toMatchObject({
    name: 'Midnight LP',
    last_day: '2025-12-31',
    longest_run_tracks: 5,
  });
});

test('repeated tracks across five or more events with fewer than five unique tracks do not form a run or leak into the next stretch', () => {
  const db = database();
  importHistory(db, 'history', [
    // Six events, only four unique tracks: rejected after counting distinct tracks.
    ...album('2026-01-01T12:00:00Z', 'Repeats', ['a', 'b', 'a', 'c', 'd', 'b']),
    // Immediately followed in the same session by four unique tracks of another
    // album: must still be rejected (reusable track set must be cleared).
    ...album('2026-01-01T12:18:00Z', 'Short', ['s1', 's2', 's3', 's4']),
    // Immediately followed by five unique tracks: must qualify cleanly.
    ...album('2026-01-01T12:30:00Z', 'Valid', ['v1', 'v2', 'v3', 'v4', 'v5']),
  ]);
  const result = albumRuns(db);
  expect(result).toMatchObject({
    music_events: 15,
    album_events: 15,
    runs: 1,
    albums: 1,
  });
  expect(result.top).toEqual([
    {
      key: 'alpha:valid',
      name: 'Valid',
      artist: 'Alpha',
      artist_name: 'Alpha',
      artist_key: 'alpha',
      runs: 1,
      longest_run_tracks: 5,
      last_day: '2026-01-01',
    },
  ]);
});

test('artist group credit spelling tie-breaks and mixed-capitalization credits preserve first-seen spelling', () => {
  const db = database();
  importHistory(db, 'history', [
    // Equal credit counts between Alpha and Alias: localeCompare on key picks alias:lp.
    ...album('2026-01-01T12:00:00Z', 'LP', ['a', 'b', 'c'], 'Alpha'),
    ...album('2026-01-01T12:09:00Z', 'Lp', ['d', 'e', 'f'], 'Alias'),
    // Mixed capitalization of the same normalized credit key across runs keeps
    // the first credited spelling ('Beta' / 'Mixed Case').
    ...album('2026-01-02T12:00:00Z', 'Mixed Case', ['m1'], 'Beta'),
    ...album(
      '2026-01-02T12:03:00Z',
      'mixed case',
      ['m2', 'm3', 'm4', 'm5'],
      'BETA',
    ),
    ...album(
      '2026-01-03T12:00:00Z',
      'MIXED CASE',
      ['m1', 'm2', 'm3', 'm4', 'm5'],
      'beta',
    ),
  ]);
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const result = albumRuns(db);
  expect(result.runs).toBe(3);
  expect(result.albums).toBe(2);
  expect(result.top).toEqual([
    {
      key: 'beta:mixed case',
      name: 'Mixed Case',
      artist: 'Beta',
      artist_name: 'Beta',
      artist_key: 'beta',
      runs: 2,
      longest_run_tracks: 5,
      last_day: '2026-01-03',
    },
    {
      key: 'alias:lp',
      name: 'Lp',
      artist: 'Alias',
      artist_name: 'Combined',
      artist_key: group.key,
      runs: 1,
      longest_run_tracks: 6,
      last_day: '2026-01-01',
    },
  ]);
});

test('artist and album names containing colons or quotes do not collide', () => {
  const db = database();
  importHistory(db, 'history', [
    // Adjacent stretches whose naive `${artist}:${album}` concatenation would match.
    ...album('2026-01-01T12:00:00Z', 'C', ['a1', 'a2', 'a3'], 'A:B'),
    ...album('2026-01-01T12:09:00Z', 'B:C', ['b1', 'b2', 'b3'], 'A'),
    // Separate qualifying runs for each, plus names containing quotes.
    ...album(
      '2026-01-02T12:00:00Z',
      'C',
      ['c1', 'c2', 'c3', 'c4', 'c5'],
      'A:B',
    ),
    ...album(
      '2026-01-03T12:00:00Z',
      'B:C',
      ['d1', 'd2', 'd3', 'd4', 'd5'],
      'A',
    ),
    ...album(
      '2026-01-04T12:00:00Z',
      'LP: "Vol 1"',
      ['q1', 'q2', 'q3', 'q4', 'q5'],
      'Artist "One"',
    ),
  ]);
  const result = albumRuns(db);
  expect(result.runs).toBe(3);
  expect(result.albums).toBe(3);
  expect(result.top.map((item) => [item.artist, item.name, item.key])).toEqual([
    ['Artist "One"', 'LP: "Vol 1"', 'artist "one":lp: "vol 1"'],
    ['A', 'B:C', 'a:b:c'],
    ['A:B', 'C', 'a:b:c'],
  ]);
});

test('multi-album timestamp ties with three or more plays count every named album without short-circuiting', () => {
  const db = database();
  const song = (ts: string, name: string | null, title: string) => ({
    ts,
    ms_played: 3 * MIN,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: 'Alpha',
    spotify_track_uri: `spotify:track:${title}`,
    ...(name === null ? {} : { master_metadata_album_album_name: name }),
  });
  importHistory(db, 'history', [
    // Three different albums sharing one timestamp: all three count.
    song('2026-01-01T12:03:00Z', 'LP', 'a1'),
    song('2026-01-01T12:06:00Z', 'LP', 'a2'),
    song('2026-01-01T12:09:00Z', 'LP', 't1'),
    song('2026-01-01T12:09:00Z', 'Other', 't2'),
    song('2026-01-01T12:09:00Z', 'Third', 't3'),
    // Four tied plays starting with an album-less play followed by three named albums.
    song('2026-01-01T12:12:00Z', null, 'u1'),
    song('2026-01-01T12:12:00Z', 'LP', 't4'),
    song('2026-01-01T12:12:00Z', 'Other', 't5'),
    song('2026-01-01T12:12:00Z', 'Third', 't6'),
    // Four tied plays where the mismatch happens at index 1, followed by album-less and named plays.
    song('2026-01-01T12:15:00Z', 'LP', 't7'),
    song('2026-01-01T12:15:00Z', 'Other', 't8'),
    song('2026-01-01T12:15:00Z', null, 'u2'),
    song('2026-01-01T12:15:00Z', 'Third', 't9'),
    // Clean five-track run afterward still qualifies.
    ...album('2026-01-01T12:15:00Z', 'LP', ['r1', 'r2', 'r3', 'r4', 'r5']),
  ]);
  const result = albumRuns(db);
  expect(result).toMatchObject({
    music_events: 18,
    album_events: 16,
    runs: 1,
    albums: 1,
    years: [{ year: '2026', runs: 1, album_events: 16 }],
  });
  expect(result.top[0]).toMatchObject({
    name: 'LP',
    runs: 1,
    longest_run_tracks: 5,
    last_day: '2026-01-01',
  });
});

test('sessions crossing a local year boundary split album_events and keep album-less years visible', () => {
  const db = database();
  const song = (
    ts: string,
    ms: number,
    name: string | null,
    title: string,
  ) => ({
    ts,
    ms_played: ms,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: 'Alpha',
    spotify_track_uri: `spotify:track:${title}`,
    ...(name === null ? {} : { master_metadata_album_album_name: name }),
  });
  importHistory(db, 'history', [
    // Session 1 crosses 2024-12-31 -> 2025-01-01 in America/New_York (UTC-5):
    // two album-less plays in 2024, two named plays in 2025.
    song('2025-01-01T04:50:00Z', 3 * MIN, null, 'ny24-a'),
    song('2025-01-01T04:55:00Z', 3 * MIN, null, 'ny24-b'),
    song('2025-01-01T05:03:00Z', 3 * MIN, 'LP', 'ny25-a'),
    song('2025-01-01T05:06:00Z', 3 * MIN, 'LP', 'ny25-b'),
    // Session 2 crosses 2025-12-31 -> 2026-01-01 in America/New_York:
    // one named play and one album-less play in 2025, then a 5-track run in 2026
    // whose tied opening group has an earliest derived start on 2025-12-31.
    song('2026-01-01T04:55:00Z', 3 * MIN, 'Other', 'ny25-c'),
    song('2026-01-01T04:58:00Z', 3 * MIN, null, 'ny25-d'),
    song('2026-01-01T05:02:00Z', 1 * MIN, 'Midnight LP', 'm1'),
    song('2026-01-01T05:02:00Z', 5 * MIN, 'Midnight LP', 'm2'),
    song('2026-01-01T05:05:00Z', 3 * MIN, 'Midnight LP', 'm3'),
    song('2026-01-01T05:08:00Z', 3 * MIN, 'Midnight LP', 'm4'),
    song('2026-01-01T05:11:00Z', 3 * MIN, 'Midnight LP', 'm5'),
    // Session 3 crosses 2026-12-31 -> 2027-01-01 in America/New_York:
    // named play in 2026 followed by an album-less play in 2027.
    song('2027-01-01T04:57:00Z', 3 * MIN, 'LP', 'ny26-z'),
    song('2027-01-01T05:02:00Z', 3 * MIN, null, 'ny27-a'),
  ]);
  const result = albumRuns(db, 'timezone=America/New_York');
  expect(result).toMatchObject({
    music_events: 13,
    album_events: 9,
    runs: 1,
    albums: 1,
    years: [
      { year: '2024', runs: 0, album_events: 0 },
      { year: '2025', runs: 1, album_events: 3 },
      { year: '2026', runs: 0, album_events: 6 },
      { year: '2027', runs: 0, album_events: 0 },
    ],
  });
  expect(result.top[0]).toMatchObject({
    name: 'Midnight LP',
    runs: 1,
    longest_run_tracks: 5,
    last_day: '2025-12-31',
  });
});

test('single-pass summarizeAlbumRuns matches two-pass output and avoids per-row local scans', () => {
  const db = database();
  const baseData = createAnalytics(db).exploreData(
    filters('timezone=America/New_York'),
  );
  const rows: Observation[] = [];
  const totalSessions = 3000;
  const sessionSize = 10;
  let ts = Date.parse('2022-12-31T04:50:00Z');
  for (let s = 0; s < totalSessions; s++) {
    const isPodcast = s % 25 === 0;
    const isBoundary = s % 500 === 0;
    if (isBoundary) {
      const year = 2023 + Math.floor(s / 500);
      ts = Date.parse(`${year}-01-01T04:50:00Z`);
    } else {
      ts += 45 * MIN;
    }
    for (let i = 0; i < sessionSize; i++) {
      // Create a 3-way multi-album tie in some sessions.
      const tied = !isPodcast && s % 10 === 1 && (i === 4 || i === 5);
      if (!tied) ts += 3 * MIN;
      const albumIndex = tied ? i : s % 15;
      const hasAlbum = !isPodcast && !(s % 7 === 0 && i < 3);
      const trackId = `s${s}-t${i}`;
      rows.push({
        id: `row-${rows.length + 1}`,
        source: 'extended',
        content_type: isPodcast ? 'podcast' : 'music',
        occurred_at: ts,
        timestamp_kind: 'end',
        precision: 'second',
        title: `Track ${trackId}`,
        artist: isPodcast ? 'Podcast Host' : `Artist ${s % 5}`,
        album: hasAlbum ? `Album ${albumIndex}` : null,
        uri: isPodcast ? null : `spotify:track:${trackId}`,
        ms_played: 3 * MIN,
        track_duration_ms: null,
        skipped: null,
        reason_end: null,
        match_key: trackId,
        identity_key: isPodcast ? trackId : `spotify:track:${trackId}`,
        occurrence: 0,
        raw_json: '{}',
      });
    }
  }
  const groups = estimatedSessions(rows);

  let localCalls = 0;
  let rowsReads = 0;
  const trackedData = {
    ...baseData,
    get rows() {
      rowsReads++;
      return rows;
    },
    local: (ms: number) => {
      localCalls++;
      return baseData.local(ms);
    },
  };
  const singlePass = summarizeAlbumRuns(trackedData, groups);

  // Compute reference counts with the legacy first pass over data.rows.
  const refYears = new Map<string, number>();
  const refNames = new Map<string, string>();
  let refMusicEvents = 0;
  let refAlbumEvents = 0;
  for (const row of rows) {
    if (row.content_type !== 'music') continue;
    refMusicEvents++;
    const y = baseData.local(row.occurred_at).day.slice(0, 4);
    if (!refYears.has(y)) refYears.set(y, 0);
    if (!row.album) continue;
    let normalized = refNames.get(row.album);
    if (normalized === undefined) {
      normalized = normalize(row.album);
      refNames.set(row.album, normalized);
    }
    if (!normalized) continue;
    refAlbumEvents++;
    refYears.set(y, (refYears.get(y) ?? 0) + 1);
  }
  expect(singlePass.music_events).toBe(refMusicEvents);
  expect(singlePass.album_events).toBe(refAlbumEvents);
  expect(
    singlePass.years.map(({ year, album_events }) => ({ year, album_events })),
  ).toEqual(
    [...refYears]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, album_events]) => ({ year, album_events })),
  );
  // Single-pass never rescans data.rows and avoids calling local() per music event.
  expect(rowsReads).toBe(0);
  expect(localCalls).toBeLessThan(singlePass.music_events / 3);
});

test('single-event music sessions resolve local year once and ignore whitespace-only album names', () => {
  const db = database();
  const baseData = createAnalytics(db).exploreData(
    filters('timezone=America/New_York'),
  );
  const makeRow = (
    id: string,
    ts: string,
    albumName: string | null,
  ): Observation => ({
    id,
    source: 'extended',
    content_type: 'music',
    occurred_at: Date.parse(ts),
    timestamp_kind: 'end',
    precision: 'second',
    title: `Track ${id}`,
    artist: 'Alpha',
    album: albumName,
    uri: `spotify:track:${id}`,
    ms_played: 3 * MIN,
    track_duration_ms: null,
    skipped: null,
    reason_end: null,
    match_key: id,
    identity_key: `spotify:track:${id}`,
    occurrence: 0,
    raw_json: '{}',
  });
  const rows: Observation[] = [
    makeRow('r1', '2025-06-01T12:00:00Z', '   '),
    makeRow('r2', '2026-06-01T12:00:00Z', 'LP'),
  ];
  const groups = estimatedSessions(rows);
  expect(groups.map((group) => group.length)).toEqual([1, 1]);

  let localCalls = 0;
  let rowsReads = 0;
  const result = summarizeAlbumRuns(
    {
      ...baseData,
      get rows() {
        rowsReads++;
        return rows;
      },
      local: (ms: number) => {
        localCalls++;
        return baseData.local(ms);
      },
    },
    groups,
  );
  expect(result).toMatchObject({
    music_events: 2,
    album_events: 1,
    runs: 0,
    albums: 0,
    years: [
      { year: '2025', runs: 0, album_events: 0 },
      { year: '2026', runs: 0, album_events: 1 },
    ],
  });
  expect(rowsReads).toBe(0);
  expect(localCalls).toBe(2);
});

const FORBIDDEN_TIMING_APIS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  [
    ['performance', new Set(['now'])],
    ['Date', new Set(['now'])],
    ['process', new Set(['hrtime'])],
    ['Bun', new Set(['nanoseconds'])],
  ],
);

const findWallClockTimingUsages = (sourceText: string): string[] => {
  const sourceFile = ts.createSourceFile(
    'explore-album-runs.test.ts',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const violations: string[] = [];
  const rootObjectName = (expr: ts.Expression): string | null => {
    if (ts.isIdentifier(expr)) return expr.text;
    if (
      ts.isPropertyAccessExpression(expr) &&
      ts.isIdentifier(expr.expression) &&
      expr.expression.text === 'globalThis'
    ) {
      return expr.name.text;
    }
    return null;
  };
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const target = rootObjectName(node.expression);
      const member = node.name.text;
      if (target && FORBIDDEN_TIMING_APIS.get(target)?.has(member)) {
        violations.push(`${target}.${member}`);
      }
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      const target = rootObjectName(node.expression);
      const member = node.argumentExpression.text;
      if (target && FORBIDDEN_TIMING_APIS.get(target)?.has(member)) {
        violations.push(`${target}.${member}`);
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer
    ) {
      const target = rootObjectName(node.initializer);
      const blocked = target ? FORBIDDEN_TIMING_APIS.get(target) : undefined;
      if (target && blocked) {
        for (const el of node.name.elements) {
          const prop = el.propertyName ?? el.name;
          const member =
            ts.isIdentifier(prop) || ts.isStringLiteralLike(prop)
              ? prop.text
              : null;
          if (member && blocked.has(member)) {
            violations.push(`${target}.${member}`);
          }
        }
      }
    } else if (
      ts.isNewExpression(node) &&
      rootObjectName(node.expression) === 'Date' &&
      (!node.arguments || node.arguments.length === 0)
    ) {
      violations.push('new Date()');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return violations;
};

test('explore-album-runs.test.ts avoids wall-clock timing APIs in favor of deterministic assertions', () => {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  expect(findWallClockTimingUsages(source)).toEqual([]);
  // Guard that the static check itself flags wall-clock timing comparisons.
  expect(
    findWallClockTimingUsages(
      'const t0 = performance.now(); expect(performance.now() - t0).toBeLessThan(10);',
    ),
  ).toEqual(['performance.now', 'performance.now']);
  expect(
    findWallClockTimingUsages(
      'const a = Date.now(); const b = process.hrtime.bigint(); const c = Bun.nanoseconds(); const d = new Date();',
    ),
  ).toEqual(['Date.now', 'process.hrtime', 'Bun.nanoseconds', 'new Date()']);
});
