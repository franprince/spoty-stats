// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decimal as apiDecimal,
  formatMeasuredDuration,
  hours,
  listens,
  number,
  oneDecimalFormat,
} from '../../src/api';
import { importedOn } from '../../src/components/archive/import-summary';
import {
  dayText,
  percent,
} from '../../src/components/explore/discography/copy';
import { measured } from '../../src/components/explore/format';
import { decimal } from '../../src/components/insights/format';
import { oneDecimal } from '../../src/components/listening-stories/story-values';
import { favoriteWeekLabel } from '../../src/components/weekly-favorites';
import {
  formatLocalDay,
  isInvertedDateRange,
  isLeapYear,
  isValidIsoDate,
  MONTHS,
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from '../../src/shared/calendar';
import {
  formatBytes,
  formatCalendarDate,
  formatCalendarMonth,
  formatCalendarMonthDay,
  formatDateRange,
  formatUtcDateTime,
} from '../../src/shared/format';
import { createFormatterCache } from '../../src/shared/intl-cache';

describe('shared calendar helpers', () => {
  it('lists all twelve English month names in calendar order', () => {
    expect(MONTHS).toEqual([
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ]);
    expect(MONTHS).toHaveLength(12);
  });

  it('handles regular years, leap years, and leap centuries', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2023)).toBe(false);
    expect(isLeapYear(2025)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2400)).toBe(true);
  });

  it('validates ISO calendar dates and rejects rollovers, malformed strings, and non-strings', () => {
    expect(isValidIsoDate('2026-03-15')).toBe(true);
    expect(isValidIsoDate('2000-01-01')).toBe(true);
    expect(isValidIsoDate('1999-12-31')).toBe(true);

    // Leap days
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2000-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(isValidIsoDate('1900-02-29')).toBe(false);
    expect(isValidIsoDate('2100-02-29')).toBe(false);

    // Rollover and out-of-range dates
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
    expect(isValidIsoDate('2026-11-31')).toBe(false);
    expect(isValidIsoDate('2026-00-10')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-01-00')).toBe(false);
    expect(isValidIsoDate('2026-01-32')).toBe(false);

    // Malformed strings
    expect(isValidIsoDate('')).toBe(false);
    expect(isValidIsoDate('2026-3-15')).toBe(false);
    expect(isValidIsoDate('2026-03-5')).toBe(false);
    expect(isValidIsoDate('26-03-15')).toBe(false);
    expect(isValidIsoDate('2026/03/15')).toBe(false);
    expect(isValidIsoDate('2026-03-15T00:00:00Z')).toBe(false);
    expect(isValidIsoDate(' 2026-03-15')).toBe(false);
    expect(isValidIsoDate('2026-03-15 ')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);

    // Non-string values
    expect(isValidIsoDate(null)).toBe(false);
    expect(isValidIsoDate(undefined)).toBe(false);
    expect(isValidIsoDate(20260315)).toBe(false);
    expect(isValidIsoDate(new Date('2026-03-15'))).toBe(false);
    expect(isValidIsoDate({})).toBe(false);
    expect(isValidIsoDate([])).toBe(false);
    expect(isValidIsoDate(true)).toBe(false);
  });

  it('detects inverted ISO date ranges while treating single-bound and equal dates as valid', () => {
    expect(isInvertedDateRange('2025-06-15', '2025-05-01')).toBe(true);
    expect(isInvertedDateRange('2025-05-01', '2025-06-15')).toBe(false);
    expect(isInvertedDateRange('2025-05-01', '2025-05-01')).toBe(false);
    expect(isInvertedDateRange('2025-06-15', '')).toBe(false);
    expect(isInvertedDateRange('', '2025-05-01')).toBe(false);
    expect(isInvertedDateRange('', '')).toBe(false);
  });

  it('shifts ISO calendar days by integer offsets across leap-year and year boundaries', () => {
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

  it('clamps monthsBefore and sixMonthsBefore to target month ends across leap years and shorter months', () => {
    expect(monthsBefore('2026-03-15', 0)).toBe('2026-03-15');
    expect(monthsBefore('2026-03-31', 1)).toBe('2026-02-28');
    expect(monthsBefore('2024-03-31', 1)).toBe('2024-02-29');
    expect(monthsBefore('2026-05-31', 1)).toBe('2026-04-30');
    expect(monthsBefore('2024-02-29', 12)).toBe('2023-02-28');
    expect(monthsBefore('2026-03-31', 12)).toBe('2025-03-31');
    expect(monthsBefore('2026-08-31', 6)).toBe('2026-02-28');
    expect(monthsBefore('2024-08-31', 6)).toBe('2024-02-29');

    expect(sixMonthsBefore('2026-08-31')).toBe('2026-02-28');
    expect(sixMonthsBefore('2024-08-31')).toBe('2024-02-29');
    expect(sixMonthsBefore('2025-01-31')).toBe('2024-07-31');
    expect(sixMonthsBefore('2025-10-31')).toBe('2025-04-30');
  });

  it('formats local ISO dates across timezones and rejects invalid timezones', () => {
    const timestamp = Date.UTC(2025, 2, 1, 2, 30, 0);
    expect(formatLocalDay('UTC', timestamp)).toBe('2025-03-01');
    expect(formatLocalDay('America/Los_Angeles', timestamp)).toBe('2025-02-28');
    expect(formatLocalDay('America/New_York', timestamp)).toBe('2025-02-28');
    expect(formatLocalDay('Asia/Tokyo', timestamp)).toBe('2025-03-01');

    const lateUtc = Date.UTC(2025, 11, 31, 23, 30, 0);
    expect(formatLocalDay('UTC', lateUtc)).toBe('2025-12-31');
    expect(formatLocalDay('Asia/Tokyo', lateUtc)).toBe('2026-01-01');
    expect(formatLocalDay('Pacific/Honolulu', lateUtc)).toBe('2025-12-31');

    expect(formatLocalDay('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(() => formatLocalDay('Invalid/Timezone', timestamp)).toThrow(
      RangeError,
    );
    expect(() => formatLocalDay('', timestamp)).toThrow(RangeError);
  });
});

describe('formatMeasuredDuration', () => {
  it('returns Unknown for null durations', () => {
    expect(formatMeasuredDuration(null)).toBe('Unknown');
  });

  it('rounds sub-minute durations appropriately', () => {
    expect(formatMeasuredDuration(0)).toBe('Under 1 min');
    expect(formatMeasuredDuration(29_999)).toBe('Under 1 min');
    expect(formatMeasuredDuration(30_000)).toBe('1 min');
  });

  it('formats minutes, whole hours, and hours with remaining minutes', () => {
    expect(formatMeasuredDuration(45 * 60_000)).toBe('45 min');
    expect(formatMeasuredDuration(59.6 * 60_000)).toBe('1 h');
    expect(formatMeasuredDuration(60 * 60_000)).toBe('1 h');
    expect(formatMeasuredDuration(120 * 60_000)).toBe('2 h');
    expect(formatMeasuredDuration(90 * 60_000)).toBe('1 h 30 min');
    expect(formatMeasuredDuration(1234 * 3_600_000)).toBe(
      `${(1234).toLocaleString()} h`,
    );
  });
});

describe('listens', () => {
  it('formats singular, zero, plural, and large listen counts', () => {
    expect(listens(0)).toBe('0 listens');
    expect(listens(1)).toBe('1 listen');
    expect(listens(2)).toBe('2 listens');
    expect(listens(1204)).toBe(`${(1204).toLocaleString()} listens`);
  });
});

describe('cached Intl formatters', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('matches fresh Intl.NumberFormat output for number(), decimal(), and hours()', () => {
    const whole = new Intl.NumberFormat();
    const expectedOneDecimal = new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 1,
    });
    for (const value of [0, 1, 42, 1234, 9876543]) {
      expect(number(value)).toBe(whole.format(value));
    }
    for (const value of [0, 0.04, 1, 4.56, 12.34, 1234.56]) {
      expect(apiDecimal(value)).toBe(expectedOneDecimal.format(value));
      expect(oneDecimalFormat.format(value)).toBe(
        expectedOneDecimal.format(value),
      );
    }
    for (const ms of [0, 180_000, 3_600_000, 5_580_000, 123_456_789]) {
      expect(hours(ms)).toBe(expectedOneDecimal.format(ms / 3_600_000));
    }
  });

  it('shares the same one-decimal formatter and decimal helper across modules', () => {
    expect(oneDecimal).toBe(oneDecimalFormat);
    expect(decimal).toBe(apiDecimal);
  });

  it('matches expected output for static date and number helpers', () => {
    const oneDecimal = new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 1,
    });
    expect(measured(150_000)).toBe(
      `${oneDecimal.format(150_000 / 60_000)} measured min`,
    );
    expect(measured(7_200_000)).toBe(`${hours(7_200_000)} measured hours`);
    expect(percent(0.357)).toBe(`${oneDecimal.format(35.7)}%`);
    expect(decimal(12.34)).toBe(oneDecimal.format(12.34));
    expect(dayText('2015-09-06')).toBe('6 September 2015');
    expect(favoriteWeekLabel('2026-03-02')).toBe('Mar 2 – Mar 8, 2026');
  });

  it('formats dynamic timezone dates and falls back to UTC on invalid zones', () => {
    expect(importedOn('2026-11-20T02:00:00Z', 'America/New_York')).toBe(
      'Nov 19, 2026',
    );
    expect(importedOn('2026-11-20T02:00:00Z', 'UTC')).toBe('Nov 20, 2026');
    expect(importedOn('2026-11-20T02:00:00Z', 'Not/A_Real_Zone')).toBe(
      'Nov 20, 2026',
    );
  });

  it('reuses static Intl formatters without constructing new instances', () => {
    const numberSpy = vi.spyOn(Intl, 'NumberFormat');
    const dateSpy = vi.spyOn(Intl, 'DateTimeFormat');

    for (let i = 0; i < 10; i++) {
      number(1000 + i);
      apiDecimal(4.56 + i);
      oneDecimal.format(4.56 + i);
      hours(3_600_000 * (i + 1));
      listens(i);
      formatMeasuredDuration(90 * 60_000 + i * 60_000);
      measured(120_000 + i * 1000);
      percent(0.123 + i * 0.01);
      decimal(4.56 + i);
      dayText('2024-02-29');
      favoriteWeekLabel('2026-03-02');
    }

    expect(numberSpy).not.toHaveBeenCalled();
    expect(dateSpy).not.toHaveBeenCalled();
  });

  it('reuses cached dynamic timezone formatters and does not cache invalid zones', () => {
    const dateSpy = vi.spyOn(Intl, 'DateTimeFormat');

    expect(importedOn('2026-11-20T12:00:00Z', 'Asia/Tokyo')).toBe(
      'Nov 20, 2026',
    );
    const afterFirst = dateSpy.mock.calls.length;
    expect(afterFirst).toBe(1);

    for (let i = 0; i < 5; i++) {
      expect(importedOn('2026-11-20T12:00:00Z', 'Asia/Tokyo')).toBe(
        'Nov 20, 2026',
      );
    }
    expect(dateSpy.mock.calls.length).toBe(afterFirst);

    // Invalid timezone still throws into the UTC fallback on every call.
    expect(importedOn('2026-11-20T02:00:00Z', 'Invalid/Zone_One')).toBe(
      'Nov 20, 2026',
    );
    const afterInvalid = dateSpy.mock.calls.length;
    expect(afterInvalid).toBeGreaterThan(afterFirst);
    expect(importedOn('2026-11-20T02:00:00Z', 'Invalid/Zone_One')).toBe(
      'Nov 20, 2026',
    );
    expect(dateSpy.mock.calls.length).toBe(afterInvalid + 1);
  });
});

describe('createFormatterCache', () => {
  it('reuses entries, caps at 32 with FIFO eviction, and handles undefined keys', () => {
    const factory = vi.fn((key: string | undefined) => ({ key }));
    const cache = createFormatterCache(factory);

    const first = cache.get(undefined);
    expect(cache.get(undefined)).toBe(first);
    expect(factory).toHaveBeenCalledTimes(1);

    for (let i = 1; i < 32; i++) {
      cache.get(`tz-${i}`);
    }
    expect(cache.size).toBe(32);
    expect(factory).toHaveBeenCalledTimes(32);

    // 33rd unique key evicts the oldest entry (undefined).
    cache.get('tz-32');
    expect(cache.size).toBe(32);
    expect(factory).toHaveBeenCalledTimes(33);

    // Existing entry is still cached.
    cache.get('tz-1');
    expect(factory).toHaveBeenCalledTimes(33);

    // Evicted oldest key is recreated.
    const recreated = cache.get(undefined);
    expect(recreated).not.toBe(first);
    expect(factory).toHaveBeenCalledTimes(34);
    expect(cache.size).toBe(32);
  });

  it('does not cache failed formatter constructions', () => {
    const cache = createFormatterCache(
      (timeZone: string) => new Intl.DateTimeFormat('en', { timeZone }),
    );

    expect(() => cache.get('Bad/Timezone')).toThrow();
    expect(cache.size).toBe(0);
    expect(() => cache.get('Bad/Timezone')).toThrow();
    expect(cache.size).toBe(0);

    const utc = cache.get('UTC');
    expect(cache.get('UTC')).toBe(utc);
    expect(cache.size).toBe(1);
  });
});

describe('shared display formatters', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats UTC boundary calendar dates and falls back safely on invalid input', () => {
    expect(formatCalendarDate('2025-01-01')).toBe('Jan 1, 2025');
    expect(formatCalendarDate('2025-12-31')).toBe('Dec 31, 2025');
    expect(formatCalendarDate('2024-02-29')).toBe('Feb 29, 2024');
    expect(formatCalendarMonthDay('2025-01-01')).toBe('Jan 1');
    expect(formatCalendarMonthDay('2025-12-31')).toBe('Dec 31');

    expect(formatCalendarDate('2025-02-29')).toBe('2025-02-29');
    expect(formatCalendarDate('not-a-date')).toBe('not-a-date');
    expect(formatCalendarDate('')).toBe('');
    expect(formatCalendarMonthDay('not-a-date')).toBe('not-a-date');
  });

  it('formats short and long UTC calendar months and falls back safely on invalid input', () => {
    expect(formatCalendarMonth('2022-01')).toBe('Jan 2022');
    expect(formatCalendarMonth('2025-12')).toBe('Dec 2025');
    expect(formatCalendarMonth('2022-01', 'long')).toBe('January 2022');
    expect(formatCalendarMonth('2025-12', 'long')).toBe('December 2025');

    expect(formatCalendarMonth('2025-00')).toBe('2025-00');
    expect(formatCalendarMonth('2025-13')).toBe('2025-13');
    expect(formatCalendarMonth('bad-month')).toBe('bad-month');
  });

  it('formats bounded, single-day, cross-year, open-ended, and empty date ranges', () => {
    expect(formatDateRange('2025-01-01', '2025-12-31')).toBe(
      'Jan 1 – Dec 31, 2025',
    );
    expect(formatDateRange('2025-06-15', '2025-06-15')).toBe('Jun 15, 2025');
    expect(formatDateRange('2024-11-01', '2025-02-15')).toBe(
      'Nov 1, 2024 – Feb 15, 2025',
    );
    expect(formatDateRange('2025-01-01', null)).toBe('Since Jan 1, 2025');
    expect(formatDateRange(null, '2025-12-31')).toBe('Through Dec 31, 2025');
    expect(formatDateRange(null, null)).toBe('All recorded history');
    expect(formatDateRange('', '', 'Custom fallback')).toBe('Custom fallback');
  });

  it('formats UTC timestamps including midnight and falls back safely on invalid input', () => {
    expect(formatUtcDateTime('2099-01-01T12:00:00.000Z')).toBe(
      'Jan 1, 2099, 12:00 UTC',
    );
    expect(formatUtcDateTime('2025-12-31T00:05:00.000Z')).toBe(
      'Dec 31, 2025, 00:05 UTC',
    );
    expect(formatUtcDateTime('not-a-timestamp')).toBe('not-a-timestamp');
  });

  it('formats byte sizes across B, KB, MB, and GB units', () => {
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(46)).toBe('46 B');
    expect(formatBytes(1023)).toBe('1,023 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB');
    expect(formatBytes(Math.round(1.4 * 1024 * 1024))).toBe('1.4 MB');
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2 GB');
  });

  it('reuses cached Intl formatters across repeated display formatter calls', () => {
    // Warm up each formatter kind once.
    formatCalendarDate('2025-01-01');
    formatCalendarMonthDay('2025-01-01');
    formatCalendarMonth('2025-01');
    formatCalendarMonth('2025-01', 'long');
    formatUtcDateTime('2025-01-01T00:00:00Z');
    formatBytes(10);
    formatBytes(2048);

    const dateSpy = vi.spyOn(Intl, 'DateTimeFormat');
    const numberSpy = vi.spyOn(Intl, 'NumberFormat');

    for (let i = 0; i < 5; i++) {
      formatCalendarDate('2025-12-31');
      formatCalendarMonthDay('2025-12-31');
      formatCalendarMonth('2025-12');
      formatCalendarMonth('2025-12', 'long');
      formatDateRange('2025-01-01', '2025-12-31');
      formatUtcDateTime('2099-01-01T12:00:00.000Z');
      formatBytes(46);
      formatBytes(1_500_000);
    }

    expect(dateSpy).not.toHaveBeenCalled();
    expect(numberSpy).not.toHaveBeenCalled();
  });
});
