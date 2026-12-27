import { expect, test } from 'bun:test';
import { parsePagination } from '../../src/server/analytics';
import {
  parseEntityRequest,
  parseHistoryRequest,
} from '../../src/server/analytics/filters';
import { parseComparePeriods } from '../../src/server/explore/compare';
import {
  parseCoverageCompact,
  parseCoverageYear,
  parseOptionalCoverageYear,
  validateCoverageYear,
} from '../../src/server/explore/coverage';
import {
  normalizeJourneySearch,
  parseJourneyRequest,
} from '../../src/server/explore/journeys';
import { calculationFor } from '../../src/server/analytics-cache/request';

test('parsePagination applies defaults for missing or empty params and enforces safe integer bounds', () => {
  expect(parsePagination(new URLSearchParams(), 50, 200)).toEqual({
    offset: 0,
    limit: 50,
  });
  expect(
    parsePagination(new URLSearchParams('offset=&limit='), 20, 100),
  ).toEqual({
    offset: 0,
    limit: 20,
  });
  expect(
    parsePagination(new URLSearchParams('offset=0&limit=1'), 20, 100),
  ).toEqual({
    offset: 0,
    limit: 1,
  });
  expect(
    parsePagination(new URLSearchParams('offset=40&limit=100'), 20, 100),
  ).toEqual({
    offset: 40,
    limit: 100,
  });

  for (const query of [
    'limit=0',
    'limit=101',
    'limit=1.5',
    'limit=-5',
    'limit=abc',
    'offset=-1',
    'offset=2.5',
    'offset=abc',
    'offset=9007199254740992',
  ]) {
    expect(() => parsePagination(new URLSearchParams(query), 20, 100)).toThrow(
      'Invalid pagination.',
    );
  }
});

test('parseEntityRequest validates entity kind and preserves key', () => {
  expect(parseEntityRequest(new URLSearchParams('kind=track&key=abc'))).toEqual(
    { kind: 'track', key: 'abc' },
  );
  expect(parseEntityRequest(new URLSearchParams('kind=artist'))).toEqual({
    kind: 'artist',
    key: '',
  });
  expect(parseEntityRequest(new URLSearchParams('kind=album&key=x'))).toEqual({
    kind: 'album',
    key: 'x',
  });
  for (const query of ['', 'kind=', 'kind=podcast', 'kind=TRACK']) {
    expect(() => parseEntityRequest(new URLSearchParams(query))).toThrow(
      'Invalid entity kind.',
    );
  }
});

test('parseHistoryRequest enforces 50/200 pagination bounds and normalizes search', () => {
  expect(
    parseHistoryRequest(new URLSearchParams('search=%20Beatles%20')),
  ).toEqual({
    offset: 0,
    limit: 50,
    search: 'beatles',
  });
  expect(
    parseHistoryRequest(new URLSearchParams('offset=10&limit=200&search=Cafe')),
  ).toEqual({
    offset: 10,
    limit: 200,
    search: 'cafe',
  });
  expect(() => parseHistoryRequest(new URLSearchParams('limit=201'))).toThrow(
    'Invalid pagination.',
  );
});

test('parseComparePeriods validates both custom date ranges', () => {
  expect(
    parseComparePeriods(
      new URLSearchParams(
        'earlier_from=2024-01-01&earlier_to=2024-12-31&later_from=2025-01-01&later_to=2025-12-31',
      ),
    ),
  ).toEqual({
    earlier_from: '2024-01-01',
    earlier_to: '2024-12-31',
    later_from: '2025-01-01',
    later_to: '2025-12-31',
  });
  expect(() =>
    parseComparePeriods(
      new URLSearchParams(
        'earlier_from=2024-02-30&earlier_to=2024-12-31&later_from=2025-01-01&later_to=2025-12-31',
      ),
    ),
  ).toThrow('Custom dates must be valid YYYY-MM-DD values.');
  expect(() =>
    parseComparePeriods(
      new URLSearchParams(
        'earlier_from=2024-01-01&earlier_to=2024-12-31&later_from=2025-12-31&later_to=2025-01-01',
      ),
    ),
  ).toThrow('Start date must precede end date.');
});

test('validateCoverageYear and parseCoverageYear enforce 1900-2100 safe integer bounds', () => {
  expect(validateCoverageYear(1900)).toBe(1900);
  expect(validateCoverageYear(2100)).toBe(2100);
  expect(parseCoverageYear(new URLSearchParams('year=2025'))).toBe(2025);
  for (const year of [1899, 2101, 2025.5, Number.NaN]) {
    expect(() => validateCoverageYear(year)).toThrow('Invalid coverage year.');
  }
  for (const query of ['', 'year=', 'year=1899', 'year=2101', 'year=2025.5']) {
    expect(() => parseCoverageYear(new URLSearchParams(query))).toThrow(
      'Invalid coverage year.',
    );
  }
  expect(parseOptionalCoverageYear(new URLSearchParams(''))).toBeUndefined();
  expect(parseOptionalCoverageYear(new URLSearchParams('year=2025'))).toBe(
    2025,
  );
  for (const query of ['year=', 'year=1899', 'year=2101', 'year=2025.5']) {
    expect(() => parseOptionalCoverageYear(new URLSearchParams(query))).toThrow(
      'Invalid coverage year.',
    );
  }
  expect(parseCoverageCompact(new URLSearchParams(''))).toBe(false);
  expect(parseCoverageCompact(new URLSearchParams('compact='))).toBe(false);
  expect(parseCoverageCompact(new URLSearchParams('compact=0'))).toBe(false);
  expect(parseCoverageCompact(new URLSearchParams('compact=false'))).toBe(
    false,
  );
  expect(parseCoverageCompact(new URLSearchParams('compact=1'))).toBe(true);
  expect(parseCoverageCompact(new URLSearchParams('compact=true'))).toBe(true);
  for (const query of ['compact=2', 'compact=yes']) {
    expect(() => parseCoverageCompact(new URLSearchParams(query))).toThrow(
      'Invalid coverage mode.',
    );
  }
});

test('normalizeJourneySearch and parseJourneyRequest check length before trimming', () => {
  expect(normalizeJourneySearch('  The Beatles  ')).toBe('the beatles');
  expect(normalizeJourneySearch('a'.repeat(100))).toBe('a'.repeat(100));
  expect(() => normalizeJourneySearch(' ' + 'a'.repeat(100))).toThrow(
    'Artist search is too long.',
  );
  expect(() => normalizeJourneySearch('a'.repeat(50) + ' '.repeat(51))).toThrow(
    'Artist search is too long.',
  );
  expect(
    parseJourneyRequest(new URLSearchParams('search=%20Radiohead%20&key=rh')),
  ).toEqual({
    search: 'radiohead',
    key: 'rh',
  });
  expect(() =>
    parseJourneyRequest(new URLSearchParams({ search: '  ' + 'a'.repeat(99) })),
  ).toThrow('Artist search is too long.');
});

test('calculationFor delegates validation and canonicalizes all five endpoints identically', () => {
  const base = 'http://127.0.0.1:3005';
  expect(
    calculationFor(new URL('/api/entity?kind=track&key=k1', base))?.query,
  ).toBe(
    'anchor=latest&content=music&from=&key=k1&kind=track&minimum_ms=0&range=all&timezone=UTC&to=',
  );
  expect(
    calculationFor(
      new URL('/api/history?search=%20Song%20&offset=&limit=', base),
    )?.query,
  ).toBe(
    'anchor=latest&content=music&from=&limit=50&minimum_ms=0&offset=0&range=all&search=song&timezone=UTC&to=',
  );
  expect(
    calculationFor(
      new URL(
        '/api/explore/compare?earlier_from=2024-01-01&earlier_to=2024-12-31&later_from=2025-01-01&later_to=2025-12-31',
        base,
      ),
    )?.query,
  ).toBe(
    'content=music&earlier_from=2024-01-01&earlier_to=2024-12-31&later_from=2025-01-01&later_to=2025-12-31&minimum_ms=0&timezone=UTC',
  );
  expect(
    calculationFor(new URL('/api/explore/coverage?year=2025', base))?.query,
  ).toBe('timezone=UTC&year=2025');
  expect(
    calculationFor(
      new URL(
        '/api/explore/coverage?timezone=America/New_York&content=podcast&range=28d&minimum_ms=30000',
        base,
      ),
    )?.query,
  ).toBe('timezone=America%2FNew_York');
  expect(calculationFor(new URL('/api/explore/coverage', base))?.query).toBe(
    'timezone=UTC',
  );
  expect(
    calculationFor(new URL('/api/explore/coverage?compact=1', base))?.query,
  ).toBe('compact=1&timezone=UTC');
  expect(
    calculationFor(
      new URL(
        '/api/explore/coverage?timezone=America/New_York&compact=true&content=podcast&range=28d&minimum_ms=30000',
        base,
      ),
    )?.query,
  ).toBe('compact=1&timezone=America%2FNew_York');
  expect(
    calculationFor(new URL('/api/explore/coverage?compact=0', base))?.query,
  ).toBe('timezone=UTC');
  expect(
    calculationFor(new URL('/api/explore/coverage?compact=1&year=2025', base))
      ?.query,
  ).toBe('compact=1&timezone=UTC&year=2025');
  expect(
    calculationFor(
      new URL('/api/explore/coverage?compact=true&year=2025', base),
    )?.query,
  ).toBe('compact=1&timezone=UTC&year=2025');
  expect(
    calculationFor(new URL('/api/explore/coverage?compact=0&year=2025', base))
      ?.query,
  ).toBe('timezone=UTC&year=2025');
  expect(
    calculationFor(
      new URL('/api/explore/journeys?search=%20Alpha%20&key=a1', base),
    )?.query,
  ).toBe('content=music&key=a1&search=alpha&timezone=UTC');

  expect(() => calculationFor(new URL('/api/entity?kind=bad', base))).toThrow(
    'Invalid entity kind.',
  );
  expect(() => calculationFor(new URL('/api/history?limit=0', base))).toThrow(
    'Invalid pagination.',
  );
  expect(() =>
    calculationFor(new URL('/api/explore/coverage?year=1800', base)),
  ).toThrow('Invalid coverage year.');
  expect(() =>
    calculationFor(new URL('/api/explore/coverage?year=', base)),
  ).toThrow('Invalid coverage year.');
  expect(() =>
    calculationFor(new URL('/api/explore/coverage?compact=bad', base)),
  ).toThrow('Invalid coverage mode.');
  expect(() =>
    calculationFor(
      new URL(
        '/api/explore/journeys?search=' +
          encodeURIComponent(' ' + 'a'.repeat(100)),
        base,
      ),
    ),
  ).toThrow('Artist search is too long.');
});
