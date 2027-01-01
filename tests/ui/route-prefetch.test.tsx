import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import App from '../../src/App';
import {
  installChunkRecovery,
  prefetchChunk,
} from '../../src/lib/lazy-recovery';
import { routeLoaders } from '../../src/route-prefetch';
import { renderWithQuery } from './fixtures/query-harness';

type LoaderKey = keyof typeof routeLoaders;

const NON_HOME_ROUTE_CASES: ReadonlyArray<{
  name: string;
  url: string;
  expectedLoaders: readonly LoaderKey[];
}> = [
  {
    name: 'moments / on-this-day',
    url: '/?tab=moments&section=on-this-day',
    expectedLoaders: ['moments'],
  },
  {
    name: 'moments / milestones',
    url: '/?tab=moments&section=milestones',
    expectedLoaders: ['moments'],
  },
  {
    name: 'favorites / top (tracks)',
    url: '/?tab=favorites&section=top&kind=tracks',
    expectedLoaders: ['favorites'],
  },
  {
    name: 'favorites / top (artists)',
    url: '/?tab=favorites&section=top&kind=artists',
    expectedLoaders: ['favorites'],
  },
  {
    name: 'favorites / top (albums)',
    url: '/?tab=favorites&section=top&kind=albums',
    expectedLoaders: ['favorites'],
  },
  {
    name: 'favorites / top (genres)',
    url: '/?tab=favorites&section=top&kind=genres',
    expectedLoaders: ['favorites', 'rankingsMetadata'],
  },
  {
    name: 'favorites / top (decades)',
    url: '/?tab=favorites&section=top&kind=decades',
    expectedLoaders: ['favorites', 'rankingsMetadata'],
  },
  {
    name: 'favorites / on-repeat',
    url: '/?tab=favorites&section=on-repeat',
    expectedLoaders: ['favorites', 'favoritesOnRepeat'],
  },
  {
    name: 'favorites / video',
    url: '/?tab=favorites&section=video',
    expectedLoaders: ['favorites', 'favoritesSoundtrack'],
  },
  {
    name: 'favorites / weekly',
    url: '/?tab=favorites&section=weekly',
    expectedLoaders: ['favorites', 'favoritesWeekly'],
  },
  {
    name: 'favorites / spoken',
    url: '/?tab=favorites&section=spoken',
    expectedLoaders: ['favorites', 'favoritesSpoken'],
  },
  {
    name: 'explore / chapters',
    url: '/?tab=explore&section=chapters',
    expectedLoaders: ['explore', 'exploreChapters'],
  },
  {
    name: 'explore / stories',
    url: '/?tab=explore&section=stories',
    expectedLoaders: ['explore', 'exploreStories'],
  },
  {
    name: 'explore / compare',
    url: '/?tab=explore&section=compare',
    expectedLoaders: ['explore', 'exploreCompare'],
  },
  {
    name: 'explore / habits',
    url: '/?tab=explore&section=habits',
    expectedLoaders: ['explore', 'exploreHabits'],
  },
  {
    name: 'explore / sessions',
    url: '/?tab=explore&section=sessions',
    expectedLoaders: ['explore', 'exploreSessions'],
  },
  {
    name: 'explore / context (details)',
    url: '/?tab=explore&section=context',
    expectedLoaders: ['explore', 'exploreContext'],
  },
  {
    name: 'explore / context (starts)',
    url: '/?tab=explore&section=context&view=starts',
    expectedLoaders: ['explore', 'exploreContext', 'contextPlayStarts'],
  },
  {
    name: 'explore / context (places)',
    url: '/?tab=explore&section=context&view=places',
    expectedLoaders: ['explore', 'exploreContext', 'contextPlacesDevices'],
  },
  {
    name: 'explore / rediscovery',
    url: '/?tab=explore&section=rediscovery',
    expectedLoaders: ['explore', 'exploreRediscovery'],
  },
  {
    name: 'explore / journeys',
    url: '/?tab=explore&section=journeys',
    expectedLoaders: ['explore', 'exploreJourneys'],
  },
  {
    name: 'data / import',
    url: '/?tab=data&section=import',
    expectedLoaders: ['data', 'dataImport'],
  },
  {
    name: 'data / library',
    url: '/?tab=data&section=library',
    expectedLoaders: ['data', 'dataLibrary'],
  },
  {
    name: 'data / connections',
    url: '/?tab=data&section=connections',
    expectedLoaders: ['data', 'dataConnections'],
  },
  {
    name: 'data / access',
    url: '/?tab=data&section=access',
    expectedLoaders: ['data', 'dataAccess'],
  },
  {
    name: 'data / activity',
    url: '/?tab=data&section=activity',
    expectedLoaders: ['data', 'dataActivity'],
  },
  {
    name: 'data / coverage',
    url: '/?tab=data&section=coverage',
    expectedLoaders: ['data', 'dataCoverage', 'dataArchiveCoverage'],
  },
];

function spyAllRouteLoaders() {
  const keys = Object.keys(routeLoaders) as LoaderKey[];
  const spies = {} as Record<LoaderKey, ReturnType<typeof vi.spyOn>>;
  for (const key of keys) {
    spies[key] = vi
      .spyOn(routeLoaders, key)
      .mockImplementation(() => new Promise(() => {}));
  }
  return spies;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('boot-time route chunk prefetching', () => {
  it.each(NON_HOME_ROUTE_CASES)(
    'invokes every required loader for $name before /api/session resolves and starts no analytics queries',
    ({ url, expectedLoaders }) => {
      history.replaceState(null, '', url);
      const spies = spyAllRouteLoaders();
      const fetchCalls: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn((input: string) => {
          fetchCalls.push(input);
          // Keep /api/session permanently pending.
          return new Promise<Response>(() => {});
        }),
      );

      renderWithQuery(<App />);

      // Every required tab, section, and subview loader ran while session is pending.
      for (const key of expectedLoaders) {
        expect(spies[key]).toHaveBeenCalledTimes(1);
      }

      // No unrelated route loaders ran.
      const expectedSet = new Set<LoaderKey>(expectedLoaders);
      for (const key of Object.keys(routeLoaders) as LoaderKey[]) {
        if (!expectedSet.has(key)) {
          expect(spies[key]).not.toHaveBeenCalled();
        }
      }

      // Strict auth gating: only /api/session was requested while session.isPending.
      expect(fetchCalls).toEqual(['/api/session']);
    },
  );

  it('never includes heavy or modal-only chunks in route-prefetch.ts', () => {
    const source = readFileSync(
      join(__dirname, '../../src/route-prefetch.ts'),
      'utf8',
    );
    expect(source).not.toMatch(
      /import\(\s*['"][^'"]*SoundtrackPlayer['"]\s*\)/,
    );
    expect(source).not.toMatch(/import\(\s*['"][^'"]*TopLists['"]\s*\)/);
    expect(source).not.toMatch(/import\(\s*['"][^'"]*Origins['"]\s*\)/);
    expect(source).not.toMatch(/import\(\s*['"][^'"]*ExportControls['"]\s*\)/);
    expect(source).not.toMatch(/import\(\s*['"][^'"]*Unlock['"]\s*\)/);
  });

  it('starts no analytics /api/* requests when /api/session resolves unauthenticated', async () => {
    history.replaceState(null, '', '/?tab=explore&section=context&view=places');
    const spies = spyAllRouteLoaders();
    const fetchCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        fetchCalls.push(url);
        return new Response(
          JSON.stringify({
            authenticated: false,
            password_required: true,
            passkeys_available: false,
          }),
        );
      }),
    );

    renderWithQuery(<App />);

    expect(spies.explore).toHaveBeenCalledTimes(1);
    expect(spies.exploreContext).toHaveBeenCalledTimes(1);
    expect(spies.contextPlacesDevices).toHaveBeenCalledTimes(1);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /open archive/i }),
      ).toBeTruthy(),
    );
    expect(fetchCalls).toEqual(['/api/session']);
  });
});

describe('silent chunk preload error handling', () => {
  it('swallows rejected boot preload promises without unhandled rejections or reloads', async () => {
    history.replaceState(null, '', '/?tab=explore&section=context&view=places');
    const reload = vi.fn();
    const uninstall = installChunkRecovery(reload);
    const unhandled = vi.fn();
    window.addEventListener('unhandledrejection', unhandled);

    vi.spyOn(routeLoaders, 'explore').mockImplementation(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    vi.spyOn(routeLoaders, 'exploreContext').mockImplementation(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    vi.spyOn(routeLoaders, 'contextPlacesDevices').mockImplementation(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );

    try {
      renderWithQuery(<App />);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
    } finally {
      uninstall();
      window.removeEventListener('unhandledrejection', unhandled);
    }
  });

  it('suppresses vite:preloadError auto-reload while prefetchChunk is in flight', async () => {
    const reload = vi.fn();
    const uninstall = installChunkRecovery(reload);
    let rejectLoad!: (error: Error) => void;

    try {
      prefetchChunk(
        () =>
          new Promise((_, reject) => {
            rejectLoad = reject;
          }),
      );
      window.dispatchEvent(new Event('vite:preloadError'));
      expect(reload).not.toHaveBeenCalled();

      rejectLoad(new Error('Failed to fetch dynamically imported module'));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(reload).not.toHaveBeenCalled();
    } finally {
      uninstall();
    }
  });
});

describe('authenticated root query prefetching and cache deduplication', () => {
  const QUERY_DEDUP_CASES: ReadonlyArray<{
    name: string;
    url: string;
    expectedEndpointPrefix: string;
    expectedQueryKeyPrefix: readonly unknown[];
    mockPayload: unknown;
  }> = [
    {
      name: 'favorites / top (genres)',
      url: '/?tab=favorites&section=top&kind=genres',
      expectedEndpointPrefix: '/api/rankings?',
      expectedQueryKeyPrefix: ['rankings'],
      mockPayload: {
        kind: 'genres',
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
        coverage: { total: 0, known: 0, unknown: 0 },
      },
    },
    {
      name: 'favorites / on-repeat',
      url: '/?tab=favorites&section=on-repeat',
      expectedEndpointPrefix: '/api/on-repeat?',
      expectedQueryKeyPrefix: ['on-repeat'],
      mockPayload: {
        empty: true,
        period: { from: '2025-01-01', to: '2025-12-31' },
      },
    },
    {
      name: 'favorites / weekly',
      url: '/?tab=favorites&section=weekly',
      expectedEndpointPrefix: '/api/weekly-favorites?',
      expectedQueryKeyPrefix: ['weekly-favorites', 'section'],
      mockPayload: { weekly: [] },
    },
    {
      name: 'favorites / spoken',
      url: '/?tab=favorites&section=spoken&content=music',
      expectedEndpointPrefix: '/api/spoken?',
      expectedQueryKeyPrefix: ['spoken'],
      mockPayload: {
        podcast: {
          events: 0,
          measured_events: 0,
          ms: 0,
          shows: [],
          months: [],
        },
        audiobook: {
          events: 0,
          measured_events: 0,
          ms: 0,
          shows: [],
          months: [],
        },
      },
    },
    {
      name: 'explore / sessions',
      url: '/?tab=explore&section=sessions',
      expectedEndpointPrefix: '/api/explore/sessions?',
      expectedQueryKeyPrefix: ['explore-sessions'],
      mockPayload: {
        sessions: {
          count: 0,
          gap_minutes: 30,
          median_events: 0,
          median_ms: 0,
          longest: null,
          by_hour: [],
          openers: [],
        },
        album_runs: { count: 0, minimum_tracks: 3, runs: [] },
      },
    },
    {
      name: 'explore / context (places)',
      url: '/?tab=explore&section=context&view=places',
      expectedEndpointPrefix: '/api/explore/context?',
      expectedQueryKeyPrefix: ['explore-context'],
      mockPayload: {
        eligible: 0,
        places: {
          countries: [],
          placeholder: 0,
          missing: 0,
          months: [],
          raw: [],
          raw_more: { values: 0, events: 0 },
        },
        devices: {
          families: [],
          missing: 0,
          months: [],
          raw: [],
          raw_more: { values: 0, events: 0 },
        },
      },
    },
    {
      name: 'explore / rediscovery',
      url: '/?tab=explore&section=rediscovery&range=30d',
      expectedEndpointPrefix: '/api/explore/rediscovery?',
      expectedQueryKeyPrefix: ['explore-rediscovery'],
      mockPayload: { anchor: null, items: [] },
    },
    {
      name: 'explore / journeys',
      url: '/?tab=explore&section=journeys&artist=radiohead',
      expectedEndpointPrefix: '/api/explore/journeys?',
      expectedQueryKeyPrefix: ['explore-journeys'],
      mockPayload: { choices: [], journey: null },
    },
    {
      name: 'moments / milestones',
      url: '/?tab=moments&section=milestones',
      expectedEndpointPrefix: '/api/milestones?',
      expectedQueryKeyPrefix: ['milestones'],
      mockPayload: {
        reached: [],
        upcoming: [],
        next: null,
        total_events: 0,
        total_ms: 0,
      },
    },
    {
      name: 'data / activity',
      url: '/?tab=data&section=activity',
      expectedEndpointPrefix: '/api/history?',
      expectedQueryKeyPrefix: ['activity'],
      mockPayload: { total: 0, items: [], offset: 0 },
    },
  ];

  it.each(QUERY_DEDUP_CASES)(
    'populates the exact React Query cache key for $name without duplicate fetches',
    async ({
      url,
      expectedEndpointPrefix,
      expectedQueryKeyPrefix,
      mockPayload,
    }) => {
      history.replaceState(null, '', url);
      const fetchCounts = new Map<string, number>();

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string) => {
          fetchCounts.set(input, (fetchCounts.get(input) ?? 0) + 1);
          if (input === '/api/session') {
            return new Response(JSON.stringify({ authenticated: true }));
          }
          if (input.startsWith('/api/analytics/revision')) {
            return new Response(
              JSON.stringify({
                revision: 1,
                first_day: '2024-01-01',
                last_day: '2025-12-31',
              }),
            );
          }
          if (input === '/api/chapters') {
            return new Response(JSON.stringify({ chapters: [] }));
          }
          if (input.startsWith(expectedEndpointPrefix)) {
            return new Response(JSON.stringify(mockPayload));
          }
          return new Response(JSON.stringify({}));
        }),
      );

      const { client } = renderWithQuery(<App />);

      await waitFor(() => {
        const entries = client
          .getQueryCache()
          .findAll({ queryKey: expectedQueryKeyPrefix });
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.some((entry) => entry.state.status === 'success')).toBe(
          true,
        );
      });

      // Allow mounted lazy sections to resolve and subscribe to the cached query.
      await new Promise((resolve) => setTimeout(resolve, 40));

      const matchingFetches = [...fetchCounts.entries()].filter(([u]) =>
        u.startsWith(expectedEndpointPrefix),
      );
      expect(matchingFetches).toHaveLength(1);
      expect(matchingFetches[0][1]).toBe(1);

      // Verify SpokenContent strips `content` from its prefetched URL.
      if (expectedEndpointPrefix === '/api/spoken?') {
        expect(matchingFetches[0][0]).not.toContain('content=');
      }
      // Verify Rediscovery strips `range` from its prefetched URL.
      if (expectedEndpointPrefix === '/api/explore/rediscovery?') {
        expect(matchingFetches[0][0]).not.toContain('range=');
      }
    },
  );

  it('preloads CompareEras and CoverageCalendar chunks before /api/analytics/revision settles while keeping mount guards', async () => {
    for (const [url, expectedLoaders, skeletonText] of [
      [
        '/?tab=explore&section=compare',
        ['explore', 'exploreCompare'] as const,
        /loading compare eras/i,
      ],
      [
        '/?tab=data&section=coverage',
        ['data', 'dataCoverage', 'dataArchiveCoverage'] as const,
        /loading coverage/i,
      ],
    ] as const) {
      history.replaceState(null, '', url);
      const loaderCalls: Record<string, number> = {};
      for (const key of expectedLoaders) {
        const orig = routeLoaders[key];
        vi.spyOn(routeLoaders, key).mockImplementation(() => {
          loaderCalls[key] = (loaderCalls[key] ?? 0) + 1;
          return orig();
        });
      }

      vi.stubGlobal(
        'fetch',
        vi.fn((input: string) => {
          if (input === '/api/session') {
            return Promise.resolve(
              new Response(JSON.stringify({ authenticated: true })),
            );
          }
          if (input.startsWith('/api/analytics/revision')) {
            // Keep revision pending so archiveSettled remains false.
            return new Promise<Response>(() => {});
          }
          return Promise.resolve(new Response(JSON.stringify({})));
        }),
      );

      const { unmount } = renderWithQuery(<App />);

      // Chunks started loading immediately on boot, before revision settled.
      for (const key of expectedLoaders) {
        expect(loaderCalls[key]).toBeGreaterThanOrEqual(1);
      }

      // Mount guard stays active until /api/analytics/revision settles.
      await waitFor(() => expect(screen.getByText(skeletonText)).toBeTruthy());

      unmount();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});

describe('prefetch uses current URL sort and search after filter changes', () => {
  function mockAppFetch(handler: (url: string) => unknown, recorded: string[]) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        recorded.push(input);
        if (input === '/api/session') {
          return new Response(JSON.stringify({ authenticated: true }));
        }
        if (input.startsWith('/api/analytics/revision')) {
          return new Response(
            JSON.stringify({
              revision: 1,
              first_day: '2024-01-01',
              last_day: '2025-12-31',
            }),
          );
        }
        if (input === '/api/chapters') {
          return new Response(JSON.stringify({ chapters: [] }));
        }
        return new Response(JSON.stringify(handler(input)));
      }),
    );
  }

  function rankingPayload(url: string) {
    const params = new URLSearchParams(url.split('?')[1] ?? '');
    return {
      kind: params.get('kind') ?? 'tracks',
      total: 1,
      offset: 0,
      limit: 50,
      items: [
        {
          key: 'track-1',
          name: 'Paranoid Android',
          artist: 'Radiohead',
          count: 10,
          measured_ms: 3600000,
          measured_events: 10,
          uri: null,
        },
      ],
      selection: { events: 10, measured_events: 10, ms: 3600000 },
    };
  }

  function activityPayload() {
    return {
      total: 1,
      offset: 0,
      items: [
        {
          id: 1,
          occurred_at: 1704067200000,
          title: 'Paranoid Android',
          artist: 'Radiohead',
          album: 'OK Computer',
          ms_played: 383000,
          source: 'export',
          content_type: 'music',
          timestamp_kind: 'end',
          precision: 'ms',
          uri: null,
        },
      ],
    };
  }

  async function selectAllHistoryPeriod() {
    const periodToggle = screen.getByRole('button', {
      name: /period and filters/i,
    });
    fireEvent.click(periodToggle);
    const allHistory = await screen.findByRole('button', {
      name: /all history/i,
    });
    fireEvent.click(allHistory);
  }

  it('does not request Top lists with the old sort after switching to Measured time and changing period', async () => {
    history.replaceState(null, '', '/?tab=favorites&section=top&range=12m');
    const fetches: string[] = [];
    mockAppFetch((url) => rankingPayload(url), fetches);

    renderWithQuery(<App />);

    const measuredTimeBtn = await screen.findByRole('button', {
      name: /^measured time$/i,
    });
    fireEvent.click(measuredTimeBtn);

    await waitFor(() =>
      expect(
        fetches.some(
          (u) =>
            u.startsWith('/api/rankings?') &&
            new URLSearchParams(u.split('?')[1]).get('sort') ===
              'measured_time',
        ),
      ).toBe(true),
    );

    const beforePeriodChange = fetches.length;
    await selectAllHistoryPeriod();

    await waitFor(() =>
      expect(
        fetches
          .slice(beforePeriodChange)
          .some(
            (u) =>
              u.startsWith('/api/rankings?') &&
              new URLSearchParams(u.split('?')[1]).get('range') === 'all' &&
              new URLSearchParams(u.split('?')[1]).get('sort') ===
                'measured_time',
          ),
      ).toBe(true),
    );

    const rankingFetchesAfterPeriod = fetches
      .slice(beforePeriodChange)
      .filter((u) => u.startsWith('/api/rankings?'));
    expect(rankingFetchesAfterPeriod.length).toBe(1);
    for (const url of rankingFetchesAfterPeriod) {
      expect(new URLSearchParams(url.split('?')[1]).get('sort')).toBe(
        'measured_time',
      );
    }
  });

  it('does not request Top lists with the old search after searching and changing period', async () => {
    history.replaceState(null, '', '/?tab=favorites&section=top&range=12m');
    const fetches: string[] = [];
    mockAppFetch((url) => rankingPayload(url), fetches);

    renderWithQuery(<App />);

    const searchInput = await screen.findByLabelText(/search these rankings/i);
    fireEvent.change(searchInput, { target: { value: 'radiohead' } });

    await waitFor(() =>
      expect(
        fetches.some(
          (u) =>
            u.startsWith('/api/rankings?') &&
            new URLSearchParams(u.split('?')[1]).get('search') === 'radiohead',
        ),
      ).toBe(true),
    );

    const beforePeriodChange = fetches.length;
    await selectAllHistoryPeriod();

    await waitFor(() =>
      expect(
        fetches
          .slice(beforePeriodChange)
          .some(
            (u) =>
              u.startsWith('/api/rankings?') &&
              new URLSearchParams(u.split('?')[1]).get('range') === 'all' &&
              new URLSearchParams(u.split('?')[1]).get('search') ===
                'radiohead',
          ),
      ).toBe(true),
    );

    const rankingFetchesAfterPeriod = fetches
      .slice(beforePeriodChange)
      .filter((u) => u.startsWith('/api/rankings?'));
    expect(rankingFetchesAfterPeriod.length).toBe(1);
    for (const url of rankingFetchesAfterPeriod) {
      expect(new URLSearchParams(url.split('?')[1]).get('search')).toBe(
        'radiohead',
      );
    }
  });

  it('does not request Activity with the old search after searching and changing period', async () => {
    history.replaceState(null, '', '/?tab=data&section=activity&range=12m');
    const fetches: string[] = [];
    mockAppFetch(() => activityPayload(), fetches);

    renderWithQuery(<App />);

    const searchInput = await screen.findByLabelText(/search history/i);
    fireEvent.change(searchInput, { target: { value: 'radiohead' } });

    await waitFor(() =>
      expect(
        fetches.some(
          (u) =>
            u.startsWith('/api/history?') &&
            new URLSearchParams(u.split('?')[1]).get('search') === 'radiohead',
        ),
      ).toBe(true),
    );

    const beforePeriodChange = fetches.length;
    await selectAllHistoryPeriod();

    await waitFor(() =>
      expect(
        fetches
          .slice(beforePeriodChange)
          .some(
            (u) =>
              u.startsWith('/api/history?') &&
              new URLSearchParams(u.split('?')[1]).get('range') === 'all' &&
              new URLSearchParams(u.split('?')[1]).get('search') ===
                'radiohead',
          ),
      ).toBe(true),
    );

    const historyFetchesAfterPeriod = fetches
      .slice(beforePeriodChange)
      .filter((u) => u.startsWith('/api/history?'));
    expect(historyFetchesAfterPeriod.length).toBe(1);
    for (const url of historyFetchesAfterPeriod) {
      expect(new URLSearchParams(url.split('?')[1]).get('search')).toBe(
        'radiohead',
      );
    }
  });
});

describe('Discovery journeys prefetch respects local search and forced content', () => {
  function mockExploreFetch(
    handler: (url: string) => unknown,
    recorded: string[],
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        recorded.push(input);
        if (input === '/api/session') {
          return new Response(JSON.stringify({ authenticated: true }));
        }
        if (input.startsWith('/api/analytics/revision')) {
          return new Response(
            JSON.stringify({
              revision: 1,
              first_day: '2024-01-01',
              last_day: '2025-12-31',
            }),
          );
        }
        if (input === '/api/chapters') {
          return new Response(JSON.stringify({ chapters: [] }));
        }
        return new Response(JSON.stringify(handler(input)));
      }),
    );
  }

  function makeJourney(key: string, name: string) {
    return {
      key,
      name,
      first_day: '2024-01-15',
      last_day: '2025-03-10',
      events: 42,
      measured_ms: 9_000_000,
      months: [
        { month: '2024-01', events: 20 },
        { month: '2025-03', events: 22 },
      ],
      returns: [],
      catalog: null,
    };
  }

  it('sends a single journeys request with active search when searching and selecting an artist', async () => {
    history.replaceState(null, '', '/?tab=explore&section=journeys');
    const fetches: string[] = [];
    const allChoices = [
      { key: 'alpha', name: 'Alpha Artist', events: 50, catalog: null },
      { key: 'radiohead', name: 'Radiohead', events: 42, catalog: null },
      { key: 'radio-dept', name: 'The Radio Dept.', events: 18, catalog: null },
    ];
    mockExploreFetch((url) => {
      if (url.startsWith('/api/explore/journeys?')) {
        const params = new URLSearchParams(url.split('?')[1] ?? '');
        const search = (params.get('search') ?? '').toLowerCase();
        const key = params.get('key');
        const choices = search
          ? allChoices.filter((item) =>
              item.name.toLowerCase().includes(search),
            )
          : allChoices;
        const selected =
          choices.find((item) => item.key === key) ?? choices[0] ?? null;
        return {
          choices,
          journey: selected ? makeJourney(selected.key, selected.name) : null,
        };
      }
      return {};
    }, fetches);

    renderWithQuery(<App />);

    const searchInput = await screen.findByLabelText(/find an artist/i);
    await screen.findByText('A LISTENING HISTORY');

    const beforeSearch = fetches.length;
    fireEvent.change(searchInput, { target: { value: 'radio' } });

    await waitFor(() =>
      expect(
        fetches
          .slice(beforeSearch)
          .some(
            (u) =>
              u.startsWith('/api/explore/journeys?') &&
              new URLSearchParams(u.split('?')[1]).get('search') === 'radio',
          ),
      ).toBe(true),
    );
    await screen.findByRole('button', { name: /the radio dept\./i });

    const searchFetches = fetches
      .slice(beforeSearch)
      .filter((u) => u.startsWith('/api/explore/journeys?'));
    expect(searchFetches).toHaveLength(1);
    expect(
      new URLSearchParams(searchFetches[0].split('?')[1]).get('search'),
    ).toBe('radio');

    const beforeSelect = fetches.length;
    fireEvent.click(screen.getByRole('button', { name: /the radio dept\./i }));

    await waitFor(() =>
      expect(
        fetches
          .slice(beforeSelect)
          .some(
            (u) =>
              u.startsWith('/api/explore/journeys?') &&
              new URLSearchParams(u.split('?')[1]).get('key') === 'radio-dept',
          ),
      ).toBe(true),
    );
    await screen.findByRole('heading', { level: 3, name: 'The Radio Dept.' });

    const selectFetches = fetches
      .slice(beforeSelect)
      .filter((u) => u.startsWith('/api/explore/journeys?'));
    expect(selectFetches).toHaveLength(1);
    const selectParams = new URLSearchParams(selectFetches[0].split('?')[1]);
    expect(selectParams.get('key')).toBe('radio-dept');
    expect(selectParams.get('search')).toBe('radio');
  });

  it('sends a single journeys request with forced music content when opening an artist from Rediscovery under Podcast filter', async () => {
    history.replaceState(
      null,
      '',
      '/?tab=explore&section=rediscovery&content=podcast',
    );
    const fetches: string[] = [];
    mockExploreFetch((url) => {
      if (url.startsWith('/api/explore/rediscovery?')) {
        return {
          anchor: '2025-12-31',
          items: [
            {
              key: 'track-1',
              title: 'Paranoid Android',
              artist: 'Radiohead',
              artist_key: 'radiohead',
              plays: 12,
              days_away: 140,
              last_day: '2025-08-01',
              uri: null,
              catalog: null,
            },
          ],
        };
      }
      if (url.startsWith('/api/details?')) {
        return {
          kind: 'artist',
          key: 'radiohead',
          name: 'Radiohead',
          events: 42,
          measured_events: 42,
          ms: 9_000_000,
          first_day: '2024-01-15',
          last_day: '2025-08-01',
          selection_events: 42,
          selection_share: 1,
          months: [],
          top_tracks: [],
          top_albums: [],
          recent: [],
          catalog: null,
        };
      }
      if (url.startsWith('/api/explore/journeys?')) {
        const params = new URLSearchParams(url.split('?')[1] ?? '');
        const content = params.get('content');
        if (content !== 'music') {
          return { choices: [], journey: null };
        }
        return {
          choices: [
            { key: 'radiohead', name: 'Radiohead', events: 42, catalog: null },
          ],
          journey: makeJourney('radiohead', 'Radiohead'),
        };
      }
      return {};
    }, fetches);

    renderWithQuery(<App />);

    const artistBtn = await screen.findByRole('button', { name: 'Radiohead' });
    fireEvent.click(artistBtn);

    const openJourneyBtn = await screen.findByRole('button', {
      name: /discovery journey/i,
    });

    const beforeOpenJourney = fetches.length;
    fireEvent.click(openJourneyBtn);

    await screen.findByText('A LISTENING HISTORY');
    await waitFor(() =>
      expect(
        fetches
          .slice(beforeOpenJourney)
          .some((u) => u.startsWith('/api/explore/journeys?')),
      ).toBe(true),
    );

    const journeyFetches = fetches
      .slice(beforeOpenJourney)
      .filter((u) => u.startsWith('/api/explore/journeys?'));
    expect(journeyFetches).toHaveLength(1);
    const journeyParams = new URLSearchParams(journeyFetches[0].split('?')[1]);
    expect(journeyParams.get('key')).toBe('radiohead');
    expect(journeyParams.get('content')).toBe('music');
  });
});
