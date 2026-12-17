import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { favoriteStoryEvents } from '../../src/server/favorite-stories';
import {
  favoriteTimelines,
  type StoryEvent,
} from '../../src/server/listening-stories-favorites';
import type { FavoriteMoment } from '../../src/shared/listening-stories';
import {
  compactFavoriteTimeline,
  expandFavoriteTimeline,
  favoriteMetrics,
} from '../../src/shared/listening-stories-favorites';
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

test('one requested timeline equals the same timeline computed with all four', () => {
  const rows = listening(120, (d) =>
    d < 60 ? { old: 3, other: 1 } : { old: 1, new: 6, other: 2 },
  );
  const first = new Map<string, string>();
  for (const e of rows)
    for (const key of ['artist:' + e.artist_key, 'track:' + e.track_key])
      if (!first.has(key)) first.set(key, e.day);
  const all = favoriteTimelines(rows, first);
  expect(all.map((t) => t.kind + ':' + t.metric)).toEqual([
    'artist:events',
    'artist:hours',
    'track:events',
    'track:hours',
  ]);
  for (const expected of all)
    expect(
      favoriteTimelines(rows, first, {
        kind: expected.kind,
        metric: expected.metric,
      }),
    ).toEqual([expected]);
  expect(
    favoriteTimelines([], first, { kind: 'track', metric: 'hours' }),
  ).toEqual([{ kind: 'track', metric: 'hours', windows: [], moments: [] }]);
});

test('the compact timeline restores every rank, share, leader and window start', () => {
  // One grouped track is recorded under two spellings, either side of a break
  // longer than a window, and unmeasured plays make event order and
  // measured-time order disagree.
  const rows = listening(140, (d) =>
    d < 50
      ? { same: 4, other: 4, third: 2 }
      : d < 90
        ? { other: 3, third: 1 }
        : { same: 5, other: 3, third: 1 },
  ).map((e, i) => ({
    ...e,
    track_key: e.artist_key === 'same' ? 'group:same' : e.track_key,
    track_name:
      e.artist_key === 'same'
        ? e.day < day(70)
          ? 'Same (Remaster)'
          : 'Same'
        : e.track_name,
    ms: i % 11 === 0 ? 0 : e.artist_key === 'other' ? 60000 + (i % 7) : 200000,
    measured: i % 11 !== 0,
  }));
  for (const timeline of timelines(rows)) {
    const part = compactFavoriteTimeline(timeline, {});
    expect(expandFavoriteTimeline(part)).toEqual(timeline);
    // The same holds for what actually travels: its JSON.
    expect(expandFavoriteTimeline(JSON.parse(JSON.stringify(part)))).toEqual(
      timeline,
    );
    if (timeline.kind === 'track')
      expect(
        part.entities.filter(([key]) => key === 'group:same').map((e) => e[1]),
      ).toEqual(['Same (Remaster)', 'Same']);
    // Ties share a rank and both lead; only the ranking order is sent.
    expect(timeline.windows.some((w) => w.leaders.length > 1)).toBe(
      timeline.metric === 'events',
    );
    expect(part.windows.every((w) => w.leaders === undefined)).toBe(true);
    expect(JSON.stringify(part).length).toBeLessThan(
      JSON.stringify(timeline).length / 2,
    );
  }
});

test('rank-1 ties exceeding 12 and 50 entities keep exact localeCompare order for ranks and leaders', () => {
  const keys = Array.from(
    { length: 60 },
    (_, i) => `artist-${String(59 - i).padStart(2, '0')}`,
  );
  // Insert in reverse order plus a later sole leader that overtakes the 60-way tie.
  const rows: StoryEvent[] = [];
  for (let d = 0; d <= 35; d++) {
    for (const key of keys) {
      rows.push({
        day: day(d),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 100000,
        measured: true,
      });
    }
    if (d >= 28) {
      for (let n = 0; n < 5; n++) {
        rows.push({
          day: day(d),
          artist_key: 'zzz-winner',
          artist_name: 'ZZZ Winner',
          track_key: 'zzz-winner-t',
          track_name: 'ZZZ Winner t',
          ms: 100000,
          measured: true,
        });
      }
    }
  }
  const first = new Map<string, string>();
  for (const e of rows)
    if (!first.has('artist:' + e.artist_key))
      first.set('artist:' + e.artist_key, e.day);

  const [timeline] = favoriteTimelines(rows, first, {
    kind: 'artist',
    metric: 'events',
  });
  const sortedKeys = [...keys].sort((a, b) => a.localeCompare(b));
  const tiedWindow = timeline.windows.find((w) => w.to === day(21))!;
  expect(tiedWindow.ranks).toHaveLength(12);
  expect(tiedWindow.ranks.every((r) => r.rank === 1)).toBe(true);
  expect(tiedWindow.ranks.map((r) => r.key)).toEqual(sortedKeys.slice(0, 12));
  expect(tiedWindow.leaders).toHaveLength(50);
  expect(tiedWindow.leaders).toEqual(sortedKeys.slice(0, 50));

  // Later window where zzz-winner overtakes the 60-way tie.
  const lastWindow = timeline.windows.at(-1)!;
  expect(lastWindow.leaders).toEqual(['zzz-winner']);
  expect(lastWindow.ranks[0].key).toBe('zzz-winner');
  expect(lastWindow.ranks[0].rank).toBe(1);
  expect(lastWindow.ranks.slice(1).map((r) => r.key)).toEqual(
    sortedKeys.slice(0, 11),
  );
  expect(lastWindow.ranks.slice(1).every((r) => r.rank === 2)).toBe(true);
});

test('ties at rank 12 and zero-ms plays under hours match full-sort tie-breaking', () => {
  const rows: StoryEvent[] = [];
  // Zero-ms artist has the most events (50) but 0 ms, so it leads events and is excluded from hours.
  for (let n = 0; n < 50; n++) {
    rows.push({
      day: day(n % 10),
      artist_key: 'zero-ms',
      artist_name: 'Zero MS',
      track_key: 'zero-ms-t',
      track_name: 'Zero MS t',
      ms: 0,
      measured: true,
    });
  }
  // 11 clear ranked artists with distinct scores (25 down to 15).
  for (let i = 0; i < 11; i++) {
    const count = 25 - i;
    const key = `top-${String(i).padStart(2, '0')}`;
    for (let n = 0; n < count; n++) {
      rows.push({
        day: day(n % 10),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 60000,
        measured: true,
      });
    }
  }
  // 8 artists tied at 10 events / 600,000 ms competing for the 12th rank.
  const boundaryKeys = [
    'zoe',
    'Élan',
    'elan',
    'beta',
    'alpha',
    'delta',
    'charlie',
    'aaron',
  ];
  for (const key of boundaryKeys) {
    for (let n = 0; n < 10; n++) {
      rows.push({
        day: day(n % 10),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 60000,
        measured: true,
      });
    }
  }
  // Additional lower-scoring artists below the top-12 cutoff.
  for (let i = 0; i < 30; i++) {
    const key = `low-${i}`;
    rows.push({
      day: day(i % 10),
      artist_key: key,
      artist_name: key,
      track_key: key + '-t',
      track_name: key + ' t',
      ms: 60000,
      measured: true,
    });
  }
  rows.sort((a, b) => a.day.localeCompare(b.day));
  const first = new Map<string, string>();
  for (const e of rows)
    if (!first.has('artist:' + e.artist_key))
      first.set('artist:' + e.artist_key, e.day);

  const [eventsTimeline] = favoriteTimelines(rows, first, {
    kind: 'artist',
    metric: 'events',
  });
  const [hoursTimeline] = favoriteTimelines(rows, first, {
    kind: 'artist',
    metric: 'hours',
  });
  const sortedBoundary = [...boundaryKeys].sort((a, b) => a.localeCompare(b));

  const eventsWin = eventsTimeline.windows.at(-1)!;
  expect(eventsWin.ranks).toHaveLength(12);
  expect(eventsWin.ranks[0].key).toBe('zero-ms');
  expect(eventsWin.leaders).toEqual(['zero-ms']);
  // zero-ms + 11 top artists fill all 12 ranks under events.
  expect(eventsWin.ranks[11].key).toBe('top-10');

  const hoursWin = hoursTimeline.windows.at(-1)!;
  expect(hoursWin.ranks).toHaveLength(12);
  expect(hoursWin.ranks.some((r) => r.key === 'zero-ms')).toBe(false);
  expect(hoursWin.leaders).toEqual(['top-00']);
  // With zero-ms excluded, the 12th rank must be the localeCompare winner of boundaryKeys.
  expect(hoursWin.ranks[11].key).toBe(sortedBoundary[0]);
  expect(hoursWin.ranks[11].rank).toBe(12);
});

test('bounded selection avoids localeCompare over non-qualifying tied population entries', () => {
  const rows: StoryEvent[] = [];
  // 12 top artists with distinct scores 30..19.
  for (let i = 0; i < 12; i++) {
    const count = 30 - i;
    for (let n = 0; n < count; n++) {
      rows.push({
        day: day(0),
        artist_key: `leader-${String(i).padStart(2, '0')}`,
        artist_name: `Leader ${i}`,
        track_key: `leader-${i}-t`,
        track_name: `Leader ${i} t`,
        ms: 180000,
        measured: true,
      });
    }
  }
  // 500 non-qualifying artists all tied at 1 play; a full sort would call localeCompare O(P log P) times.
  for (let i = 0; i < 500; i++) {
    rows.push({
      day: day(0),
      artist_key: `tail-${String(500 - i).padStart(3, '0')}`,
      artist_name: `Tail ${i}`,
      track_key: `tail-${i}-t`,
      track_name: `Tail ${i} t`,
      ms: 180000,
      measured: true,
    });
  }
  const first = new Map<string, string>();
  const originalLocaleCompare = String.prototype.localeCompare;
  let compareCalls = 0;
  String.prototype.localeCompare = function (
    this: string,
    ...args: Parameters<typeof originalLocaleCompare>
  ) {
    compareCalls++;
    return originalLocaleCompare.apply(this, args);
  };
  try {
    const [timeline] = favoriteTimelines(rows, first, {
      kind: 'artist',
      metric: 'events',
    });
    expect(timeline.windows[0].ranks).toHaveLength(12);
    expect(timeline.windows[0].ranks[0].key).toBe('leader-00');
    expect(timeline.windows[0].ranks[11].key).toBe('leader-11');
  } finally {
    String.prototype.localeCompare = originalLocaleCompare;
  }
  // Because the top 12 have distinct scores and tail entries are rejected numerically,
  // localeCompare is never invoked.
  expect(compareCalls).toBe(0);
});

test('favoriteStoryEvents scoped by kind matches full output while skipping unrequested kind allocations', () => {
  const db = openDatabase(':memory:');
  try {
    const imported = [];
    for (let d = 1; d <= 40; d++) {
      const date = new Date(Date.UTC(2025, 0, d)).toISOString().slice(0, 10);
      for (const [idx, artist] of ['Alpha', 'Beta', 'Gamma'].entries()) {
        imported.push({
          ts: `${date}T10:${String(idx).padStart(2, '0')}:00Z`,
          ms_played: (idx + 1) * 60000,
          master_metadata_track_name: `${artist} Song`,
          master_metadata_album_artist_name: artist,
          spotify_track_uri: `spotify:track:${artist.toLowerCase()}`,
          skipped: false,
          conn_country: 'US',
        });
      }
    }
    importHistory(db, 'scoped.json', imported);
    const analytics = createAnalytics(db);
    const filters = parseFilters(new URLSearchParams('range=all&timezone=UTC'));

    const both = favoriteStoryEvents(db, analytics, filters);
    const artistOnly = favoriteStoryEvents(db, analytics, filters, 'artist');
    const trackOnly = favoriteStoryEvents(db, analytics, filters, 'track');

    // Artist-scoped omits track allocations and preserves artist data.
    expect(artistOnly.musicArtists).toEqual(both.musicArtists);
    expect(artistOnly.trackLabels.size).toBe(0);
    expect(
      [...artistOnly.firstRecorded.keys()].every((k) =>
        k.startsWith('artist:'),
      ),
    ).toBe(true);
    expect(artistOnly.firstRecorded.size).toBe(
      [...both.firstRecorded.keys()].filter((k) => k.startsWith('artist:'))
        .length,
    );
    expect(
      artistOnly.events.every((e) => e.track_key === '' && e.track_name === ''),
    ).toBe(true);

    // Track-scoped omits artist allocations and preserves track data.
    expect(trackOnly.trackLabels).toEqual(both.trackLabels);
    expect(trackOnly.musicArtists.size).toBe(0);
    expect(
      [...trackOnly.firstRecorded.keys()].every((k) => k.startsWith('track:')),
    ).toBe(true);
    expect(trackOnly.firstRecorded.size).toBe(
      [...both.firstRecorded.keys()].filter((k) => k.startsWith('track:'))
        .length,
    );
    expect(
      trackOnly.events.every(
        (e) => e.artist_key === '' && e.artist_name === '',
      ),
    ).toBe(true);

    // Resulting timelines match omitted-kind computation exactly for both metrics.
    for (const metric of favoriteMetrics) {
      expect(
        favoriteTimelines(artistOnly.events, artistOnly.firstRecorded, {
          kind: 'artist',
          metric,
        }),
      ).toEqual(
        favoriteTimelines(both.events, both.firstRecorded, {
          kind: 'artist',
          metric,
        }),
      );
      expect(
        favoriteTimelines(trackOnly.events, trackOnly.firstRecorded, {
          kind: 'track',
          metric,
        }),
      ).toEqual(
        favoriteTimelines(both.events, both.firstRecorded, {
          kind: 'track',
          metric,
        }),
      );
    }
  } finally {
    db.close();
  }
});
