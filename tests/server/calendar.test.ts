import { expect, test } from 'bun:test';
import * as serverCalendar from '../../src/server/analytics/calendar';
import * as sharedCalendar from '../../src/shared/calendar';
import * as listeningStoriesFavorites from '../../src/shared/listening-stories-favorites';
import {
  formatLocalDay,
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from '../../src/shared/calendar';

test('server analytics and listening stories favorites re-export shared calendar helpers', () => {
  expect(serverCalendar.shiftDay).toBe(sharedCalendar.shiftDay);
  expect(serverCalendar.monthsBefore).toBe(sharedCalendar.monthsBefore);
  expect(serverCalendar.sixMonthsBefore).toBe(sharedCalendar.sixMonthsBefore);
  expect(serverCalendar.formatLocalDay).toBe(sharedCalendar.formatLocalDay);
  expect(listeningStoriesFavorites.shiftDay).toBe(sharedCalendar.shiftDay);
});

test('shiftDay shifts ISO dates by integer offsets across month, year, and leap boundaries', () => {
  expect(shiftDay('2025-03-15', 0)).toBe('2025-03-15');
  expect(shiftDay('2025-03-15', 1)).toBe('2025-03-16');
  expect(shiftDay('2025-03-15', -1)).toBe('2025-03-14');
  expect(shiftDay('2024-02-28', 1)).toBe('2024-02-29');
  expect(shiftDay('2024-03-01', -1)).toBe('2024-02-29');
  expect(shiftDay('2025-03-01', -1)).toBe('2025-02-28');
  expect(shiftDay('2025-12-31', 1)).toBe('2026-01-01');
  expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31');
  expect(shiftDay('2026-03-15', -27)).toBe('2026-02-16');
});

test('monthsBefore clamps to the target month last valid day across leap years and shorter months', () => {
  expect(monthsBefore('2026-03-15', 0)).toBe('2026-03-15');
  expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
  expect(monthsBefore('2024-03-31', 1)).toBe('2024-02-29');
  expect(monthsBefore('2026-05-31', 1)).toBe('2026-04-30');
  expect(monthsBefore('2024-02-29', 12)).toBe('2023-02-28');
  expect(monthsBefore('2026-03-31', 12)).toBe('2025-03-31');
  expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
  expect(monthsBefore('2024-08-31', 6)).toBe('2024-02-29');
  expect(monthsBefore('2025-01-31', 3)).toBe('2024-10-31');
});

test('sixMonthsBefore delegates to monthsBefore with 6-month lookback clamping', () => {
  expect(sixMonthsBefore('2026-08-31')).toBe('2026-02-28');
  expect(sixMonthsBefore('2024-08-31')).toBe('2024-02-29');
  expect(sixMonthsBefore('2025-01-31')).toBe('2024-07-31');
  expect(sixMonthsBefore('2025-10-31')).toBe('2025-04-30');
});

test('formatLocalDay matches en-CA YYYY-MM-DD output across timezones and rejects invalid timezones', () => {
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

  // Invalid timezones must throw rather than silently falling back.
  expect(() => formatLocalDay('Invalid/Timezone', timestamp)).toThrow(
    RangeError,
  );
  expect(() => formatLocalDay('', timestamp)).toThrow(RangeError);
});
