import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createApp } from '../../src/server/http';
import { mergeCatalog, setImageOverride } from '../../src/server/catalog';
import type { Report } from '../../src/shared/types';

const databases: ReturnType<typeof openDatabase>[] = [];
const apps: ReturnType<typeof createApp>[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const db of databases.splice(0)) db.close();
});
const memory = () => {
  const db = openDatabase(':memory:');
  databases.push(db);
  return db;
};
const event = (ts: string, id = 'a', title = 'Favorite') => ({
  ts,
  ms_played: 60000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${id.repeat(22).slice(0, 22)}`,
});

test('weekly chart uses the winning track, selected timezone, filtered days and explicit ties', () => {
  const db = memory();
  importHistory(db, 'weekly.json', [
    event('2026-09-21T01:00:00Z'), // Sunday in Buenos Aires; excluded.
    event('2026-09-22T01:00:00Z'), // Monday locally.
    event('2026-09-23T01:00:00Z'), // Tuesday locally.
    event('2026-09-23T02:00:00Z', 'b', 'Other'),
    event('2026-09-23T02:10:00Z', 'b', 'Other'),
    event('2026-09-24T12:00:00Z'), // Outside the chosen period.
  ]);
  const report = createAnalytics(db).report(
    parseFilters(
      new URLSearchParams({
        range: 'custom',
        from: '2026-09-21',
        to: '2026-09-23',
        timezone: 'America/Argentina/Buenos_Aires',
      }),
    ),
  );
  expect(report.weekly).toHaveLength(1);
  expect(report.weekly[0]).toMatchObject({
    title: 'Favorite',
    count: 2,
    tied_tracks: 2,
  });
  expect(report.weekly[0].daily).toEqual([
    { date: '2026-09-21', count: 1, in_period: true },
    { date: '2026-09-22', count: 1, in_period: true },
    { date: '2026-09-23', count: 0, in_period: true },
    ...['24', '25', '26', '27'].map((day) => ({
      date: `2026-09-${day}`,
      count: 0,
      in_period: false,
    })),
  ]);
});

test('a weekly winner outside the top 100 gets saved artwork and respects explicit hiding', async () => {
  const db = memory();
  const otherTracks = Array.from({ length: 101 }, (_, i) =>
    [0, 1].map((minute) =>
      event(
        `2026-09-14T12:${String(minute).padStart(2, '0')}:00Z`,
        String(i).padStart(22, '0'),
        `Track ${i}`,
      ),
    ),
  ).flat();
  importHistory(db, 'ranking.json', [
    ...otherTracks,
    event('2026-09-21T12:00:00Z'),
  ]);
  const id = 'a'.repeat(22);
  const image = 'https://i.scdn.co/image/cover';
  mergeCatalog(
    db,
    'track',
    id,
    { name: 'Favorite', artist: 'Artist', image },
    'legacy-cache',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const report = async (): Promise<Report> =>
    (await app.handle(new Request('http://127.0.0.1:3005/api/report'))).json();
  const before = await report();
  expect(before.tracks).toHaveLength(100);
  expect(before.tracks.some((track) => track.name === 'Favorite')).toBe(false);
  expect(before.weekly[0]).toMatchObject({
    title: 'Favorite',
    image,
    image_kind: 'album',
    spotify_url: `https://open.spotify.com/track/${id}`,
  });
  setImageOverride(db, 'track', id, null);
  const after = await report();
  expect(after.weekly[0].image).toBeNull();
  expect(after.weekly[0].daily).toEqual(before.weekly[0].daily);
  expect(after.summary).toEqual(before.summary);
});

test('saved artist portraits are a fallback when the winner has no cover', async () => {
  const db = memory();
  importHistory(db, 'artist.json', [event('2026-09-21T12:00:00Z')]);
  const image = 'https://i.scdn.co/image/portrait';
  mergeCatalog(
    db,
    'artist',
    'c'.repeat(22),
    { name: 'Artist', image },
    'legacy-cache',
  );
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  apps.push(app);
  const report: Report = await (
    await app.handle(new Request('http://127.0.0.1:3005/api/report'))
  ).json();
  expect(report.weekly[0]).toMatchObject({
    image,
    image_kind: 'artist',
    count: 1,
  });
});
