import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { YourData } from '../../src/components/YourData';
import { report } from './fixtures/report';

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
  cleanup();
  vi.unstubAllGlobals();
});
const mount = (section: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const body = input.startsWith('/api/explore/coverage')
        ? { first: null, last: null, year: null, days: [], yearSummaries: [] }
        : input.startsWith('/api/imports')
          ? { total: 0, imports: [] }
          : {};
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <YourData
        section={section}
        query="timezone=UTC"
        timezone="UTC"
        report={report}
        onSection={vi.fn()}
      />
    </QueryClientProvider>,
  );
};

it('shows one archive group per tab', async () => {
  mount('library');
  expect(
    screen.getByRole('navigation', { name: 'Your data sections' }),
  ).toBeInTheDocument();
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
    screen.getByRole('button', { name: 'Coverage calendar' }),
  ).toHaveAttribute('aria-current', 'page');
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
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  const view = (section: string) => (
    <QueryClientProvider client={client}>
      <YourData
        section={section}
        query="timezone=UTC"
        timezone="UTC"
        archive={{ first_day: '2026-09-01', last_day: '2026-09-25' }}
        archiveSettled
        onSection={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view('import'));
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

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <YourData
        section="coverage"
        query="timezone=UTC"
        timezone="UTC"
        archive={{ first_day: '2026-09-01', last_day: '2026-09-25' }}
        archiveSettled
        onSection={vi.fn()}
      />
    </QueryClientProvider>,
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
