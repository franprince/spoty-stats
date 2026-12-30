// @vitest-environment node
import { expect, it } from 'vitest';
import {
  deckSentence,
  nameFit,
  type Segment,
} from '../../src/components/home/deck-copy';
import {
  etaWords,
  gapFigure,
  goalWords,
  homeGoal,
  nextMark,
  paceNote,
} from '../../src/components/home/deck-goal';
import { MILESTONE_RULES } from '../../src/shared/milestones';
import type {
  HomeMonth,
  HomeSong,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';

const m = (month: string, events: number, partial = false): HomeMonth => ({
  month,
  events,
  measured_ms: 0,
  measured_events: 0,
  active_days: events ? 5 : 0,
  partial,
  supported: true,
  leaders: [],
  songs: [],
  albums: [],
});
const timelineOf = (
  months: HomeMonth[],
  to: string,
  summary: Pick<HomeSummary, 'events' | 'measured_ms' | 'measured_events'>,
): HomeTimeline => ({
  revision: 'r',
  period: { from: null, to: null },
  from: months[0].month + '-01',
  to,
  truncated: false,
  months,
  summary: {
    ...summary,
    active_days: 1,
    months: months.length,
    leaders: [],
    songs: [],
    albums: [],
  },
  media: {},
});
const lead = (key: string, events: number) => ({
  key,
  name: key.toUpperCase(),
  events,
  measured_ms: 0,
  share: 0.5,
  time_share: 0,
});
const song = (name: string, events: number, artist = 'A'): HomeSong => ({
  key: name,
  name,
  artist,
  events,
  measured_ms: 0,
});
const text = (s: Segment[] | null) =>
  s?.map((x) => (typeof x === 'string' ? x : x.strong)).join('') ?? null;

it('finds the next mark as the server does: the first above the value', () => {
  const { listens, listensEvery, hours, hoursEvery } = MILESTONE_RULES;
  expect(nextMark(0, listens, listensEvery)).toBe(1000);
  expect(nextMark(999, listens, listensEvery)).toBe(1000);
  expect(nextMark(1000, listens, listensEvery)).toBe(5000);
  expect(nextMark(50000, listens, listensEvery)).toBe(100000);
  expect(nextMark(142216, listens, listensEvery)).toBe(150000);
  expect(nextMark(8819.1, hours, hoursEvery)).toBe(9000);
  expect(nextMark(1000, hours, hoursEvery)).toBe(2000);
});

it('paces the next mark by the latest twelve complete months with listening', () => {
  const year = [
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
    '2026-01',
    '2026-02',
    '2026-03',
    '2026-04',
    '2026-05',
    '2026-06',
    '2026-07',
    '2026-08',
  ];
  // An older busy month falls outside the twelve; the partial last month is not counted.
  const months = [
    m('2025-08', 9999),
    ...year.map((month) => m(month, 1733)),
    m('2026-09', 554, true),
  ];
  const goal = homeGoal(
    timelineOf(months, '2026-09-12', {
      events: 142216,
      measured_ms: 31_748_760_000,
      measured_events: 142216,
    }),
    true,
  )!;
  expect(goal).toMatchObject({
    threshold: 150000,
    remaining: 7784,
    pace: { perMonth: 1733, months: 12, first: '2025-09', last: '2026-08' },
    eta: 4.5,
    hours: { threshold: 9000, remaining: 181 },
  });
  // The last listen is 12 days into September's 30: 13.4 bars in.
  expect(goal.wave!.from).toBeCloseTo(13.4);
  expect(goal.wave!.at).toBeCloseTo(13.4 + 7784 / 1733);
  expect(gapFigure(goal)).toBe('−7,784');
  expect(goalWords(goal)).toBe(
    'to 150,000 listens: about 4½ months at the pace of your last 12 months. 181 hours to 9,000 hours.',
  );
  expect(paceNote(goal)).toBe(
    'The pace is the average of your last 12 complete months with listening, September 2025 to August 2026: 1,733 listens a month.',
  );
});

it('paces by fewer months when there are fewer, skipping gaps and partial edges', () => {
  const months = [
    m('2025-01', 30, true),
    m('2025-02', 100),
    m('2025-03', 0),
    m('2025-04', 200),
    m('2025-05', 10, true),
  ];
  const goal = homeGoal(
    timelineOf(months, '2025-05-03', {
      events: 340,
      measured_ms: 0,
      measured_events: 0,
    }),
    true,
  )!;
  expect(goal.pace).toEqual({
    perMonth: 150,
    months: 2,
    first: '2025-02',
    last: '2025-04',
  });
  expect(goal.eta).toBe(4.5);
  expect(goal.hours).toBeNull();
  expect(goal.wave!.from).toBeCloseTo(4 + 3 / 31);
  expect(goalWords(goal)).toBe(
    'to 1,000 listens: about 4½ months at the pace of your last 2 months.',
  );
  expect(paceNote(goal)).toBe(
    'The pace is the average of your last 2 complete months with listening, February 2025 to April 2025: 150 listens a month.',
  );
});

it('says nothing of pace without a complete month, and counts the last hour', () => {
  const goal = homeGoal(
    timelineOf([m('2025-02', 50, true)], '2025-02-20', {
      events: 50,
      measured_ms: 358_200_000,
      measured_events: 50,
    }),
    true,
  )!;
  expect(goal).toMatchObject({
    threshold: 1000,
    remaining: 950,
    pace: null,
    eta: null,
    wave: null,
  });
  expect(goal.hours).toEqual({ threshold: 100, remaining: 1 });
  expect(goalWords(goal)).toBe('to 1,000 listens. 1 hour to 100 hours.');
  expect(paceNote(goal)).toBeNull();
  const full = [
    m('2025-01', 100),
    m('2025-02', 100),
    m('2025-03', 100),
    m('2025-04', 100),
  ];
  // On a mark exactly: the next one; a complete last month ends at its bar's edge.
  const onMark = homeGoal(
    timelineOf(full, '2025-04-30', {
      events: 1000,
      measured_ms: 0,
      measured_events: 0,
    }),
    true,
  )!;
  expect(onMark).toMatchObject({ threshold: 5000, remaining: 4000 });
  expect(onMark.wave!.from).toBe(4);
  expect(
    paceNote(
      homeGoal(
        timelineOf([m('2025-01', 12), m('2025-02', 50, true)], '2025-02-14', {
          events: 112,
          measured_ms: 0,
          measured_events: 0,
        }),
        true,
      )!,
    ),
  ).toBe(
    'The pace is your last complete month with listening, January 2025: 12 listens.',
  );
});

it('has no goal outside All history or without a counted listen', () => {
  const months = [m('2025-01', 100)];
  expect(
    homeGoal(
      timelineOf(months, '2025-01-31', {
        events: 100,
        measured_ms: 0,
        measured_events: 0,
      }),
      false,
    ),
  ).toBeNull();
  // Listened months but an empty summary, as the names fixture has.
  expect(
    homeGoal(
      timelineOf(months, '2025-01-31', {
        events: 0,
        measured_ms: 0,
        measured_events: 0,
      }),
      true,
    ),
  ).toBeNull();
});

it('rounds the time to the mark to halves', () => {
  expect([0, 0.5, 1, 1.5, 4.5, 26].map(etaWords)).toEqual([
    'under a month',
    'under a month',
    'about 1 month',
    'about 1½ months',
    'about 4½ months',
    'about 26 months',
  ]);
});

it('words the deck: the leader, the gap to the next and the top song', () => {
  const pair = {
    leaders: [lead('alpha', 40), lead('beta', 30)],
    songs: [song('Song one', 14)],
  };
  expect(text(deckSentence(pair, null))).toBe(
    'Your leading artist, 10 listens ahead of BETA. Most played song: Song one by A, 14 listens.',
  );
  expect(
    deckSentence(pair, null)!.filter((s) => typeof s !== 'string'),
  ).toEqual([{ strong: '10 listens' }]);
  expect(
    text(
      deckSentence(
        { leaders: [lead('alpha', 40), lead('beta', 40)], songs: [] },
        null,
      ),
    ),
  ).toBe('Your joint leading artist, level with BETA at 40 listens.');
  expect(
    text(
      deckSentence(
        { leaders: [lead('alpha', 40)], songs: [song('Solo', 1)] },
        null,
      ),
    ),
  ).toBe('Your leading artist. Most played song: Solo by A, 1 listen.');
  expect(deckSentence({ leaders: [], songs: [] }, null)).toBeNull();
  // The summary's words never say "month"; a month's do.
  for (const counts of [pair, { leaders: [lead('alpha', 40)], songs: [] }])
    expect(text(deckSentence(counts, null))).not.toMatch(/month/i);
  expect(
    text(
      deckSentence(
        {
          leaders: [lead('gamma', 9), lead('delta', 8)],
          songs: [song('Song one', 7)],
        },
        '2025-02',
      ),
    ),
  ).toBe(
    'The leading artist of February 2025, 1 listen ahead of DELTA. Most played song: Song one by A, 7 listens.',
  );
  expect(
    text(
      deckSentence(
        { leaders: [lead('gamma', 9), lead('delta', 9)], songs: [] },
        '2025-02',
      ),
    ),
  ).toBe(
    'Joint leading artist of February 2025, level with DELTA at 9 listens.',
  );
  expect(
    text(deckSentence({ leaders: [lead('gamma', 9)], songs: [] }, '2025-02')),
  ).toBe('The leading artist of February 2025.');
  expect(text(deckSentence(pair, null, { readOnly: true }))).toBe(
    'Leading artist, 10 listens ahead of BETA. Most played song: Song one by A, 14 listens.',
  );
  expect(
    text(
      deckSentence(
        { leaders: [lead('alpha', 40), lead('beta', 40)], songs: [] },
        null,
        { readOnly: true },
      ),
    ),
  ).toBe('Joint leading artist, level with BETA at 40 listens.');
  expect(
    text(
      deckSentence({ leaders: [lead('alpha', 40)], songs: [] }, null, {
        readOnly: true,
      }),
    ),
  ).toBe('Leading artist.');
});

it('names the top song artist only when it differs from the leader', () => {
  const leader = lead('alpha', 40);
  const runnerUp = lead('beta', 30);
  // Exact match keeps the concise subtitle without repeating the leader.
  expect(
    text(
      deckSentence(
        { leaders: [leader, runnerUp], songs: [song('Song one', 14, 'ALPHA')] },
        null,
      ),
    ),
  ).toBe(
    'Your leading artist, 10 listens ahead of BETA. Most played song: Song one, 14 listens.',
  );
  // Case and outer whitespace differences still match the leader.
  expect(
    text(
      deckSentence(
        {
          leaders: [{ ...leader, name: ' ALPHA ' }],
          songs: [song('Song one', 14, '  alpha  ')],
        },
        null,
      ),
    ),
  ).toBe('Your leading artist. Most played song: Song one, 14 listens.');
  // Differing artists are trimmed and named in summary, monthly, and read-only views.
  const differing = {
    leaders: [leader, runnerUp],
    songs: [song('Hit track', 14, '  Other Artist  ')],
  };
  expect(text(deckSentence(differing, null))).toBe(
    'Your leading artist, 10 listens ahead of BETA. Most played song: Hit track by Other Artist, 14 listens.',
  );
  expect(text(deckSentence(differing, '2025-02'))).toBe(
    'The leading artist of February 2025, 10 listens ahead of BETA. Most played song: Hit track by Other Artist, 14 listens.',
  );
  expect(text(deckSentence(differing, null, { readOnly: true }))).toBe(
    'Leading artist, 10 listens ahead of BETA. Most played song: Hit track by Other Artist, 14 listens.',
  );
  // Blank or whitespace-only artist omits the "by" phrase.
  for (const blank of ['', '   ']) {
    expect(
      text(
        deckSentence(
          { leaders: [leader], songs: [song('Untitled', 5, blank)] },
          null,
        ),
      ),
    ).toBe('Your leading artist. Most played song: Untitled, 5 listens.');
  }
});

it('sets CJK names in their own spacing and long names a size down', () => {
  expect(nameFit('植田真梨恵')).toEqual({ cjk: true, long: false });
  expect(nameFit('ハートブレイカー')).toEqual({ cjk: true, long: false });
  expect(nameFit('아이유')).toEqual({ cjk: true, long: false });
  expect(nameFit('Flight of the Conchords')).toEqual({
    cjk: false,
    long: true,
  });
  expect(nameFit('ALPHA')).toEqual({ cjk: false, long: false });
});
