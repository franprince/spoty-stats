import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';

const event = (day: string, artist: string, title = artist + ' song') => ({
  ts: day + 'T10:00:00Z',
  ms_played: 60000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: artist + ' album',
  spotify_track_uri: 'spotify:track:' + (artist + title).padEnd(22, 'x'),
  skipped: false,
});
const times = (count: number, day: string, artist: string, title?: string) =>
  Array.from({ length: count }, (_, i) =>
    event(
      day.slice(0, 8) + String(Number(day.slice(8)) + i).padStart(2, '0'),
      artist,
      title,
    ),
  );
const filters = (q = 'range=all') =>
  parseFilters(new URLSearchParams('timezone=UTC&' + q));

test('details carry the selection total and every month with its chart rank', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      ...times(3, '2025-01-01', 'Alpha'),
      ...times(2, '2025-01-10', 'Beta'),
      ...times(1, '2025-03-01', 'Alpha'),
      ...times(5, '2025-03-10', 'Beta'),
    ]);
    const analytics = createAnalytics(db);
    const alpha = analytics.details(filters(), 'artist', 'alpha')!;
    expect(alpha.selection_events).toBe(11);
    expect(alpha.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 180000, rank: 1 },
      { month: '2025-02', events: 0, measured_ms: 0, rank: null },
      { month: '2025-03', events: 1, measured_ms: 60000, rank: 2 },
    ]);
    // A month's counts are the selection's: a custom range keeps its months.
    const march = analytics.details(
      filters('range=custom&from=2025-03-01&to=2025-03-31'),
      'artist',
      'alpha',
    )!;
    expect(march.selection_events).toBe(6);
    expect(march.months).toEqual([
      { month: '2025-03', events: 1, measured_ms: 60000, rank: 2 },
    ]);
  } finally {
    db.close();
  }
});

test('ties share a place, and songs and albums rank among their own kind', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      ...times(2, '2025-01-05', 'Beta', 'Two'),
      ...times(3, '2025-01-10', 'Beta', 'Three'),
    ]);
    const analytics = createAnalytics(db);
    const alpha = analytics.details(filters(), 'artist', 'alpha')!;
    // Beta leads with 5; Alpha is second.
    expect(alpha.months?.[0]).toMatchObject({ events: 2, rank: 2 });
    const one = analytics.details(
      filters(),
      'track',
      'spotify:track:' + 'AlphaOne'.padEnd(22, 'x'),
    )!;
    // "Three" has 3; "One" and "Two" tie on 2 and share second place.
    expect(one.months?.[0]).toMatchObject({ events: 2, rank: 2 });
    const album = analytics.details(filters(), 'album', 'alpha:alpha album')!;
    expect(album.months?.[0]).toMatchObject({ events: 2, rank: 2 });
  } finally {
    db.close();
  }
});

test('months are local: a listen late on January 31 in UTC is February in Tokyo', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      { ...event('2025-01-10', 'Alpha'), ts: '2025-01-10T10:00:00Z' },
      { ...event('2025-01-31', 'Alpha'), ts: '2025-01-31T23:30:00Z' },
    ]);
    const analytics = createAnalytics(db);
    const at = (timezone: string) =>
      analytics
        .details(
          parseFilters(new URLSearchParams(`range=all&timezone=${timezone}`)),
          'artist',
          'alpha',
        )!
        .months?.map((m) => [m.month, m.events]);
    expect(at('UTC')).toEqual([['2025-01', 2]]);
    expect(at('Asia/Tokyo')).toEqual([
      ['2025-01', 1],
      ['2025-02', 1],
    ]);
  } finally {
    db.close();
  }
});

test('songs chart among songs: an episode neither takes a place nor gets one', () => {
  const db = openDatabase(':memory:');
  try {
    const episode = (day: string) => ({
      ts: day + 'T12:00:00Z',
      ms_played: 120000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'P'.repeat(22),
    });
    importHistory(db, 'a.json', [
      ...times(2, '2025-01-01', 'Alpha', 'One'),
      episode('2025-01-05'),
      episode('2025-01-06'),
      episode('2025-01-07'),
    ]);
    const analytics = createAnalytics(db);
    const all = parseFilters(
      new URLSearchParams('range=all&timezone=UTC&content=all'),
    );
    const song = analytics.details(
      all,
      'track',
      'spotify:track:' + 'AlphaOne'.padEnd(22, 'x'),
    )!;
    expect(song.months).toEqual([
      { month: '2025-01', events: 2, measured_ms: 120000, rank: 1 },
    ]);
    const show = analytics.history(all, 0, 1).items[0];
    const id = analytics.details(all, 'track', show.uri!);
    expect(id?.months).toEqual([
      { month: '2025-01', events: 3, measured_ms: 360000, rank: null },
    ]);
  } finally {
    db.close();
  }
});
