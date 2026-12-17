import { expect, test } from 'bun:test';
import { formatLocalDay } from '../../src/server/analytics/calendar';

test('formatLocalDay matches en-CA YYYY-MM-DD output across timezones', () => {
  const timestamp = Date.UTC(2025, 2, 1, 2, 30, 0); // 2025-03-01T02:30:00Z
  expect(formatLocalDay('UTC', timestamp)).toBe('2025-03-01');
  expect(formatLocalDay('America/Los_Angeles', timestamp)).toBe('2025-02-28');
  expect(formatLocalDay('America/New_York', timestamp)).toBe('2025-02-28');
  expect(formatLocalDay('Asia/Tokyo', timestamp)).toBe('2025-03-01');

  const lateUtc = Date.UTC(2025, 11, 31, 23, 30, 0); // 2025-12-31T23:30:00Z
  expect(formatLocalDay('UTC', lateUtc)).toBe('2025-12-31');
  expect(formatLocalDay('Asia/Tokyo', lateUtc)).toBe('2026-01-01');
  expect(formatLocalDay('Pacific/Honolulu', lateUtc)).toBe('2025-12-31');

  // Default timestamp parameter produces a valid YYYY-MM-DD local date string.
  expect(formatLocalDay('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
