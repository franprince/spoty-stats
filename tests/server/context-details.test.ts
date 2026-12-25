import { afterEach, expect, test } from 'bun:test';
import { createAnalytics } from '../../src/server/analytics';
import { createContext } from '../../src/server/explore/context';
import { createContextIndex } from '../../src/server/explore/context-index';
import { importHistory } from '../../src/server/importer';
import {
  formatEndReason,
  formatStartReason,
} from '../../src/shared/explore-context';
import { closeDatabases, filters, memory } from './fixtures/database';

afterEach(closeDatabases);

function play(
  index: number,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const ts = new Date(Date.UTC(2025, 0, 1, 0, index)).toISOString();
  return {
    ts,
    ms_played: 180_000,
    master_metadata_track_name: `Track ${index}`,
    master_metadata_album_artist_name: 'Artist',
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: `spotify:track:${String(index).padStart(22, '0')}`,
    ...extra,
  };
}

test('translates device families, country codes, and start/end reasons while preserving raw evidence', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play(1, {
      platform: 'Partner cast_tv;Google_Chromecast',
      shuffle: true,
      offline: false,
      reason_start: 'trackdone',
      reason_end: 'trackdone',
      conn_country: 'US',
    }),
    play(2, {
      platform: 'Sonos One',
      shuffle: false,
      offline: false,
      reason_start: 'clickrow',
      reason_end: 'unexpected-exit-while-paused',
      conn_country: 'us',
    }),
    play(3, {
      platform: 'OSX 14.3 [arm64]',
      shuffle: true,
      offline: true,
      reason_start: 'playbtn',
      reason_end: 'unexpected-exit',
      conn_country: 'GB',
    }),
    play(4, {
      platform: 'Android OS 14 API 34',
      shuffle: false,
      offline: false,
      reason_start: 'appload',
      reason_end: 'endplay',
      conn_country: 'ZZ',
    }),
    play(5, {
      platform: 'web_player osx 14',
      shuffle: false,
      offline: false,
      reason_start: 'remote',
      reason_end: 'logout',
      conn_country: 'not-a-code',
    }),
    play(6, {
      platform: 'iOS 17.4 (iPhone15,2)',
      shuffle: true,
      offline: false,
      reason_start: 'fwdbtn',
      reason_end: 'trackerror',
      conn_country: 'ES',
    }),
    play(7, {
      platform: 'Partner car_headunit;Volvo',
      shuffle: false,
      offline: false,
      reason_start: 'backbtn',
      reason_end: 'future-end-token',
      conn_country: 'AR',
    }),
    play(8, {
      platform: 'Custom Mystery Device',
      shuffle: false,
      offline: false,
      reason_start: 'future-start-token',
      reason_end: 'backbtn',
      conn_country: 'US',
    }),
  ]);

  const analytics = createAnalytics(db);
  const cached = createContext(
    db,
    analytics,
    createContextIndex(db),
  )(filters('timezone=UTC'));
  const uncached = createContext(
    db,
    analytics,
    createContextIndex(db, 1),
  )(filters('timezone=UTC'));

  expect(cached).toEqual(uncached);
  expect(cached.eligible).toBe(8);

  // Devices aggregate raw platform strings into canonical families.
  expect(cached.fields.platform.supplied).toBe(8);
  expect(cached.fields.platform.values).toEqual([
    { name: 'Other', count: 2 },
    { name: 'TV / console / speaker', count: 2 },
    { name: 'Android', count: 1 },
    { name: 'iOS', count: 1 },
    { name: 'macOS', count: 1 },
    { name: 'Web player', count: 1 },
  ]);
  expect(cached.fields.platform.raw).toEqual(
    expect.arrayContaining([
      {
        name: 'Partner cast_tv;Google_Chromecast',
        label: 'TV / console / speaker',
        count: 1,
      },
      { name: 'Sonos One', label: 'TV / console / speaker', count: 1 },
      { name: 'Partner car_headunit;Volvo', label: 'Other', count: 1 },
      { name: 'Custom Mystery Device', label: 'Other', count: 1 },
    ]),
  );
  expect(cached.fields.platform.raw_more).toEqual({ values: 0, events: 0 });

  // Shuffle and offline stay plain language without redundant raw evidence.
  expect(cached.fields.shuffle.values).toEqual([
    { name: 'No', count: 5 },
    { name: 'Yes', count: 3 },
  ]);
  expect(cached.fields.shuffle.raw).toBeUndefined();
  expect(cached.fields.shuffle.raw_more).toBeUndefined();
  expect(cached.fields.offline.values).toEqual([
    { name: 'No', count: 7 },
    { name: 'Yes', count: 1 },
  ]);
  expect(cached.fields.offline.raw).toBeUndefined();
  expect(cached.fields.offline.raw_more).toBeUndefined();

  // Country codes map to English names, ZZ to Unknown, and invalid strings to Unrecognized value.
  expect(cached.fields.country.values).toEqual([
    { name: 'United States', count: 3 },
    { name: 'Argentina', count: 1 },
    { name: 'Spain', count: 1 },
    { name: 'United Kingdom', count: 1 },
    { name: 'Unknown', count: 1 },
    { name: 'Unrecognized value', count: 1 },
  ]);
  expect(cached.fields.country.raw).toEqual(
    expect.arrayContaining([
      { name: 'US', label: 'United States', count: 2 },
      { name: 'us', label: 'United States', count: 1 },
      { name: 'ZZ', label: 'Unknown', count: 1 },
      { name: 'not-a-code', label: 'Unrecognized value', count: 1 },
    ]),
  );

  // Start and end reasons translate known tokens and fall back to Other for unknown ones.
  expect(cached.fields.reason_start.values).toEqual([
    { name: 'App opened', count: 1 },
    { name: 'Other', count: 1 },
    { name: 'Pressed play', count: 1 },
    { name: 'Previous track finished', count: 1 },
    { name: 'Remote device', count: 1 },
    { name: 'Selected track', count: 1 },
    { name: 'Skipped back', count: 1 },
    { name: 'Skipped forward', count: 1 },
  ]);
  expect(cached.fields.reason_start.raw).toContainEqual({
    name: 'future-start-token',
    label: 'Other',
    count: 1,
  });

  expect(cached.fields.reason_end.values).toEqual([
    { name: 'App closed unexpectedly', count: 1 },
    { name: 'App closed while paused', count: 1 },
    { name: 'Other', count: 1 },
    { name: 'Playback ended', count: 1 },
    { name: 'Signed out', count: 1 },
    { name: 'Skipped back', count: 1 },
    { name: 'Track error', count: 1 },
    { name: 'Track finished', count: 1 },
  ]);
  expect(cached.fields.reason_end.raw).toContainEqual({
    name: 'unexpected-exit-while-paused',
    label: 'App closed while paused',
    count: 1,
  });
  expect(cached.fields.reason_end.raw).toContainEqual({
    name: 'future-end-token',
    label: 'Other',
    count: 1,
  });
});

test('caps raw evidence rows at 12 and summarizes less common raw values in raw_more', () => {
  const db = memory();
  const rows = Array.from({ length: 15 }, (_, i) =>
    play(i + 1, {
      platform: `Android OS ${10 + i}`,
      reason_start: `custom-reason-${String(i).padStart(2, '0')}`,
    }),
  );
  importHistory(db, 'extended.json', rows);

  const analytics = createAnalytics(db);
  const result = createContext(
    db,
    analytics,
    createContextIndex(db),
  )(filters('timezone=UTC'));

  expect(result.fields.platform.values).toEqual([
    { name: 'Android', count: 15 },
  ]);
  expect(result.fields.platform.raw).toHaveLength(12);
  expect(result.fields.platform.raw_more).toEqual({ values: 3, events: 3 });

  expect(result.fields.reason_start.values).toEqual([
    { name: 'Other', count: 15 },
  ]);
  expect(result.fields.reason_start.raw).toHaveLength(12);
  expect(result.fields.reason_start.raw_more).toEqual({ values: 3, events: 3 });
});

test('reason tokens that match object prototype keys fall back to Other', () => {
  for (const token of ['constructor', '__proto__', 'valueOf', 'toString']) {
    expect(formatStartReason(token)).toBe('Other');
    expect(formatEndReason(token)).toBe('Other');
  }
  expect(formatStartReason(' TrackDone ')).toBe('Previous track finished');
  expect(formatEndReason(' TrackDone ')).toBe('Track finished');
});
