import { afterEach, expect, test } from 'bun:test';
import type { openDatabase } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { importHistory } from '../../src/server/importer';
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
