import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { monthsBefore } from '../../src/server/analytics/calendar';
import { event as baseEvent } from './fixtures/database';

const event = (day: string, artist = 'Alpha') =>
  baseEvent(day + 'T10:00:00Z', artist + ' song', artist, {
    master_metadata_album_album_name: undefined,
    spotify_track_uri: 'spotify:track:' + artist,
  });

test('monthsBefore clamps to the last day of shorter months', () => {
  expect(monthsBefore('2026-03-31', 12)).toBe('2025-03-31');
  expect(monthsBefore('2024-02-29', 12)).toBe('2023-02-28');
  expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
});

test('Last 12 months equals the equivalent custom range', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'a.json', [
      event('2024-06-01', 'Old'),
      event('2025-03-14', 'Edge'),
      event('2025-03-15', 'Inside'),
      event('2026-03-15', 'Latest'),
    ]);
    const analytics = createAnalytics(db);
    const rolling = analytics.dashboard(
      parseFilters(new URLSearchParams('range=12m&timezone=UTC')),
    );
    const custom = analytics.dashboard(
      parseFilters(
        new URLSearchParams(
          'range=custom&from=2025-03-15&to=2026-03-15&timezone=UTC',
        ),
      ),
    );
    expect(rolling.period).toEqual({ from: '2025-03-15', to: '2026-03-15' });
    expect(rolling.summary).toEqual(custom.summary);
    expect(rolling.artists.map((a) => a.key)).toEqual(
      custom.artists.map((a) => a.key),
    );
    expect(analytics.dependsOnClock(rolling.filters)).toBe(false);
  } finally {
    db.close();
  }
});

test('12m is accepted and unknown ranges are still rejected', () => {
  expect(parseFilters(new URLSearchParams('range=12m')).range).toBe('12m');
  expect(() => parseFilters(new URLSearchParams('range=2y'))).toThrow();
});
