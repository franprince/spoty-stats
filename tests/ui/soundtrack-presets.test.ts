import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDashboardPeriod } from '../../src/components/favorites/soundtrack-presets';
import {
  monthsBefore,
  shiftDay,
  sixMonthsBefore,
} from '../../src/shared/calendar';
import type { Filters } from '../../src/shared/types';

function makeFilters(overrides: Partial<Filters>): Filters {
  return {
    timezone: 'UTC',
    range: '28d',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
    ...overrides,
  };
}

describe('soundtrack preset rolling date resolution', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves 28d, 6m, and 12m rolling windows identically to shared calendar bounds including month-end clamping', () => {
    const boundsFrom = '2020-01-01';

    const end28d = '2026-03-15';
    expect(
      resolveDashboardPeriod(
        makeFilters({ range: '28d', anchor: 'latest' }),
        undefined,
        boundsFrom,
        end28d,
        'UTC',
      ),
    ).toEqual({
      from: shiftDay(end28d, -27),
      to: end28d,
      label: 'Last 28 days',
    });

    // Shorter-month clamping (August 31 -> February 28 in non-leap year)
    const end6mNonLeap = '2026-08-31';
    expect(
      resolveDashboardPeriod(
        makeFilters({ range: '6m', anchor: 'latest' }),
        undefined,
        boundsFrom,
        end6mNonLeap,
        'UTC',
      ),
    ).toEqual({
      from: sixMonthsBefore(end6mNonLeap),
      to: end6mNonLeap,
      label: 'Last 6 months',
    });
    expect(sixMonthsBefore(end6mNonLeap)).toBe('2026-02-28');

    // Leap-year clamping (August 31 -> February 29 in leap year)
    const end6mLeap = '2024-08-31';
    expect(
      resolveDashboardPeriod(
        makeFilters({ range: '6m', anchor: 'latest' }),
        undefined,
        boundsFrom,
        end6mLeap,
        'UTC',
      ),
    ).toEqual({
      from: '2024-02-29',
      to: end6mLeap,
      label: 'Last 6 months',
    });

    // Leap-day 12-month lookback clamping (2024-02-29 -> 2023-02-28)
    const end12mLeap = '2024-02-29';
    expect(
      resolveDashboardPeriod(
        makeFilters({ range: '12m', anchor: 'latest' }),
        undefined,
        boundsFrom,
        end12mLeap,
        'UTC',
      ),
    ).toEqual({
      from: monthsBefore(end12mLeap, 12),
      to: end12mLeap,
      label: 'Last 12 months',
    });
    expect(monthsBefore(end12mLeap, 12)).toBe('2023-02-28');
  });

  it('uses local day for valid timezones and falls back silently to UTC date on invalid timezones', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-03-01T02:30:00Z'));

    // Valid timezone resolves to local day (2025-02-28 in America/Los_Angeles).
    expect(
      resolveDashboardPeriod(
        makeFilters({
          range: '28d',
          anchor: 'today',
          timezone: 'America/Los_Angeles',
        }),
        undefined,
        '2020-01-01',
        '2025-12-31',
        'UTC',
      ),
    ).toEqual({
      from: '2025-02-01',
      to: '2025-02-28',
      label: 'Last 28 days',
    });

    // Invalid timezone does not throw and falls back silently to current UTC date (2025-03-01).
    expect(
      resolveDashboardPeriod(
        makeFilters({
          range: '28d',
          anchor: 'today',
          timezone: 'Invalid/Timezone',
        }),
        undefined,
        '2020-01-01',
        '2025-12-31',
        'Also/Invalid',
      ),
    ).toEqual({
      from: '2025-02-02',
      to: '2025-03-01',
      label: 'Last 28 days',
    });
  });
});
