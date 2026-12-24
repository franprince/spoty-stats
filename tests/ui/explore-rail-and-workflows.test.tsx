import { afterEach, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { navigation } from '../../src/navigation';
import { SectionRail } from '../../src/components/SectionRail';
import { Habits } from '../../src/components/explore/Habits';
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
});

it('prefers unified /api/chapters titles in Stories while keeping legacy /api/listening-era-names fallback', async () => {
  const storiesPayload = {
    from: '2025-01-01',
    to: '2025-04-30',
    revision: 'rev-1',
    mapping_revision: 'map-1',
    truncated: false,
    rules: [],
    months: [
      {
        month: '2025-01',
        events: 10,
        measured_events: 10,
        measured_ms: 600000,
        active_days: 5,
        partial: false,
        genre_coverage: 1,
        artists: [
          {
            key: 'a1',
            name: 'Artist One',
            events: 10,
            share: 1,
            measured_ms: 600000,
          },
        ],
        genres: [
          {
            key: 'rock',
            name: 'Rock',
            events: 10,
            share: 1,
            measured_ms: 600000,
          },
        ],
        genre_artists: {},
      },
      {
        month: '2025-03',
        events: 12,
        measured_events: 12,
        measured_ms: 720000,
        active_days: 6,
        partial: false,
        genre_coverage: 1,
        artists: [
          {
            key: 'a2',
            name: 'Artist Two',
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
      },
    ],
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
    era_names: [
      {
        month: '2025-01',
        name: 'Legacy Winter Name',
        updated_at: '2025-01-10T00:00:00Z',
      },
      {
        month: '2025-03',
        name: 'Legacy Spring Name',
        updated_at: '2025-03-10T00:00:00Z',
      },
    ],
    media: {},
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input === '/api/chapters') {
        return new Response(
          JSON.stringify({
            chapters: [
              {
                id: '00000000-0000-4000-8000-000000000010',
                title: 'Unified Chapter Title',
                note: '',
                from_day: '2025-01-01',
                to_day: '2025-02-28',
                created_at: '2025-01-15T00:00:00Z',
                updated_at: '2025-01-15T00:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(storiesPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
  );

  // 2025-01 is covered by a chapter, so it shows the unified chapter title.
  expect(await screen.findByText('Unified Chapter Title')).toBeInTheDocument();
  // 2025-03 has no chapter yet, so it falls back cleanly to the legacy era name.
  expect(screen.getByText('Legacy Spring Name')).toBeInTheDocument();
});

it('does not hijack or delete a broader multi-year chapter with a note, deletes legacy names on removal, and syncs when chapters load late', async () => {
  const user = userEvent.setup();
  const multiYearChapter = {
    id: '00000000-0000-4000-8000-000000000099',
    title: 'College years',
    note: 'Important personal memories',
    from_day: '2023-01-01',
    to_day: '2026-12-31',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
  };
  let chaptersStore = [
    multiYearChapter,
    {
      id: '00000000-0000-4000-8000-000000000020',
      title: 'Winter Jazz Era',
      note: 'Late-loaded era note',
      from_day: '2025-01-01',
      to_day: '2025-02-28',
      created_at: '2025-01-15T00:00:00Z',
      updated_at: '2025-01-15T00:00:00Z',
    },
  ];
  let legacyEraNames = [
    {
      month: '2025-01',
      name: 'Legacy Winter Name',
      updated_at: '2025-01-10T00:00:00Z',
    },
    {
      month: '2025-03',
      name: 'Legacy Spring Name',
      updated_at: '2025-03-10T00:00:00Z',
    },
  ];

  const makeStoriesPayload = () => ({
    from: '2025-01-01',
    to: '2025-04-30',
    revision: 'rev-1',
    mapping_revision: 'map-1',
    truncated: false,
    rules: [],
    months: [
      {
        month: '2025-01',
        events: 10,
        measured_events: 10,
        measured_ms: 600000,
        active_days: 5,
        partial: false,
        genre_coverage: 1,
        artists: [
          {
            key: 'a1',
            name: 'Artist One',
            events: 10,
            share: 1,
            measured_ms: 600000,
          },
        ],
        genres: [
          {
            key: 'rock',
            name: 'Rock',
            events: 10,
            share: 1,
            measured_ms: 600000,
          },
        ],
        genre_artists: {},
      },
      {
        month: '2025-03',
        events: 12,
        measured_events: 12,
        measured_ms: 720000,
        active_days: 6,
        partial: false,
        genre_coverage: 1,
        artists: [
          {
            key: 'a2',
            name: 'Artist Two',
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
      },
    ],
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
    era_names: legacyEraNames,
    media: {},
  });

  let resolveInitialChapters!: (response: Response) => void;
  let chaptersGetCount = 0;
  let nextId = 100;
  const mutations: { url: string; method: string; body: unknown }[] = [];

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
        chaptersGetCount += 1;
        if (chaptersGetCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveInitialChapters = resolve;
          });
        }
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
        mutations.push({ url: input, method, body });
        if (body.id) {
          chaptersStore = chaptersStore.map((c) =>
            c.id === body.id ? { ...c, ...body } : c,
          );
          const updated = chaptersStore.find((c) => c.id === body.id)!;
          return new Response(JSON.stringify(updated), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const created = {
          id: `00000000-0000-4000-8000-000000000${nextId++}`,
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
      if (input === '/api/chapters' && method === 'DELETE') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { id: string };
        mutations.push({ url: input, method, body });
        chaptersStore = chaptersStore.filter((c) => c.id !== body.id);
        return new Response(JSON.stringify({ deleted: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/listening-era-names' && method === 'DELETE') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          month: string;
        };
        mutations.push({ url: input, method, body });
        legacyEraNames = legacyEraNames.filter((e) => e.month !== body.month);
        return new Response(JSON.stringify({ deleted: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(makeStoriesPayload()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );

  // Stories loads first while /api/chapters is still pending: shows legacy name.
  expect(await screen.findByText('Legacy Winter Name')).toBeInTheDocument();
  await user.click(screen.getByText('Name this era'));
  const input = screen.getByLabelText('Your name for this observed era');
  expect(input).toHaveValue('Legacy Winter Name');

  // Now /api/chapters resolves late with BOTH the broad multi-year chapter and the exact era chapter.
  resolveInitialChapters(
    new Response(JSON.stringify({ chapters: chaptersStore }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  // Input and card sync to the exact era chapter title, NOT the broad multi-year chapter.
  expect(await screen.findByText('Winter Jazz Era')).toBeInTheDocument();
  expect(input).toHaveValue('Winter Jazz Era');
  expect(screen.queryByText('College years')).not.toBeInTheDocument();

  // Clearing and removing the 2025-01 era removes BOTH the matching chapter and the legacy era name
  // so the legacy name does not reappear, while leaving the multi-year chapter untouched.
  await user.clear(input);
  await user.click(screen.getByRole('button', { name: 'Remove era name' }));
  expect(await screen.findByText('Era name removed.')).toBeInTheDocument();

  expect(
    mutations.some(
      (m) =>
        m.url === '/api/chapters' &&
        m.method === 'DELETE' &&
        (m.body as { id: string }).id ===
          '00000000-0000-4000-8000-000000000020',
    ),
  ).toBe(true);
  expect(
    mutations.some(
      (m) =>
        m.url === '/api/listening-era-names' &&
        m.method === 'DELETE' &&
        (m.body as { month: string }).month === '2025-01',
    ),
  ).toBe(true);
  expect(screen.queryByText('Legacy Winter Name')).not.toBeInTheDocument();
  expect(chaptersStore).toEqual([multiYearChapter]);

  // Switch to the 2025-03 turning point, which is covered ONLY by the broad multi-year chapter
  // plus a legacy era name. It must NOT hijack 'College years'.
  await user.click(
    screen.getByRole('button', { name: /2025-03.*Legacy Spring Name/ }),
  );
  const springInput = screen.getByLabelText('Your name for this observed era');
  expect(springInput).toHaveValue('Legacy Spring Name');

  // Renaming 2025-03 creates a NEW chapter for 2025-03-01..2025-03-31 without touching College years.
  await user.clear(springInput);
  await user.type(springInput, 'Spring Synth');
  await user.click(screen.getByRole('button', { name: 'Save era name' }));
  expect(await screen.findByText('Era name saved.')).toBeInTheDocument();

  const springCreate = mutations.find(
    (m) => m.url === '/api/chapters' && m.method === 'POST',
  );
  expect(springCreate?.body).toEqual({
    title: 'Spring Synth',
    note: '',
    from_day: '2025-03-01',
    to_day: '2025-03-31',
  });
  expect(
    chaptersStore.find((c) => c.id === multiYearChapter.id),
  ).toEqual(multiYearChapter);
});
