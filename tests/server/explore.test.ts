import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import {
  deleteChapter,
  listChapters,
  saveChapter,
} from '../../src/server/chapters';
import { exportBackup, importHistory } from '../../src/server/importer';
import { createApp } from '../../src/server/http';
import { mergeCatalog } from '../../src/server/catalog';

const ext = (
  ts: string,
  title: string,
  artist: string,
  extra: Record<string, unknown> = {},
) => ({
  ts,
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + title,
  skipped: false,
  ...extra,
});
const filters = (options = '') => parseFilters(new URLSearchParams(options));

test('era comparisons, rediscovery, journeys and coverage follow effective events and source measurements', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'music.json', [
      ext('2025-01-01T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-02T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-03T10:00:00Z', 'Old', 'Alpha'),
      ext('2025-01-04T10:00:00Z', 'Skip', 'Alpha', { skipped: true }),
      ext('2025-05-01T10:00:00Z', 'New', 'Beta', { ms_played: 0 }),
      ext('2025-06-01T10:00:00Z', 'New', 'Beta', { ms_played: 100000 }),
    ]);
    const explore = createExplore(db, createAnalytics(db));
    const comparison = explore.compare(
      filters(),
      '2025-01-01',
      '2025-01-31',
      '2025-05-01',
      '2025-06-30',
    );
    expect(comparison.earlier.events).toBe(3);
    expect(comparison.later.events).toBe(2);
    expect(comparison.earlier.measured_ms).toBe(360000);
    expect(comparison.later.measured_ms).toBe(100000);
    expect(comparison.relationship).toEqual({
      earlier_artists: 1,
      later_artists: 1,
      shared_artists: 0,
      new_artists: 1,
      past_artists: 1,
      overlap_percent: 0,
    });
    expect(
      comparison.leaders.find((item) => item.name === 'Alpha')?.change,
    ).toBe(-3);
    expect(explore.rediscovery(filters()).items[0]).toMatchObject({
      title: 'Old',
      plays: 3,
    });
    const journey = explore.journeys(filters(), 'alpha').journey;
    expect(journey?.first_day).toBe('2025-01-01');
    expect(journey?.events).toBe(3);
    const coverage = explore.coverage('UTC', 2025);
    expect(coverage.days.find((item) => item.day === '2025-01-04')?.total).toBe(
      1,
    );
    expect(
      coverage.days.find((item) => item.day === '2025-01-04')?.sources.extended,
    ).toBe(1);
  } finally {
    db.close();
  }
});

test('Explore responses use saved artwork and link an artist across sections', async () => {
  const db = openDatabase(':memory:');
  const trackId = 'A'.repeat(22);
  const artistId = 'B'.repeat(22);
  try {
    importHistory(db, 'history.json', [
      ext('2025-01-01T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-01-02T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-01-03T10:00:00Z', 'Old song', 'Alpha', {
        spotify_track_uri: `spotify:track:${trackId}`,
      }),
      ext('2025-06-01T10:00:00Z', 'New song', 'Beta'),
    ]);
    mergeCatalog(
      db,
      'track',
      trackId,
      {
        name: 'Old song',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/cover',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      artistId,
      {
        name: 'Alpha',
        artist: 'Alpha',
        image: 'https://i.scdn.co/image/portrait',
      },
      'spotify-api',
    );
    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    const base = 'http://127.0.0.1:3005/api/explore/';
    const comparison = await (
      await app.handle(
        new Request(
          base +
            'compare?earlier_from=2025-01-01&earlier_to=2025-01-31&later_from=2025-06-01&later_to=2025-06-30',
        ),
      )
    ).json();
    expect(
      comparison.leaders.find((item: { key: string }) => item.key === 'alpha')
        .catalog.image,
    ).toBe('https://i.scdn.co/image/portrait');
    const rediscovery = await (
      await app.handle(new Request(base + 'rediscovery'))
    ).json();
    expect(rediscovery.items[0]).toMatchObject({
      artist_key: 'alpha',
      catalog: { image: 'https://i.scdn.co/image/cover' },
    });
    const journeys = await (
      await app.handle(new Request(base + 'journeys?key=alpha'))
    ).json();
    expect(journeys.journey.catalog.image).toBe(
      'https://i.scdn.co/image/portrait',
    );
  } finally {
    db.close();
  }
});

test('context uses only selected extended export fields and does not expose private raw values', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'history.json', [
      ext('2026-01-01T10:00:00Z', 'One', 'Artist', {
        platform: 'Linux',
        shuffle: true,
        offline: false,
        reason_start: 'clickrow',
        reason_end: 'trackdone',
        conn_country: 'AR',
        ip_addr: 'secret-private-address',
      }),
      ext('2026-01-02T10:00:00Z', 'Two', 'Artist'),
    ]);
    const context = createExplore(db, createAnalytics(db)).context(filters());
    expect(context.eligible).toBe(2);
    expect(context.fields.platform).toEqual({
      supplied: 1,
      values: [{ name: 'Linux', count: 1 }],
    });
    expect(context.fields.shuffle.values[0].name).toBe('Yes');
    expect(JSON.stringify(context)).not.toContain('secret-private-address');
  } finally {
    db.close();
  }
});

test('chapters edit, delete and round trip in full backups without changing listening rows', () => {
  const db = openDatabase(':memory:');
  const target = openDatabase(':memory:');
  try {
    importHistory(db, 'history.json', [
      ext('2026-01-01T10:00:00Z', 'Song', 'Artist'),
    ]);
    const chapter = saveChapter(db, {
      title: ' A chapter ',
      note: 'Private memory',
      from_day: '2026-01-01',
      to_day: '2026-02-01',
    });
    expect(chapter.title).toBe('A chapter');
    expect(saveChapter(db, { ...chapter, title: 'Changed' }).created_at).toBe(
      chapter.created_at,
    );
    const backup = exportBackup(db);
    expect(backup.version).toBe(7);
    expect(backup.chapters).toHaveLength(1);
    importHistory(target, 'backup.json', backup);
    expect(listChapters(target)[0].title).toBe('Changed');
    expect(exportBackup(target).observations).toEqual(backup.observations);
    expect(importHistory(target, 'again.json', backup).already_imported).toBe(
      true,
    );
    expect(deleteChapter(target, chapter.id)).toBe(true);
    expect(listChapters(target)).toHaveLength(0);
    expect(() =>
      saveChapter(db, {
        title: 'Bad',
        note: '',
        from_day: '2026-02-01',
        to_day: '2026-01-01',
      }),
    ).toThrow();
    const invalid = {
      ...backup,
      chapters: [{ ...backup.chapters[0], from_day: 'invalid' }],
    };
    const blank = openDatabase(':memory:');
    try {
      expect(() => importHistory(blank, 'invalid.json', invalid)).toThrow();
      expect(exportBackup(blank).observations).toHaveLength(0);
    } finally {
      blank.close();
    }
  } finally {
    db.close();
    target.close();
  }
});

test('explore and chapter routes use the existing archive authentication and mutation-origin rules', async () => {
  const db = openDatabase(':memory:');
  try {
    const app = createApp(db, {
      publicUrl: 'http://127.0.0.1:3005',
      password: 'secret',
    });
    expect(
      (
        await app.handle(
          new Request('http://127.0.0.1:3005/api/explore/coverage?year=2026'),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await app.handle(
          new Request('http://127.0.0.1:3005/api/chapters', {
            method: 'POST',
            headers: { Origin: 'https://elsewhere.invalid' },
            body: JSON.stringify({
              title: 'No',
              note: '',
              from_day: '2026-01-01',
              to_day: '2026-01-02',
            }),
          }),
        )
      ).status,
    ).toBe(403);
  } finally {
    db.close();
  }
});
