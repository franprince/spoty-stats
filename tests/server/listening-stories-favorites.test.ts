import { expect, test } from 'bun:test';
import {
  favoriteTimelines,
  type StoryEvent,
} from '../../src/server/listening-stories-favorites';
import type { FavoriteMoment } from '../../src/shared/listening-stories';
const day = (offset: number) =>
  new Date(Date.UTC(2024, 0, 1) + offset * 86400000).toISOString().slice(0, 10);
function listening(
  days: number,
  counts: (day: number) => Record<string, number>,
): StoryEvent[] {
  const rows: StoryEvent[] = [];
  for (let d = 0; d < days; d++)
    for (const [name, count] of Object.entries(counts(d)))
      for (let n = 0; n < count; n++)
        rows.push({
          day: day(d),
          artist_key: name,
          artist_name: name,
          track_key: name + '-song',
          track_name: name + ' song',
          ms: 180000,
          measured: true,
        });
  return rows;
}
function timelines(rows: StoryEvent[]) {
  const first = new Map<string, string>();
  for (const e of rows)
    for (const key of ['artist:' + e.artist_key, 'track:' + e.track_key])
      if (!first.has(key)) first.set(key, e.day);
  return favoriteTimelines(rows, first);
}
const scenarios: {
  name: string;
  type: FavoriteMoment['type'];
  rows: StoryEvent[];
  subject: string;
}[] = [
  {
    name: 'a newly recorded artist receives repeat listening over several days and overtakes the old leader',
    type: 'instant obsession',
    subject: 'new',
    rows: listening(84, (d) => (d < 42 ? { old: 2 } : { old: 1, new: 8 })),
  },
  {
    name: 'a familiar artist gradually gains share over months before becoming number one',
    type: 'slow burn',
    subject: 'familiar',
    rows: listening(280, (d) => ({
      established: 6,
      familiar: d < 168 ? 1 : d < 196 ? 2 : d < 224 ? 4 : d < 252 ? 8 : 12,
    })),
  },
  {
    name: 'a former favorite returns after months of adequately observed listening to other music',
    type: 'comeback favorite',
    subject: 'returning',
    rows: listening(260, (d) =>
      d < 56
        ? { returning: 8 }
        : d < 196
          ? { interlude: 8 }
          : { returning: 12, interlude: 1 },
    ),
  },
  {
    name: 'two artists trade the lead repeatedly during a continuous listening history',
    type: 'rivalry',
    subject: 'alpha',
    rows: listening(210, (d) =>
      Math.floor(d / 35) % 2 ? { alpha: 1, beta: 8 } : { alpha: 8, beta: 1 },
    ),
  },
  {
    name: 'one favorite leads throughout four months with daily evidence',
    type: 'long reign',
    subject: 'steady',
    rows: listening(150, () => ({ steady: 4, other: 1 })),
  },
  {
    name: 'a dominant phase ends and three later months document sustained low listening',
    type: 'passing phase',
    subject: 'phase',
    rows: listening(180, (d) => (d < 56 ? { phase: 8 } : { replacement: 8 })),
  },
];
for (const scenario of scenarios) {
  test(scenario.name, () => {
    for (const timeline of timelines(scenario.rows)) {
      const subject =
        timeline.kind === 'artist'
          ? scenario.subject
          : scenario.subject + '-song';
      expect(
        timeline.moments.some(
          (m) => m.type === scenario.type && m.keys.includes(subject),
        ),
      ).toBe(true);
    }
  });
  test(
    scenario.type +
      ' is withheld when the same apparent ranking history has only isolated recorded days',
    () => {
      const sparse = scenario.rows.filter(
        (e) => ((Date.parse(e.day) - Date.parse(day(0))) / 86400000) % 28 < 2,
      );
      for (const timeline of timelines(sparse))
        expect(timeline.moments.some((m) => m.type === scenario.type)).toBe(
          false,
        );
    },
  );
}

test('an unobserved interval cannot establish that a previous favorite stayed out of favor', () => {
  const full = listening(250, (d) =>
    d < 56
      ? { returning: 8 }
      : d < 196
        ? { interlude: 8 }
        : { returning: 12, interlude: 1 },
  );
  const baseline = timelines(full);
  for (const timeline of baseline)
    expect(timeline.moments.some((m) => m.type === 'comeback favorite')).toBe(
      true,
    );
  const missing = timelines(
    full.filter((e) => e.day < day(142) || e.day > day(178)),
  );
  for (const timeline of missing)
    expect(timeline.moments.some((m) => m.type === 'comeback favorite')).toBe(
      false,
    );
});

test('shares are sent to four decimals; moments use the exact values', () => {
  // Thirds never round exactly, and 8 vs 1 new plays drive an instant obsession.
  const rows = listening(84, (d) =>
    d < 42 ? { old: 2, other: 1 } : { old: 1, new: 8, other: 3 },
  );
  const result = timelines(rows);
  const ranks = result.flatMap((t) => t.windows.flatMap((w) => w.ranks));
  expect(ranks.length).toBeGreaterThan(0);
  for (const rank of ranks)
    for (const value of [rank.share, rank.time_share])
      expect(value).toBe(Math.round(value * 10000) / 10000);
  expect(ranks.some((rank) => rank.share === 0.3333)).toBe(true);
  expect(
    result
      .find((t) => t.kind === 'artist' && t.metric === 'events')!
      .moments.some((m) => m.type === 'instant obsession'),
  ).toBe(true);
});
