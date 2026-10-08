import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  waitFor,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ListeningStories } from '../../src/components/ListeningStories';
import type {
  ListeningStories as StoryData,
  StoryValue,
  StoryMonth,
} from '../../src/shared/listening-stories';
vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    item,
    kind,
  }: {
    item: { key: string; name: string };
    kind: string;
  }) => (
    <div role="dialog">
      {kind}: {item.name} ({item.key})
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const value = (key: string, share: number): StoryValue => ({
  key,
  name: key,
  events: share * 100,
  share,
  measured_ms: share * 3600000,
  time_share: share,
});
const month = (
  date: string,
  events: number,
  genres: StoryValue[],
  countries: StoryValue[],
): StoryMonth => ({
  month: date,
  events,
  measured_ms: 3600000,
  measured_events: events,
  active_days: events ? 12 : 0,
  partial: false,
  supported: events > 0,
  artists: events ? [value('A', 0.5), value('B', 0.5)] : [],
  genres,
  genre_artists: {},
  countries,
  genre_coverage: events ? 1 : 0,
  origin_coverage: events ? 1 : 0,
});
const data: StoryData = {
  revision: 'fixture',
  era_names: [],
  mapping_revision: 'test-v1',
  from: '2025-01-01',
  to: '2025-03-31',
  truncated: false,
  rules: ['Synthetic fixture: archive completeness unknown.'],
  months: [
    month('2025-01', 100, [value('Rock', 1)], [value('AR', 1)]),
    month('2025-02', 0, [], []),
    month('2025-03', 100, [value('Jazz', 1)], [value('UY', 1)]),
  ],
  artist_categories: [value('A', 0.5), value('B', 0.5)],
  genre_categories: [value('Rock', 0.5), value('Jazz', 0.5)],
  turning_points: [],
  favorites: [
    {
      kind: 'artist',
      metric: 'events',
      windows: [
        {
          from: '2025-01-01',
          to: '2025-01-28',
          events: 100,
          measured_events: 100,
          measured_ms: 3600000,
          active_days: 12,
          supported: true,
          leaders: ['A', 'B'],
          ranks: [
            {
              ...value('A', 0.5),
              rank: 1,
              first_recorded: '2025-01-01',
              active_days: 8,
            },
            {
              ...value('B', 0.5),
              rank: 1,
              first_recorded: '2025-01-01',
              active_days: 8,
            },
          ],
        },
      ],
      moments: [],
    },
  ],
  origins: {
    entries: [],
    artists: [
      { key: 'A', name: 'A', events: 100, countries: ['AR'] },
      { key: 'B', name: 'B', events: 100, countries: ['UY'] },
    ],
    countries: [
      { ...value('AR', 0.5), artist_count: 1 },
      { ...value('UY', 0.5), artist_count: 1 },
    ],
    unknown_events: 0,
  },
};
const timeline = () =>
  within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
function mount(
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>,
  initialMonth?: string,
) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return fetcher ? fetcher(url, init) : new Response(JSON.stringify(data));
    }),
  );
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <ListeningStories
        active
        query="timezone=UTC&content=music"
        initialMonth={initialMonth}
      />
    </QueryClientProvider>,
  );
  return calls;
}
it('shares one selected calendar month across genres and countries and keeps gap months inspectable', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const origin = screen
    .getByRole('heading', { name: 'Where your soundtrack came from' })
    .closest('section')!;
  expect(
    within(genre).getByRole('heading', { name: '2025-01 · genres' }),
  ).toBeInTheDocument();
  expect(
    within(origin).getByRole('button', { name: /Argentina\s*100%/ }),
  ).toBeInTheDocument();
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(
    within(genre).getByRole('heading', { name: '2025-03 · genres' }),
  ).toBeInTheDocument();
  expect(
    within(origin).getByRole('button', { name: /Uruguay\s*100%/ }),
  ).toBeInTheDocument();
  await user.click(timeline().getByRole('button', { name: 'Previous step' }));
  expect(
    within(genre).getByRole('heading', { name: '2025-02 · genres' }),
  ).toBeInTheDocument();
  expect(within(genre).getAllByText('No records')).toHaveLength(2);
  expect(
    within(origin).queryByRole('button', { name: /Uruguay\s*100%/ }),
  ).not.toBeInTheDocument();
});
it('opens on the month passed as initialMonth', async () => {
  mount(undefined, '2025-02');
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  expect(
    within(genre).getByRole('heading', { name: '2025-02 · genres' }),
  ).toBeInTheDocument();
});
it('preserves favorite ties in the table and opens the selected durable identity', async () => {
  const user = userEvent.setup();
  mount();
  const title = await screen.findByRole('heading', {
    name: 'New favorites & changing loyalties',
  });
  const section = title.closest('section')!;
  const rows = within(section).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getAllByRole('cell')[0]).toHaveTextContent('1');
  expect(within(rows[1]).getAllByRole('cell')[0]).toHaveTextContent('1');
  await user.click(
    within(section).getByRole('button', { name: 'B', exact: true }),
  );
  expect(screen.getByRole('dialog')).toHaveTextContent('artist: B (B)');
});
it('looks up artist geography only on demand and saves only after explicit submission', async () => {
  const user = userEvent.setup();
  const calls = mount(
    async (url) =>
      new Response(
        JSON.stringify(
          url.startsWith('/api/artist-origins/search')
            ? {
                candidates: [
                  {
                    id: 'mbid',
                    name: 'A verified',
                    countries: ['AR'],
                    meaning: 'formation',
                    source_url: 'https://musicbrainz.org/artist/mbid',
                    description: 'Sourced formation country',
                  },
                ],
              }
            : url === '/api/artist-origins'
              ? { ok: true }
              : data,
        ),
      ),
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Add or correct sourced artist geography'));
  await user.selectOptions(screen.getByLabelText('Recorded artist'), 'A');
  expect(calls.some((call) => call.url.includes('/search'))).toBe(false);
  await user.clear(screen.getByLabelText('Public artist search'));
  await user.type(screen.getByLabelText('Public artist search'), 'Artist A');
  await user.click(screen.getByRole('button', { name: 'Search MusicBrainz' }));
  await user.click(
    await screen.findByRole('button', { name: 'Use this candidate' }),
  );
  expect(
    screen.getByLabelText('Country codes (ISO 2, comma separated)'),
  ).toHaveValue('AR');
  expect(calls.some((call) => call.init?.method === 'POST')).toBe(false);
  await user.click(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  );
  await screen.findByText('Artist geography updated.');
  expect(
    JSON.parse(
      calls.find((call) => call.init?.method === 'POST')!.init!.body as string,
    ),
  ).toMatchObject({
    artist_key: 'A',
    countries: ['AR'],
    meaning: 'formation',
    source_url: 'https://musicbrainz.org/artist/mbid',
  });
});

it('discards a late origin lookup candidate when the selected artist has changed', async () => {
  const user = userEvent.setup();
  let resolveLookup!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    resolveLookup = resolve;
  });
  const calls = mount(async (url) =>
    url.startsWith('/api/artist-origins/search')
      ? pending
      : new Response(JSON.stringify(data)),
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Add or correct sourced artist geography'));
  await user.selectOptions(screen.getByLabelText('Recorded artist'), 'A');
  await user.clear(screen.getByLabelText('Public artist search'));
  await user.type(screen.getByLabelText('Public artist search'), 'Artist A');
  await user.click(screen.getByRole('button', { name: 'Search MusicBrainz' }));
  await waitFor(() =>
    expect(calls.some((call) => call.url.includes('q=Artist%20A'))).toBe(true),
  );
  await user.selectOptions(screen.getByLabelText('Recorded artist'), 'B');
  await user.clear(
    screen.getByLabelText('Country codes (ISO 2, comma separated)'),
  );
  await user.type(
    screen.getByLabelText('Country codes (ISO 2, comma separated)'),
    'UY',
  );
  await user.clear(screen.getByLabelText('Public source URL'));
  await user.type(
    screen.getByLabelText('Public source URL'),
    'https://example.org/artist-b',
  );
  await act(async () => {
    resolveLookup(
      new Response(
        JSON.stringify({
          candidates: [
            {
              id: 'late-a',
              name: 'Late A candidate',
              countries: ['AR'],
              meaning: 'formation',
              source_url: 'https://musicbrainz.org/artist/late-a',
              description: 'Artist A metadata',
            },
          ],
        }),
      ),
    );
    await pending;
    // React Query batches its completed mutation notification on the next task.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.getByLabelText('Recorded artist')).toHaveValue('B');
  expect(screen.queryByText('Late A candidate')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Use this candidate' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByLabelText('Country codes (ISO 2, comma separated)'),
  ).toHaveValue('UY');
  expect(screen.getByLabelText('Public source URL')).toHaveValue(
    'https://example.org/artist-b',
  );
  expect(calls.some((call) => call.init?.method === 'POST')).toBe(false);
});

it('keeps stories and selections through a failed refresh and extends the default range when new months arrive', async () => {
  const user = userEvent.setup();
  const query = 'timezone=UTC&content=music';
  let resolve!: (value: Response) => void;
  const pending = () =>
    new Promise<Response>((done) => {
      resolve = done;
    });
  let response = Promise.resolve(new Response(JSON.stringify(data)));
  vi.stubGlobal(
    'fetch',
    vi.fn(() => response),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <ListeningStories active query={query} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(
    screen.getByText('Date range, measures & recording details'),
  );
  await user.selectOptions(screen.getByLabelText('Landscape measure'), 'hours');
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  response = pending();
  act(() => {
    void client.invalidateQueries({ queryKey: ['listening-stories'] });
  });
  await screen.findByText('Updating your listening data…');
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');
  await act(async () => {
    resolve(
      new Response(JSON.stringify({ error: 'Not ready' }), { status: 503 }),
    );
  });
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't update");
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  response = pending();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await act(async () => {
    resolve(
      new Response(
        JSON.stringify({
          ...data,
          revision: 'next',
          months: [...data.months, month('2025-04', 100, [], [])],
        }),
      ),
    );
  });
  await waitFor(() =>
    expect(screen.getByLabelText('Through month')).toHaveValue('3'),
  );
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveAttribute('max', '3');
  response = pending();
  view.rerender(
    <QueryClientProvider client={client}>
      <ListeningStories active query={query + '&range=28d'} />
    </QueryClientProvider>,
  );
  expect(
    screen.getByText('Reading your listening stories…'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: /Your soundtrack/ }),
  ).not.toBeInTheDocument();
  view.unmount();
  client.clear();
});
