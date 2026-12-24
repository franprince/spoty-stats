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
