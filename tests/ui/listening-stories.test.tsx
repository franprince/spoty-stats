import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  waitFor,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import type { QueryClient } from '@tanstack/react-query';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import { ListeningStories } from '../../src/components/ListeningStories';
import { identityColor } from '../../src/components/motion/identityColor';
import type {
  ListeningStories as StoryData,
  ListeningStoriesOrigins,
  StoryValue,
  StoryMonth,
} from '../../src/shared/listening-stories';
import type { FavoriteTimelinePart } from '../../src/shared/listening-stories-favorites';
import { stubObserver, stubResizeObserver } from './fixtures/observer';
import { renderWithQuery } from './fixtures/query-harness';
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
  genre_coverage: events ? 1 : 0,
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
    month('2025-01', 100, [value('Rock', 1)]),
    month('2025-02', 0, []),
    month('2025-03', 100, [value('Jazz', 1)]),
  ],
  artist_categories: [value('A', 0.5), value('B', 0.5)],
  genre_categories: [value('Rock', 0.5), value('Jazz', 0.5)],
  turning_points: [],
};
const originsData: ListeningStoriesOrigins = {
  months: [
    { month: '2025-01', countries: [value('AR', 1)], origin_coverage: 1 },
    { month: '2025-02', countries: [], origin_coverage: 0 },
    { month: '2025-03', countries: [value('UY', 1)], origin_coverage: 1 },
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
/** One weekly 28-day window per entry; A and B stay tied for the lead. */
const favoritesPart = (
  kind: 'artist' | 'track' = 'artist',
  metric: 'events' | 'hours' = 'events',
  weeks = 1,
): FavoriteTimelinePart => ({
  kind,
  metric,
  entities: [
    ['A', kind === 'artist' ? 'A' : 'A song', '2025-01-01'],
    ['B', kind === 'artist' ? 'B' : 'B song', '2025-01-01'],
  ],
  windows: Array.from({ length: weeks }, (_, week) => ({
    to: new Date(Date.UTC(2025, 0, 28 + week * 7)).toISOString().slice(0, 10),
    events: 100,
    measured_events: 100,
    measured_ms: 3600000,
    active_days: 12,
    supported: true,
    ranks: [
      [0, 50, 1800000, 8],
      [1, 50, 1800000, 8],
    ],
  })),
  moments: [],
  media: {},
});
const favoritesUrl = '/api/listening-stories/favorites?';
const originsUrl = '/api/listening-stories/origins?';
const genreArtistsUrl = '/api/listening-stories/genre-artists?';
const favoritesAnswer = (url: string) => {
  const params = new URL(url, 'http://local').searchParams;
  return new Response(
    JSON.stringify(
      favoritesPart(
        params.get('kind') as 'artist' | 'track',
        params.get('metric') as 'events' | 'hours',
      ),
    ),
  );
};
const timeline = () =>
  within(
    screen
      .getByRole('slider', { name: 'Shared era timeline' })
      .closest('.story-controls')! as HTMLElement,
  );
let lastClient: QueryClient | undefined;
function mount(
  fetcher?: (url: string, init?: RequestInit) => Promise<Response>,
  initialMonth?: string,
) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.startsWith(favoritesUrl)) return favoritesAnswer(url);
      if (url.startsWith(originsUrl))
        return fetcher
          ? fetcher(url, init)
          : new Response(JSON.stringify(originsData));
      return fetcher ? fetcher(url, init) : new Response(JSON.stringify(data));
    }),
  );
  const { client } = renderWithQuery(
    <ListeningStories
      active
      query="timezone=UTC&content=music"
      initialMonth={initialMonth}
    />,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );
  lastClient = client;
  return calls;
}
it('shares one selected calendar month across genres and countries and keeps gap months inspectable', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  await user.click(within(genre).getByText('Genre ranks & attribution'));
  await user.click(screen.getByText('Your music around the world'));
  const origin = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;
  expect(
    within(genre).getByRole('heading', { name: 'Jan 2025 · genres' }),
  ).toBeInTheDocument();
  expect(
    within(origin).getByRole('button', { name: /Argentina\s*100%/ }),
  ).toBeInTheDocument();
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(
    within(genre).getByRole('heading', { name: 'Mar 2025 · genres' }),
  ).toBeInTheDocument();
  expect(
    within(origin).getByRole('button', { name: /Uruguay\s*100%/ }),
  ).toBeInTheDocument();
  await user.click(timeline().getByRole('button', { name: 'Previous step' }));
  expect(
    within(genre).getByRole('heading', { name: 'Feb 2025 · genres' }),
  ).toBeInTheDocument();
  await user.click(within(genre).getByText(/^Monthly values/));
  expect(within(genre).getAllByText('No records')).toHaveLength(2);
  expect(
    within(origin).queryByRole('button', { name: /Uruguay\s*100%/ }),
  ).not.toBeInTheDocument();
});
it('opens on the month passed as initialMonth', async () => {
  const user = userEvent.setup();
  mount(undefined, '2025-02');
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  await user.click(within(genre).getByText('Genre ranks & attribution'));
  expect(
    within(genre).getByRole('heading', { name: 'Feb 2025 · genres' }),
  ).toBeInTheDocument();
  const scene = document.querySelector('.month-cover-scene')!;
  expect(scene.querySelector('.month-empty-record')).toBeInTheDocument();
  expect(document.querySelector('.month-spotlight')).not.toBeInTheDocument();
});
it('places .month-spotlight as a sibling outside .month-cover-scene', async () => {
  mount(undefined, '2025-01');
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const column = document.querySelector('.month-cover-column')!;
  const scene = column.querySelector('.month-cover-scene')!;
  const spotlight = column.querySelector('.month-spotlight')!;
  expect(scene).toBeInTheDocument();
  expect(spotlight).toBeInTheDocument();
  expect(scene.contains(spotlight)).toBe(false);
  expect(spotlight.parentElement).toBe(column);
  expect(scene.parentElement).toBe(column);
});
it('keeps the full-size scene and sets the caption in flow below it', () => {
  const css = readFileSync(
    'src/components/listening-stories.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  const spotlight = css.match(/ \.month-spotlight \{([^}]*)\}/)![1];
  expect(spotlight).not.toMatch(/position: absolute/);
  const scenes = [...css.matchAll(/ \.month-cover-scene \{([^}]*)\}/g)].map(
    (match) => match[1],
  );
  expect(scenes.map((rule) => rule.match(/height: (\d+)px/)?.[1])).toEqual([
    '375',
    '365',
    '335',
  ]);
  expect(scenes[0]).not.toContain('width');
});
it('preserves favorite ties in the table and opens the selected durable identity', async () => {
  const user = userEvent.setup();
  mount();
  const title = await screen.findByRole('heading', {
    name: 'New favorites & changing loyalties',
  });
  const section = title.closest('section')!;
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );
  const rows = within(section).getAllByRole('row').slice(1);
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getAllByRole('cell')[0]).toHaveTextContent('1');
  expect(within(rows[1]).getAllByRole('cell')[0]).toHaveTextContent('1');
  await user.click(
    within(section).getByRole('button', { name: 'B', exact: true }),
  );
  await waitFor(() =>
    expect(screen.getByRole('dialog')).toHaveTextContent('artist: B (B)'),
  );
});
it('looks up artist geography only on demand and saves only after explicit submission', async () => {
  const user = userEvent.setup();
  const calls = mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(originsData));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 2,
          archive_total: 2,
          artists: [
            { key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 },
            { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
          ],
        }),
      );
    }
    if (url.startsWith('/api/artist-origins/search')) {
      return new Response(
        JSON.stringify({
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
        }),
      );
    }
    if (url === '/api/artist-origins') {
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(data));
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  const artistBox = screen.getByRole('combobox', { name: /Archive artist/ });
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  expect(calls.some((call) => call.url.includes('/search'))).toBe(false);
  await user.clear(screen.getByLabelText('Public artist search'));
  await user.type(screen.getByLabelText('Public artist search'), 'Artist A');
  await user.click(screen.getByRole('button', { name: 'Search MusicBrainz' }));
  await user.click(
    await screen.findByRole('button', { name: 'Use this candidate' }),
  );
  expect(screen.getByText('Argentina (AR)')).toBeInTheDocument();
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
  const calls = mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(originsData));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 2,
          archive_total: 2,
          artists: [
            { key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 },
            { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
          ],
        }),
      );
    }
    if (url.startsWith('/api/artist-origins/search')) return pending;
    return new Response(JSON.stringify(data));
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  const artistBox = screen.getByRole('combobox', { name: /Archive artist/ });
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  await user.clear(screen.getByLabelText('Public artist search'));
  await user.type(screen.getByLabelText('Public artist search'), 'Artist A');
  await user.click(screen.getByRole('button', { name: 'Search MusicBrainz' }));
  await waitFor(() =>
    expect(calls.some((call) => call.url.includes('q=Artist%20A'))).toBe(true),
  );
  await user.clear(artistBox);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^B · / }));
  const countryBox = screen.getByRole('combobox', { name: /Countries/ });
  await user.type(countryBox, 'Uruguay');
  await user.click(screen.getByRole('option', { name: 'Uruguay (UY)' }));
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
  expect(artistBox).toHaveValue('B');
  expect(screen.queryByText('Late A candidate')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Use this candidate' }),
  ).not.toBeInTheDocument();
  expect(screen.getByText('Uruguay (UY)')).toBeInTheDocument();
  expect(screen.getByLabelText('Public source URL')).toHaveValue(
    'https://example.org/artist-b',
  );
  expect(calls.some((call) => call.init?.method === 'POST')).toBe(false);
});

it('preloads a searched artist’s saved countries as chips in the origin editor', async () => {
  const user = userEvent.setup();
  const sourcedOrigins: ListeningStoriesOrigins = {
    ...originsData,
    origins: {
      ...originsData.origins,
      entries: [
        {
          artist_key: 'A',
          countries: ['AR', 'ES'],
          meaning: 'origin',
          source_url: 'https://musicbrainz.org/artist/a',
          note: 'Dual heritage',
          updated_at: '2025-01-01T00:00:00Z',
        },
      ],
    },
  };
  mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(sourcedOrigins));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 1,
          archive_total: 2,
          artists: [
            {
              key: 'A',
              name: 'A',
              count: 100,
              ms: 3600000,
              rank: 1,
              origin: sourcedOrigins.origins.entries[0],
            },
          ],
        }),
      );
    }
    return new Response(JSON.stringify(data));
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  const originSection = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;
  // Contributor rows stay as on main: no per-row edit control.
  await user.click(
    within(originSection).getByRole('button', { name: /Argentina\s*100%/ }),
  );
  expect(
    within(originSection).queryByRole('button', { name: /Edit origin/ }),
  ).toBeNull();
  await user.click(
    within(originSection).getByText('Add or correct sourced artist geography'),
  );
  await user.click(screen.getByRole('combobox', { name: /Archive artist/ }));
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  expect(screen.getByText('Argentina (AR)')).toBeInTheDocument();
  expect(screen.getByText('Spain (ES)')).toBeInTheDocument();
  expect(screen.getByLabelText('Public source URL')).toHaveValue(
    'https://musicbrainz.org/artist/a',
  );
  await user.click(screen.getByRole('button', { name: 'Remove Spain' }));
  expect(screen.queryByText('Spain (ES)')).not.toBeInTheDocument();
  expect(screen.getByText('Argentina (AR)')).toBeInTheDocument();
});

it('searches artists ranked past 500 and supports keyboard navigation on both comboboxes', async () => {
  const user = userEvent.setup();
  const calls = mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(originsData));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      const q = new URL(url, 'http://local').searchParams.get('q') || '';
      const artists = q.toLowerCase().includes('nathaniel')
        ? [
            {
              key: 'nathaniel rateliff',
              name: 'Nathaniel Rateliff',
              count: 6,
              ms: 720000,
              rank: 1124,
            },
          ]
        : [
            { key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 },
            { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
          ];
      return new Response(
        JSON.stringify({
          total: artists.length,
          archive_total: 1840,
          artists,
        }),
      );
    }
    if (url === '/api/artist-origins') {
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(data));
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  const artistBox = screen.getByRole('combobox', { name: /Archive artist/ });
  await user.type(artistBox, 'Nathaniel');
  const deepOption = await screen.findByRole('option', {
    name: /Nathaniel Rateliff · 6 events · Rank #1,124/,
  });
  expect(deepOption).toBeInTheDocument();
  await user.keyboard('{Enter}');
  expect(artistBox).toHaveValue('Nathaniel Rateliff');
  expect(screen.queryByRole('listbox', { name: 'Archive artists' })).toBeNull();

  const countryBox = screen.getByRole('combobox', { name: /Countries/ });
  await user.type(countryBox, 'United');
  await user.keyboard('{ArrowDown}{ArrowUp}{Enter}');
  const chips = document.querySelectorAll('.story-country-chip');
  expect(chips).toHaveLength(1);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox', { name: 'Countries' })).toBeNull();

  await user.type(
    screen.getByLabelText('Public source URL'),
    'https://example.org/nathaniel',
  );
  await user.click(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  );
  await screen.findByText('Artist geography updated.');
  const post = JSON.parse(
    calls.find((call) => call.init?.method === 'POST')!.init!.body as string,
  );
  expect(post.artist_key).toBe('nathaniel rateliff');
  expect(post.countries).toHaveLength(1);
  expect(post.countries[0]).toMatch(/^[A-Z]{2}$/);
});

const artistSearchAnswer = (url: string) =>
  url.startsWith('/api/artist-origins/artists')
    ? new Response(
        JSON.stringify({
          total: 2,
          archive_total: 2,
          artists: [
            { key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 },
            { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
          ],
        }),
      )
    : url.startsWith(originsUrl)
      ? new Response(JSON.stringify(originsData))
      : new Response(JSON.stringify(data));
async function openOriginEditor(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  return screen.getByRole('combobox', { name: /Archive artist/ });
}

it('floats both origin pickers as keyboard comboboxes that close on Escape and Tab', async () => {
  const user = userEvent.setup();
  mount(async (url) => artistSearchAnswer(url));
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  const list = await screen.findByRole('listbox', { name: 'Archive artists' });
  await screen.findByRole('option', { name: /^A · / });
  // The popup lives inside the positioned field wrapper and floats over the form.
  expect(list.parentElement).toHaveClass('story-combobox');
  const css = readFileSync(
    'src/components/listening-stories.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  const popup = css.match(/ \.story-combobox-list \{([^}]*)\}/)![1];
  expect(popup).toMatch(/position: absolute/);
  expect(popup).toMatch(/top: calc\(100% \+ var\(--space-4\)\)/);
  expect(popup).toMatch(/z-index: \d+/);
  expect(popup).toMatch(/max-height: 18rem/);
  expect(popup).toMatch(/overflow-y: auto/);
  expect(
    css.match(/ \.story-combobox, \.story-country-picker \{([^}]*)\}/)![1],
  ).toMatch(/position: relative/);

  // Options stay out of the Tab order; the active one is the selected one.
  const options = within(list).getAllByRole('option');
  for (const option of options) expect(option).not.toHaveAttribute('tabindex');
  expect(options[0]).toHaveAttribute('aria-selected', 'true');
  expect(options[1]).toHaveAttribute('aria-selected', 'false');
  await user.keyboard('{ArrowDown}');
  expect(options[0]).toHaveAttribute('aria-selected', 'false');
  expect(options[1]).toHaveAttribute('aria-selected', 'true');
  expect(artistBox).toHaveAttribute('aria-activedescendant', options[1].id);

  // Escape closes the popup and is consumed there.
  let escapeDefaultPrevented = false;
  const watchEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') escapeDefaultPrevented = event.defaultPrevented;
  };
  document.addEventListener('keydown', watchEscape);
  await user.keyboard('{Escape}');
  document.removeEventListener('keydown', watchEscape);
  expect(escapeDefaultPrevented).toBe(true);
  expect(screen.queryByRole('listbox', { name: 'Archive artists' })).toBeNull();
  expect(artistBox).toHaveFocus();
  expect(artistBox).toHaveAttribute('aria-expanded', 'false');

  // Tab leaves the field and closes the popup.
  await user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('listbox', { name: 'Archive artists' }),
  ).toBeInTheDocument();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(artistBox).toHaveValue('B');
  await user.click(artistBox);
  expect(
    screen.getByRole('listbox', { name: 'Archive artists' }),
  ).toBeInTheDocument();
  await user.tab();
  expect(artistBox).not.toHaveFocus();
  expect(screen.queryByRole('listbox', { name: 'Archive artists' })).toBeNull();

  const countryBox = screen.getByRole('combobox', { name: /Countries/ });
  await user.click(countryBox);
  const countries = screen.getByRole('listbox', { name: 'Countries' });
  expect(countries.parentElement).toHaveClass('story-country-picker');
  const countryOptions = within(countries).getAllByRole('option');
  expect(countryOptions[0]).toHaveAttribute('aria-selected', 'true');
  for (const option of countryOptions)
    expect(option).not.toHaveAttribute('tabindex');
  await user.keyboard('{ArrowDown}');
  expect(countryOptions[1]).toHaveAttribute('aria-selected', 'true');
  expect(countryOptions[0]).toHaveAttribute('aria-selected', 'false');
  // Shift+Tab moves inside the picker (to the chips) and still closes it.
  await user.keyboard('{Enter}');
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: /^Remove / })).toHaveFocus();
  expect(screen.queryByRole('listbox', { name: 'Countries' })).toBeNull();
});

it('keeps keyboard focus on the country field when the tenth country fills the picker', async () => {
  const user = userEvent.setup();
  const calls = mount(async (url) => artistSearchAnswer(url));
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  // A complete form, so a stray Enter could really submit it.
  await user.type(
    screen.getByLabelText('Public source URL'),
    'https://example.org/a',
  );
  const countryBox = screen.getByRole('combobox', { name: /Countries/ });
  await user.click(countryBox);
  for (let added = 0; added < 10; added++) await user.keyboard('{Enter}');
  expect(document.querySelectorAll('.story-country-chip')).toHaveLength(10);
  // Still focused and reachable, but it refuses an eleventh country.
  expect(countryBox).toHaveFocus();
  expect(countryBox).not.toBeDisabled();
  expect(countryBox).toHaveAttribute('aria-disabled', 'true');
  expect(countryBox).toHaveAttribute(
    'placeholder',
    'Maximum of 10 countries selected',
  );
  // An eleventh Enter neither adds a country nor submits the form.
  await user.keyboard('{Enter}');
  expect(countryBox).toHaveFocus();
  expect(document.querySelectorAll('.story-country-chip')).toHaveLength(10);
  expect(calls.some((call) => call.init?.method === 'POST')).toBe(false);
  await user.keyboard('x');
  expect(countryBox).toHaveValue('');
  const list = screen.getByRole('listbox', { name: 'Countries' });
  expect(within(list).queryAllByRole('option')).toHaveLength(0);
  expect(list).toHaveTextContent(
    'Maximum of 10 countries selected. Remove one to add another.',
  );
  // Backspace still removes the last chip and re-enables adding.
  await user.keyboard('{Backspace}');
  expect(document.querySelectorAll('.story-country-chip')).toHaveLength(9);
  expect(countryBox).toHaveFocus();
  expect(countryBox).not.toHaveAttribute('aria-disabled');
  await user.keyboard('Uru');
  expect(countryBox).toHaveValue('Uru');
  await user.keyboard('{Enter}');
  expect(screen.getByText('Uruguay (UY)')).toBeInTheDocument();
  expect(countryBox).toHaveFocus();
});

it('picks only an artist matching the typed text while the archive search catches up', async () => {
  const user = userEvent.setup();
  mount(async (url) =>
    url.startsWith('/api/artist-origins/artists') &&
    new URL(url, 'http://local').searchParams.has('q')
      ? new Promise<Response>(() => {})
      : artistSearchAnswer(url),
  );
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await screen.findByRole('option', { name: /^A · / });
  await user.keyboard('B');
  const list = screen.getByRole('listbox', { name: 'Archive artists' });
  expect(within(list).getAllByRole('option')).toHaveLength(1);
  expect(list).toHaveTextContent('Searching music archive…');
  await user.keyboard('{Enter}');
  expect(artistBox).toHaveValue('B');
  await user.clear(artistBox);
  await user.keyboard('zz{Enter}');
  expect(artistBox).toHaveValue('zz');
  expect(screen.queryByLabelText('Public source URL')).not.toBeInTheDocument();
});

it('resets a sourced artist to Unknown using live origin state and disables Reset to Unknown', async () => {
  const user = userEvent.setup();
  let savedEntry: ListeningStoriesOrigins['origins']['entries'][number] | null =
    {
      artist_key: 'A',
      countries: ['AR', 'ES'],
      meaning: 'formation',
      source_url: 'https://musicbrainz.org/artist/a',
      note: 'Dual heritage',
      updated_at: '2025-01-01T00:00:00Z',
    };
  const calls = mount(async (url, init) => {
    if (url === '/api/artist-origins' && init?.method === 'DELETE') {
      savedEntry = null;
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url.startsWith(originsUrl)) {
      return new Response(
        JSON.stringify({
          ...originsData,
          origins: {
            ...originsData.origins,
            entries: savedEntry ? [savedEntry] : [],
          },
        }),
      );
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 1,
          archive_total: 2,
          artists: [
            {
              key: 'A',
              name: 'A',
              count: 100,
              ms: 3600000,
              rank: 1,
              // Intentionally include a stale snapshot to verify live originByArtist wins.
              origin: {
                artist_key: 'A',
                countries: ['AR', 'ES'],
                meaning: 'formation',
                source_url: 'https://musicbrainz.org/artist/a',
                note: 'Dual heritage',
                updated_at: '2025-01-01T00:00:00Z',
              },
            },
          ],
        }),
      );
    }
    return new Response(JSON.stringify(data));
  });

  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));

  expect(screen.getByText('Argentina (AR)')).toBeInTheDocument();
  expect(screen.getByText('Spain (ES)')).toBeInTheDocument();
  expect(screen.getByLabelText('Country meaning')).toHaveValue('formation');
  expect(screen.getByLabelText('Public source URL')).toHaveValue(
    'https://musicbrainz.org/artist/a',
  );
  expect(screen.getByLabelText('Source note')).toHaveValue('Dual heritage');

  const resetButton = screen.getByRole('button', { name: 'Reset to Unknown' });
  expect(resetButton).toBeEnabled();
  await user.click(resetButton);

  await screen.findByText('Artist geography reset to Unknown.');
  const deleteCall = calls.find((call) => call.init?.method === 'DELETE');
  expect(deleteCall).toBeDefined();
  expect(JSON.parse(deleteCall!.init!.body as string)).toEqual({
    artist_key: 'A',
  });
  expect(document.querySelectorAll('.story-country-chip')).toHaveLength(0);
  expect(screen.getByLabelText('Country meaning')).toHaveValue('origin');
  expect(screen.getByLabelText('Public source URL')).toHaveValue('');
  expect(screen.getByLabelText('Source note')).toHaveValue('');
  // Reset disables itself, so focus moves on to the country field.
  expect(screen.getByRole('combobox', { name: /Countries/ })).toHaveFocus();
  await waitFor(() => expect(resetButton).toBeDisabled());

  // Combobox option badge also reflects the live deleted state.
  await user.click(artistBox);
  const option = await screen.findByRole('option', { name: /^A · / });
  expect(within(option).getByText('Not sourced')).toBeInTheDocument();
});

it('clears stale origin status and error alerts on edits, candidate selection, and empty-country validation', async () => {
  const user = userEvent.setup();
  let failPost = false;
  let failDelete = false;
  const savedEntry: ListeningStoriesOrigins['origins']['entries'][number] = {
    artist_key: 'A',
    countries: ['AR'],
    meaning: 'formation',
    source_url: 'https://musicbrainz.org/artist/a',
    note: 'Initial note',
    updated_at: '2025-01-01T00:00:00Z',
  };
  mount(async (url, init) => {
    if (url === '/api/artist-origins' && init?.method === 'POST') {
      if (failPost) {
        return new Response(JSON.stringify({ error: 'Save failed' }), {
          status: 500,
        });
      }
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url === '/api/artist-origins' && init?.method === 'DELETE') {
      if (failDelete) {
        return new Response(JSON.stringify({ error: 'Reset failed' }), {
          status: 500,
        });
      }
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url.startsWith('/api/artist-origins/search')) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              id: 'mbid',
              name: 'A verified',
              countries: ['ES'],
              meaning: 'origin',
              source_url: 'https://musicbrainz.org/artist/mbid',
              description: 'Candidate description',
            },
          ],
        }),
      );
    }
    if (url.startsWith(originsUrl)) {
      return new Response(
        JSON.stringify({
          ...originsData,
          origins: {
            ...originsData.origins,
            entries: [savedEntry],
          },
        }),
      );
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 1,
          archive_total: 2,
          artists: [
            {
              key: 'A',
              name: 'A',
              count: 100,
              ms: 3600000,
              rank: 1,
              origin: savedEntry,
            },
          ],
        }),
      );
    }
    return new Response(JSON.stringify(data));
  });

  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));

  const saveButton = () =>
    screen.getByRole('button', { name: 'Save sourced geography' });

  // Editing Source note clears a prior success status.
  await user.click(saveButton());
  await screen.findByText('Artist geography updated.');
  await user.type(screen.getByLabelText('Source note'), ' updated');
  expect(
    screen.queryByText('Artist geography updated.'),
  ).not.toBeInTheDocument();

  // Editing Public source URL clears a prior success status.
  await user.click(saveButton());
  await screen.findByText('Artist geography updated.');
  await user.type(screen.getByLabelText('Public source URL'), '/v2');
  expect(
    screen.queryByText('Artist geography updated.'),
  ).not.toBeInTheDocument();

  // Changing Country meaning clears a prior success status.
  await user.click(saveButton());
  await screen.findByText('Artist geography updated.');
  await user.selectOptions(
    screen.getByLabelText('Country meaning'),
    'birthplace',
  );
  expect(
    screen.queryByText('Artist geography updated.'),
  ).not.toBeInTheDocument();

  // Selecting a MusicBrainz candidate clears a prior error alert.
  failPost = true;
  await user.click(saveButton());
  await screen.findByText('Save failed');
  await user.type(screen.getByLabelText('Public artist search'), ' verified');
  await user.click(screen.getByRole('button', { name: 'Search MusicBrainz' }));
  await user.click(
    await screen.findByRole('button', { name: 'Use this candidate' }),
  );
  expect(screen.queryByText('Save failed')).not.toBeInTheDocument();

  // Removing a country chip clears a prior error alert.
  await user.click(saveButton());
  await screen.findByText('Save failed');
  await user.click(screen.getByRole('button', { name: 'Remove Spain' }));
  expect(screen.queryByText('Save failed')).not.toBeInTheDocument();

  // Empty-country validation clears a prior mutation error alert.
  failDelete = true;
  await user.click(screen.getByRole('button', { name: 'Reset to Unknown' }));
  await screen.findByText('Reset failed');
  await user.click(saveButton());
  await screen.findByText('Choose at least one country.');
  expect(screen.queryByText('Reset failed')).not.toBeInTheDocument();
});

it('shows action-specific pending button labels while saving or resetting artist geography', async () => {
  const user = userEvent.setup();
  let resolvePost!: (response: Response) => void;
  let resolveDelete!: (response: Response) => void;
  let savedEntry: ListeningStoriesOrigins['origins']['entries'][number] | null =
    {
      artist_key: 'A',
      countries: ['AR'],
      meaning: 'formation',
      source_url: 'https://musicbrainz.org/artist/a',
      note: 'Initial note',
      updated_at: '2025-01-01T00:00:00Z',
    };
  mount(async (url, init) => {
    if (url === '/api/artist-origins' && init?.method === 'POST') {
      return new Promise<Response>((resolve) => {
        resolvePost = resolve;
      });
    }
    if (url === '/api/artist-origins' && init?.method === 'DELETE') {
      return new Promise<Response>((resolve) => {
        resolveDelete = (response) => {
          savedEntry = null;
          resolve(response);
        };
      });
    }
    if (url.startsWith(originsUrl)) {
      return new Response(
        JSON.stringify({
          ...originsData,
          origins: {
            ...originsData.origins,
            entries: savedEntry ? [savedEntry] : [],
          },
        }),
      );
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 1,
          archive_total: 2,
          artists: [
            {
              key: 'A',
              name: 'A',
              count: 100,
              ms: 3600000,
              rank: 1,
              origin: savedEntry,
            },
          ],
        }),
      );
    }
    return new Response(JSON.stringify(data));
  });

  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));

  // Pending save shows Saving… on Save and keeps Reset to Unknown on Reset.
  await user.click(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  );
  const savingButton = await screen.findByRole('button', { name: 'Saving…' });
  expect(savingButton).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Reset to Unknown' }),
  ).toBeDisabled();

  // Typing during an in-flight save does not clear the pending state.
  await user.type(screen.getByLabelText('Source note'), ' draft');
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();

  resolvePost(new Response(JSON.stringify({ ok: true })));
  await screen.findByText('Artist geography updated.');
  expect(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  ).toBeEnabled();
  expect(
    screen.getByRole('button', { name: 'Reset to Unknown' }),
  ).toBeEnabled();

  // Pending reset shows Resetting… on Reset and keeps Save sourced geography on Save.
  await user.click(screen.getByRole('button', { name: 'Reset to Unknown' }));
  const resettingButton = await screen.findByRole('button', {
    name: 'Resetting…',
  });
  expect(resettingButton).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  ).toBeDisabled();

  resolveDelete(new Response(JSON.stringify({ ok: true })));
  await screen.findByText('Artist geography reset to Unknown.');
  expect(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  ).toBeEnabled();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Reset to Unknown' }),
    ).toBeDisabled(),
  );
});

it('closes the chosen artist’s form once the Archive artist field is emptied', async () => {
  const user = userEvent.setup();
  mount(async (url) => artistSearchAnswer(url));
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  expect(screen.getByLabelText('Source note')).toBeInTheDocument();

  await user.type(artistBox, '{Backspace}');
  expect(artistBox).toHaveValue('');
  expect(screen.queryByLabelText('Source note')).not.toBeInTheDocument();
});

it('keeps the draft through partial edits of the Archive artist text and rebinds only on a new pick', async () => {
  const user = userEvent.setup();
  mount(async (url) =>
    url.startsWith('/api/artist-origins/artists')
      ? new Response(
          JSON.stringify({
            total: 2,
            archive_total: 2,
            artists: [
              { key: 'AB', name: 'AB', count: 100, ms: 3600000, rank: 1 },
              { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
            ],
          }),
        )
      : artistSearchAnswer(url),
  );
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^AB · / }));
  await user.type(screen.getByLabelText('Source note'), 'Draft note');

  await user.type(artistBox, '{Backspace}');
  expect(artistBox).toHaveValue('A');
  expect(screen.getByLabelText('Source note')).toHaveValue('Draft note');
  await user.type(artistBox, 'B');
  expect(artistBox).toHaveValue('AB');
  expect(screen.getByLabelText('Source note')).toHaveValue('Draft note');

  // Choosing a different artist starts that artist's own form.
  await user.clear(artistBox);
  await user.type(artistBox, 'B');
  await user.click(await screen.findByRole('option', { name: /^B · / }));
  expect(screen.getByLabelText('Source note')).toHaveValue('');
});

it('follows a live origin refresh while the form is clean and keeps unsaved edits otherwise', async () => {
  const user = userEvent.setup();
  const entry = (note: string, updated_at: string) => ({
    artist_key: 'A',
    countries: ['AR'],
    meaning: 'origin' as const,
    source_url: 'https://musicbrainz.org/artist/a',
    note,
    updated_at,
  });
  let savedEntry = entry('First', '2025-01-01T00:00:00Z');
  mount(async (url) =>
    url.startsWith(originsUrl)
      ? new Response(
          JSON.stringify({
            ...originsData,
            origins: { ...originsData.origins, entries: [savedEntry] },
          }),
        )
      : artistSearchAnswer(url),
  );
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  const note = screen.getByLabelText('Source note');
  expect(note).toHaveValue('First');

  // Saved from another tab: a clean form shows the new origin.
  savedEntry = entry('Second', '2025-01-02T00:00:00Z');
  await act(() =>
    lastClient!.invalidateQueries({ queryKey: ['listening-stories'] }),
  );
  await waitFor(() => expect(note).toHaveValue('Second'));

  // With unsaved edits, a refresh leaves the draft alone.
  await user.type(note, ' (mine)');
  savedEntry = entry('Third', '2025-01-03T00:00:00Z');
  await act(() =>
    lastClient!.invalidateQueries({ queryKey: ['listening-stories'] }),
  );
  expect(note).toHaveValue('Second (mine)');
});

it('reports a busy artist search inside the open popup and keeps this view’s artists', async () => {
  const user = userEvent.setup();
  mount(async (url) =>
    url.startsWith('/api/artist-origins/artists')
      ? new Response(
          JSON.stringify({ error: 'Analytics are busy. Retry shortly.' }),
          { status: 503 },
        )
      : artistSearchAnswer(url),
  );
  const artistBox = await openOriginEditor(user);
  await user.click(artistBox);
  const list = screen.getByRole('listbox', { name: 'Archive artists' });
  await waitFor(() =>
    expect(list).toHaveTextContent(
      'Couldn’t search the whole archive: Analytics are busy. Retry shortly. Showing the most played artists in this view.',
    ),
  );
  // The message sits in the floating popup, not in the editor's flow.
  expect(list.querySelector('.story-combobox-footer')).toHaveAttribute(
    'aria-live',
    'polite',
  );
  expect(within(list).getAllByRole('option')).toHaveLength(2);
  await user.click(within(list).getByRole('option', { name: /^B · / }));
  expect(artistBox).toHaveValue('B');
  expect(screen.getByLabelText('Public source URL')).toBeInTheDocument();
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
    // The favorites timeline is its own request and keeps answering here.
    vi.fn((url: string) =>
      url.startsWith(favoritesUrl)
        ? Promise.resolve(favoritesAnswer(url))
        : response,
    ),
  );
  const view = renderWithQuery(<ListeningStories active query={query} />, {
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const { client } = view;
  await screen.findByRole('heading', { name: /Your soundtrack/ });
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
          months: [...data.months, month('2025-04', 100, [])],
        }),
      ),
    );
  });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveAttribute('max', '3'),
  );
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  response = pending();
  view.rerender(<ListeningStories active query={query + '&range=28d'} />);
  expect(
    screen.getByText('Reading your listening stories…'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: /Your soundtrack/ }),
  ).not.toBeInTheDocument();
  view.unmount();
});

it('requests one favorites timeline only when its stage is shown, and another when the selection changes', async () => {
  const user = userEvent.setup();
  const io = stubObserver();
  const calls = mount();
  const section = (
    await screen.findByRole('heading', {
      name: 'New favorites & changing loyalties',
    })
  ).closest('section')!;
  const requested = () =>
    calls
      .map((call) => call.url)
      .filter((url) => url.startsWith(favoritesUrl))
      .map((url) => url.slice(favoritesUrl.length));
  // Below the fold: the controls are there, the timeline is not yet asked for.
  expect(within(section).getByLabelText(/Follow/)).toHaveValue('artist');
  expect(
    within(section).getByText('Reading your favorites timeline…'),
  ).toBeInTheDocument();
  expect(requested()).toEqual([]);
  expect(calls.map((call) => call.url)).toEqual([
    '/api/listening-stories?timezone=UTC&content=music',
  ]);
  io.notify({ target: section, isIntersecting: true });
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );
  expect(within(section).getAllByRole('row')).toHaveLength(3);
  expect(requested()).toEqual([
    'timezone=UTC&content=music&kind=artist&metric=events',
  ]);
  await user.selectOptions(within(section).getByLabelText(/Follow/), 'track');
  await waitFor(() =>
    expect(requested()).toEqual([
      'timezone=UTC&content=music&kind=artist&metric=events',
      'timezone=UTC&content=music&kind=track&metric=events',
    ]),
  );
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );
  expect(
    within(section).getByRole('button', { name: 'B song' }),
  ).toBeInTheDocument();
  await user.selectOptions(
    within(section).getByLabelText(/Ranking measure/),
    'hours',
  );
  await waitFor(() =>
    expect(requested()).toEqual([
      'timezone=UTC&content=music&kind=artist&metric=events',
      'timezone=UTC&content=music&kind=track&metric=events',
      'timezone=UTC&content=music&kind=track&metric=hours',
    ]),
  );
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );
  expect(
    within(section).getByRole('columnheader', {
      name: 'Measured hours',
    }),
  ).toBeInTheDocument();
});

it('keeps the favorites timeline and its position through a failed refresh and a retry', async () => {
  const user = userEvent.setup();
  let favorites: () => Promise<Response> = () =>
    Promise.resolve(
      new Response(JSON.stringify(favoritesPart('artist', 'events', 4))),
    );
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.startsWith(favoritesUrl)
        ? favorites()
        : Promise.resolve(new Response(JSON.stringify(data))),
    ),
  );
  const view = renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, staleTime: Infinity } } },
  );
  const { client } = view;
  const section = (
    await screen.findByRole('heading', {
      name: 'New favorites & changing loyalties',
    })
  ).closest('section')!;
  const position = () =>
    within(section).getByRole('slider', { name: 'Favorite timeline' });
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );
  expect(within(section).getAllByRole('row')).toHaveLength(3);
  const controls = within(
    position().closest('.story-controls')! as HTMLElement,
  );
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  await user.click(controls.getByRole('button', { name: 'Next step' }));
  expect(position()).toHaveValue('2');
  let resolve!: (value: Response) => void;
  favorites = () =>
    new Promise<Response>((done) => {
      resolve = done;
    });
  act(() => {
    void client.invalidateQueries({ queryKey: ['listening-stories'] });
  });
  expect(
    await within(section).findByText('Updating your listening data…'),
  ).toBeInTheDocument();
  expect(position()).toHaveValue('2');
  await act(async () => {
    resolve(
      new Response(JSON.stringify({ error: 'Not ready' }), { status: 503 }),
    );
  });
  expect(await within(section).findByRole('alert')).toHaveTextContent(
    "Couldn't update. Showing previous results.",
  );
  expect(position()).toHaveValue('2');
  expect(within(section).getAllByRole('row')).toHaveLength(3);
  await user.click(within(section).getByRole('button', { name: 'Try again' }));
  await act(async () => {
    resolve(new Response(JSON.stringify(favoritesPart('artist', 'events', 4))));
  });
  await waitFor(() =>
    expect(within(section).queryByRole('alert')).not.toBeInTheDocument(),
  );
  expect(position()).toHaveValue('2');
  view.unmount();
});

it('agrees month counts with one and formats genre contributor chips by active measure', async () => {
  const user = userEvent.setup();
  const single = {
    ...month('2025-01', 1, [value('Rock', 1)]),
    active_days: 1,
    genre_artists: {
      Rock: [
        {
          key: 'A',
          name: 'A',
          events: 12.5,
          measured_ms: 2.5 * 3600000,
          share: 0.625,
        },
        {
          key: 'B',
          name: 'B',
          events: 1,
          measured_ms: 0.5 * 3600000,
          share: 0.05,
        },
      ],
    },
  };
  const calls = mount(async (url) =>
    url.startsWith(genreArtistsUrl)
      ? new Response(
          JSON.stringify({
            genre: 'Rock',
            months: { '2025-01': single.genre_artists.Rock },
            media: {},
          }),
        )
      : new Response(JSON.stringify({ ...data, months: [single] })),
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  expect(calls.some((call) => call.url.startsWith(genreArtistsUrl))).toBe(
    false,
  );
  expect(calls.some((call) => call.url.startsWith(originsUrl))).toBe(false);
  expect(screen.getByText('1 recorded event')).toBeInTheDocument();
  expect(screen.getByText(/^1 recorded day · /)).toBeInTheDocument();
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  await user.click(
    within(genre).getAllByRole('button', { name: /Rock/, pressed: false })[0],
  );
  await waitFor(() =>
    expect(calls.some((call) => call.url.startsWith(genreArtistsUrl))).toBe(
      true,
    ),
  );
  const chips = document.querySelector('.genre-contributor-chips')!;
  expect(chips).toHaveTextContent('62.5%');
  expect(chips).toHaveTextContent('5.0%');
  expect(chips).not.toHaveTextContent('allocated event');

  const genreMeasure = within(genre).getByLabelText('Landscape measure');
  await user.selectOptions(genreMeasure, 'events');
  await waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.url.startsWith(genreArtistsUrl) &&
          call.url.includes('metric=events'),
      ),
    ).toBe(true),
  );
  expect(chips).toHaveTextContent(`${(12.5).toLocaleString()} events`);
  expect(chips).toHaveTextContent(/B1 event$/);
  expect(chips).not.toHaveTextContent('allocated event');

  await user.selectOptions(genreMeasure, 'hours');
  await waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.url.startsWith(genreArtistsUrl) &&
          call.url.includes('metric=hours'),
      ),
    ).toBe(true),
  );
  expect(chips).toHaveTextContent('2.5 h');
  expect(chips).toHaveTextContent('0.5 h');
});

it('keeps Musical eras and Origins unmounted until their details panels are opened', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const erasDetails = screen.getByText('Musical eras').closest('details')!;
  const worldDetails = screen
    .getByText('Your music around the world')
    .closest('details')!;

  expect(erasDetails.querySelector('.story-cursor')).toBeNull();
  expect(
    within(erasDetails).queryByRole('heading', { name: 'Jan 2025 · artists' }),
  ).not.toBeInTheDocument();
  expect(
    within(worldDetails).queryByRole('heading', {
      name: 'Where your soundtrack came from',
    }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByText('Musical eras'));
  expect(erasDetails.querySelector('.story-cursor')).not.toBeNull();
  expect(
    within(erasDetails).getByRole('heading', { name: 'Jan 2025 · artists' }),
  ).toBeInTheDocument();

  await user.click(screen.getByText('Your music around the world'));
  expect(
    await within(worldDetails).findByRole('heading', {
      name: 'Where your soundtrack came from',
    }),
  ).toBeInTheDocument();
});

it('keeps Origins state when the world panel is collapsed and reopened', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const toggle = screen.getByText('Your music around the world');

  await user.click(toggle);
  const measure = await screen.findByLabelText('Country measure');
  await user.selectOptions(measure, 'artists');
  expect(measure).toHaveValue('artists');

  await user.click(toggle);
  expect(toggle.closest('details')).not.toHaveAttribute('open');
  await user.click(toggle);
  expect(screen.getByLabelText('Country measure')).toHaveValue('artists');
});

it('reads every month of a genre from one request and clears previous chips while another genre loads', async () => {
  const user = userEvent.setup();
  const both = [value('Rock', 0.5), value('Jazz', 0.5)];
  const chip = (key: string) => ({ key, name: key, events: 3 });
  const genreMonths = {
    Rock: {
      '2025-01': [chip('Rock one'), chip('Rock two')],
      '2025-02': [chip('Rock three')],
    },
    Jazz: {
      '2025-01': [chip('Jazz one')],
      '2025-02': [chip('Jazz two')],
    },
  };
  let releaseJazz!: () => void;
  const jazzHeld = new Promise<void>((done) => {
    releaseJazz = done;
  });
  const calls = mount(async (url) => {
    if (!url.startsWith(genreArtistsUrl))
      return new Response(
        JSON.stringify({
          ...data,
          months: [
            month('2025-01', 100, both),
            month('2025-02', 100, both),
            month('2025-03', 100, both),
          ],
        }),
      );
    const genre = new URL(url, 'http://local').searchParams.get('genre') as
      'Rock' | 'Jazz';
    if (genre === 'Jazz') await jazzHeld;
    return new Response(
      JSON.stringify({ genre, months: genreMonths[genre], media: {} }),
    );
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreCalls = () =>
    calls.filter((call) => call.url.startsWith(genreArtistsUrl));
  await user.click(
    within(genre).getAllByRole('button', { name: /Rock/, pressed: false })[0],
  );
  const chips = await waitFor(() => {
    const row = document.querySelector('.genre-contributor-chips')!;
    expect(row).toHaveTextContent('Rock one');
    return row;
  });
  expect(genreCalls()).toHaveLength(1);
  expect(
    new URL(genreCalls()[0].url, 'http://local').searchParams.has('month'),
  ).toBe(false);
  expect(genreCalls()[0].init?.signal).toBeInstanceOf(AbortSignal);

  // Months come from the same response, at once and without a request each.
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(chips).toHaveTextContent('Rock three');
  expect(chips).not.toHaveTextContent('Rock one');
  expect(genreCalls()).toHaveLength(1);

  // Switching to Jazz clears Rock's chips and shows loading status until Jazz resolves.
  await user.click(
    within(genre).getAllByRole('button', { name: /Jazz/, pressed: false })[0],
  );
  await waitFor(() => expect(genreCalls()).toHaveLength(2));
  expect(within(genre).queryByText('Rock three')).not.toBeInTheDocument();
  expect(within(genre).getByRole('status')).toHaveTextContent(
    'Loading artists for Jazz…',
  );
  await act(async () => releaseJazz());
  const jazzChips = await waitFor(() => {
    const row = genre.querySelector('.genre-contributor-chips')!;
    expect(row).toHaveTextContent('Jazz two');
    return row;
  });
  expect(within(genre).queryByRole('status')).not.toBeInTheDocument();
  await user.click(timeline().getByRole('button', { name: 'Previous step' }));
  expect(jazzChips).toHaveTextContent('Jazz one');
  expect(genreCalls()).toHaveLength(2);
});

it('shows retryable inline error when genre-artists fails for a non-top genre and recovers on retry', async () => {
  const user = userEvent.setup();
  const chip = (key: string) => ({
    key,
    name: key,
    events: 5,
    measured_ms: 180000,
    share: 0.2,
  });
  let failJazz = true;
  const calls = mount(async (url) => {
    if (!url.startsWith(genreArtistsUrl))
      return new Response(
        JSON.stringify({
          ...data,
          months: [
            month('2025-01', 100, [
              value('Rock', 0.4),
              value('Pop', 0.3),
              value('Indie', 0.2),
              value('Jazz', 0.1),
            ]),
          ],
          genre_categories: [
            value('Rock', 0.4),
            value('Pop', 0.3),
            value('Indie', 0.2),
            value('Jazz', 0.1),
          ],
        }),
      );
    if (failJazz)
      return new Response(JSON.stringify({ error: 'Archive offline' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    return new Response(
      JSON.stringify({
        genre: 'Jazz',
        months: { '2025-01': [chip('Miles Davis')] },
        media: {},
      }),
    );
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreCalls = () =>
    calls.filter((call) => call.url.startsWith(genreArtistsUrl));

  await user.click(within(genre).getByRole('button', { name: /Jazz/ }));
  const alert = await within(genre).findByRole('alert');
  expect(alert).toHaveTextContent("Couldn't load artists for Jazz.");
  expect(alert).toHaveTextContent('Archive offline');
  expect(genre.querySelector('.genre-contributor-chips')).toBeNull();
  expect(genreCalls()).toHaveLength(1);

  failJazz = false;
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => {
    const row = genre.querySelector('.genre-contributor-chips');
    expect(row).toHaveTextContent('Miles Davis');
  });
  expect(within(genre).queryByRole('alert')).not.toBeInTheDocument();
  expect(genreCalls()).toHaveLength(2);
});

it('keeps pre-bundled top-3 genre chips alongside inline error on failure and upgrades on retry', async () => {
  const user = userEvent.setup();
  const chip = (key: string) => ({
    key,
    name: key,
    events: 10,
    measured_ms: 360000,
    share: 0.4,
  });
  let failRock = true;
  const rockMonth = {
    ...month('2025-01', 100, [value('Rock', 0.6), value('Jazz', 0.4)]),
    genre_artists: {
      Rock: [chip('Bundled Rock')],
    },
  };
  const calls = mount(async (url) => {
    if (!url.startsWith(genreArtistsUrl))
      return new Response(JSON.stringify({ ...data, months: [rockMonth] }));
    if (failRock)
      return new Response(
        JSON.stringify({ error: 'Temporary genre failure' }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    return new Response(
      JSON.stringify({
        genre: 'Rock',
        months: {
          '2025-01': [chip('Bundled Rock'), chip('Expanded Rock')],
        },
        media: {},
      }),
    );
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreCalls = () =>
    calls.filter((call) => call.url.startsWith(genreArtistsUrl));

  await user.click(
    within(genre).getAllByRole('button', { name: /Rock/, pressed: false })[0],
  );
  const alert = await within(genre).findByRole('alert');
  expect(alert).toHaveTextContent("Couldn't load artists for Rock.");
  expect(alert).toHaveTextContent('Temporary genre failure');
  expect(genre.querySelector('.genre-contributor-chips')).toHaveTextContent(
    'Bundled Rock',
  );
  expect(genreCalls()).toHaveLength(1);

  failRock = false;
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() =>
    expect(genre.querySelector('.genre-contributor-chips')).toHaveTextContent(
      'Expanded Rock',
    ),
  );
  expect(within(genre).queryByRole('alert')).not.toBeInTheDocument();
  expect(genreCalls()).toHaveLength(2);
});

it('renders a quiet empty note when genre-artists succeeds with zero artists for the selected month', async () => {
  const user = userEvent.setup();
  mount(async (url) => {
    if (!url.startsWith(genreArtistsUrl))
      return new Response(
        JSON.stringify({
          ...data,
          months: [month('2025-01', 100, [value('Rock', 1)])],
        }),
      );
    return new Response(
      JSON.stringify({
        genre: 'Rock',
        months: { '2025-01': [] },
        media: {},
      }),
    );
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;

  await user.click(
    within(genre).getAllByRole('button', { name: /Rock/, pressed: false })[0],
  );
  await waitFor(() =>
    expect(
      within(genre).getByText('No recorded artists for Rock in Jan 2025.'),
    ).toBeInTheDocument(),
  );
  expect(genre.querySelector('.genre-contributor-chips')).toBeNull();
});

it('keeps the world panel free of update lines while saved geography refreshes', async () => {
  const user = userEvent.setup();
  let saved = false;
  let refreshing = false;
  let releaseRefresh!: () => void;
  const refreshHeld = new Promise<void>((done) => {
    releaseRefresh = done;
  });
  mount(async (url, init) => {
    if (url === '/api/artist-origins' && init?.method === 'POST') {
      saved = true;
      return new Response(JSON.stringify({ ok: true }));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 2,
          archive_total: 2,
          artists: [
            { key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 },
            { key: 'B', name: 'B', count: 100, ms: 3600000, rank: 2 },
          ],
        }),
      );
    }
    if (url.startsWith(originsUrl)) {
      if (saved) {
        refreshing = true;
        await refreshHeld;
      }
      return new Response(JSON.stringify(originsData));
    }
    return new Response(JSON.stringify(data));
  });
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  const origin = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;
  await user.click(
    within(origin).getByText('Add or correct sourced artist geography'),
  );
  const artistBox = screen.getByRole('combobox', { name: /Archive artist/ });
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));
  const countryBox = screen.getByRole('combobox', { name: /Countries/ });
  await user.type(countryBox, 'Argentina');
  await user.click(screen.getByRole('option', { name: 'Argentina (AR)' }));
  await user.type(
    screen.getByLabelText('Public source URL'),
    'https://musicbrainz.org/artist/mbid',
  );
  await user.click(
    screen.getByRole('button', { name: 'Save sourced geography' }),
  );
  // Saving refreshes the geography; the panel keeps its height meanwhile.
  await waitFor(() => expect(refreshing).toBe(true));
  expect(
    within(origin).queryByText('Updating your listening data…'),
  ).not.toBeInTheDocument();
  expect(within(origin).queryByRole('status')).not.toBeInTheDocument();
  await act(async () => releaseRefresh());
  await screen.findByText('Artist geography updated.');
});

it('selects countries by clicking Origins map circles without adding duplicate SVG Tab stops', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  const origin = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;

  const map = within(origin).getByRole('img', {
    name: /Click a country mark or use the country buttons below for details\./,
  });
  expect(map).toBeInTheDocument();

  const circles = [
    ...origin.querySelectorAll<SVGCircleElement>('.story-country'),
  ];
  expect(circles).toHaveLength(1);
  expect(circles[0]).not.toHaveAttribute('tabindex');
  expect(circles[0]).not.toHaveClass('selected');

  const argentinaBtn = within(origin).getByRole('button', {
    name: /Argentina\s*100%/,
  });
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'false');

  await user.click(circles[0]);
  expect(circles[0]).toHaveClass('selected');
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(origin).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();

  const css = readFileSync(
    'src/components/listening-stories.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  expect(css).toMatch(/\.story-country \{[^}]*cursor: pointer;/);
  expect(css).toMatch(/\.story-country:hover \{/);
});

it('renders visible circle markers with tooltips for a 1-window favorites timeline', async () => {
  const user = userEvent.setup();
  mount();
  const section = (
    await screen.findByRole('heading', {
      name: 'New favorites & changing loyalties',
    })
  ).closest('section')!;
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );

  const chart = section.querySelector('.story-chart')!;
  expect(chart).toHaveAttribute('tabindex', '0');
  const svg = chart.querySelector('svg')!;
  const legendItems = [...section.querySelectorAll('.story-legend > span')].map(
    (item) => item.textContent?.trim(),
  );
  expect(legendItems).toEqual(['A', 'B']);

  // Single-window appearances must render circles, not invisible bare M paths.
  expect(svg.querySelectorAll('path')).toHaveLength(0);
  const circles = [...svg.querySelectorAll('circle')];
  expect(circles).toHaveLength(2);

  for (const key of ['A', 'B']) {
    const circle = circles.find(
      (node) => node.querySelector('title')?.textContent === key,
    );
    expect(circle).toBeDefined();
    expect(circle).toHaveAttribute('cx', '360');
    expect(circle).toHaveAttribute('cy', '0');
    expect(circle).toHaveAttribute('r', '3');
    expect(circle).toHaveAttribute('fill', identityColor(key));
  }

  for (const element of svg.querySelectorAll('*')) {
    expect(element).not.toHaveAttribute('tabindex');
  }
});

it('renders both connected paths and isolated circle markers for Favorites series across gaps', async () => {
  const gappedFavorites: FavoriteTimelinePart = {
    kind: 'artist',
    metric: 'events',
    entities: [
      ['A', 'Artist A', '2025-01-01'],
      ['B', 'Artist B', '2025-01-01'],
      ['C', 'Artist C', '2025-01-01'],
    ],
    windows: [
      {
        to: '2025-01-28',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [0, 60, 1800000, 8],
          [2, 40, 1200000, 6],
        ],
      },
      {
        // Unsupported window splits A and C into isolated appearances.
        to: '2025-02-04',
        events: 10,
        measured_events: 10,
        measured_ms: 360000,
        active_days: 1,
        supported: false,
        ranks: [
          [0, 6, 180000, 1],
          [2, 4, 120000, 1],
        ],
      },
      {
        to: '2025-02-11',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 50, 1800000, 8],
          [0, 30, 1080000, 6],
          [2, 20, 720000, 4],
        ],
      },
      {
        // C is absent here, isolating its w2 and w4 appearances.
        to: '2025-02-18',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 60, 2160000, 9],
          [0, 40, 1440000, 7],
        ],
      },
      {
        to: '2025-02-25',
        events: 100,
        measured_events: 100,
        measured_ms: 3600000,
        active_days: 12,
        supported: true,
        ranks: [
          [1, 70, 2520000, 10],
          [2, 30, 1080000, 5],
        ],
      },
    ],
    moments: [],
    media: {},
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith(favoritesUrl)
        ? new Response(JSON.stringify(gappedFavorites))
        : new Response(JSON.stringify(data)),
    ),
  );
  renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  const user = userEvent.setup();
  const section = (
    await screen.findByRole('heading', {
      name: 'New favorites & changing loyalties',
    })
  ).closest('section')!;
  await user.click(
    await within(section).findByText(
      'Explore rank history, numbers & listening evidence',
    ),
  );

  const svg = section.querySelector('.story-chart svg')!;
  const legendNames = [...section.querySelectorAll('.story-legend > span')].map(
    (item) => item.textContent?.trim(),
  );
  expect(legendNames).toEqual(['Artist A', 'Artist B', 'Artist C']);

  const paths = [...svg.querySelectorAll('path')];
  const circles = [...svg.querySelectorAll('circle')];

  const pathsFor = (name: string) =>
    paths.filter((node) => node.querySelector('title')?.textContent === name);
  const circlesFor = (name: string) =>
    circles.filter((node) => node.querySelector('title')?.textContent === name);

  // Every legend item has visible SVG geometry (multi-point path and/or circle).
  for (const [key, name] of [
    ['A', 'Artist A'],
    ['B', 'Artist B'],
    ['C', 'Artist C'],
  ] as const) {
    const itemPaths = pathsFor(name);
    const itemCircles = circlesFor(name);
    expect(itemPaths.length + itemCircles.length).toBeGreaterThan(0);
    for (const path of itemPaths) {
      expect(path).toHaveAttribute('stroke', identityColor(key));
      expect(path.getAttribute('d')).toMatch(/^M\S+ L\S+/);
    }
    for (const circle of itemCircles) {
      expect(circle).toHaveAttribute('fill', identityColor(key));
      expect(circle).toHaveAttribute('r', '3');
    }
  }

  // Artist A: isolated appearance at w0 (0,0) + connected run across w2-w3.
  expect(pathsFor('Artist A')).toHaveLength(1);
  expect(pathsFor('Artist A')[0]).toHaveAttribute('d', 'M360,20 L540,20');
  expect(circlesFor('Artist A')).toHaveLength(1);
  expect(circlesFor('Artist A')[0]).toHaveAttribute('cx', '0');
  expect(circlesFor('Artist A')[0]).toHaveAttribute('cy', '0');

  // Artist B: pure multi-window connected series across w2-w4.
  expect(pathsFor('Artist B')).toHaveLength(1);
  expect(pathsFor('Artist B')[0]).toHaveAttribute('d', 'M360,0 L540,0 L720,0');
  expect(circlesFor('Artist B')).toHaveLength(0);

  // Artist C: isolated at w0, w2, and w4 (split by unsupported w1 and absent w3).
  expect(pathsFor('Artist C')).toHaveLength(0);
  expect(circlesFor('Artist C')).toHaveLength(3);
  expect(
    circlesFor('Artist C').map((circle) => [
      circle.getAttribute('cx'),
      circle.getAttribute('cy'),
    ]),
  ).toEqual([
    ['0', '20'],
    ['360', '40'],
    ['720', '20'],
  ]);

  for (const element of svg.querySelectorAll('*')) {
    expect(element).not.toHaveAttribute('tabindex');
  }
});

it('renders EmptySelectionState instead of StoryWorkspace when a populated archive has zero matching months', async () => {
  const user = userEvent.setup();
  const onShowAllMusic = vi.fn();
  const onOpenImport = vi.fn();
  const emptyStories: StoryData = {
    ...data,
    from: null,
    to: null,
    months: [],
    artist_categories: [],
    genre_categories: [],
    turning_points: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(emptyStories))),
  );
  renderWithQuery(
    <ListeningStories
      active
      query="range=all&content=unknown&timezone=UTC"
      archive={{
        first_day: '2023-01-01',
        last_day: '2026-12-16',
        day: '2026-12-16',
      }}
      archiveEmpty={false}
      recovery={{ onShowAllMusic, onOpenData: onOpenImport }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(screen.getByText(/Content: Unidentified/)).toBeInTheDocument();
  expect(screen.queryByText('Add listening history to begin')).toBeNull();
  expect(screen.queryByText('Your archive')).toBeNull();
  expect(
    screen.queryByRole('slider', { name: 'Shared era timeline' }),
  ).toBeNull();
  expect(document.querySelector('.month-empty-record')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Show all music' }));
  expect(onShowAllMusic).toHaveBeenCalledOnce();
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onOpenImport).toHaveBeenCalledOnce();
});

it('renders all relevant recovery callbacks when multiple filters narrow Stories to zero months', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onAnchorLatest = vi.fn();
  const onClearMinimumMs = vi.fn();
  const onResetFilters = vi.fn();
  const emptyStories: StoryData = {
    ...data,
    from: null,
    to: null,
    months: [],
    artist_categories: [],
    genre_categories: [],
    turning_points: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(emptyStories))),
  );
  renderWithQuery(
    <ListeningStories
      active
      query="range=28d&anchor=today&content=unknown&minimum_ms=30000&timezone=UTC"
      archiveEmpty={false}
      recovery={{
        onAllHistory,
        onAnchorLatest,
        onClearMinimumMs,
        onResetFilters,
      }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  await screen.findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(
    screen.getByRole('button', { name: 'End on latest recorded day' }),
  );
  await user.click(screen.getByRole('button', { name: 'Show every event' }));
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));

  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onAnchorLatest).toHaveBeenCalledOnce();
  expect(onClearMinimumMs).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
});

it('preserves EmptyArchiveState when archiveEmpty is true on Stories', async () => {
  const emptyStories: StoryData = {
    ...data,
    from: null,
    to: null,
    months: [],
    artist_categories: [],
    genre_categories: [],
    turning_points: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(emptyStories))),
  );
  renderWithQuery(
    <ListeningStories
      active
      query="range=all&content=unknown&timezone=UTC"
      archiveEmpty
      recovery={{ onOpenData: vi.fn() }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  expect(
    await screen.findByRole('heading', { name: 'Your archive is empty' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeNull();
});

it('keeps Recording details & motion free of measure overrides and syncs inline Landscape measure across Genre landscape and Musical eras', async () => {
  const user = userEvent.setup();
  const onMetricChange = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith(favoritesUrl)) return favoritesAnswer(url);
      if (url.startsWith(originsUrl))
        return new Response(JSON.stringify(originsData));
      return new Response(JSON.stringify(data));
    }),
  );
  renderWithQuery(
    <ListeningStories
      active
      query="timezone=UTC&content=music"
      metric="hours"
      onMetricChange={onMetricChange}
    />,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const details = document.querySelector(
    'details.story-fine-print',
  ) as HTMLDetailsElement;
  const summary = details.querySelector(':scope > summary')! as HTMLElement;
  expect(details.open).toBe(false);
  expect(summary).toHaveTextContent('Recording details & motion');
  expect(summary.querySelector('.ui-disclosure-badge')).toBeNull();
  expect(summary.querySelector('.story-fine-print-overrides')).toBeNull();
  expect(within(summary).queryByRole('button')).toBeNull();

  // Expanding Recording details & motion shows motion + recording details without Landscape measure or reset controls.
  await user.click(screen.getByText('Recording details & motion'));
  expect(within(details).queryByLabelText('Landscape measure')).toBeNull();
  expect(
    within(details).queryByRole('button', { name: 'Reset to defaults' }),
  ).toBeNull();
  expect(details).not.toHaveTextContent('The artwork stage uses event share.');
  expect(details).toHaveTextContent('Missing months remain gaps.');
  expect(
    within(details).getByText('How these stories are calculated'),
  ).toBeInTheDocument();

  // Genre landscape renders Landscape measure inline with the active metric selected.
  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreMeasure = within(genreSection).getByLabelText('Landscape measure');
  expect(genreMeasure).toHaveValue('hours');
  expect(
    within(genreSection).getByText('Monthly values (measured hours)'),
  ).toBeInTheDocument();

  // Musical eras uses the measure-neutral subtitle and renders a synchronized inline select when expanded.
  const erasSummary = screen.getByText('Musical eras').closest('summary')!;
  expect(erasSummary).toHaveTextContent('Artist landscape & monthly values');
  const erasDetails = erasSummary.closest('details')!;
  await user.click(screen.getByText('Musical eras'));
  const erasMeasure = within(erasDetails).getByLabelText('Landscape measure');
  expect(erasMeasure).toHaveValue('hours');
  expect(
    within(erasDetails).getByText('Monthly values (measured hours)'),
  ).toBeInTheDocument();

  // Changing Landscape measure from Musical eras notifies the handler.
  await user.selectOptions(erasMeasure, 'events');
  expect(onMetricChange).toHaveBeenCalledWith('events');
});

it('synchronizes uncontrolled inline Landscape measure between Genre landscape, PeriodRanking, and Musical eras', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  await user.click(within(genreSection).getByText('Genre ranks & attribution'));
  await user.click(screen.getByText('Musical eras'));
  const erasDetails = screen.getByText('Musical eras').closest('details')!;

  const genreMeasure = within(genreSection).getByLabelText('Landscape measure');
  const erasMeasure = within(erasDetails).getByLabelText('Landscape measure');
  const genreCards = genreSection.querySelector(
    '.genre-art-cards',
  )! as HTMLElement;
  expect(genreMeasure).toHaveValue('share');
  expect(erasMeasure).toHaveValue('share');
  expect(within(genreCards).getByRole('button')).toHaveTextContent(
    'Rock100.0%',
  );

  // Switch in Genre landscape -> updates Genre landscape, genre cards, PeriodRanking, and Musical eras.
  await user.selectOptions(genreMeasure, 'hours');
  expect(genreMeasure).toHaveValue('hours');
  expect(erasMeasure).toHaveValue('hours');
  expect(within(genreCards).getByRole('button')).toHaveTextContent('Rock1.0 h');
  expect(
    within(genreSection).getByText('Monthly values (measured hours)'),
  ).toBeInTheDocument();
  expect(
    within(
      genreSection.querySelector('.story-period-ranking')! as HTMLElement,
    ).getByRole('listitem'),
  ).toHaveTextContent('Rock1 h');
  expect(
    within(erasDetails).getByText('Monthly values (measured hours)'),
  ).toBeInTheDocument();

  // Switch in Musical eras -> updates both Musical eras and Genre landscape.
  await user.selectOptions(erasMeasure, 'events');
  expect(genreMeasure).toHaveValue('events');
  expect(erasMeasure).toHaveValue('events');
  expect(within(genreCards).getByRole('button')).toHaveTextContent(
    'Rock100 events',
  );
  expect(
    within(genreSection).getByText('Monthly values (recorded events)'),
  ).toBeInTheDocument();
  expect(
    within(erasDetails).getByText('Monthly values (recorded events)'),
  ).toBeInTheDocument();
});

it('reorders and formats genre summary cards and collage artists by selected Landscape measure', async () => {
  const user = userEvent.setup();
  const metricStories: StoryData = {
    ...data,
    media: {
      'artist:pr1': {
        image: 'https://i.scdn.co/image/postrock1',
        kind: 'artist',
        name: 'Explosions',
        artwork_kind: 'artist',
      },
      'artist:ir1': {
        image: 'https://i.scdn.co/image/indierock1',
        kind: 'artist',
        name: 'Alvvays',
        artwork_kind: 'artist',
      },
    },
    months: [
      {
        ...month('2025-01', 100, [
          {
            key: 'genre:indie rock',
            name: 'Indie rock',
            events: 40,
            share: 0.4,
            measured_ms: 9.6 * 3600000,
            time_share: 0.22,
          },
          {
            key: 'genre:pop',
            name: 'Pop',
            events: 30,
            share: 0.3,
            measured_ms: 1.5 * 3600000,
            time_share: 0.03,
          },
          {
            key: 'genre:jazz',
            name: 'Jazz',
            events: 20,
            share: 0.2,
            measured_ms: 14.2 * 3600000,
            time_share: 0.33,
          },
          {
            key: 'genre:post-rock',
            name: 'Post-rock',
            events: 10,
            share: 0.1,
            measured_ms: 18.4 * 3600000,
            time_share: 0.42,
          },
          {
            key: 'other',
            name: 'Other',
            events: 50,
            share: 0.5,
            measured_ms: 30 * 3600000,
            time_share: 0.5,
          },
          {
            key: 'unknown',
            name: 'Unknown',
            events: 50,
            share: 0.5,
            measured_ms: 30 * 3600000,
            time_share: 0.5,
          },
        ]),
        genre_artists: {
          'genre:indie rock': [
            {
              key: 'ir1',
              name: 'Alvvays',
              events: 40,
              measured_ms: 9.6 * 3600000,
              share: 0.4,
            },
          ],
          'genre:post-rock': [
            {
              key: 'pr1',
              name: 'Explosions',
              events: 10,
              measured_ms: 18.4 * 3600000,
              share: 0.1,
            },
          ],
        },
      },
      {
        ...month('2025-02', 30, [
          {
            key: 'genre:beta',
            name: 'Beta',
            events: 10,
            share: 1 / 3,
            measured_ms: 0,
            time_share: 0,
          },
          {
            key: 'genre:alpha',
            name: 'Alpha',
            events: 10,
            share: 1 / 3,
            measured_ms: 0,
            time_share: 0,
          },
          {
            key: 'genre:gamma',
            name: 'Gamma',
            events: 15,
            share: 0.5,
            measured_ms: 0,
            time_share: 0,
          },
          {
            key: 'genre:delta',
            name: 'Delta',
            events: 1,
            share: 1 / 30,
            measured_ms: 0,
            time_share: 0,
          },
        ]),
      },
    ],
    genre_categories: [
      value('genre:indie rock', 0.4),
      value('genre:pop', 0.3),
      value('genre:jazz', 0.2),
      value('genre:post-rock', 0.1),
    ],
  };

  mount(async () => new Response(JSON.stringify(metricStories)));
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  const genreSection = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  const genreMeasure = within(genreSection).getByLabelText('Landscape measure');
  const readCards = () =>
    within(genreSection.querySelector('.genre-art-cards')! as HTMLElement)
      .getAllByRole('button')
      .map((button) => ({
        name: button.querySelector('.genre-art-caption > strong')?.textContent,
        caption: button.querySelector('.genre-art-caption > span')?.textContent,
        images: Array.from(button.querySelectorAll('img')).map((img) =>
          img.getAttribute('src'),
        ),
      }));

  // Default: Recorded event share ranks Indie rock, Pop, Jazz.
  expect(readCards()).toEqual([
    {
      name: 'Indie rock',
      caption: '40.0%',
      images: ['https://i.scdn.co/image/indierock1'],
    },
    { name: 'Pop', caption: '30.0%', images: [] },
    { name: 'Jazz', caption: '20.0%', images: [] },
  ]);

  // Measured listening hours promotes Post-rock with its precomputed collage artist.
  await user.selectOptions(genreMeasure, 'hours');
  expect(readCards()).toEqual([
    {
      name: 'Post-rock',
      caption: '18.4 h',
      images: ['https://i.scdn.co/image/postrock1'],
    },
    { name: 'Jazz', caption: '14.2 h', images: [] },
    {
      name: 'Indie rock',
      caption: '9.6 h',
      images: ['https://i.scdn.co/image/indierock1'],
    },
  ]);

  // Recorded events formats counted event labels.
  await user.selectOptions(genreMeasure, 'events');
  expect(readCards()).toEqual([
    {
      name: 'Indie rock',
      caption: '40 events',
      images: ['https://i.scdn.co/image/indierock1'],
    },
    { name: 'Pop', caption: '30 events', images: [] },
    { name: 'Jazz', caption: '20 events', images: [] },
  ]);

  // Unmeasured month (measured_ms === 0) falls back deterministically to events then name.
  await user.selectOptions(genreMeasure, 'hours');
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(readCards()).toEqual([
    { name: 'Gamma', caption: '0.0 h', images: [] },
    { name: 'Alpha', caption: '0.0 h', images: [] },
    { name: 'Beta', caption: '0.0 h', images: [] },
  ]);
});

it('uses SearchField with focus-returning inline clear for Public artist search in Origins', async () => {
  const user = userEvent.setup();
  mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(originsData));
    }
    if (url.startsWith('/api/artist-origins/artists')) {
      return new Response(
        JSON.stringify({
          total: 1,
          archive_total: 1,
          artists: [{ key: 'A', name: 'A', count: 100, ms: 3600000, rank: 1 }],
        }),
      );
    }
    return new Response(JSON.stringify(data));
  });

  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  await user.click(
    await screen.findByText('Add or correct sourced artist geography'),
  );
  const artistBox = screen.getByRole('combobox', { name: /Archive artist/ });
  await user.click(artistBox);
  await user.click(await screen.findByRole('option', { name: /^A · / }));

  const searchInput = screen.getByRole('textbox', {
    name: 'Public artist search',
  });
  const lookupBtn = screen.getByRole('button', { name: 'Search MusicBrainz' });

  // Selected artist name 'A' is 1 char -> Search MusicBrainz stays disabled until >= 2 chars.
  expect(searchInput).toHaveValue('A');
  expect(lookupBtn).toBeDisabled();

  await user.type(searchInput, 'rtist A');
  expect(searchInput).toHaveValue('Artist A');
  expect(lookupBtn).toBeEnabled();

  const inlineClear = searchInput
    .closest('.ui-search')!
    .querySelector('button.ui-search-clear') as HTMLButtonElement;
  expect(inlineClear).toHaveAccessibleName('Clear search');
  await user.click(inlineClear);

  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
  expect(lookupBtn).toBeDisabled();
});

it('opens artist EntityDetails when clicking or activating a Genre landscape artist chip', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith(favoritesUrl)) return favoritesAnswer(url);
      if (url.startsWith(originsUrl))
        return new Response(JSON.stringify(originsData));
      if (url.startsWith(genreArtistsUrl)) {
        return new Response(
          JSON.stringify({
            genre: 'Rock',
            months: {
              '2025-01': [{ key: 'artist-a', name: 'Artist A', events: 12 }],
            },
            media: {},
          }),
        );
      }
      return new Response(JSON.stringify(data));
    }),
  );
  renderWithQuery(
    <EntityDetailsProvider query="timezone=UTC&content=music" timezone="UTC">
      <ListeningStories active query="timezone=UTC&content=music" />
    </EntityDetailsProvider>,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });
  const genre = screen
    .getByRole('heading', { name: 'Genre landscape' })
    .closest('section')!;
  await user.click(
    within(genre).getAllByRole('button', { name: /Rock/, pressed: false })[0],
  );
  const chip = await within(genre).findByRole('button', { name: /Artist A/ });
  chip.focus();
  await user.keyboard('{Enter}');
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('artist: Artist A (artist-a)');
});

it('tracks horizontal overflow attributes on genre, turning, and month album shelves', async () => {
  const ro = stubResizeObserver();
  const storyWithShelves: StoryData = {
    ...data,
    months: [
      {
        ...data.months[0],
        genres: [value('Rock', 0.6), value('Jazz', 0.4)],
        albums: [
          { key: 'alb-1', name: 'Album 1', artist: 'Artist A', events: 20 },
          { key: 'alb-2', name: 'Album 2', artist: 'Artist B', events: 15 },
        ],
      },
      ...data.months.slice(1),
    ],
    turning_points: [
      {
        id: 'tp-1',
        month: '2025-01',
        onset_from: '2024-12',
        onset_to: '2025-01',
        distance: 0.8,
        kind: 'abrupt',
        before: [value('B', 0.8)],
        after: [value('A', 0.8)],
        contributors: [
          { key: 'A', name: 'A', before: 0.1, after: 0.5, change: 0.4 },
        ],
        genre_before: [value('Jazz', 0.8)],
        genre_after: [value('Rock', 0.8)],
        genre_distance: 0.6,
        interpretation: 'Observed shift toward Artist A.',
        checkpoints: [],
        persistence: 'sustained shift',
        sustained_through: '2025-03',
      },
    ],
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith(favoritesUrl)) return favoritesAnswer(url);
      if (url.startsWith(originsUrl))
        return new Response(JSON.stringify(originsData));
      return new Response(JSON.stringify(storyWithShelves));
    }),
  );

  renderWithQuery(
    <ListeningStories active query="timezone=UTC&content=music" />,
  );
  await screen.findByRole('heading', { name: /Your soundtrack/ });

  for (const selector of [
    '.genre-art-cards',
    '.turning-art-cards',
    '.month-album-shelf',
  ]) {
    const shelf = document.querySelector<HTMLDivElement>(selector)!;
    expect(shelf).toBeInTheDocument();

    const measure = (
      scrollLeft: number,
      clientWidth: number,
      scrollWidth: number,
    ) => {
      Object.defineProperties(shelf, {
        scrollLeft: { configurable: true, value: scrollLeft },
        clientWidth: { configurable: true, value: clientWidth },
        scrollWidth: { configurable: true, value: scrollWidth },
      });
      ro.trigger();
    };

    // Fits within viewport: neither fade attribute is set.
    measure(0, 500, 500);
    expect(shelf).not.toHaveAttribute('data-more-start');
    expect(shelf).not.toHaveAttribute('data-more-end');

    // Overflowing past trailing edge: only data-more-end is set.
    measure(0, 320, 640);
    expect(shelf).not.toHaveAttribute('data-more-start');
    expect(shelf).toHaveAttribute('data-more-end');

    // Scrolled mid-way: both start and end fade attributes are set.
    Object.defineProperty(shelf, 'scrollLeft', {
      configurable: true,
      value: 120,
    });
    fireEvent.scroll(shelf);
    expect(shelf).toHaveAttribute('data-more-start');
    expect(shelf).toHaveAttribute('data-more-end');

    // Scrolled to end: only data-more-start is set.
    Object.defineProperty(shelf, 'scrollLeft', {
      configurable: true,
      value: 320,
    });
    fireEvent.scroll(shelf);
    expect(shelf).toHaveAttribute('data-more-start');
    expect(shelf).not.toHaveAttribute('data-more-end');
  }
});

it('toggles Origins country selection off on repeat clicks, close button, metric switch, and missing-country month scrubs', async () => {
  const user = userEvent.setup();
  const storyWithConsecutiveMonths: StoryData = {
    ...data,
    to: '2025-04-30',
    months: [...data.months, month('2025-04', 100, [value('Rock', 1)])],
  };
  const originsWithUnknown: ListeningStoriesOrigins = {
    months: [
      {
        month: '2025-01',
        countries: [value('AR', 0.6), value('unknown', 0.4)],
        origin_coverage: 0.6,
      },
      { month: '2025-02', countries: [], origin_coverage: 0 },
      { month: '2025-03', countries: [value('UY', 1)], origin_coverage: 1 },
      { month: '2025-04', countries: [value('AR', 1)], origin_coverage: 1 },
    ],
    origins: {
      entries: [],
      artists: [
        { key: 'A', name: 'A', events: 100, countries: ['AR'] },
        { key: 'B', name: 'B', events: 100, countries: ['UY'] },
        { key: 'U', name: 'Unknown Artist', events: 40, countries: [] },
      ],
      countries: [
        { ...value('AR', 0.4), artist_count: 1 },
        { ...value('UY', 0.4), artist_count: 1 },
        { ...value('unknown', 0.2), artist_count: 1 },
      ],
      unknown_events: 40,
    },
  };
  mount(async (url) => {
    if (url.startsWith(originsUrl)) {
      return new Response(JSON.stringify(originsWithUnknown));
    }
    return new Response(JSON.stringify(storyWithConsecutiveMonths));
  });

  await screen.findByRole('heading', { name: /Your soundtrack/ });
  await user.click(screen.getByText('Your music around the world'));
  const origin = (
    await screen.findByRole('heading', {
      name: 'Where your soundtrack came from',
    })
  ).closest('section')!;

  // 1. Country button toggles on and off on repeat click.
  const argentinaBtn = within(origin).getByRole('button', {
    name: /Argentina\s*60%/,
  });
  await user.click(argentinaBtn);
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(origin).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();

  await user.click(argentinaBtn);
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(origin).queryByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).not.toBeInTheDocument();

  // 2. Map circle toggles on and off on repeat click.
  const argentinaCircle =
    origin.querySelector<SVGCircleElement>('.story-country')!;
  await user.click(argentinaCircle);
  expect(argentinaCircle).toHaveClass('selected');
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(origin).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();

  await user.click(argentinaCircle);
  expect(argentinaCircle).not.toHaveClass('selected');
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(origin).queryByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).not.toBeInTheDocument();

  // 3. Inline Close button dismisses the callout and clears pressed/selected state.
  await user.click(argentinaBtn);
  const closeBtn = within(origin).getByRole('button', {
    name: 'Close Argentina contributing artists',
  });
  expect(closeBtn).toHaveTextContent('Close');
  await user.click(closeBtn);
  expect(argentinaBtn).toHaveAttribute('aria-pressed', 'false');
  expect(argentinaCircle).not.toHaveClass('selected');
  expect(
    within(origin).queryByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).not.toBeInTheDocument();

  // 4. Unknown remains selectable (absent from mapValues, present in values) and
  //    contributor buttons still open EntityDetailsDialog.
  const unknownBtn = within(origin).getByRole('button', {
    name: /Unknown\s*40%/,
  });
  await user.click(unknownBtn);
  expect(unknownBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(origin).getByRole('heading', {
      name: 'Unknown · contributing artists',
    }),
  ).toBeInTheDocument();
  await user.click(
    within(origin).getByRole('button', { name: 'Unknown Artist' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'artist: Unknown Artist (U)',
    ),
  );

  // 5. Switching Country measure clears the active country selection.
  await user.selectOptions(
    within(origin).getByLabelText('Country measure'),
    'artists',
  );
  expect(
    within(origin).queryByRole('heading', {
      name: 'Unknown · contributing artists',
    }),
  ).not.toBeInTheDocument();
  await user.selectOptions(
    within(origin).getByLabelText('Country measure'),
    'share',
  );

  // 6. Scrubbing to a gap month or a consecutive non-empty month lacking the
  //    selected country clears it, and scrubbing back does not reopen it.
  await user.click(
    within(origin).getByRole('button', { name: /Argentina\s*60%/ }),
  );
  expect(
    within(origin).getByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).toBeInTheDocument();

  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(
    within(origin).queryByRole('heading', {
      name: 'Argentina · contributing artists',
    }),
  ).not.toBeInTheDocument();

  // Scrub to Mar 2025 (Uruguay) and select Uruguay.
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  const uruguayBtn = within(origin).getByRole('button', {
    name: /Uruguay\s*100%/,
  });
  await user.click(uruguayBtn);
  expect(uruguayBtn).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(origin).getByRole('heading', {
      name: 'Uruguay · contributing artists',
    }),
  ).toBeInTheDocument();

  // Scrub directly to consecutive non-empty Apr 2025 (Argentina, no Uruguay):
  // callout must close even though the country list is non-empty.
  await user.click(timeline().getByRole('button', { name: 'Next step' }));
  expect(
    within(origin).getByRole('button', { name: /Argentina\s*100%/ }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(
    within(origin).queryByRole('heading', {
      name: /contributing artists/,
    }),
  ).not.toBeInTheDocument();

  // Scrub directly back to Mar 2025 (Uruguay): callout stays closed.
  await user.click(timeline().getByRole('button', { name: 'Previous step' }));
  expect(
    within(origin).queryByRole('heading', {
      name: /contributing artists/,
    }),
  ).not.toBeInTheDocument();
  expect(
    within(origin).getByRole('button', { name: /Uruguay\s*100%/ }),
  ).toHaveAttribute('aria-pressed', 'false');
});
