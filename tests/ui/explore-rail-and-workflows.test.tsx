import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { navigation } from '../../src/navigation';
import * as ExploreSectionLinkModule from '../../src/components/ExploreSectionLink';
import { exploreSectionHref } from '../../src/components/explore-section-link';
import { SectionRail } from '../../src/components/SectionRail';
import { Habits } from '../../src/components/explore/Habits';
import { TrackReturns } from '../../src/components/insights/TrackReturns';
import { ListeningStories } from '../../src/components/ListeningStories';
import type { HabitsReport } from '../../src/shared/types';
import { listeningInsights } from './fixtures/insights';
import { renderWithQuery } from './fixtures/query-harness';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('renders Explore rail with three intent groups and explicit scope cues', () => {
  const explore = navigation.find((item) => item.id === 'explore')!;
  const onSelect = vi.fn();
  renderWithQuery(
    <SectionRail destination={explore} section="habits" onSelect={onSelect} />,
  );

  const rail = screen.getByRole('navigation', { name: 'Explore sections' });
  const groupLabels = Array.from(
    rail.querySelectorAll('.app-rail-group-label'),
  ).map((node) => node.textContent);
  expect(groupLabels).toEqual([
    'Timeline & eras',
    'Habits & sessions',
    'Rediscovery & artists',
  ]);

  const links = within(rail).getAllByRole('link');
  expect(
    links.map((link) => link.getAttribute('aria-label') ?? link.textContent),
  ).toEqual([
    'Life chapters',
    'Stories',
    'Compare eras',
    'Habits',
    'Sessions',
    'Listening context',
    'Rediscovery',
    'Discovery journeys',
  ]);

  // Non-period views show inline scope cues in the rail.
  expect(
    within(rail).getByRole('link', { name: 'Compare eras' }),
  ).toHaveAccessibleDescription('Own dates');
  expect(
    within(rail).getByRole('link', { name: 'Rediscovery' }),
  ).toHaveAccessibleDescription('Full archive');
  expect(
    within(rail).getByRole('link', { name: 'Discovery journeys' }),
  ).toHaveAccessibleDescription('Full archive');
});

it('exposes working one-click cross-links from Habits to Sessions and Rediscovery preserving filters', async () => {
  const user = userEvent.setup();
  const onOpenSection = vi.fn();
  const baseHabits: HabitsReport = {
    filters: {
      ...report.filters,
      range: '12m',
      content: 'music',
      minimum_ms: 30000,
    },
    period: report.period,
    coverage: report.coverage,
    summary: report.summary,
    hours: report.hours!,
    insights: listeningInsights(),
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(baseHabits), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ),
  );

  renderWithQuery(
    <Habits
      query="timezone=UTC&range=12m&content=music&minimum_ms=30000"
      filters={baseHabits.filters}
      onOpenSection={onOpenSection}
    />,
    { defaultOptions: { queries: { retry: false, staleTime: Infinity } } },
  );

  const relatedNav = await screen.findByRole('navigation', {
    name: 'Related workflows',
  });
  const sessionsBarLink = within(relatedNav).getByRole('link', {
    name: /Continuous sittings in Sessions/,
  });
  const rediscoveryBarLink = within(relatedNav).getByRole('link', {
    name: /Returning favorites in Rediscovery/,
  });

  expect(sessionsBarLink).toHaveAttribute(
    'href',
    '?tab=explore&section=sessions&range=12m&minimum_ms=30000',
  );
  expect(rediscoveryBarLink).toHaveAttribute(
    'href',
    '?tab=explore&section=rediscovery&range=12m&minimum_ms=30000',
  );

  await user.click(sessionsBarLink);
  expect(onOpenSection).toHaveBeenCalledWith('sessions');

  await user.click(rediscoveryBarLink);
  expect(onOpenSection).toHaveBeenCalledWith('rediscovery');

  // Inline link inside Habits Returns -> Rediscovery.
  const returnsLink = screen.getByRole('link', {
    name: /Browse returning favorites in Rediscovery/,
  });
  await user.click(returnsLink);
  expect(onOpenSection).toHaveBeenCalledTimes(3);
  expect(onOpenSection).toHaveBeenLastCalledWith('rediscovery');

  // Inline link beside continuous-session note in Insights -> Sessions.
  await user.click(screen.getByText('How to read these patterns'));
  const methodsSessionsLink = screen.getByRole('link', {
    name: /view continuous sittings in Sessions/,
  });
  await user.click(methodsSessionsLink);
  expect(onOpenSection).toHaveBeenCalledTimes(4);
  expect(onOpenSection).toHaveBeenLastCalledWith('sessions');

  // Modifier clicks (meta or ctrl) leave navigation to the browser without calling onOpenSection.
  const metaEvent = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    metaKey: true,
  });
  fireEvent(sessionsBarLink, metaEvent);
  expect(metaEvent.defaultPrevented).toBe(false);
  expect(onOpenSection).toHaveBeenCalledTimes(4);

  const ctrlEvent = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
  });
  fireEvent(returnsLink, ctrlEvent);
  expect(ctrlEvent.defaultPrevented).toBe(false);
  expect(onOpenSection).toHaveBeenCalledTimes(4);
});

it('renders standalone TrackReturns with a fallback Rediscovery href and native link navigation', () => {
  renderWithQuery(
    <TrackReturns
      repeat_runs={[]}
      rediscoveries={[]}
      timezone="UTC"
      name={(entity) => entity.name}
    />,
  );

  const rediscoveryLink = screen.getByRole('link', {
    name: /Browse returning favorites in Rediscovery/,
  });
  expect(rediscoveryLink).toHaveAttribute(
    'href',
    '?tab=explore&section=rediscovery',
  );

  const clickEvent = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
  });
  fireEvent(rediscoveryLink, clickEvent);
  expect(clickEvent.defaultPrevented).toBe(false);
});

it('keeps ExploreSectionLink.tsx free of react-refresh lint suppressions and non-component exports', () => {
  const source = readFileSync(
    join(__dirname, '../../src/components/ExploreSectionLink.tsx'),
    'utf8',
  );
  expect(source).not.toMatch(/eslint-disable[^\n]*react-refresh/);
  expect(Object.keys(ExploreSectionLinkModule)).toEqual(['ExploreSectionLink']);
  expect(exploreSectionHref('sessions')).toBe('?tab=explore&section=sessions');
  expect(
    exploreSectionHref(
      'rediscovery',
      { range: '12m' },
      (id) => `/custom/${id}`,
    ),
  ).toBe('/custom/rediscovery');
});

it('keeps a saved name on the last era visible after a new month arrives and period changes, and renames without creating duplicates or chapters', async () => {
  const user = userEvent.setup();
  let chaptersStore: {
    id: string;
    title: string;
    note: string;
    from_day: string;
    to_day: string;
    created_at: string;
    updated_at: string;
  }[] = [];
  let eraNamesStore: { month: string; name: string; updated_at: string }[] = [];
  let nextChapterId = 1;

  const makeMonth = (month: string, artistKey: string, artistName: string) => ({
    month,
    events: 12,
    measured_events: 12,
    measured_ms: 720000,
    active_days: 6,
    partial: false,
    genre_coverage: 1,
    artists: [
      {
        key: artistKey,
        name: artistName,
        events: 12,
        share: 1,
        measured_ms: 720000,
      },
    ],
    genres: [
      {
        key: 'jazz',
        name: 'Jazz',
        events: 12,
        share: 1,
        measured_ms: 720000,
      },
    ],
    genre_artists: {},
  });

  let availableMonths = [
    makeMonth('2025-01', 'a1', 'Artist One'),
    makeMonth('2025-03', 'a2', 'Artist Two'),
  ];

  const makeStoriesPayload = (monthsList: typeof availableMonths) => ({
    from: `${monthsList[0].month}-01`,
    to: `${monthsList[monthsList.length - 1].month}-28`,
    revision: `rev-${monthsList.length}`,
    mapping_revision: 'map-1',
    truncated: false,
    rules: [],
    months: monthsList,
    artist_categories: [],
    genre_categories: [],
    turning_points: [
      {
        id: 'tp-1',
        month: '2025-01',
        kind: 'artist',
        score: 0.9,
        persistence: 'Lasted 2 months',
        contributors: [{ key: 'a1', name: 'Artist One', change: 0.8 }],
        checkpoints: [],
        genre_before: [],
        genre_after: [],
      },
      {
        id: 'tp-2',
        month: '2025-03',
        kind: 'artist',
        score: 0.9,
        persistence: 'Lasted 2 months',
        contributors: [{ key: 'a2', name: 'Artist Two', change: 0.8 }],
        checkpoints: [],
        genre_before: [],
        genre_after: [],
      },
    ],
    era_names: eraNamesStore,
    media: {},
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (input.startsWith('/api/listening-stories/favorites')) {
        return new Response(
          JSON.stringify({
            kind: 'artist',
            metric: 'events',
            entities: [],
            windows: [],
            moments: [],
            media: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/chapters' && method === 'GET') {
        return new Response(JSON.stringify({ chapters: chaptersStore }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/chapters' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          id?: string;
          title: string;
          note: string;
          from_day: string;
          to_day: string;
        };
        if (body.id) {
          chaptersStore = chaptersStore.map((c) =>
            c.id === body.id ? { ...c, ...body } : c,
          );
          return new Response(
            JSON.stringify(chaptersStore.find((c) => c.id === body.id)),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        const created = {
          id: `00000000-0000-4000-8000-00000000000${nextChapterId++}`,
          ...body,
          created_at: '2025-03-15T00:00:00Z',
          updated_at: '2025-03-15T00:00:00Z',
        };
        chaptersStore = [...chaptersStore, created];
        return new Response(JSON.stringify(created), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/listening-era-names' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          month: string;
          name: string;
        };
        const entry = {
          month: body.month,
          name: body.name,
          updated_at: '2025-03-15T00:00:00Z',
        };
        eraNamesStore = [
          ...eraNamesStore.filter((item) => item.month !== body.month),
          entry,
        ];
        return new Response(JSON.stringify(entry), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/listening-era-names' && method === 'DELETE') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          month: string;
        };
        eraNamesStore = eraNamesStore.filter(
          (item) => item.month !== body.month,
        );
        return new Response(JSON.stringify({ deleted: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(makeStoriesPayload(availableMonths)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  const view = renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music&range=all" />,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );

  // Select the last era (2025-03) and save its name.
  await user.click(
    await screen.findByRole('button', { name: /Mar 2025.*Artist Two/ }),
  );
  await user.click(screen.getByText('Name this era'));
  const input = screen.getByLabelText('Your name for this observed era');
  await user.type(input, 'Spring Synth');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));
  expect(await screen.findByText('Era name saved.')).toBeInTheDocument();
  expect(
    await screen.findByRole('button', { name: /Mar 2025.*Spring Synth/ }),
  ).toBeInTheDocument();

  // Add a new month of data (2025-04) and wait until Stories renders all 3 months.
  availableMonths = [
    ...availableMonths,
    makeMonth('2025-04', 'a3', 'Artist Three'),
  ];
  await view.client.invalidateQueries({ queryKey: ['listening-stories'] });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveAttribute('max', '2'),
  );
  expect(
    screen.getByRole('button', { name: /Mar 2025.*Spring Synth/ }),
  ).toBeInTheDocument();

  // Change the global period filter (e.g. range=12m) with another month visible.
  availableMonths = [
    ...availableMonths,
    makeMonth('2025-05', 'a4', 'Artist Four'),
  ];
  view.rerender(
    <ListeningStories active query="timezone=UTC&content=music&range=12m" />,
  );
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveAttribute('max', '3'),
  );
  const eraAfterPeriodChange = screen.getByRole('button', {
    name: /Mar 2025.*Spring Synth/,
  });
  expect(eraAfterPeriodChange).toBeInTheDocument();

  // Rename the era after the period change: it must update in place with no duplicates and no chapters created.
  await user.click(eraAfterPeriodChange);
  await user.click(screen.getByText('Name this era'));
  const renamedInput = screen.getByLabelText('Your name for this observed era');
  expect(renamedInput).toHaveValue('Spring Synth');
  await user.clear(renamedInput);
  await user.type(renamedInput, 'Late Spring Synth');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));
  expect(await screen.findByText('Era name saved.')).toBeInTheDocument();
  expect(
    await screen.findByRole('button', { name: /Mar 2025.*Late Spring Synth/ }),
  ).toBeInTheDocument();

  expect(chaptersStore).toHaveLength(0);
  expect(eraNamesStore).toEqual([
    expect.objectContaining({ month: '2025-03', name: 'Late Spring Synth' }),
  ]);
});
