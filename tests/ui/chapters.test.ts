// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseChapters } from '../../src/shared/chapters';

describe('parseChapters', () => {
  it('returns an empty array for null, undefined, primitive, or non-array payloads', () => {
    expect(parseChapters(null)).toEqual([]);
    expect(parseChapters(undefined)).toEqual([]);
    expect(parseChapters('chapters')).toEqual([]);
    expect(parseChapters(42)).toEqual([]);
    expect(parseChapters([])).toEqual([]);
    expect(parseChapters({})).toEqual([]);
    expect(parseChapters({ chapters: null })).toEqual([]);
    expect(parseChapters({ chapters: 'not-an-array' })).toEqual([]);
    expect(parseChapters({ chapters: {} })).toEqual([]);
  });

  it('trims titles, preserves string notes, and defaults non-string notes to empty string', () => {
    expect(
      parseChapters({
        chapters: [
          {
            id: 'c1',
            title: '  Berlin winter \t',
            note: '  kept verbatim  ',
            from_day: '2025-01-31',
            to_day: '2025-02-10',
            created_at: '2025-01-31T00:00:00Z',
          },
          {
            id: 'c2',
            title: 'One day',
            note: null,
            from_day: '2024-02-29',
            to_day: '2024-02-29',
          },
          {
            id: 'c3',
            title: 'No note',
            from_day: '2024-03-01',
            to_day: '2024-03-02',
          },
          {
            id: 'c4',
            title: 'Numeric note',
            note: 123,
            from_day: '2024-04-01',
            to_day: '2024-04-05',
          },
        ],
      }),
    ).toEqual([
      {
        id: 'c1',
        title: 'Berlin winter',
        note: '  kept verbatim  ',
        from_day: '2025-01-31',
        to_day: '2025-02-10',
      },
      {
        id: 'c2',
        title: 'One day',
        note: '',
        from_day: '2024-02-29',
        to_day: '2024-02-29',
      },
      {
        id: 'c3',
        title: 'No note',
        note: '',
        from_day: '2024-03-01',
        to_day: '2024-03-02',
      },
      {
        id: 'c4',
        title: 'Numeric note',
        note: '',
        from_day: '2024-04-01',
        to_day: '2024-04-05',
      },
    ]);
  });

  it('filters out malformed items, invalid dates, and reversed ranges', () => {
    expect(
      parseChapters({
        chapters: [
          null,
          undefined,
          'invalid',
          123,
          {
            id: 1,
            title: 'Numeric id',
            from_day: '2025-01-01',
            to_day: '2025-01-02',
          },
          {
            id: 'empty-title',
            title: '',
            from_day: '2025-01-01',
            to_day: '2025-01-02',
          },
          {
            id: 'blank-title',
            title: '   ',
            from_day: '2025-01-01',
            to_day: '2025-01-02',
          },
          {
            id: 'non-string-title',
            title: 99,
            from_day: '2025-01-01',
            to_day: '2025-01-02',
          },
          {
            id: 'short-from',
            title: 'Bad from',
            from_day: '2025-01',
            to_day: '2025-01-02',
          },
          {
            id: 'short-to',
            title: 'Bad to',
            from_day: '2025-01-01',
            to_day: '2025-1-2',
          },
          {
            id: 'timestamp-day',
            title: 'Timestamp',
            from_day: '2025-01-01T00:00:00Z',
            to_day: '2025-01-02',
          },
          { id: 'missing-days', title: 'Missing days' },
          {
            id: 'reversed',
            title: 'Backwards',
            from_day: '2025-02-01',
            to_day: '2025-01-31',
          },
          {
            id: 'valid',
            title: 'Valid',
            from_day: '2025-01-01',
            to_day: '2025-01-02',
          },
        ],
      }),
    ).toEqual([
      {
        id: 'valid',
        title: 'Valid',
        note: '',
        from_day: '2025-01-01',
        to_day: '2025-01-02',
      },
    ]);
  });
});
