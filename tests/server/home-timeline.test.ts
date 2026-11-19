import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { createListeningStories } from '../../src/server/listening-stories';
import { createHomeTimeline, withTies } from '../../src/server/home-timeline';
import { createApp } from '../../src/server/http';

const event = (day: string, artist = 'Alpha', title = artist + ' song') => ({
  ts: day + 'T10:00:00Z',
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: artist + ' album',
  spotify_track_uri: 'spotify:track:' + artist + title.length,
  skipped: false,
});
const filters = (q = '') =>
  parseFilters(new URLSearchParams('range=all&timezone=UTC' + q));

test('monthly leader shares equal the Listening stories event shares', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
      event('2025-01-03', 'Beta'),
      { ...event('2025-01-04'), master_metadata_album_artist_name: null },
      event('2025-03-31', 'Gamma'),
    ]);
    const analytics = createAnalytics(db);
    const home = createHomeTimeline(db, analytics, false)(filters());
    const stories = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
    )(filters());
    expect(home.months.map((m) => m.month)).toEqual([
      '2025-01',
      '2025-02',
      '2025-03',
    ]);
    for (const [i, month] of home.months.entries()) {
      const story = stories.months[i];
      expect(month.events).toBe(story.events);
      expect(month.partial).toBe(story.partial);
      expect(month.supported).toBe(story.supported);
      expect(month.leaders.map((l) => [l.key, l.share])).toEqual(
        (story.leaders ?? []).map((l) => [l.key, l.share]),
      );
    }
    // Unidentified credits stay in the denominator.
    expect(home.months[0].events).toBe(4);
    expect(home.months[0].leaders[0]).toMatchObject({ share: 0.5 });
    expect(home.months[1]).toMatchObject({ events: 0, leaders: [] });
  } finally {
    db.close();
  }
});

test('songs, albums and artwork keys describe the month', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01', 'Alpha', 'One'),
      event('2025-01-02', 'Alpha', 'One'),
      event('2025-01-03', 'Alpha', 'Three'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const [month] = home.months;
    expect(month.songs.map((s) => [s.name, s.events])).toEqual([
      ['One', 2],
      ['Three', 1],
    ]);
    expect(month.albums[0]).toMatchObject({ name: 'Alpha album', events: 3 });
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        'artist:' + month.leaders[0].key,
        'album:' + month.albums[0].key,
        'track:' + month.songs[0].key,
      ]),
    );
    expect(home.summary.songs.map((s) => s.key)).toEqual(
      month.songs.map((s) => s.key),
    );
    expect(home.summary.albums.map((a) => a.key)).toEqual(
      month.albums.map((a) => a.key),
    );
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        ...home.summary.leaders.map((l) => 'artist:' + l.key),
        ...home.summary.songs.map((s) => 'track:' + s.key),
        ...home.summary.albums.map((a) => 'album:' + a.key),
      ]),
    );
  } finally {
    db.close();
  }
});

test('the summary counts the whole selection with the month rules', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02', 'Beta'),
      event('2025-01-03', 'Beta'),
      { ...event('2025-01-04'), master_metadata_album_artist_name: null },
      event('2025-03-31', 'Gamma'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const { summary } = home;
    expect(summary).toMatchObject({ events: 5, active_days: 5, months: 2 });
    expect(summary.leaders[0]).toMatchObject({
      name: 'Beta',
      events: 2,
      share: 0.4,
    });
    for (const name of ['Alpha', 'Gamma'])
      expect(summary.leaders.find((l) => l.name === name)).toMatchObject({
        events: 1,
        share: 0.2,
      });
    expect(summary.leaders.reduce((n, l) => n + l.events, 0)).toBe(5);
    expect(home.months[0].leaders.reduce((n, l) => n + l.events, 0)).toBe(
      home.months[0].events,
    );
  } finally {
    db.close();
  }
});

test('the summary follows the period', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-03-31', 'Gamma'),
    ]);
    const { summary } = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(
      parseFilters(
        new URLSearchParams(
          'range=custom&from=2025-03-01&to=2025-03-31&timezone=UTC',
        ),
      ),
    );
    expect(summary.events).toBe(1);
    expect(summary.leaders[0].name).toBe('Gamma');
  } finally {
    db.close();
  }
});

test('the summary counts listens older than the 240 shown months', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2004-01-01'), event('2025-01-01')]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    expect(home.truncated).toBe(true);
    expect(home.summary.events).toBe(2);
    expect(home.summary.months).toBe(2);
  } finally {
    db.close();
  }
});

test('an empty selection has an empty summary', () => {
  const db = openDatabase(':memory:');
  try {
    const { summary } = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(filters());
    expect(summary).toEqual({
      events: 0,
      measured_ms: 0,
      measured_events: 0,
      active_days: 0,
      months: 0,
      leaders: [],
      songs: [],
      albums: [],
    });
  } finally {
    db.close();
  }
});

test('songs and albums played in several months are counted once per listen in the summary', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2025-01-01'),
      event('2025-01-02'),
      event('2025-03-01'),
      event('2025-03-02'),
      event('2025-03-03'),
    ]);
    const home = createHomeTimeline(db, createAnalytics(db), false)(filters());
    const [jan, , mar] = home.months;
    expect(home.summary.songs[0].events).toBe(5);
    expect(home.summary.albums[0].events).toBe(5);
    expect(jan.songs[0].events).toBe(2);
    expect(jan.albums[0].events).toBe(2);
    expect(mar.songs[0].events).toBe(3);
    expect(mar.albums[0].events).toBe(3);
  } finally {
    db.close();
  }
});

test('withTies keeps every item tied with the last shown rank, up to the cap', () => {
  const items = [5, 4, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1].map((events) => ({
    events,
  }));
  expect(withTies(items, 6, 10)).toHaveLength(10);
  expect(withTies(items.slice(0, 7), 6, 10)).toHaveLength(7);
  expect(withTies([{ events: 3 }, { events: 2 }], 6, 10)).toHaveLength(2);
});

test('the period selection is reported and the route serves the timeline', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [event('2025-01-15'), event('2026-03-15')]);
    const home = createHomeTimeline(
      db,
      createAnalytics(db),
      false,
    )(parseFilters(new URLSearchParams('range=12m&timezone=UTC')));
    expect(home.period).toEqual({ from: '2025-03-15', to: '2026-03-15' });
    expect(home.months.at(-1)?.month).toBe('2026-03');
    const app = createApp(db, { publicUrl: 'http://localhost:3001' });
    const response = await app.handle(
      new Request('http://localhost:3001/api/home-timeline?range=all'),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).months.length).toBe(15);
  } finally {
    db.close();
  }
});
