import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';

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
      runs: 2,
      longest_run_tracks: 7,
      last_day: '2026-02-03',
    },
    {
      key: 'alpha:other',
      name: 'Other',
      artist: 'Alpha',
      artist_name: 'Alpha',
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
  artists.group({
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
