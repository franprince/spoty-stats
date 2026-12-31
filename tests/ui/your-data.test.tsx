import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { SectionRail } from '../../src/components/SectionRail';
import { YourData } from '../../src/components/YourData';
import { navigation } from '../../src/navigation';
import { defaultCoverage, mountApp } from './fixtures/app-harness';
import { report } from './fixtures/report';
import { renderWithQuery } from './fixtures/query-harness';

const archivePayload = {
  coverage: report.coverage,
  spotify: {
    configured: false,
    connected: false,
    polling_enabled: false,
    last_polled_at: null,
    last_error: null,
  },
  spotify_attempts: [],
  catalog: {
    tracks: 0,
    artists: 0,
    albums: 0,
    missing_art: 0,
    missing_genres: 0,
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
const mount = (section: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const body =
        input === '/api/archive'
          ? archivePayload
          : input.startsWith('/api/explore/coverage')
            ? {
                first: null,
                last: null,
                year: null,
                days: [],
                yearSummaries: [],
              }
            : input.startsWith('/api/imports')
              ? { total: 0, imports: [] }
              : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return renderWithQuery(
    <YourData
      section={section}
      query="timezone=UTC"
      timezone="UTC"
      archive={{ first_day: '2026-09-01', last_day: '2026-09-25' }}
      archiveSettled
    />,
  );
};

it('shows one archive group per tab', async () => {
  mount('library');
  expect(
    await screen.findByRole('heading', { name: 'Library management' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Import & backup' }),
  ).not.toBeInTheDocument();
});

it('includes Coverage calendar and Archive coverage together', async () => {
  mount('coverage');
  expect(
    await screen.findByRole('heading', { name: 'A year, day by day.' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Archive coverage' }),
  ).toBeInTheDocument();
});

it('renders PasskeyPanel and PublicPagePanel in Access & security', async () => {
  mount('access');
  expect(
    await screen.findByRole('heading', { name: 'Access & security' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Public page' }),
  ).toBeInTheDocument();
});

it('renders only import, export, scheduled backups, and import history in Import & backup', async () => {
  mount('import');
  expect(
    await screen.findByRole('heading', { name: 'Add your listening history' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Export a selection')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Scheduled backups' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Import history' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Public page' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Archive coverage' }),
  ).not.toBeInTheDocument();
});

it('reuses the shared archive cache when switching from Import & backup to Coverage calendar', async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      const body =
        input === '/api/archive'
          ? archivePayload
          : input.startsWith('/api/explore/coverage')
            ? {
                first: '2026-09-01',
                last: '2026-09-25',
                year: 2026,
                days: [],
                yearSummaries: [
                  {
                    year: 2026,
                    onTape: 25,
                    recorded: 0,
                    records: 0,
                    monthOnTape: [0, 0, 0, 0, 0, 0, 0, 0, 25, 0, 0, 0],
                    monthRecorded: Array(12).fill(0),
                    gapCount: 1,
                    longestGap: {
                      from: '2026-09-02',
                      to: '2026-09-24',
                      days: 23,
                    },
                  },
                ],
              }
            : input.startsWith('/api/imports')
              ? { total: 0, imports: [] }
              : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  const view = (section: string) => (
    <YourData
      section={section}
      query="timezone=UTC"
      timezone="UTC"
      archive={{ first_day: '2026-09-01', last_day: '2026-09-25' }}
      archiveSettled
    />
  );
  const { rerender } = renderWithQuery(view('import'), {
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  expect(
    await screen.findByRole('heading', { name: 'Add your listening history' }),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(calls.filter((url) => url === '/api/archive')).toHaveLength(1),
  );

  rerender(view('coverage'));
  expect(
    await screen.findByRole('heading', { name: 'A year, day by day.' }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: 'Archive coverage' }),
  ).toBeInTheDocument();
  expect(calls.filter((url) => url === '/api/archive')).toHaveLength(1);
});

it('shows loading and retry feedback when /api/archive is pending or fails on Coverage calendar', async () => {
  const user = userEvent.setup();
  let failArchive = true;
  let resolveArchive!: (response: Response) => void;
  const pendingArchive = new Promise<Response>((resolve) => {
    resolveArchive = resolve;
  });
  let archiveAttempts = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input === '/api/archive') {
        archiveAttempts += 1;
        if (archiveAttempts === 1) return pendingArchive;
        if (failArchive) {
          return Promise.resolve(
            new Response(JSON.stringify({ error: 'Archive offline' }), {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify(archivePayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      const body = input.startsWith('/api/explore/coverage')
        ? {
            first: '2026-09-01',
            last: '2026-09-25',
            year: 2026,
            days: [],
            yearSummaries: [
              {
                year: 2026,
                onTape: 25,
                recorded: 0,
                records: 0,
                monthOnTape: [0, 0, 0, 0, 0, 0, 0, 0, 25, 0, 0, 0],
                monthRecorded: Array(12).fill(0),
                gapCount: 1,
                longestGap: {
                  from: '2026-09-02',
                  to: '2026-09-24',
                  days: 23,
                },
              },
            ],
          }
        : {};
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }),
  );

  renderWithQuery(
    <YourData
      section="coverage"
      query="timezone=UTC"
      timezone="UTC"
      archive={{ first_day: '2026-09-01', last_day: '2026-09-25' }}
      archiveSettled
    />,
  );

  expect(
    await screen.findByRole('heading', { name: 'A year, day by day.' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Loading archive coverage…')).toHaveAttribute(
    'role',
    'status',
  );

  resolveArchive(
    new Response(JSON.stringify({ error: 'Archive offline' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  expect(
    await screen.findByText("Couldn't load archive coverage."),
  ).toBeInTheDocument();
  expect(screen.getByText('Archive offline')).toBeInTheDocument();

  failArchive = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('heading', { name: 'Archive coverage' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("Couldn't load archive coverage."),
  ).not.toBeInTheDocument();
});

it('renders Your data rail groups Manage & settings and Inspect archive in order with Coverage calendar scope cue', () => {
  const data = navigation.find((item) => item.id === 'data')!;
  renderWithQuery(
    <SectionRail destination={data} section="import" onSelect={vi.fn()} />,
  );

  const rail = screen.getByRole('navigation', { name: 'Your data sections' });
  expect(rail).toHaveAttribute('data-grouped', 'true');

  const groups = Array.from(rail.querySelectorAll('.app-rail-group')).map(
    (group) => ({
      label: group.querySelector('.app-rail-group-label')?.textContent ?? '',
      items: within(group as HTMLElement)
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-label') ?? link.textContent),
    }),
  );
  expect(groups).toEqual([
    {
      label: 'Manage & settings',
      items: [
        'Import & backup',
        'Library',
        'Connections & artwork',
        'Access & security',
      ],
    },
    {
      label: 'Inspect archive',
      items: ['Activity', 'Coverage calendar'],
    },
  ]);

  const coverageLink = within(rail).getByRole('link', {
    name: 'Coverage calendar',
  });
  expect(coverageLink).toHaveAccessibleDescription('Full archive');
  expect(coverageLink.querySelector('.app-section-scope')).toHaveTextContent(
    'Full archive',
  );

  for (const name of [
    'Import & backup',
    'Library',
    'Connections & artwork',
    'Access & security',
    'Activity',
  ]) {
    const link = within(rail).getByRole('link', { name });
    expect(link).not.toHaveAttribute('aria-describedby');
    expect(link.querySelector('.app-section-scope')).toBeNull();
  }
});

it('keeps PeriodControl and coverageBanner hidden while stepping across all four Manage & settings sections', async () => {
  const user = userEvent.setup();
  mountApp({
    path: '/?tab=data&section=import',
    responder: (url) => {
      if (url === '/api/archive')
        return {
          ...archivePayload,
          coverage: defaultCoverage,
          catalog: { entities: [] },
        };
      if (url.startsWith('/api/imports')) return { total: 0, imports: [] };
      if (url.startsWith('/api/backups'))
        return { enabled: false, backups: [] };
      if (url.startsWith('/api/exclusions')) return { exclusions: [] };
      if (url.startsWith('/api/track-groups')) return { groups: [] };
      if (url.startsWith('/api/passkeys')) return { passkeys: [] };
      if (url.startsWith('/api/public-page')) return { enabled: false };
      return {};
    },
  });

  await screen.findByRole('heading', { name: 'Add your listening history' });
  const rail = screen.getByRole('navigation', { name: 'Your data sections' });

  const adminSections: [string, string][] = [
    ['Import & backup', 'Add your listening history'],
    ['Library', 'Library management'],
    ['Connections & artwork', 'Spotify connection'],
    ['Access & security', 'Public page'],
  ];

  for (const [linkName, headingName] of adminSections) {
    await user.click(within(rail).getByRole('link', { name: linkName }));
    expect(
      await screen.findByRole('heading', { name: headingName }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^(Period and )?Filters:/i }),
    ).toBeNull();
    expect(document.querySelector('.coverage-banner')).toBeNull();
  }
});
