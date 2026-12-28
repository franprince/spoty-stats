import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import type { HabitsReport } from '../../src/shared/types';
import type {
  InsightEntity,
  ListeningInsights,
} from '../../src/shared/insights';
import { renderWithQuery } from './fixtures/query-harness';
import { stubObserver } from './fixtures/observer';

const panelRenders = {
  InsightMetrics: 0,
  PatternLab: 0,
  WeeklyPulse: 0,
  Dayparts: 0,
  ArtistConnections: 0,
  TrackReturns: 0,
  MonthlySoundtrack: 0,
  ArtistDepth: 0,
};

let entityDetailsHookCalls = 0;

function resetCounters() {
  for (const key of Object.keys(panelRenders) as Array<
    keyof typeof panelRenders
  >) {
    panelRenders[key] = 0;
  }
  entityDetailsHookCalls = 0;
}

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    query,
    item,
    close,
  }: {
    query: string;
    item: InsightEntity;
    close: () => void;
  }) => (
    <div role="dialog" aria-label={item.name}>
      <span>{query}</span>
      <button type="button" onClick={close}>
        Close details
      </button>
    </div>
  ),
}));

vi.mock(
  '../../src/components/useInsightEntityDetails',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/useInsightEntityDetails')
      >();
    return {
      ...actual,
      useInsightEntityDetails: (
        ...args: Parameters<typeof actual.useInsightEntityDetails>
      ) => {
        entityDetailsHookCalls++;
        return actual.useInsightEntityDetails(...args);
      },
    };
  },
);

vi.mock(
  '../../src/components/insights/InsightMetrics',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/insights/InsightMetrics')
      >();
    return {
      ...actual,
      InsightMetrics: (props: ComponentProps<typeof actual.InsightMetrics>) => {
        panelRenders.InsightMetrics++;
        return actual.InsightMetrics(props);
      },
    };
  },
);

vi.mock('../../src/components/PatternLab', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/PatternLab')>();
  return {
    ...actual,
    PatternLab: (props: ComponentProps<typeof actual.PatternLab>) => {
      panelRenders.PatternLab++;
      return actual.PatternLab(props);
    },
  };
});

vi.mock('../../src/components/insights/WeeklyPulse', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/insights/WeeklyPulse')
    >();
  return {
    ...actual,
    WeeklyPulse: (props: ComponentProps<typeof actual.WeeklyPulse>) => {
      panelRenders.WeeklyPulse++;
      return actual.WeeklyPulse(props);
    },
  };
});

vi.mock('../../src/components/insights/Dayparts', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/insights/Dayparts')
    >();
  return {
    ...actual,
    Dayparts: (props: ComponentProps<typeof actual.Dayparts>) => {
      panelRenders.Dayparts++;
      return actual.Dayparts(props);
    },
  };
});

vi.mock(
  '../../src/components/insights/ArtistConnections',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/insights/ArtistConnections')
      >();
    return {
      ...actual,
      ArtistConnections: (
        props: ComponentProps<typeof actual.ArtistConnections>,
      ) => {
        panelRenders.ArtistConnections++;
        return actual.ArtistConnections(props);
      },
    };
  },
);

vi.mock(
  '../../src/components/insights/TrackReturns',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/insights/TrackReturns')
      >();
    return {
      ...actual,
      TrackReturns: (props: ComponentProps<typeof actual.TrackReturns>) => {
        panelRenders.TrackReturns++;
        return actual.TrackReturns(props);
      },
    };
  },
);

vi.mock(
  '../../src/components/insights/MonthlySoundtrack',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/insights/MonthlySoundtrack')
      >();
    return {
      ...actual,
      MonthlySoundtrack: (
        props: ComponentProps<typeof actual.MonthlySoundtrack>,
      ) => {
        panelRenders.MonthlySoundtrack++;
        return actual.MonthlySoundtrack(props);
      },
    };
  },
);

vi.mock('../../src/components/insights/ArtistDepth', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/insights/ArtistDepth')
    >();
  return {
    ...actual,
    ArtistDepth: (props: ComponentProps<typeof actual.ArtistDepth>) => {
      panelRenders.ArtistDepth++;
      return actual.ArtistDepth(props);
    },
  };
});

import { Insights } from '../../src/components/Insights';

const alpha: InsightEntity = {
  key: 'alpha',
  name: 'Alpha',
  artist: 'Alpha',
  uri: null,
  content_type: 'music',
};

const data: ListeningInsights = {
  patterns: { clocks: [], shared_days: [], taste_shifts: [], boomerangs: [] },
  totals: {
    events: 10,
    unique_tracks: 4,
    repeat_events: 6,
    single_play_tracks: 2,
    known_artist_events: 10,
    top_five_artist_events: 10,
    measured_events: 0,
    average_measured_ms: null,
    events_per_active_day: 5,
    night_events: 0,
    first_observed_tracks: 4,
    busiest_day: { day: '2026-01-05', count: 7 },
  },
  heatmap: Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: i === 12 ? 7 : i === 13 ? 3 : 0,
    artists: i === 12 ? [{ entity: alpha, count: 7 }] : [],
  })),
  dayparts: [
    { name: 'Afternoon', hours: '12:00–17:59', count: 10, artists: [] },
  ],
  connections: [],
  connected_transitions: 0,
  repeat_runs: [],
  rediscoveries: [],
  artist_depth: [],
  months: [
    {
      month: '2026-01',
      count: 7,
      first_observed_tracks: 2,
      first_observed_artists: 0,
      leader: { entity: alpha, count: 7 },
    },
  ],
};

const report: HabitsReport = {
  insights: data,
  filters: {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    content: 'music',
    minimum_ms: 0,
    from: '',
    to: '',
  },
  coverage: {
    first: '2025-12-01',
    last: '2026-01-05',
    observations: 10,
    effective: 10,
    sources: [],
    reconciled: 0,
    review: 0,
    rejected: 0,
    revision: 1,
  },
  period: { from: null, to: null },
  summary: {
    events: 10,
    measured_ms: 0,
    measured_events: 0,
    estimated_ms: 0,
    estimated_events: 0,
    unique_tracks: 4,
    unique_artists: 1,
    active_days: 2,
    longest_observed_streak: 1,
    first_observed_artists: 1,
  },
  hours: [],
};

const ZERO_RENDERS = {
  InsightMetrics: 0,
  PatternLab: 0,
  WeeklyPulse: 0,
  Dayparts: 0,
  ArtistConnections: 0,
  TrackReturns: 0,
  MonthlySoundtrack: 0,
  ArtistDepth: 0,
};

beforeEach(() => {
  resetCounters();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

it('causes 0 re-renders across all 8 Habits panels on scrollspy transitions, jump-bar clicks, and entity dialog toggles', async () => {
  const user = userEvent.setup();
  const io = stubObserver();
  const onOpenSection = vi.fn();

  const { rerender } = renderWithQuery(
    <Insights
      report={report}
      query="content=music&timezone=UTC"
      onOpenSection={onOpenSection}
      hrefForSection={(id) => `?tab=explore&section=${id}`}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  for (const count of Object.values(panelRenders)) {
    expect(count).toBeGreaterThanOrEqual(1);
  }
  expect(entityDetailsHookCalls).toBe(1);

  resetCounters();

  // 1. Scrollspy IntersectionObserver boundary transitions must only re-render the nav.
  const rhythm = document.getElementById('insights-rhythm')!;
  const connections = document.getElementById('insights-connections')!;
  const evolution = document.getElementById('insights-evolution')!;

  io.notify({ target: rhythm, isIntersecting: true });
  expect(screen.getByRole('link', { name: 'Rhythms' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  io.notify({ target: rhythm, isIntersecting: false });
  io.notify({ target: connections, isIntersecting: true });
  expect(screen.getByRole('link', { name: 'Connections' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  io.notify({ target: connections, isIntersecting: false });
  io.notify({ target: evolution, isIntersecting: true });
  expect(screen.getByRole('link', { name: 'Evolution' })).toHaveAttribute(
    'aria-current',
    'location',
  );

  expect(panelRenders).toEqual(ZERO_RENDERS);
  expect(entityDetailsHookCalls).toBe(0);

  // 2. Jump-bar clicks must only re-render the nav, not Insights or any of the 8 panels.
  await user.click(screen.getByRole('link', { name: 'Returns' }));
  expect(screen.getByRole('link', { name: 'Returns' })).toHaveAttribute(
    'aria-current',
    'location',
  );
  expect(panelRenders).toEqual(ZERO_RENDERS);
  expect(entityDetailsHookCalls).toBe(0);

  // 3. Opening and closing the entity details dialog must not re-render any of the 8 panels.
  await user.click(
    screen.getAllByRole('button', { name: 'Alpha', exact: true })[0],
  );
  expect(
    await screen.findByRole('dialog', { name: 'Alpha' }),
  ).toBeInTheDocument();
  expect(panelRenders).toEqual(ZERO_RENDERS);
  expect(entityDetailsHookCalls).toBe(1);

  await user.click(screen.getByRole('button', { name: 'Close details' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(panelRenders).toEqual(ZERO_RENDERS);
  expect(entityDetailsHookCalls).toBe(2);

  // 4. Parent re-render with a new hrefForSection closure returning identical URLs skips all 8 panels.
  rerender(
    <Insights
      report={report}
      query="content=music&timezone=UTC"
      onOpenSection={onOpenSection}
      hrefForSection={(id) => `?tab=explore&section=${id}`}
    />,
  );
  expect(panelRenders).toEqual(ZERO_RENDERS);
});
