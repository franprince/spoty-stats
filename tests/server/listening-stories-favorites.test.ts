import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import {
  createFavoriteStories,
  extractFavoriteStoryEvents,
} from '../../src/server/favorite-stories';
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

test('extractFavoriteStoryEvents scoped by kind matches full output while skipping unrequested kind allocations', () => {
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

    const both = extractFavoriteStoryEvents(
      analytics.exploreData(filters),
      filters,
    );
    const artistOnly = extractFavoriteStoryEvents(
      analytics.exploreData(filters),
      filters,
      'artist',
    );
    const trackOnly = extractFavoriteStoryEvents(
      analytics.exploreData(filters),
      filters,
      'track',
    );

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

test('extractFavoriteStoryEvents invokes data.local, data.resolveArtist, and data.keyForTrack at most once per eligible row', () => {
  const db = openDatabase(':memory:');
  try {
    const imported = [
      // Pre-window (more than 240 months before 2025-06) eligible music row.
      {
        ts: '2000-01-10T10:00:00Z',
        ms_played: 120000,
        master_metadata_track_name: 'Old Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:old',
        skipped: false,
        conn_country: 'US',
      },
      // Ineligible due to minimum_ms when minimum_ms=30000.
      {
        ts: '2024-02-01T10:00:00Z',
        ms_played: 5000,
        master_metadata_track_name: 'Short Song',
        master_metadata_album_artist_name: 'Short',
        spotify_track_uri: 'spotify:track:short',
        skipped: false,
        conn_country: 'US',
      },
      // Non-music row filtered out when content=music.
      {
        ts: '2024-02-02T10:00:00Z',
        ms_played: 180000,
        episode_name: 'Ep 1',
        episode_show_name: 'Show',
        spotify_episode_uri: 'spotify:episode:1',
        skipped: false,
        conn_country: 'US',
      },
      // Eligible pre-range row (sets firstRecorded for Beta before custom from).
      {
        ts: '2024-03-05T10:00:00Z',
        ms_played: 150000,
        master_metadata_track_name: 'Beta Song',
        master_metadata_album_artist_name: 'Beta',
        spotify_track_uri: 'spotify:track:beta',
        skipped: false,
        conn_country: 'US',
      },
      // Eligible in-range rows.
      {
        ts: '2025-01-15T10:00:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Alpha Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:alpha',
        skipped: false,
        conn_country: 'US',
      },
      {
        ts: '2025-06-20T10:00:00Z',
        ms_played: 200000,
        master_metadata_track_name: 'Beta Song',
        master_metadata_album_artist_name: 'Beta',
        spotify_track_uri: 'spotify:track:beta',
        skipped: false,
        conn_country: 'US',
      },
    ];
    importHistory(db, 'single-pass.json', imported);
    const baseAnalytics = createAnalytics(db);

    const checkCase = (
      query: string,
      kind: 'artist' | 'track' | undefined,
      expectedFirstEligible: number,
      expectedEvents: number,
    ) => {
      const filters = parseFilters(new URLSearchParams(query));
      let localCalls = 0;
      let resolveArtistCalls = 0;
      let keyForTrackCalls = 0;
      let eligibleCount = 0;
      const instrumentedAnalytics = {
        ...baseAnalytics,
        exploreData(f: typeof filters) {
          const data = baseAnalytics.exploreData(f);
          eligibleCount = data.statisticalAll.filter(
            (row) =>
              (f.content === 'all' || row.content_type === f.content) &&
              !(
                f.minimum_ms > 0 &&
                (row.ms_played === null || row.ms_played < f.minimum_ms)
              ),
          ).length;
          return {
            ...data,
            local(ts: number) {
              localCalls++;
              return data.local(ts);
            },
            resolveArtist(row: Parameters<typeof data.resolveArtist>[0]) {
              resolveArtistCalls++;
              return data.resolveArtist(row);
            },
            keyForTrack(row: Parameters<typeof data.keyForTrack>[0]) {
              keyForTrackCalls++;
              return data.keyForTrack(row);
            },
          };
        },
      };

      const result = extractFavoriteStoryEvents(
        instrumentedAnalytics.exploreData(filters),
        filters,
        kind,
      );
      expect(localCalls).toBeLessThanOrEqual(eligibleCount);
      if (!kind || kind === 'artist') {
        expect(resolveArtistCalls).toBeLessThanOrEqual(eligibleCount);
      } else {
        expect(resolveArtistCalls).toBe(0);
      }
      if (!kind || kind === 'track') {
        expect(keyForTrackCalls).toBeLessThanOrEqual(eligibleCount);
      } else {
        expect(keyForTrackCalls).toBe(0);
      }
      expect(result.firstEligible).toBe(expectedFirstEligible);
      expect(result.events).toHaveLength(expectedEvents);
      return result;
    };

    // Full range with 240-month truncation drops 2000-01-10 from events while keeping firstEligible = 1 in data.rows.
    const truncated = checkCase(
      'range=all&content=music&minimum_ms=30000&timezone=UTC',
      undefined,
      1,
      3,
    );
    expect(truncated.firstRecorded.get('artist:alpha')).toBe('2000-01-10');

    // Custom range preserves firstRecorded from pre-range eligible rows while keeping firstEligible = 0.
    const customArtist = checkCase(
      'range=custom&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=30000&timezone=UTC',
      'artist',
      0,
      2,
    );
    expect(customArtist.firstRecorded.get('artist:beta')).toBe('2024-03-05');

    checkCase(
      'range=custom&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=30000&timezone=UTC',
      'track',
      0,
      2,
    );
  } finally {
    db.close();
  }
});

test('favoriteTimelines matches exact active_days and localeCompare ties across dense ties and 28-day evictions without per-entity days maps', () => {
  const tiedKeys = [
    'Élan',
    'elan',
    'Águila',
    'aguila',
    'zoe',
    'aaron',
    ...Array.from(
      { length: 50 },
      (_, i) => `tie-${String(49 - i).padStart(2, '0')}`,
    ),
  ];
  const rows: StoryEvent[] = [];
  // Days 0..27: 56 entities tied at 2 plays each, with varying active_days (1 day vs 2 days).
  for (let i = 0; i < tiedKeys.length; i++) {
    const key = tiedKeys[i];
    const firstDay = i % 7;
    const secondDay = i % 2 === 0 ? firstDay : firstDay + 10;
    for (const d of [firstDay, secondDay]) {
      rows.push({
        day: day(d),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 60000,
        measured: true,
      });
    }
  }
  // Days 28..55: 11 distinct leaders plus 6 rank-12 boundary ties (with diacritics) and evictions of earlier plays.
  for (let i = 0; i < 11; i++) {
    const count = 20 - i;
    const key = `lead-${String(i).padStart(2, '0')}`;
    for (let n = 0; n < count; n++) {
      rows.push({
        day: day(28 + (n % 14)),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 90000,
        measured: true,
      });
    }
  }
  const boundaryKeys = ['zoe', 'Élan', 'elan', 'beta', 'alpha', 'aaron'];
  for (let b = 0; b < boundaryKeys.length; b++) {
    const key = boundaryKeys[b];
    // Same event count (6) and ms, different active day spread (1..6 days).
    for (let n = 0; n < 6; n++) {
      rows.push({
        day: day(30 + (n % (b + 1))),
        artist_key: key,
        artist_name: key,
        track_key: key + '-t',
        track_name: key + ' t',
        ms: 90000,
        measured: true,
      });
    }
  }
  rows.sort((a, b) => a.day.localeCompare(b.day));
  const first = new Map<string, string>();
  for (const e of rows) {
    if (!first.has('artist:' + e.artist_key))
      first.set('artist:' + e.artist_key, e.day);
  }

  // Verify zero per-entity days Maps are allocated during favoriteTimelines.
  const OriginalMap = globalThis.Map;
  let mapAllocations = 0;
  class CountingMap<K, V> extends OriginalMap<K, V> {
    constructor(entries?: readonly (readonly [K, V])[] | null) {
      super(entries);
      mapAllocations++;
    }
  }
  globalThis.Map = CountingMap as unknown as typeof Map;
  let eventsTimeline;
  let hoursTimeline;
  try {
    [eventsTimeline] = favoriteTimelines(rows, first, {
      kind: 'artist',
      metric: 'events',
    });
    [hoursTimeline] = favoriteTimelines(rows, first, {
      kind: 'artist',
      metric: 'hours',
    });
  } finally {
    globalThis.Map = OriginalMap;
  }
  // Only one idByKey Map per favoriteTimelines call (2 total), never per-entity days maps.
  expect(mapAllocations).toBeLessThanOrEqual(2);

  // Brute-force oracle verification for every weekly checkpoint.
  for (const [timeline, hours] of [
    [eventsTimeline, false],
    [hoursTimeline, true],
  ] as const) {
    for (const win of timeline.windows) {
      const slice = rows.filter((e) => e.day >= win.from && e.day <= win.to);
      const activeDaySet = new Set(slice.map((e) => e.day));
      expect(win.active_days).toBe(activeDaySet.size);
      expect(win.events).toBe(slice.length);

      const byKey = new Map<
        string,
        { events: number; ms: number; days: Set<string> }
      >();
      for (const e of slice) {
        let entry = byKey.get(e.artist_key);
        if (!entry) {
          entry = { events: 0, ms: 0, days: new Set() };
          byKey.set(e.artist_key, entry);
        }
        entry.events++;
        entry.ms += e.ms;
        entry.days.add(e.day);
      }
      const ranked = [...byKey.entries()]
        .filter(([, v]) => !hours || v.ms > 0)
        .sort(([ka, a], [kb, b]) => {
          const sa = hours ? a.ms : a.events;
          const sb = hours ? b.ms : b.events;
          return sb - sa || ka.localeCompare(kb);
        });
      const topScore = ranked.length
        ? hours
          ? ranked[0][1].ms
          : ranked[0][1].events
        : -1;
      const expectedLeaders = ranked
        .filter(([, v]) => (hours ? v.ms : v.events) === topScore)
        .slice(0, 50)
        .map(([k]) => k);
      expect(win.leaders).toEqual(expectedLeaders);
      expect(win.ranks.map((r) => r.key)).toEqual(
        ranked.slice(0, 12).map(([k]) => k),
      );
      expect(win.ranks.map((r) => r.active_days)).toEqual(
        ranked.slice(0, 12).map(([, v]) => v.days.size),
      );
    }
  }
});

test('extractFavoriteStoryEvents and createFavoriteStories preserve exact firstRecorded and timeline parity across ranges, metric toggles, timezones/DST, and revisions', () => {
  const db = openDatabase(':memory:');
  try {
    const imported: Array<Record<string, unknown>> = [
      // Early rows near midnight UTC and US DST transitions so UTC, America/New_York,
      // and Pacific/Honolulu produce distinct local firstRecorded calendar days.
      {
        ts: '2024-03-10T05:30:00Z', // US DST spring-forward night: 01:30 EDT in NY (2024-03-10), 19:30 HST (2024-03-09)
        ms_played: 300000,
        master_metadata_track_name: 'Dawn Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:alpha-dawn',
        skipped: false,
        conn_country: 'US',
      },
      {
        ts: '2024-11-03T04:30:00Z', // US DST fall-back night: 00:30 EDT in NY (2024-11-03), 18:30 HST (2024-11-02)
        ms_played: 60000,
        master_metadata_track_name: 'Midnight Song',
        master_metadata_album_artist_name: 'Beta',
        spotify_track_uri: 'spotify:track:beta-mid',
        skipped: false,
        conn_country: 'US',
      },
      {
        ts: '2024-11-03T06:30:00Z', // Post fall-back: 01:30 EST in NY (2024-11-03), 20:30 HST (2024-11-02)
        ms_played: 180000,
        master_metadata_track_name: 'Autumn Song',
        master_metadata_album_artist_name: 'Gamma',
        spotify_track_uri: 'spotify:track:gamma-aut',
        skipped: false,
        conn_country: 'US',
      },
    ];
    // Populate 200 days of listening through 2025-06-30 with diverging event vs ms leaders.
    const baseMs = Date.UTC(2024, 11, 12); // 2024-12-12
    for (let d = 0; d < 200; d++) {
      const date = new Date(baseMs + d * 86400000).toISOString().slice(0, 10);
      // Alpha: fewer plays but longer duration (leads hours)
      imported.push({
        ts: `${date}T03:30:00Z`,
        ms_played: 420000,
        master_metadata_track_name: 'Dawn Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:alpha-dawn',
        skipped: false,
        conn_country: 'US',
      });
      // Beta: more plays with shorter duration (leads events)
      for (let k = 0; k < 2; k++) {
        imported.push({
          ts: `${date}T12:0${k}:00Z`,
          ms_played: 90000,
          master_metadata_track_name: 'Midnight Song',
          master_metadata_album_artist_name: 'Beta',
          spotify_track_uri: 'spotify:track:beta-mid',
          skipped: false,
          conn_country: 'US',
        });
      }
      if (d % 3 === 0) {
        imported.push({
          ts: `${date}T20:00:00Z`,
          ms_played: 180000,
          master_metadata_track_name: 'Autumn Song',
          master_metadata_album_artist_name: 'Gamma',
          spotify_track_uri: 'spotify:track:gamma-aut',
          skipped: false,
          conn_country: 'US',
        });
      }
    }
    importHistory(db, 'parity.json', imported);

    const warmAnalytics = createAnalytics(db);
    const warmFavorites = createFavoriteStories(db, warmAnalytics);

    const rangeQueries = [
      'range=all',
      'range=6m',
      'range=28d',
      'range=custom&from=2025-04-01&to=2025-06-15',
    ];
    const timezones = ['UTC', 'America/New_York', 'Pacific/Honolulu'];

    for (const tz of timezones) {
      for (const rq of rangeQueries) {
        const filters = parseFilters(
          new URLSearchParams(`${rq}&timezone=${encodeURIComponent(tz)}`),
        );
        for (const kind of ['artist', 'track'] as const) {
          // Fresh analytics instance forces a cold scan with a distinct statisticalAll reference.
          const coldAnalytics = createAnalytics(db);
          const coldFavorites = createFavoriteStories(db, coldAnalytics);

          const warmSource = extractFavoriteStoryEvents(
            warmAnalytics.exploreData(filters),
            filters,
            kind,
          );
          const coldSource = extractFavoriteStoryEvents(
            coldAnalytics.exploreData(filters),
            filters,
            kind,
          );
          expect(warmSource.firstRecorded).toEqual(coldSource.firstRecorded);
          expect(warmSource.events).toEqual(coldSource.events);
          expect(warmSource.firstEligible).toBe(coldSource.firstEligible);

          for (const metric of favoriteMetrics) {
            expect(warmFavorites(filters, kind, metric)).toEqual(
              coldFavorites(filters, kind, metric),
            );
          }
        }
      }
    }

    // Verify DST/timezone-specific firstRecorded dates differ as expected.
    const fUtc = parseFilters(new URLSearchParams('range=28d&timezone=UTC'));
    const fNy = parseFilters(
      new URLSearchParams('range=28d&timezone=America/New_York'),
    );
    const fHst = parseFilters(
      new URLSearchParams('range=28d&timezone=Pacific/Honolulu'),
    );
    expect(
      extractFavoriteStoryEvents(
        warmAnalytics.exploreData(fUtc),
        fUtc,
        'artist',
      ).firstRecorded.get('artist:alpha'),
    ).toBe('2024-03-10');
    expect(
      extractFavoriteStoryEvents(
        warmAnalytics.exploreData(fNy),
        fNy,
        'artist',
      ).firstRecorded.get('artist:alpha'),
    ).toBe('2024-03-10');
    expect(
      extractFavoriteStoryEvents(
        warmAnalytics.exploreData(fHst),
        fHst,
        'artist',
      ).firstRecorded.get('artist:alpha'),
    ).toBe('2024-03-09');
    expect(
      extractFavoriteStoryEvents(
        warmAnalytics.exploreData(fHst),
        fHst,
        'artist',
      ).firstRecorded.get('artist:beta'),
    ).toBe('2024-11-02');

    // Revision change: importing an earlier play for Alpha and new plays in 28d must
    // invalidate both firstRecorded and createFavoriteStories source caches.
    importHistory(db, 'revision-update.json', [
      {
        ts: '2023-06-15T12:00:00Z',
        ms_played: 240000,
        master_metadata_track_name: 'Dawn Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:alpha-dawn',
        skipped: false,
        conn_country: 'US',
      },
      {
        ts: '2025-06-29T18:00:00Z',
        ms_played: 600000,
        master_metadata_track_name: 'Dawn Song',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:alpha-dawn',
        skipped: false,
        conn_country: 'US',
      },
    ]);

    const afterSource = extractFavoriteStoryEvents(
      warmAnalytics.exploreData(fUtc),
      fUtc,
      'artist',
    );
    expect(afterSource.firstRecorded.get('artist:alpha')).toBe('2023-06-15');

    const freshAfterAnalytics = createAnalytics(db);
    const freshAfterFavorites = createFavoriteStories(db, freshAfterAnalytics);
    for (const metric of favoriteMetrics) {
      expect(warmFavorites(fUtc, 'artist', metric)).toEqual(
        freshAfterFavorites(fUtc, 'artist', metric),
      );
    }
  } finally {
    db.close();
  }
});

test('warm narrow-range extractFavoriteStoryEvents scans only data.rows and createFavoriteStories metric toggles skip re-extraction', () => {
  const db = openDatabase(':memory:');
  try {
    const imported: Array<Record<string, unknown>> = [];
    const baseMs = Date.UTC(2025, 0, 1);
    for (let d = 0; d < 180; d++) {
      const date = new Date(baseMs + d * 86400000).toISOString().slice(0, 10);
      for (const [idx, artist] of ['Alpha', 'Beta'].entries()) {
        imported.push({
          ts: `${date}T1${idx}:00:00Z`,
          ms_played: (idx + 1) * 120000,
          master_metadata_track_name: `${artist} Song`,
          master_metadata_album_artist_name: artist,
          spotify_track_uri: `spotify:track:${artist.toLowerCase()}`,
          skipped: false,
          conn_country: 'US',
        });
      }
    }
    importHistory(db, 'instrumented.json', imported);

    const baseAnalytics = createAnalytics(db);
    let localCalls = 0;
    let resolveArtistCalls = 0;
    let keyForTrackCalls = 0;
    const instrumentedAnalytics = {
      ...baseAnalytics,
      exploreData(f: ReturnType<typeof parseFilters>) {
        const data = baseAnalytics.exploreData(f);
        return {
          ...data,
          local(ts: number) {
            localCalls++;
            return data.local(ts);
          },
          resolveArtist(row: Parameters<typeof data.resolveArtist>[0]) {
            resolveArtistCalls++;
            return data.resolveArtist(row);
          },
          keyForTrack(row: Parameters<typeof data.keyForTrack>[0]) {
            keyForTrackCalls++;
            return data.keyForTrack(row);
          },
        };
      },
    };

    const fAll = parseFilters(new URLSearchParams('range=all&timezone=UTC'));
    const f28 = parseFilters(new URLSearchParams('range=28d&timezone=UTC'));
    const narrowRowCount = baseAnalytics.exploreData(f28).rows.length;
    const fullRowCount = baseAnalytics.exploreData(f28).statisticalAll.length;
    expect(narrowRowCount).toBeLessThan(fullRowCount / 4);

    // Warm firstRecorded cache for artist and track via range=all.
    extractFavoriteStoryEvents(
      instrumentedAnalytics.exploreData(fAll),
      fAll,
      'artist',
    );
    extractFavoriteStoryEvents(
      instrumentedAnalytics.exploreData(fAll),
      fAll,
      'track',
    );

    // Warm narrow-range artist call scans only data.rows.
    localCalls = 0;
    resolveArtistCalls = 0;
    keyForTrackCalls = 0;
    const warmArtist = extractFavoriteStoryEvents(
      instrumentedAnalytics.exploreData(f28),
      f28,
      'artist',
    );
    expect(warmArtist.events).toHaveLength(narrowRowCount);
    expect(localCalls).toBeLessThanOrEqual(narrowRowCount);
    expect(resolveArtistCalls).toBeLessThanOrEqual(narrowRowCount);
    expect(keyForTrackCalls).toBe(0);

    // Warm narrow-range track call scans only data.rows.
    localCalls = 0;
    resolveArtistCalls = 0;
    keyForTrackCalls = 0;
    const warmTrack = extractFavoriteStoryEvents(
      instrumentedAnalytics.exploreData(f28),
      f28,
      'track',
    );
    expect(warmTrack.events).toHaveLength(narrowRowCount);
    expect(localCalls).toBeLessThanOrEqual(narrowRowCount);
    expect(keyForTrackCalls).toBeLessThanOrEqual(narrowRowCount);
    expect(resolveArtistCalls).toBe(0);

    // Metric toggles in createFavoriteStories reuse extracted StoryEvent bundles
    // without re-running extractFavoriteStoryEvents (zero data.local calls on toggle).
    const fav = createFavoriteStories(db, instrumentedAnalytics);
    for (const kind of ['artist', 'track'] as const) {
      localCalls = 0;
      const eventsPart = fav(f28, kind, 'events');
      expect(eventsPart.windows.length).toBeGreaterThan(0);
      expect(localCalls).toBeGreaterThan(0);

      localCalls = 0;
      const hoursPart = fav(f28, kind, 'hours');
      expect(hoursPart.windows.length).toBe(eventsPart.windows.length);
      expect(localCalls).toBe(0);

      localCalls = 0;
      const eventsAgain = fav(f28, kind, 'events');
      expect(eventsAgain).toEqual(eventsPart);
      expect(localCalls).toBe(0);
    }
  } finally {
    db.close();
  }
});
