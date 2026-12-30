import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import {
  EmptySearchState,
  EmptySelectionState,
  diagnoseEmptySelection,
  filtersFromQuery,
  hasNarrowedFilters,
} from '../../src/components/ui';
import { allFilters } from '../../src/navigation';
import { ReadOnlyContext } from '../../src/read-only';
import type { Filters } from '../../src/shared/types';
import { emptySpokenSide, mountApp as renderApp } from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';
import { listeningInsights } from './fixtures/insights';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const baseFilters = (overrides: Partial<Filters> = {}): Filters => ({
  timezone: 'America/New_York',
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
  ...overrides,
});

const archiveSpan = {
  first_day: '2023-01-01',
  last_day: '2026-12-16',
  day: '2026-12-16',
};

describe('diagnoseEmptySelection', () => {
  it('detects custom date ranges outside the recorded archive span', () => {
    const result = diagnoseEmptySelection({
      filters: baseFilters({
        range: 'custom',
        from: '2020-01-01',
        to: '2020-01-02',
      }),
      capabilities: allFilters,
      archive: archiveSpan,
    });

    expect(result.periodNarrowed).toBe(true);
    expect(result.outsideArchive).toBe(true);
    expect(result.description).toBe(
      'Your active filters fall outside your recorded listening history.',
    );
    expect(result.summaryRows).toEqual([
      'Selected period: Jan 1 – 2, 2020',
      'Recorded history: Jan 1, 2023 – Dec 16, 2026',
      'Content: Music · Count: Every event',
    ]);
    expect(result.recommendedActions).toEqual(['all-history', 'reset-filters']);
  });

  it('recommends anchoring to latest recorded day for rolling ranges ending today', () => {
    const result = diagnoseEmptySelection({
      filters: baseFilters({
        range: '28d',
        anchor: 'today',
      }),
      capabilities: allFilters,
      archive: archiveSpan,
    });

    expect(result.periodNarrowed).toBe(true);
    expect(result.anchorToday).toBe(true);
    expect(result.recommendedActions).toEqual([
      'all-history',
      'anchor-latest',
      'reset-filters',
    ]);
  });

  it('respects view capabilities and ignores disabled dimensions like Content on SpokenContent', () => {
    const spokenCapabilities = {
      period: true,
      content: false,
      count: true,
      timezone: true,
    };
    const result = diagnoseEmptySelection({
      filters: baseFilters({
        range: 'all',
        content: 'audiobook',
        minimum_ms: 30000,
      }),
      capabilities: spokenCapabilities,
      archive: archiveSpan,
    });

    expect(result.contentNarrowed).toBe(false);
    expect(result.countNarrowed).toBe(true);
    expect(result.summaryRows.join(' ')).not.toContain('Content:');
    expect(result.summaryRows).toContain('Count: Measured listens ≥30s');
    expect(result.recommendedActions).toEqual(['clear-minimum-ms']);
  });

  it('recommends Show all music when only Content is non-default', () => {
    const result = diagnoseEmptySelection({
      filters: baseFilters({ content: 'podcast' }),
      capabilities: allFilters,
      archive: archiveSpan,
    });

    expect(result.contentNarrowed).toBe(true);
    expect(result.recommendedActions).toEqual(['show-all-music']);
  });

  it('parses filter query strings safely with filtersFromQuery', () => {
    expect(
      filtersFromQuery(
        'timezone=Europe/Madrid&range=28d&anchor=today&content=podcast&minimum_ms=30000',
      ),
    ).toEqual({
      timezone: 'Europe/Madrid',
      range: '28d',
      anchor: 'today',
      from: '',
      to: '',
      content: 'podcast',
      minimum_ms: 30000,
    });
  });

  it('reports whether any enabled filter narrows the selection with hasNarrowedFilters', () => {
    expect(
      hasNarrowedFilters(
        diagnoseEmptySelection({
          filters: baseFilters(),
          capabilities: allFilters,
        }),
      ),
    ).toBe(false);

    expect(
      hasNarrowedFilters({
        periodNarrowed: true,
        anchorToday: false,
        contentNarrowed: false,
        countNarrowed: false,
      }),
    ).toBe(true);
    expect(
      hasNarrowedFilters({
        periodNarrowed: false,
        anchorToday: true,
        contentNarrowed: false,
        countNarrowed: false,
      }),
    ).toBe(true);
    expect(
      hasNarrowedFilters({
        periodNarrowed: false,
        anchorToday: false,
        contentNarrowed: true,
        countNarrowed: false,
      }),
    ).toBe(true);
    expect(
      hasNarrowedFilters({
        periodNarrowed: false,
        anchorToday: false,
        contentNarrowed: false,
        countNarrowed: true,
      }),
    ).toBe(true);
    expect(
      hasNarrowedFilters(
        diagnoseEmptySelection({
          filters: baseFilters({ content: 'podcast' }),
          capabilities: {
            period: true,
            content: false,
            count: true,
            timezone: true,
          },
        }),
      ),
    ).toBe(false);
  });
});

describe('EmptySelectionState component', () => {
  it('renders primary and secondary recovery hierarchy and fires callbacks', async () => {
    const user = userEvent.setup();
    const onAllHistory = vi.fn();
    const onAnchorLatest = vi.fn();
    const onClearMinimumMs = vi.fn();
    const onResetFilters = vi.fn();
    const onOpenData = vi.fn();

    render(
      <EmptySelectionState
        filters={baseFilters({
          range: '28d',
          anchor: 'today',
          minimum_ms: 30000,
        })}
        capabilities={allFilters}
        archive={archiveSpan}
        recovery={{
          onAllHistory,
          onAnchorLatest,
          onClearMinimumMs,
          onResetFilters,
          onOpenData,
        }}
      />,
    );

    const allHistoryBtn = screen.getByRole('button', {
      name: 'Switch to All history',
    });
    expect(allHistoryBtn).toHaveClass('is-primary');

    const anchorBtn = screen.getByRole('button', {
      name: 'End on latest recorded day',
    });
    expect(anchorBtn).not.toHaveClass('is-primary');

    const everyEventBtn = screen.getByRole('button', {
      name: 'Show every event',
    });
    const resetBtn = screen.getByRole('button', { name: 'Reset filters' });
    const openDataBtn = screen.getByRole('button', { name: 'Open your data' });
    expect(openDataBtn).toHaveClass('is-link');

    await user.click(allHistoryBtn);
    await user.click(anchorBtn);
    await user.click(everyEventBtn);
    await user.click(resetBtn);
    await user.click(openDataBtn);

    expect(onAllHistory).toHaveBeenCalledOnce();
    expect(onAnchorLatest).toHaveBeenCalledOnce();
    expect(onClearMinimumMs).toHaveBeenCalledOnce();
    expect(onResetFilters).toHaveBeenCalledOnce();
    expect(onOpenData).toHaveBeenCalledOnce();
  });

  it('never lets Show all music fall back to resetting every filter', () => {
    const onResetFilters = vi.fn();
    render(
      <EmptySelectionState
        filters={baseFilters({ content: 'podcast' })}
        archive={archiveSpan}
        recovery={{ onResetFilters }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Show all music' })).toBeNull();
  });

  it('hides Open your data in read-only mode', () => {
    render(
      <ReadOnlyContext value={{}}>
        <EmptySelectionState
          filters={baseFilters({
            range: 'custom',
            from: '2020-01-01',
            to: '2020-01-02',
          })}
          archive={archiveSpan}
          recovery={{ onAllHistory: vi.fn(), onOpenData: vi.fn() }}
        />
      </ReadOnlyContext>,
    );

    expect(screen.queryByRole('button', { name: 'Open your data' })).toBeNull();
  });
});

describe('EmptySearchState component', () => {
  it('renders accessible default state with Clear search primary button and omits filter summary and Open your data', async () => {
    const user = userEvent.setup();
    const onClearSearch = vi.fn();
    const onAllHistory = vi.fn();
    const onResetFilters = vi.fn();
    const onOpenData = vi.fn();

    render(
      <EmptySearchState
        filters={baseFilters()}
        capabilities={allFilters}
        archive={archiveSpan}
        title="No events match “missing”"
        narrowedDescription="Narrowed copy."
        defaultDescription="Default copy."
        onClearSearch={onClearSearch}
        recovery={{ onAllHistory, onResetFilters, onOpenData }}
      />,
    );

    const region = screen.getByRole('region', {
      name: 'No events match “missing”',
    });
    expect(region).toHaveClass('ui-empty-selection', 'ui-empty');
    expect(region).not.toHaveClass('is-inset');
    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'No events match “missing”',
    });
    expect(heading).toHaveClass('ui-title');
    expect(screen.getByText('Default copy.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Active filter summary')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open your data' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Switch to All history' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();

    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    expect(clearBtn).toHaveClass('is-primary');
    await user.click(clearBtn);
    expect(onClearSearch).toHaveBeenCalledOnce();
  });

  it('shows Switch to All history and Reset filters as secondary actions on period-capable narrowed views', async () => {
    const user = userEvent.setup();
    const onClearSearch = vi.fn();
    const onAllHistory = vi.fn();
    const onResetFilters = vi.fn();

    render(
      <EmptySearchState
        variant="inset"
        filters={baseFilters({ range: '28d' })}
        capabilities={allFilters}
        archive={archiveSpan}
        title="No rankings match “missing”"
        narrowedDescription="Narrowed rankings copy."
        defaultDescription="Default rankings copy."
        onClearSearch={onClearSearch}
        recovery={{ onAllHistory, onResetFilters, onOpenData: vi.fn() }}
      />,
    );

    const region = screen.getByRole('region', {
      name: 'No rankings match “missing”',
    });
    expect(region).toHaveClass('ui-empty-selection', 'ui-empty', 'is-inset');
    expect(screen.getByText('Narrowed rankings copy.')).toBeInTheDocument();

    const clearBtn = screen.getByRole('button', { name: 'Clear search' });
    const allHistoryBtn = screen.getByRole('button', {
      name: 'Switch to All history',
    });
    const resetBtn = screen.getByRole('button', { name: 'Reset filters' });

    expect(clearBtn).toHaveClass('is-primary');
    expect(allHistoryBtn).not.toHaveClass('is-primary');
    expect(resetBtn).not.toHaveClass('is-primary');
    expect(screen.queryByRole('button', { name: 'Open your data' })).toBeNull();

    await user.click(allHistoryBtn);
    await user.click(resetBtn);
    expect(onAllHistory).toHaveBeenCalledOnce();
    expect(onResetFilters).toHaveBeenCalledOnce();
  });

  it('prefers Show all music and falls back to Reset filters on content-only views', async () => {
    const user = userEvent.setup();
    const contentOnly = {
      period: false,
      content: true,
      count: false,
      timezone: true,
    };
    const onClearSearch = vi.fn();
    const onShowAllMusic = vi.fn();
    const onResetFilters = vi.fn();

    render(
      <EmptySearchState
        variant="inset"
        headingLevel={3}
        icon={<span data-testid="search-icon" aria-hidden="true" />}
        filters={baseFilters({ content: 'podcast' })}
        capabilities={contentOnly}
        archive={archiveSpan}
        title="No artists match “zzzz”"
        narrowedDescription="Content narrowed copy."
        defaultDescription="Default artist copy."
        onClearSearch={onClearSearch}
        recovery={{ onShowAllMusic, onResetFilters }}
      />,
    );

    const heading = screen.getByRole('heading', {
      level: 3,
      name: 'No artists match “zzzz”',
    });
    expect(heading).not.toHaveClass('ui-title');
    expect(screen.getByTestId('search-icon')).toBeInTheDocument();
    expect(screen.getByText('Content narrowed copy.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show all music' }));
    expect(onShowAllMusic).toHaveBeenCalledOnce();

    cleanup();

    render(
      <EmptySearchState
        variant="inset"
        headingLevel={3}
        filters={baseFilters({ content: 'podcast' })}
        capabilities={contentOnly}
        archive={archiveSpan}
        title="No artists match “zzzz”"
        narrowedDescription="Content narrowed copy."
        defaultDescription="Default artist copy."
        onClearSearch={onClearSearch}
        recovery={{ onResetFilters }}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Show all music' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(onResetFilters).toHaveBeenCalledOnce();
  });

  it('hands focus to the view heading when a recovery action runs', async () => {
    const user = userEvent.setup();
    const onClearSearch = vi.fn();

    render(
      <main>
        <h1>Listening history</h1>
        <EmptySearchState
          filters={baseFilters()}
          capabilities={allFilters}
          title="No events match “missing”"
          narrowedDescription="Narrowed copy."
          defaultDescription="Default copy."
          onClearSearch={onClearSearch}
        />
      </main>,
    );

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onClearSearch).toHaveBeenCalledOnce();
    const h1 = screen.getByRole('heading', {
      level: 1,
      name: 'Listening history',
    });
    expect(h1).toHaveFocus();
    expect(h1).toHaveAttribute('tabindex', '-1');
  });
});

describe('EmptySelectionState integration across App views', () => {
  const populatedCoverage = {
    first: '2023-01-01T00:00:00Z',
    last: '2026-12-16T00:00:00Z',
    observations: 420,
    effective: 420,
    sources: [],
    reconciled: 0,
    review: 0,
    rejected: 0,
    revision: 2,
  };

  function setupAppMock(
    options: {
      lastDay?: string;
      period?: { from: string | null; to: string | null };
      preferences?: { timezone?: string; theme?: string };
    } = {},
  ) {
    const requestedUrls: string[] = [];
    const savedPreferences: Array<Record<string, unknown>> = [];
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      requestedUrls.push(input);
      const url = new URL(input, 'http://localhost');
      const params = url.searchParams;
      let body: unknown;

      if (url.pathname === '/api/session') {
        body = {
          authenticated: true,
          password_required: false,
          ...(options.preferences ? { preferences: options.preferences } : {}),
        };
      } else if (
        url.pathname === '/api/preferences' &&
        init?.method === 'PATCH'
      ) {
        savedPreferences.push(
          JSON.parse(String(init.body)) as Record<string, unknown>,
        );
        body = { ok: true };
      } else if (url.pathname === '/api/analytics/revision') {
        body = {
          revision: 2,
          catalog_revision: 0,
          version: 'analytics-load-v7',
          instance: 'test',
          day: '2026-12-16',
          first_day: '2023-01-01',
          last_day: options.lastDay ?? '2026-12-16',
        };
      } else if (url.pathname === '/api/archive') {
        body = {
          coverage: populatedCoverage,
          imports: [],
          spotify_attempts: [],
        };
      } else if (url.pathname === '/api/rankings') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          kind: params.get('kind') || 'tracks',
          offset: Number(params.get('offset') || 0),
          limit: Number(params.get('limit') || 50),
          total: isEmpty ? 0 : 1,
          period: {
            from: params.get('from') || null,
            to: params.get('to') || null,
          },
          selection: {
            events: isEmpty ? 0 : 10,
            measured_ms: isEmpty ? 0 : 1800000,
          },
          items: isEmpty
            ? []
            : [
                {
                  rank: 1,
                  key: 'track:1',
                  name: 'Recovered Song',
                  artist: 'Recovered Artist',
                  artist_key: 'artist:1',
                  uri: null,
                  count: 10,
                  measured_ms: 1800000,
                  measured_events: 10,
                  first_observed: '2023-01-01',
                },
              ],
        };
      } else if (url.pathname === '/api/report') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          coverage: populatedCoverage,
          filters: {
            timezone: params.get('timezone') || 'UTC',
            range: params.get('range') || 'all',
            anchor: params.get('anchor') || 'latest',
            from: params.get('from') || '',
            to: params.get('to') || '',
            content: params.get('content') || 'music',
            minimum_ms: Number(params.get('minimum_ms') || 0),
          },
          summary: {
            events: isEmpty ? 0 : 10,
            measured_ms: isEmpty ? 0 : 1800000,
            measured_events: isEmpty ? 0 : 10,
            estimated_ms: 0,
            estimated_events: 0,
            unique_tracks: isEmpty ? 0 : 5,
            unique_artists: isEmpty ? 0 : 3,
            active_days: isEmpty ? 0 : 4,
            longest_observed_streak: isEmpty ? 0 : 2,
            first_observed_artists: isEmpty ? 0 : 2,
          },
          period: {
            from: params.get('from') || '2023-01-01',
            to: params.get('to') || '2026-12-16',
          },
          tracks: isEmpty
            ? []
            : [
                {
                  key: 'track:1',
                  name: 'Recovered Song',
                  artist: 'Recovered Artist',
                  uri: null,
                  count: 10,
                  measured_ms: 1800000,
                  measured_events: 10,
                  first_observed: '2023-01-01',
                },
              ],
          artists: [],
          albums: [],
          daily: [],
          hours: [],
          weekly: [],
        };
      } else if (url.pathname === '/api/spoken') {
        const isEmpty = Number(params.get('minimum_ms') || 0) > 0;
        body = {
          period: { from: null, to: null },
          minimum_ms: Number(params.get('minimum_ms') || 0),
          podcast: isEmpty
            ? emptySpokenSide('podcast')
            : {
                kind: 'podcast',
                events: 4,
                measured_ms: 3600000,
                measured_events: 4,
                shows_total: 1,
                episodes: 2,
                days: 2,
                first_day: '2024-01-01',
                last_day: '2024-01-02',
                shows: [
                  {
                    key: 'show:1',
                    name: 'Recovered Podcast',
                    events: 4,
                    measured_ms: 3600000,
                    measured_events: 4,
                    episodes: 2,
                    days: 2,
                    first_day: '2024-01-01',
                    last_day: '2024-01-02',
                  },
                ],
                months: [],
                recent: [],
              },
          audiobook: emptySpokenSide('audiobook'),
        };
      } else if (url.pathname === '/api/explore/habits') {
        const isEmpty =
          params.get('range') !== 'all' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          coverage: populatedCoverage,
          filters: {
            timezone: params.get('timezone') || 'UTC',
            range: params.get('range') || 'all',
            anchor: params.get('anchor') || 'latest',
            from: params.get('from') || '',
            to: params.get('to') || '',
            content: params.get('content') || 'music',
            minimum_ms: Number(params.get('minimum_ms') || 0),
          },
          period: options.period ?? {
            from: params.get('from') || '2023-01-01',
            to: params.get('to') || '2026-12-16',
          },
          summary: {
            events: isEmpty ? 0 : 10,
            measured_ms: isEmpty ? 0 : 1800000,
            measured_events: isEmpty ? 0 : 10,
            estimated_ms: 0,
            estimated_events: 0,
            unique_tracks: isEmpty ? 0 : 5,
            unique_artists: isEmpty ? 0 : 3,
            active_days: isEmpty ? 0 : 4,
            longest_observed_streak: isEmpty ? 0 : 2,
            first_observed_artists: isEmpty ? 0 : 2,
          },
          hours: isEmpty ? [] : [{ hour: 21, count: 10 }],
          insights: listeningInsights({
            totals: {
              events: isEmpty ? 0 : 10,
              unique_tracks: isEmpty ? 0 : 5,
              repeat_events: 0,
              single_play_tracks: 0,
              known_artist_events: isEmpty ? 0 : 10,
              top_five_artist_events: isEmpty ? 0 : 10,
              measured_events: isEmpty ? 0 : 10,
              average_measured_ms: null,
              events_per_active_day: isEmpty ? 0 : 2.5,
              night_events: 0,
              first_observed_tracks: 0,
              busiest_day: null,
            },
          }),
        };
      } else if (url.pathname === '/api/explore/context') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          eligible: isEmpty ? 0 : 120,
          fields: {
            platform: isEmpty
              ? { supplied: 0, values: [] }
              : { supplied: 120, values: [{ name: 'Linux', count: 120 }] },
          },
        };
      } else if (url.pathname === '/api/explore/sessions') {
        body = {
          period: options.period ?? { from: null, to: null },
          sessions: {
            gap_minutes: 30,
            sessions: 0,
            events: 0,
            measured_sessions: 0,
            median_measured_ms: null,
            average_measured_ms: null,
            median_events: null,
            average_events: null,
            lengths: [],
            start_hours: Array(24).fill(0),
            longest: [],
            openers: {
              minimum_events: 2,
              minimum_sessions: 2,
              eligible_sessions: 0,
              undetermined_sessions: 0,
              artists: [],
              tracks: [],
            },
          },
          album_runs: {
            minimum_tracks: 5,
            music_events: 0,
            album_events: 0,
            runs: 0,
            albums: 0,
            top: [],
            years: [],
          },
        };
      } else if (url.pathname === '/api/home-timeline') {
        body = {
          ...emptyTimeline,
          period: options.period ?? emptyTimeline.period,
        };
      } else if (url.pathname === '/api/listening-stories') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          revision: '2',
          era_names: [],
          mapping_revision: 'test-v1',
          from: isEmpty ? null : '2025-01-01',
          to: isEmpty ? null : '2025-01-31',
          truncated: false,
          rules: [],
          months: isEmpty
            ? []
            : [
                {
                  month: '2025-01',
                  events: 10,
                  measured_ms: 1800000,
                  measured_events: 10,
                  active_days: 4,
                  partial: false,
                  supported: true,
                  artists: [
                    {
                      key: 'artist:1',
                      name: 'Recovered Artist',
                      events: 10,
                      share: 1,
                      measured_ms: 1800000,
                      time_share: 1,
                    },
                  ],
                  genres: [],
                  genre_artists: {},
                  genre_coverage: 0,
                },
              ],
          artist_categories: [],
          genre_categories: [],
          turning_points: [],
          media: {},
        };
      } else if (url.pathname === '/api/listening-stories/eras') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          from: isEmpty ? null : '2025-01-01',
          to: isEmpty ? null : '2025-01-31',
          months: isEmpty
            ? []
            : [
                {
                  month: '2025-01',
                  events: 10,
                  measured_ms: 1800000,
                  leaders: [
                    {
                      key: 'artist:1',
                      name: 'Recovered Artist',
                      events: 10,
                      share: 1,
                      measured_ms: 1800000,
                      time_share: 1,
                    },
                  ],
                },
              ],
          turning_points: [],
          era_names: [],
          media: {},
        };
      } else if (url.pathname === '/api/chapters') {
        body = { chapters: [] };
      } else if (url.pathname === '/api/explore/journeys') {
        const isEmpty =
          params.get('content') !== 'music' || Boolean(params.get('search'));
        body = isEmpty
          ? { choices: [], journey: null }
          : {
              choices: [
                {
                  key: 'artist:1',
                  name: 'Recovered Artist',
                  events: 10,
                  music_artist: true,
                },
              ],
              journey: {
                key: 'artist:1',
                name: 'Recovered Artist',
                first_day: '2025-01-01',
                last_day: '2025-01-31',
                events: 10,
                measured_ms: 1800000,
                months: [{ month: '2025-01', events: 10 }],
                returns: [],
                music_artist: true,
                catalog: null,
              },
            };
      } else if (url.pathname === '/api/milestones') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          content: params.get('content') || 'music',
          events: isEmpty ? 0 : 1200,
          measured_ms: isEmpty ? 0 : 36000000,
          measured_events: isEmpty ? 0 : 1200,
          first_day: isEmpty ? null : '2023-01-01',
          total: 0,
          reached: isEmpty
            ? []
            : [
                {
                  id: 'listens:1000',
                  kind: 'listens',
                  threshold: 1000,
                  day: '2025-06-01',
                },
              ],
          next:
            params.get('range') === 'all'
              ? {
                  listens: {
                    from: isEmpty ? 0 : 1000,
                    threshold: isEmpty ? 1000 : 2500,
                    remaining: isEmpty ? 1000 : 1300,
                  },
                  hours: null,
                }
              : null,
          upcoming: [],
          media: {},
        };
      } else if (url.pathname === '/api/listening-stories/favorites') {
        body = {
          kind: params.get('kind') || 'artist',
          metric: params.get('metric') || 'events',
          entities: [],
          windows: [],
          moments: [],
          media: {},
        };
      } else if (url.pathname === '/api/on-this-day') {
        const isEmpty =
          params.get('range') !== 'all' ||
          params.get('anchor') === 'today' ||
          Number(params.get('minimum_ms') || 0) > 0 ||
          params.get('content') !== 'music';
        body = {
          day: '2026-12-16',
          today: true,
          content: params.get('content') || 'music',
          first_day: isEmpty ? null : '2023-01-01',
          years: isEmpty
            ? []
            : [
                {
                  year: 2025,
                  day: '2025-12-16',
                  events: 10,
                  measured_ms: 1800000,
                  measured_events: 10,
                  artists: [
                    {
                      key: 'artist:1',
                      name: 'Recovered Artist',
                      events: 10,
                      measured_ms: 1800000,
                      measured_events: 10,
                    },
                  ],
                  songs: [
                    {
                      key: 'track:1',
                      name: 'Recovered Song',
                      artist: 'Recovered Artist',
                      events: 10,
                      measured_ms: 1800000,
                      measured_events: 10,
                    },
                  ],
                },
              ],
          media: {},
        };
      } else {
        body = {};
      }

      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetcher);
    return { fetcher, requestedUrls, savedPreferences };
  }

  function mountApp(path: string) {
    return renderApp({ path });
  }

  it('recovers from an empty custom date window on Favorites -> Top lists in one click', async () => {
    const user = userEvent.setup();
    setupAppMock();
    mountApp('/?tab=favorites&section=top');

    await screen.findAllByText('Recovered Song');

    // Open filter popover and pick an out-of-range custom date window.
    await user.click(
      screen.getByRole('button', { name: /Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Custom dates' }));
    const fromInput = screen.getByLabelText('From');
    const toInput = screen.getByLabelText('Through');
    await user.clear(fromInput);
    await user.type(fromInput, '2020-01-01');
    await user.clear(toInput);
    await user.type(toInput, '2020-01-02');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Selected period: Jan 1 – 2, 2020'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Recorded history: Jan 1, 2023 – Dec 16, 2026'),
    ).toBeInTheDocument();

    // Recover in place without leaving Favorites -> Top lists.
    await user.click(
      screen.getByRole('button', { name: 'Switch to All history' }),
    );
    expect(
      (await screen.findAllByText('Recovered Song')).length,
    ).toBeGreaterThan(0);
    expect(window.location.search).toContain('tab=favorites');
    expect(window.location.search).toContain('section=top');
  });

  it('recovers from rolling anchor=today and preserves timezone on Reset filters', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      'archive-filters',
      JSON.stringify({ timezone: 'Asia/Tokyo' }),
    );
    const { requestedUrls, savedPreferences } = setupAppMock({
      preferences: { timezone: 'Asia/Tokyo', theme: 'system' },
    });
    mountApp('/?tab=favorites&section=top&range=28d&anchor=today');

    const anchorBtn = await screen.findByRole('button', {
      name: 'End on latest recorded day',
    });
    const beforeAnchor = requestedUrls.length;
    await user.click(anchorBtn);

    await waitFor(() =>
      expect(
        requestedUrls
          .slice(beforeAnchor)
          .some(
            (u) =>
              u.startsWith('/api/rankings?') &&
              u.includes('range=28d') &&
              u.includes('anchor=latest') &&
              u.includes('timezone=Asia%2FTokyo'),
          ),
      ).toBe(true),
    );

    const beforeReset = requestedUrls.length;
    // Clicking Reset filters restores range=all while preserving Asia/Tokyo timezone.
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(
      (await screen.findAllByText('Recovered Song')).length,
    ).toBeGreaterThan(0);
    await waitFor(() => {
      const afterReset = requestedUrls.slice(beforeReset);
      expect(afterReset).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^\/api\/rankings\?(?=.*range=all)(?=.*timezone=Asia%2FTokyo)/,
          ),
        ]),
      );
    });
    const afterReset = requestedUrls.slice(beforeReset);
    const rankingRequestsAfterReset = afterReset.filter((u) =>
      u.startsWith('/api/rankings?'),
    );
    expect(rankingRequestsAfterReset.length).toBeGreaterThan(0);
    expect(
      rankingRequestsAfterReset.every((u) =>
        u.includes('timezone=Asia%2FTokyo'),
      ),
    ).toBe(true);
    expect(afterReset.some((u) => u.startsWith('/api/preferences'))).toBe(
      false,
    );
    expect(savedPreferences).toEqual([]);
    expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual(
      { timezone: 'Asia/Tokyo' },
    );
  });

  it('offers Show every event on Podcasts & audiobooks when Count >=30s matches zero events', async () => {
    const user = userEvent.setup();
    setupAppMock();
    mountApp('/?tab=favorites&section=spoken');

    await screen.findByText('Recovered Podcast');

    await user.click(
      screen.getByRole('button', { name: /Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: /More filters/ }));
    await user.selectOptions(screen.getByLabelText('Count'), '30000');

    expect(
      await screen.findByRole('heading', {
        name: 'No podcast or audiobook records in this selection',
      }),
    ).toBeInTheDocument();

    const summary = screen.getByRole('list', {
      name: 'Active filter summary',
    });
    expect(within(summary).queryByText(/Content:/)).toBeNull();
    expect(
      within(summary).getByText(/Count: Measured listens ≥30s/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show every event' }));
    expect(await screen.findByText('Recovered Podcast')).toBeInTheDocument();
  });

  it('shows EmptySelectionState with recovery actions on Explore -> Sessions', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=explore&section=sessions');

    expect(
      await screen.findByRole('heading', {
        name: 'No counted events in this selection.',
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: '28 days' }));

    const allHistory = await screen.findByRole('button', {
      name: 'Switch to All history',
    });
    await user.click(allHistory);

    await waitFor(() =>
      expect(
        requestedUrls.some(
          (u) =>
            u.startsWith('/api/explore/sessions?') && u.includes('range=all'),
        ),
      ).toBe(true),
    );
  });

  it('shows EmptySelectionState with one-click recovery on Explore -> Habits', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=explore&section=habits&range=28d&anchor=today');

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'End on latest recorded day' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Switch to All history' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Your daily rhythm' }),
    ).toBeInTheDocument();
    expect(
      requestedUrls.some(
        (u) => u.startsWith('/api/explore/habits?') && u.includes('range=all'),
      ),
    ).toBe(true);
  });

  it('shows EmptySelectionState with one-click recovery on Explore -> Listening context', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=explore&section=context&range=28d');

    expect(
      await screen.findByRole('heading', {
        name: 'No extended-export events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Only extended streaming-history exports supply these fields.',
      ),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Switch to All history' }),
    );

    expect(
      await screen.findByText('120 extended-export events'),
    ).toBeInTheDocument();
    expect(
      requestedUrls.some(
        (u) => u.startsWith('/api/explore/context?') && u.includes('range=all'),
      ),
    ).toBe(true);
  });

  it('resets through the URL, so the next filter change starts from the defaults', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=favorites&section=top&range=28d');

    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    });
    await user.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(
      (await screen.findAllByText('Recovered Song')).length,
    ).toBeGreaterThan(0);
    expect(window.location.search).not.toContain('range=');
    // Focus lands on the view's heading, not the page body.
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();

    await user.click(
      screen.getByRole('button', { name: /Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: /More filters/ }));
    await user.selectOptions(screen.getByLabelText('Content'), 'podcast');

    await waitFor(() =>
      expect(
        requestedUrls.some(
          (u) =>
            u.startsWith('/api/rankings?') &&
            u.includes('content=podcast') &&
            u.includes('range=all'),
        ),
      ).toBe(true),
    );
    expect(window.location.search).toContain('content=podcast');
    expect(window.location.search).not.toContain('range=');
  });

  it('Show all music changes only the Content filter', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      'archive-filters',
      JSON.stringify({ timezone: 'Asia/Tokyo' }),
    );
    setupAppMock();
    mountApp('/?tab=favorites&section=top&content=podcast');

    const showAll = await screen.findByRole('button', {
      name: 'Show all music',
    });
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();
    await user.click(showAll);
    expect(
      (await screen.findAllByText('Recovered Song')).length,
    ).toBeGreaterThan(0);
    expect(window.location.search).not.toContain('content=');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('gives Sessions and Home the same diagnosis for the same filters', async () => {
    const period = { from: '2026-11-20', to: '2026-12-17' };
    setupAppMock({ lastDay: '2026-10-01', period });
    const outside =
      'Your active filters fall outside your recorded listening history.';
    const selected =
      'Selected period: Last 28 days ending today · Nov 20 – Dec 17, 2026';

    mountApp('/?tab=explore&section=sessions&range=28d&anchor=today');
    await screen.findByRole('heading', {
      name: 'No counted events in this selection.',
    });
    expect(await screen.findByText(outside)).toBeInTheDocument();
    expect(screen.getByText(selected)).toBeInTheDocument();
    cleanup();

    mountApp('/?tab=home&range=28d&anchor=today');
    await screen.findByRole('heading', {
      name: 'No listening in this selection.',
    });
    expect(await screen.findByText(outside)).toBeInTheDocument();
    expect(screen.getByText(selected)).toBeInTheDocument();
  });

  it('shows EmptySelectionState with one-click recovery on Explore -> Stories', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=explore&section=stories&content=unknown');

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Content: Unidentified/)).toBeInTheDocument();
    expect(screen.queryByText('Add listening history to begin')).toBeNull();
    expect(
      screen.queryByRole('slider', { name: 'Shared era timeline' }),
    ).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show all music' }));

    expect(
      await screen.findByRole('heading', { name: 'Your soundtrack by month' }),
    ).toBeInTheDocument();
    expect(window.location.search).not.toContain('content=unknown');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(
      requestedUrls.some(
        (u) =>
          u.startsWith('/api/listening-stories?') &&
          u.includes('content=music'),
      ),
    ).toBe(true);
  });

  it('shows EmptySelectionState with one-click recovery on Moments -> On this day', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=moments&section=on-this-day&content=unknown');

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Content: Unidentified/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all music' }));

    expect(
      await screen.findByRole('list', { name: /^Every December 16 since/ }),
    ).toBeInTheDocument();
    expect(window.location.search).not.toContain('content=unknown');
    expect(
      requestedUrls.some(
        (u) => u.startsWith('/api/on-this-day?') && u.includes('content=music'),
      ),
    ).toBe(true);
  });

  it('offers Reset filters when multiple filters narrow Moments -> On this day to zero events', async () => {
    const user = userEvent.setup();
    setupAppMock();
    mountApp('/?tab=moments&section=on-this-day&range=28d&content=unknown');

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reset filters' }));

    expect(
      await screen.findByRole('list', { name: /^Every December 16 since/ }),
    ).toBeInTheDocument();
    expect(window.location.search).not.toContain('range=28d');
    expect(window.location.search).not.toContain('content=unknown');
  });

  it('shows EmptySelectionState with one-click recovery on Moments -> Milestones', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=moments&section=milestones&content=audiobook');

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Content: Audiobooks/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open your data' }),
    ).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Next' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show all music' }));

    expect(
      await screen.findByText(/1,200 counted listens recorded/),
    ).toBeInTheDocument();
    expect(window.location.search).not.toContain('content=audiobook');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(
      requestedUrls.some(
        (u) => u.startsWith('/api/milestones?') && u.includes('content=music'),
      ),
    ).toBe(true);
  });

  it('shows EmptySelectionState with one-click recovery on Explore -> Discovery journeys', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp('/?tab=explore&section=journeys&content=audiobook');

    expect(
      await screen.findByRole('heading', {
        name: 'No artists in this selection',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Content: Audiobooks')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open your data' }),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Show all music' }));

    expect(await screen.findByText('A LISTENING HISTORY')).toBeInTheDocument();
    expect(window.location.search).not.toContain('content=audiobook');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(
      requestedUrls.some(
        (u) =>
          u.startsWith('/api/explore/journeys?') && u.includes('content=music'),
      ),
    ).toBe(true);
  });

  it('shows EmptySelectionState with one-click recovery on Explore -> Life chapters', async () => {
    const user = userEvent.setup();
    const { requestedUrls } = setupAppMock();
    mountApp(
      '/?tab=explore&section=chapters&range=custom&from=2020-01-01&to=2020-01-31',
    );

    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add a chapter' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Add a chapter' }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Switch to All history' }),
    );

    expect(
      await screen.findByRole('list', { name: 'Records, oldest first' }),
    ).toBeInTheDocument();
    expect(window.location.search).not.toContain('range=custom');
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    expect(
      requestedUrls.some(
        (u) =>
          u.startsWith('/api/listening-stories/eras?') &&
          u.includes('range=all'),
      ),
    ).toBe(true);
  });
});
