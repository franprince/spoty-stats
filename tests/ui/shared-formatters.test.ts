import { describe, expect, it } from 'vitest';
import { formatMeasuredDuration, listens } from '../../src/api';
import { isLeapYear, MONTHS } from '../../src/shared/calendar';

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
