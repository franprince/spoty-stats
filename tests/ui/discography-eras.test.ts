// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  formatOf,
  pressRecords,
  readChapters,
  readStories,
  recordDays,
  spineUnits,
  type ShelfChapter,
} from '../../src/components/explore/discography/eras';
import { leader } from './fixtures/home-timeline';

const eraLeader = (key: string, events: number, share: number) =>
  leader(key, events, share, { measured_ms: events * 1000, time_share: share });
/** Months from `from` on, each led by the artist the callback names. */
function months(from: string, leaders: string[], events = 100) {
  const [y, m] = from.split('-').map(Number);
  return leaders.map((key, k) => {
    const date = new Date(Date.UTC(y, m - 1 + k, 1));
    const month = date.toISOString().slice(0, 7);
    return {
      month,
      events,
      measured_ms: events * 60000,
      leaders: [eraLeader(key, 40, 0.4), eraLeader('other', 10, 0.1)],
    };
  });
}
const chapter = (
  id: string,
  from_day: string,
  to_day: string,
  title = id,
): ShelfChapter => ({ id, title, note: '', from_day, to_day });
const none = { turns: [], names: {}, chapters: [] };

describe('pressRecords', () => {
  it('presses one record per observed era, cut at turning points', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'b', 'b', 'c', 'c', 'c']),
      turns: ['2024-04', '2024-06'],
    });
    expect(records.map((r) => [r.id, r.first, r.last, r.cat])).toEqual([
      ['era:2024-01', '2024-01', '2024-03', '01'],
      ['era:2024-04', '2024-04', '2024-05', '02'],
      ['era:2024-06', '2024-06', '2024-08', '03'],
    ]);
    expect(records[0].months.map((m) => m.leader?.key)).toEqual([
      'a',
      'a',
      'a',
    ]);
    expect(records[0]).toMatchObject({
      source: 'era',
      chapter: null,
      events: 300,
      measured_ms: 300 * 60000,
      leader: { key: 'a', name: 'A' },
      led: 3,
      format: 'ep',
    });
    expect(records[1].format).toBe('single');
  });

  it('ignores turning points outside the selection', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a']),
      turns: ['2023-06', '2025-01'],
    });
    expect(records.map((r) => r.id)).toEqual(['era:2024-01']);
  });

  it('titles an era by its era name, else its leading artist', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'b', 'b']),
      turns: ['2024-03'],
      names: { '2024-03': 'Moving out' },
    });
    expect(records.map((r) => [r.title, r.named])).toEqual([
      ['A', false],
      ['Moving out', true],
    ]);
  });

  it('an era name on a month that is no boundary still titles its era', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'a']),
      names: { '2024-02': 'Winter' },
    });
    expect(records[0]).toMatchObject({ title: 'Winter', named: true });
  });

  it('leads a record by the most listens over it, not by months led', () => {
    const list = months('2024-01', ['a', 'a', 'b']);
    list[2].leaders = [eraLeader('b', 500, 0.9)];
    const { records } = pressRecords({ ...none, months: list });
    expect(records[0].leader).toEqual({ key: 'b', name: 'B' });
    expect(records[0].led).toBe(1);
    expect(records[0].leaderEvents).toBe(500);
    expect(records[0].guests).toEqual([
      { key: 'a', name: 'A', months: ['2024-01', '2024-02'] },
    ]);
  });

  it('a chapter is its own record and eras fill only uncovered months', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'a', 'a', 'a']),
      chapters: [chapter('c1', '2024-03-15', '2024-04-02', 'New city')],
    });
    expect(records.map((r) => [r.id, r.first, r.last, r.title])).toEqual([
      ['era:2024-01', '2024-01', '2024-02', 'A'],
      ['chapter:c1', '2024-03', '2024-04', 'New city'],
      ['era:2024-05', '2024-05', '2024-06', 'A'],
    ]);
    expect(records[1]).toMatchObject({ source: 'chapter', named: true });
    expect(records[1].chapter?.id).toBe('c1');
  });

  it('overlapping chapters are two records', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'a']),
      chapters: [
        chapter('late', '2024-02-01', '2024-04-30'),
        chapter('early', '2024-01-01', '2024-02-28'),
      ],
    });
    expect(records.map((r) => [r.id, r.first, r.last])).toEqual([
      ['chapter:early', '2024-01', '2024-02'],
      ['chapter:late', '2024-02', '2024-04'],
    ]);
  });

  it('a chapter straddling two eras splits neither chapter', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'b', 'b', 'b']),
      turns: ['2024-04'],
      names: { '2024-04': 'Spring' },
      chapters: [chapter('c', '2024-03-01', '2024-04-30', 'Trip')],
    });
    expect(records.map((r) => [r.id, r.first, r.last, r.title])).toEqual([
      ['era:2024-01', '2024-01', '2024-02', 'A'],
      ['chapter:c', '2024-03', '2024-04', 'Trip'],
      // The chapter took the named month: the rest goes by its leader.
      ['era:2024-05', '2024-05', '2024-06', 'B'],
    ]);
  });

  it('names only the piece of a split era that holds the named month', () => {
    const { records } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a', 'a', 'a', 'a']),
      names: { '2024-01': 'Berlin' },
      chapters: [chapter('c', '2024-03-01', '2024-03-31', 'Trip')],
    });
    expect(records.map((r) => [r.id, r.title, r.named])).toEqual([
      ['era:2024-01', 'Berlin', true],
      ['chapter:c', 'Trip', true],
      ['era:2024-04', 'A', false],
    ]);
  });

  it('a chapter partly outside the selection is clipped, wholly outside is in outside', () => {
    const away = chapter('away', '2020-01-01', '2020-03-01');
    const { records, outside } = pressRecords({
      ...none,
      months: months('2024-01', ['a', 'a', 'a']),
      chapters: [chapter('edge', '2023-11-01', '2024-01-31'), away],
    });
    expect(records.map((r) => [r.id, r.first, r.last])).toEqual([
      ['chapter:edge', '2024-01', '2024-01'],
      ['era:2024-02', '2024-02', '2024-03'],
    ]);
    expect(outside).toEqual([away]);
  });

  it('without months, chapters shelve from their own days', () => {
    const { records, outside } = pressRecords({
      ...none,
      months: [],
      chapters: [chapter('c', '2026-01-01', '2026-02-01', 'New city')],
    });
    expect(outside).toEqual([]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      id: 'chapter:c',
      first: '2026-01',
      last: '2026-02',
      events: 0,
      leader: null,
    });
    expect(records[0].months.map((m) => m.month)).toEqual([
      '2026-01',
      '2026-02',
    ]);
  });

  it('keeps silent months in a record as grooves without a leader', () => {
    const list = months('2024-01', ['a', 'a', 'a']);
    list[1] = { ...list[1], events: 0, measured_ms: 0, leaders: [] };
    const { records } = pressRecords({ ...none, months: list });
    expect(records[0].months[1]).toMatchObject({ events: 0, leader: null });
    expect(records[0].led).toBe(2);
  });
});

it('formats and thickness by length', () => {
  expect(formatOf(1)).toBe('single');
  expect(formatOf(2)).toBe('single');
  expect(formatOf(3)).toBe('ep');
  expect(formatOf(5)).toBe('ep');
  expect(formatOf(6)).toBe('lp');
  expect(formatOf(23)).toBe('lp');
  expect(formatOf(24)).toBe('double');
  expect(formatOf(35)).toBe('double');
  expect(formatOf(36)).toBe('box');
  expect(spineUnits(12)).toBeCloseTo(7.32);
  expect(spineUnits(60)).toBe(16);
  expect(spineUnits(1)).toBeCloseTo(3.36);
});

it('a record lasts from its first day to its last, a chapter by its own days', () => {
  const { records } = pressRecords({
    ...none,
    months: months('2024-01', ['a', 'a', 'a', 'a']),
    chapters: [chapter('c', '2024-03-10', '2024-04-20')],
  });
  expect(recordDays(records[0])).toEqual({
    from: '2024-01-01',
    to: '2024-02-29',
  });
  expect(recordDays(records[1])).toEqual({
    from: '2024-03-10',
    to: '2024-04-20',
  });
});

describe('reading responses', () => {
  it('readStories ignores a Report-shaped body', () => {
    expect(readStories({ summary: { events: 1 }, coverage: {} })).toBeNull();
    expect(readStories(null)).toBeNull();
  });

  it('readStories keeps months, turns, names and media', () => {
    const body = {
      months: months('2024-01', ['a', 'b']),
      turning_points: [{ id: 't', month: '2024-02' }, { month: 7 }],
      era_names: [
        { month: '2024-02', name: '  Spring ', updated_at: '' },
        { month: 'bad', name: 'x' },
        { month: '2024-01', name: '   ' },
      ],
      media: { 'artist:a': { image: 'https://i.scdn.co/image/a' } },
    };
    const read = readStories(body);
    expect(read?.months).toHaveLength(2);
    expect(read?.turns).toEqual(['2024-02']);
    expect(read?.names).toEqual({ '2024-02': 'Spring' });
    expect(read?.media['artist:a']).toBeDefined();
  });

  it('readChapters keeps valid chapters with their notes', () => {
    expect(
      readChapters({
        chapters: [
          {
            id: 'c',
            title: ' Trip ',
            note: 'Private',
            from_day: '2024-01-01',
            to_day: '2024-01-31',
          },
          { id: 'bad', title: 'x', from_day: '2024-02-01', to_day: '2024-01' },
          {
            id: 'flip',
            title: 'y',
            from_day: '2024-03-01',
            to_day: '2024-02-01',
          },
        ],
      }),
    ).toEqual([
      {
        id: 'c',
        title: 'Trip',
        note: 'Private',
        from_day: '2024-01-01',
        to_day: '2024-01-31',
      },
    ]);
    expect(readChapters({ summary: {} })).toEqual([]);
  });
});
