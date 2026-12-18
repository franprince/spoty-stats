import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ListeningContext } from '../../src/components/explore/ListeningContext';
import type { ContextPlaces } from '../../src/shared/explore-context';

const query = 'timezone=UTC&range=all&content=all&minimum_ms=0&anchor=latest';
const places: ContextPlaces = {
  selection: 1300,
  eligible: 1200,
  months: [
    {
      month: '2024-11',
      eligible: 700,
      devices: [
        { key: 'android', count: 600 },
        { key: 'other', count: 40 },
      ],
      places: [
        { key: 'AR', count: 650 },
        { key: 'unknown', count: 50 },
      ],
    },
    { month: '2024-12', eligible: 0, devices: [], places: [] },
    {
      month: '2025-01',
      eligible: 500,
      devices: [
        { key: 'android', count: 100 },
        { key: 'web', count: 360 },
      ],
      places: [
        { key: 'AR', count: 150 },
        { key: 'ES', count: 300 },
        { key: 'unknown', count: 50 },
      ],
    },
  ],
  devices: {
    supplied: 1100,
    families: [
      {
        key: 'android',
        name: 'Android',
        events: 700,
        days: 40,
        first_day: '2024-11-02',
        last_day: '2025-01-20',
      },
      {
        key: 'web',
        name: 'Web player',
        events: 360,
        days: 12,
        first_day: '2025-01-03',
        last_day: '2025-01-30',
      },
      {
        key: 'other',
        name: 'Other',
        events: 40,
        days: 1,
        first_day: '2024-11-09',
        last_day: '2024-11-09',
      },
    ],
    raw: [
      {
        name: 'Android OS 11 API 30 (samsung, SM-G991B)',
        family: 'android',
        count: 700,
      },
      {
        name: 'web_player windows 10;chrome 96.0.4664.110;desktop',
        family: 'web',
        count: 360,
      },
      { name: 'mystery device 9000', family: 'other', count: 30 },
    ],
    raw_more: { values: 4, events: 10 },
  },
  places: {
    known: 1100,
    placeholder: 60,
    missing: 40,
    unrecognized: 0,
    countries: [
      {
        key: 'AR',
        name: 'Argentina',
        events: 800,
        days: 45,
        first_day: '2024-11-02',
        last_day: '2025-01-12',
      },
      {
        key: 'ES',
        name: 'Spain',
        events: 300,
        days: 14,
        first_day: '2025-01-13',
        last_day: '2025-01-30',
      },
      {
        key: 'unknown',
        name: 'Unknown',
        events: 100,
        days: 30,
        first_day: '2024-11-03',
        last_day: '2025-01-29',
      },
    ],
  },
};

function mount(body: ContextPlaces) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      requests.push(input);
      const view = new URL(input, 'http://local').searchParams.get('view');
      return new Response(
        JSON.stringify(
          view === 'places' ? body : { eligible: body.eligible, fields: {} },
        ),
        { status: 200 },
      );
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ListeningContext active query={query} />
    </QueryClientProvider>,
  );
  return requests;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows device families and connection countries with their denominators and evidence', async () => {
  const user = userEvent.setup();
  const requests = mount(places);
  await user.click(
    await screen.findByRole('button', { name: 'Places and devices' }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'Places and devices over time',
    }),
  ).toBeInTheDocument();
  expect(requests.at(-1)).toContain('view=places');
  expect(
    screen.getByText(/100 more counted events come from sources/),
  ).toBeInTheDocument();

  const devices = screen.getByRole('region', { name: 'Devices' });
  expect(
    within(devices).getByText('1,100 of 1,200 extended-export events'),
  ).toBeInTheDocument();
  expect(
    within(devices).getByText(/counted as Other, never guessed/),
  ).toBeInTheDocument();
  const families = within(devices).getByRole('list', {
    name: 'Device families in this selection',
  });
  const android = within(families).getByText('Android').closest('li')!;
  expect(android).toHaveTextContent('700 events on 40 recorded days');
  expect(android).toHaveTextContent(
    'First recorded Nov 2, 2024 · last recorded Jan 20, 2025',
  );
  expect(within(families).getByText('Other').closest('li')).toHaveTextContent(
    '40 events on 1 recorded day',
  );
  const deviceMonths = within(devices).getByRole('group', {
    name: 'Events per device family by local month',
  });
  // The latest year is open; each month names every part and what is missing.
  expect(
    within(deviceMonths).getByText('Jan 2025').closest('li'),
  ).toHaveTextContent(
    '500 events' + 'Android 100 · Web player 360 · 40 without a platform',
  );
  expect(
    within(deviceMonths).getByText('2024').closest('summary'),
  ).toHaveTextContent(
    '700 events' + 'Android 600 · Other 40 · 60 without a platform',
  );
  expect(
    within(deviceMonths).getByText('Dec 2024').closest('li'),
  ).toHaveTextContent('0 events' + 'No extended-export events recorded');
  const evidence = within(devices).getByRole('table', {
    name: 'Raw platform values in this selection and the family each is counted as',
  });
  const mystery = within(evidence)
    .getByText('mystery device 9000')
    .closest('tr')!;
  expect(within(mystery).getByText('Other')).toBeInTheDocument();
  expect(
    within(evidence).getByText('4 less common values').closest('tr'),
  ).toHaveTextContent('10');
  expect(
    within(devices).getByText(/3 most common of 7 values/),
  ).toBeInTheDocument();

  const region = screen.getByRole('region', { name: 'Places' });
  expect(
    within(region).getByText(
      'This is the connection country reported by the export. A VPN or roaming can make it differ from where you were.',
    ),
  ).toBeInTheDocument();
  expect(
    within(region).getByText('1,100 of 1,200 extended-export events'),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(
      /100 events are Unknown \(60 with the export’s ZZ placeholder, 40 with no value\)\. They stay in every total\./,
    ),
  ).toBeInTheDocument();
  const countries = within(region).getByRole('list', {
    name: 'Connection countries in this selection',
  });
  expect(within(countries).getByText('Spain').closest('li')).toHaveTextContent(
    '300 events on 14 recorded days' +
      'First recorded Jan 13, 2025 · last recorded Jan 30, 2025',
  );
  expect(within(countries).getByText('Unknown')).toBeInTheDocument();
  const placeMonths = within(region).getByRole('group', {
    name: 'Events per connection country by local month',
  });
  expect(
    within(placeMonths).getByText('Jan 2025').closest('li'),
  ).toHaveTextContent('Argentina 150 · Spain 300 · Unknown 50');
});

it('opens an earlier year to read its months', async () => {
  const user = userEvent.setup();
  mount(places);
  await user.click(
    await screen.findByRole('button', { name: 'Places and devices' }),
  );
  const months = await screen.findByRole('group', {
    name: 'Events per connection country by local month',
  });
  const earlier = within(months).getByText('2024').closest('details')!;
  expect(earlier).not.toHaveAttribute('open');
  expect(within(months).getByText('2025').closest('details')).toHaveAttribute(
    'open',
  );
  await user.click(within(months).getByText('2024'));
  expect(earlier).toHaveAttribute('open');
  expect(within(earlier).getByText('Nov 2024').closest('li')).toHaveTextContent(
    'Argentina 650 · Unknown 50',
  );
});

it('explains an archive without extended rows instead of drawing empty charts', async () => {
  const user = userEvent.setup();
  mount({
    selection: 25,
    eligible: 0,
    months: [],
    devices: {
      supplied: 0,
      families: [],
      raw: [],
      raw_more: { values: 0, events: 0 },
    },
    places: {
      known: 0,
      placeholder: 0,
      missing: 0,
      unrecognized: 0,
      countries: [],
    },
  });
  await user.click(
    await screen.findByRole('button', { name: 'Places and devices' }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'No extended-export events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Only extended streaming-history exports record a platform and a connection country/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/25 more counted events come from sources/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Devices' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Places' }),
  ).not.toBeInTheDocument();
});

it('offers one-click filter recovery in Places and devices when narrowed to zero eligible events', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const view = new URL(input, 'http://local').searchParams.get('view');
      const body =
        view === 'places'
          ? {
              selection: 0,
              eligible: 0,
              months: [],
              devices: {
                supplied: 0,
                families: [],
                raw: [],
                raw_more: { values: 0, events: 0 },
              },
              places: {
                known: 0,
                placeholder: 0,
                missing: 0,
                unrecognized: 0,
                countries: [],
              },
            }
          : { eligible: 0, fields: {} };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ListeningContext
        active
        query="timezone=UTC&range=28d&content=music&minimum_ms=0&anchor=latest"
        archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
        onAllHistory={onAllHistory}
        onResetFilters={onResetFilters}
      />
    </QueryClientProvider>,
  );

  await user.click(
    await screen.findByRole('button', { name: 'Places and devices' }),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));

  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
});
