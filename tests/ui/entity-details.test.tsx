import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { EntityDetails } from '../../src/components/EntityDetails';
import {
  EntityDetailsProvider,
  useEntityDetails,
} from '../../src/components/entity-details-context';
import type {
  CatalogKind,
  EntityDetails as Detail,
  EntityMonth,
  Ranking,
} from '../../src/shared/types';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';
import { restoreDialog, stubDialog } from './fixtures/dialog';

const ALL = 'timezone=UTC&range=all&content=music&minimum_ms=0';
const RECENT = 'timezone=UTC&range=28d&content=music&minimum_ms=0';

beforeEach(() => {
  // jsdom has no top layer: open and close set the attribute.
  stubDialog();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});

const month = (
  m: string,
  events: number,
  rank: number | null,
): EntityMonth => ({
  month: m,
  events,
  measured_ms: events * 60000,
  rank,
});
const ranking = (n: number): Ranking => ({
  key: `spotify:track:${String(n).padStart(22, '0')}`,
  name: `Song ${n}`,
  artist: 'Beta',
  uri: null,
  count: 100 - n,
  measured_ms: 60000,
  measured_events: 1,
  first_observed: '2025-01-01',
});
const ARTIST: Detail = {
  kind: 'artist',
  key: 'beta',
  name: 'Beta',
  artist: 'Beta',
  music_artist: true,
  catalog: null,
  events: 6200,
  measured_ms: 6200 * 60000,
  measured_events: 6100,
  first: '2025-01-03T12:00:00Z',
  last: '2026-02-20T12:00:00Z',
  tracks: Array.from({ length: 14 }, (_, i) => ranking(i + 1)),
  albums: [],
  selection_events: 62000,
  months: [
    month('2025-01', 100, 3),
    month('2025-02', 0, null),
    month('2025-03', 900, 1),
    month('2025-04', 700, 1),
  ],
};
const item = (kind: CatalogKind, key: string, name: string): Ranking => ({
  key,
  name,
  artist: 'Beta',
  uri: null,
  count: 1,
  measured_ms: 0,
  measured_events: 0,
  first_observed: '',
});

const leader = (key: string, events: number) => ({
  key,
  name: key[0].toUpperCase() + key.slice(1),
  events,
  measured_ms: events * 60000,
  share: 0.4,
  time_share: 0.4,
});
/** Alpha leads January to May, Beta June to October, then Gamma. */
const STORIES = {
  from: '2025-01-03',
  to: '2026-02-20',
  months: Array.from({ length: 14 }, (_, k) => ({
    month: new Date(Date.UTC(2025, k, 1)).toISOString().slice(0, 7),
    events: 100,
    measured_ms: 6000000,
    leaders: [leader(k < 5 ? 'alpha' : k < 10 ? 'beta' : 'gamma', 40)],
  })),
  turning_points: [{ month: '2025-06' }, { month: '2025-11' }],
  era_names: [{ month: '2025-11', name: 'Winter tapes', updated_at: '' }],
  media: {},
};
const DAY = {
  day: '2026-11-20',
  today: true,
  content: 'music',
  first_day: '2015-09-06',
  media: {},
  years: [
    {
      year: 2025,
      day: '2025-11-20',
      events: 50,
      measured_ms: 0,
      measured_events: 0,
      artists: [
        {
          key: 'alpha',
          name: 'Alpha',
          events: 20,
          measured_ms: 0,
          measured_events: 0,
        },
        {
          key: 'beta',
          name: 'Beta',
          events: 12,
          measured_ms: 0,
          measured_events: 0,
        },
      ],
      songs: [],
    },
    {
      year: 2019,
      day: '2019-11-20',
      events: 70,
      measured_ms: 0,
      measured_events: 0,
      artists: [
        {
          key: 'beta',
          name: 'Beta',
          events: 34,
          measured_ms: 0,
          measured_events: 0,
        },
      ],
      songs: [],
    },
    {
      year: 2018,
      day: '2018-11-20',
      events: 9,
      measured_ms: 0,
      measured_events: 0,
      artists: [
        {
          key: 'gamma',
          name: 'Gamma',
          events: 9,
          measured_ms: 0,
          measured_events: 0,
        },
      ],
      songs: [],
    },
  ],
};

type Routes = Partial<Record<string, unknown | Error>>;
/** Answers each API path from `routes`; anything else is an unexpected request. */
function serve(routes: Routes) {
  const fetcher = vi.fn(async (input: string) => {
    const path = input.split('?')[0];
    const body = routes[path];
    if (body === undefined || body instanceof Error)
      return new Response(JSON.stringify({ error: 'Unavailable' }), {
        status: 500,
      });
    return new Response(JSON.stringify(body));
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
function open({
  kind = 'artist' as CatalogKind,
  entity = item('artist', 'beta', 'Beta'),
  query = ALL,
  client = createQueryClient(),
  wrap = (node: React.ReactNode) => node,
} = {}) {
  const close = vi.fn();
  renderWithQuery(
    wrap(
      <EntityDetails
        kind={kind}
        item={entity}
        query={query}
        timezone="UTC"
        close={close}
      />,
    ),
    client,
  );
  return { close, client };
}

it('portals the dialog out of a playing, paused moment root (R18)', async () => {
  serve({ '/api/entity': ARTIST });
  open({
    wrap: (node) => (
      <div className="home" data-moment="play" data-paused="">
        <div className="home-deck">{node}</div>
      </div>
    ),
  });
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  expect(dialog.parentElement).toBe(document.body);
  expect(dialog.closest('[data-moment], [data-paused], .home')).toBeNull();
  expect(document.querySelector('.home')).not.toContainElement(dialog);
});

it('heads the dialog as a deck: kind, selection, name, share and figures', async () => {
  const fetcher = serve({ '/api/entity': ARTIST });
  open();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  expect(
    within(dialog).getByRole('heading', { level: 2, name: 'Beta' }),
  ).toBeInTheDocument();
  expect(await within(dialog).findByText('10.0%')).toBeInTheDocument();
  expect(
    within(dialog).getByText('of your 62,000 counted listens'),
  ).toBeInTheDocument();
  expect(within(dialog).getByText('6,200')).toBeInTheDocument();
  expect(within(dialog).getByText('103')).toBeInTheDocument();
  expect(
    within(dialog).getByText('measured hours over 6,100 timed listens'),
  ).toBeInTheDocument();
  expect(dialog.querySelector('.details-kicker')).toHaveTextContent(
    'Artist · All history',
  );
  // The entity is asked for first, within the selection.
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    `/api/entity?${ALL}&kind=artist&key=beta`,
  );
});

it('draws its months as a read-only waveform with its peak and number-one runs', async () => {
  serve({ '/api/entity': ARTIST });
  open();
  const wave = await screen.findByRole('img', {
    name: 'Counted listens per month, January 2025 to April 2025. Most in March 2025: 900.',
  });
  expect(wave).toHaveAccessibleDescription(/Each bar is one month/);
  expect(within(wave.parentElement!).queryAllByRole('button')).toHaveLength(0);
  expect(wave.querySelectorAll('.kit-wave-bar')).toHaveLength(4);
  expect(wave.querySelectorAll('[data-gap]')).toHaveLength(1);
  const deck = wave.closest('.details-deck')!;
  expect(deck.querySelector('.kit-wave-tag')).toHaveTextContent(
    'Most listens Mar 2025 · 900',
  );
  expect(deck.querySelector('.kit-wave-band')).toHaveTextContent(
    'Number one, 2 months',
  );
  expect(deck.querySelector('.details-clock-peak')).toHaveTextContent(
    '#1chart peak among your artists, first in March 2025; 2 months at #1',
  );
  expect(screen.getByText('first recorded')).toBeInTheDocument();
  expect(screen.getByText('last recorded')).toBeInTheDocument();
});

it('certifies within the selection, with the next mark over All history only (R16)', async () => {
  serve({ '/api/entity': ARTIST });
  open();
  const cert = (
    await screen.findByText('Certified silver at 5,000 counted listens')
  ).closest('.details-cert')!;
  expect(cert.querySelector('.kit-pill')).toHaveTextContent('5K');
  expect(cert).toHaveTextContent('Silver');
  expect(cert).toHaveTextContent('3,800 more to 10,000 counted listens');
  expect(cert.querySelector('.kit-vinyl')).toHaveAttribute(
    'data-tier',
    'silver',
  );
  expect(cert.querySelector('.kit-vinyl-progress')).toBeInTheDocument();
  cleanup();

  serve({ '/api/entity': ARTIST });
  open({ query: RECENT });
  const recent = (
    await screen.findByText('Certified silver at 5,000 counted listens')
  ).closest('.details-cert')!;
  expect(recent).not.toHaveTextContent(/more to/);
  expect(recent.querySelector('.kit-vinyl-progress')).toBeNull();
  expect(screen.getByText(/Last 28 days/)).toBeInTheDocument();
});

it('certifies songs at the song marks', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: 'spotify:track:' + 'b'.repeat(22),
      name: 'Gold song',
      music_track: true,
      music_artist: undefined,
      events: 300,
    },
  });
  open({
    kind: 'track',
    entity: item('track', 'spotify:track:' + 'b'.repeat(22), 'Gold song'),
  });
  expect(
    await screen.findByText('Certified bronze at 250 counted listens'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/200 more to 500 counted listens/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/A song is certified at 250, 500 and 1,000/),
  ).toBeInTheDocument();
  // A song leads no era: the shelf is never asked about.
  expect(
    screen.queryByText('Eras it led on the shelf'),
  ).not.toBeInTheDocument();
});

it('lists the eras it led at once when the shelf is already loaded', async () => {
  const fetcher = serve({
    '/api/entity': ARTIST,
    '/api/chapters': { chapters: [] },
  });
  const client = createQueryClient();
  client.setQueryData(['listening-stories', ALL], STORIES);
  open({ client });
  const eras = (
    await screen.findByRole('heading', { name: 'Eras it led on the shelf' })
  ).closest('section')!;
  expect(
    await within(eras).findByText('Beta led 1 record of the shelf’s 3.'),
  ).toBeInTheDocument();
  // An unnamed era, titled by this artist, leads with its months.
  const [era] = within(eras).getAllByRole('listitem');
  expect(era).toHaveTextContent('02June to October 2025EP · led 5 of 5 months');
  expect(
    fetcher.mock.calls.some(([url]) =>
      url.startsWith('/api/listening-stories'),
    ),
  ).toBe(false);
});

it('ignores an invalidated Stories cache entry, stays closed until clicked, and fetches fresh eras on click', async () => {
  const user = userEvent.setup();
  const updatedStories = {
    ...STORIES,
    era_names: [
      ...STORIES.era_names,
      { month: '2025-06', name: 'Summer synth', updated_at: '' },
    ],
  };
  const fetcher = serve({
    '/api/entity': ARTIST,
    '/api/listening-stories/eras': updatedStories,
    '/api/chapters': { chapters: [] },
  });
  const client = createQueryClient();
  const stop = installAnalyticsFreshness(client);
  try {
    client.setQueryData(['listening-stories', ALL], STORIES);
    await client.invalidateQueries({ queryKey: ['listening-stories'] });
    expect(
      client.getQueryState(['listening-stories', ALL])?.isInvalidated,
    ).toBe(true);

    open({ client });
    const find = await screen.findByRole('button', {
      name: 'Find its eras on the shelf',
    });
    expect(
      fetcher.mock.calls.some(([url]) =>
        url.startsWith('/api/listening-stories'),
      ),
    ).toBe(false);

    await user.click(find);
    const eras = (
      await screen.findByRole('heading', { name: 'Eras it led on the shelf' })
    ).closest('section')!;
    expect(
      await within(eras).findByText('Beta led 1 record of the shelf’s 3.'),
    ).toBeInTheDocument();
    expect(within(eras).getByText('Summer synth')).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(
      `/api/listening-stories/eras?${ALL}`,
      expect.anything(),
    );
  } finally {
    stop();
  }
});

it('still auto-enables and refetches when the eras cache entry itself is invalidated', async () => {
  const updatedStories = {
    ...STORIES,
    era_names: [
      ...STORIES.era_names,
      { month: '2025-06', name: 'Summer synth', updated_at: '' },
    ],
  };
  const fetcher = serve({
    '/api/entity': ARTIST,
    '/api/listening-stories/eras': updatedStories,
    '/api/chapters': { chapters: [] },
  });
  const client = createQueryClient();
  const stop = installAnalyticsFreshness(client);
  try {
    client.setQueryData(['listening-stories', ALL, 'eras'], STORIES);
    await client.invalidateQueries({ queryKey: ['listening-stories'] });
    expect(
      client.getQueryState(['listening-stories', ALL, 'eras'])?.isInvalidated,
    ).toBe(true);

    open({ client });
    const eras = (
      await screen.findByRole('heading', { name: 'Eras it led on the shelf' })
    ).closest('section')!;
    expect(await within(eras).findByText('Summer synth')).toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledWith(
      `/api/listening-stories/eras?${ALL}`,
      expect.anything(),
    );
  } finally {
    stop();
  }
});

it('asks before loading the shelf, and says so when the artist led none', async () => {
  const user = userEvent.setup();
  const fetcher = serve({
    '/api/entity': { ...ARTIST, key: 'delta', name: 'Delta' },
    '/api/listening-stories/eras': STORIES,
    '/api/chapters': { chapters: [] },
  });
  open({ entity: item('artist', 'delta', 'Delta') });
  const find = await screen.findByRole('button', {
    name: 'Find its eras on the shelf',
  });
  expect(
    fetcher.mock.calls.some(([url]) =>
      url.startsWith('/api/listening-stories'),
    ),
  ).toBe(false);
  await user.click(find);
  expect(
    await screen.findByText('Delta led none of the shelf’s 3 records.'),
  ).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    `/api/listening-stories/eras?${ALL}`,
    expect.anything(),
  );
});

it('says the eras could not load, never that there are none, and retries', async () => {
  const user = userEvent.setup();
  const routes: Routes = {
    '/api/entity': ARTIST,
    '/api/listening-stories/eras': new Error('down'),
    '/api/chapters': { chapters: [] },
  };
  serve(routes);
  open();
  await user.click(
    await screen.findByRole('button', { name: 'Find its eras on the shelf' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Couldn’t load the eras.',
  );
  expect(screen.queryByText(/led none/)).not.toBeInTheDocument();
  routes['/api/listening-stories/eras'] = STORIES;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByText('Beta led 1 record of the shelf’s 3.'),
  ).toBeInTheDocument();
});

it('shows the years it was in the top three on this date', async () => {
  const fetcher = serve({
    '/api/entity': {
      ...ARTIST,
      on_this_day: {
        day: '2026-11-20',
        places: [
          {
            year: 2025,
            place: 2,
            events: 12,
            measured_ms: 0,
            measured_events: 0,
          },
          {
            year: 2019,
            place: 1,
            events: 34,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    },
  });
  open();
  const day = (
    await screen.findByRole('heading', { name: 'On this day' })
  ).closest('section')!;
  expect(day).toHaveTextContent(
    'On November 20 in past years, Beta was in your top three artists:',
  );
  expect(
    within(day)
      .getAllByRole('listitem')
      .map((li) => li.textContent),
  ).toEqual([
    '2025number 2 · 12 listensView in Activity',
    '2019number 1 · 34 listensView in Activity',
  ]);
  expect(
    fetcher.mock.calls.some(([url]) => url.startsWith('/api/on-this-day')),
  ).toBe(false);
});

it('leaves on this day out when it never placed or on legacy payloads without cached data, and still opens', async () => {
  const fetcherNull = serve({
    '/api/entity': {
      ...ARTIST,
      key: 'delta',
      name: 'Delta',
      on_this_day: null,
    },
  });
  open({ entity: item('artist', 'delta', 'Delta') });
  expect(await screen.findByText('6,200')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'On this day' }),
  ).not.toBeInTheDocument();
  expect(
    fetcherNull.mock.calls.some(([url]) => url.startsWith('/api/on-this-day')),
  ).toBe(false);
  cleanup();
  const fetcherLegacy = serve({ '/api/entity': ARTIST });
  open();
  expect(await screen.findByText('6,200')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'On this day' }),
  ).not.toBeInTheDocument();
  expect(
    fetcherLegacy.mock.calls.some(([url]) =>
      url.startsWith('/api/on-this-day'),
    ),
  ).toBe(false);
});

it('does not fetch /api/on-this-day when opening an uncached artist or track dialog', async () => {
  const artistFetch = serve({
    '/api/entity': { ...ARTIST, on_this_day: null },
  });
  open({ kind: 'artist', entity: item('artist', 'beta', 'Beta') });
  expect(await screen.findByText('6,200')).toBeInTheDocument();
  expect(artistFetch.mock.calls.map(([url]) => url.split('?')[0])).toEqual([
    '/api/entity',
  ]);
  cleanup();

  const trackKey = 'spotify:track:' + '1'.repeat(22);
  const trackFetch = serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: trackKey,
      name: 'Song 1',
      music_artist: undefined,
      music_track: true,
      on_this_day: {
        day: '2026-11-20',
        places: [
          {
            year: 2024,
            place: 1,
            events: 7,
            measured_ms: 420000,
            measured_events: 7,
          },
        ],
      },
    },
  });
  open({ kind: 'track', entity: item('track', trackKey, 'Song 1') });
  const day = (
    await screen.findByRole('heading', { name: 'On this day' })
  ).closest('section')!;
  expect(day).toHaveTextContent(
    'On November 20 in past years, Song 1 was in your top three songs:',
  );
  expect(within(day).getByRole('listitem')).toHaveTextContent(
    '2024number 1 · 7 listens',
  );
  expect(trackFetch.mock.calls.map(([url]) => url.split('?')[0])).toEqual([
    '/api/entity',
  ]);
});

it('keeps the lists, notes and close, showing ten tracks until asked for all', async () => {
  const user = userEvent.setup();
  serve({
    '/api/entity': {
      ...ARTIST,
      grouping: {
        key: 'g',
        name: 'Beta',
        artist: 'Beta',
        album: null,
        members: [ranking(1), ranking(2)],
      },
    },
  });
  const { close } = open();
  const tracks = (
    await screen.findByRole('heading', { name: 'Tracks in this selection' })
  ).closest('section')!;
  expect(within(tracks).getAllByRole('listitem')).toHaveLength(10);
  await user.click(
    within(tracks).getByRole('button', { name: 'Show all 14 tracks' }),
  );
  expect(within(tracks).getAllByRole('listitem')).toHaveLength(14);
  expect(
    within(tracks).getByRole('button', { name: 'Show the first 10' }),
  ).toHaveAttribute('aria-expanded', 'true');
  expect(
    screen.getByRole('heading', { name: 'Albums in your history' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('No album names recorded for this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/These statistics combine 2 Spotify IDs/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Saved catalog data' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Exclude artist Beta' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Catalog & options' }));
  expect(
    screen.getByRole('heading', { name: 'Saved catalog data' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Exclude artist Beta' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  expect(close).toHaveBeenCalledOnce();
});

it('counts each listed track in listens, as the deck does, and one as a listen', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      tracks: [
        { ...ranking(1), name: 'Played twice', count: 2 },
        { ...ranking(2), name: 'Played once', count: 1 },
      ],
    },
  });
  open();
  const tracks = (
    await screen.findByRole('heading', { name: 'Tracks in this selection' })
  ).closest('section')!;
  const [twice, once] = within(tracks).getAllByRole('listitem');
  expect(twice).toHaveTextContent('Played twice');
  expect(within(twice).getByText('2 listens')).toBeInTheDocument();
  expect(once).toHaveTextContent('Played once');
  expect(within(once).getByText('1 listen')).toBeInTheDocument();
});

it('says one counted listen and one timed listen for a single play', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      events: 1,
      selection_events: 1,
      measured_events: 1,
      measured_ms: 60000,
      months: [month('2025-01', 1, 1)],
    },
  });
  open();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  expect(
    await within(dialog).findByText('of your 1 counted listen'),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText('measured hours over 1 timed listen'),
  ).toBeInTheDocument();
});

it('names an unmatched song’s identity, and draws from older payloads without months', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: 'local:music:beta:song',
      name: 'Song',
      months: undefined,
      selection_events: undefined,
    },
  });
  open({
    kind: 'track',
    entity: item('track', 'local:music:beta:song', 'Song'),
  });
  expect(
    await screen.findByText(/This history identity uses source names/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('img', { name: /Counted listens per month/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByText('counted listens')).toBeInTheDocument();
  expect(screen.queryByText(/^of your/)).not.toBeInTheDocument();
  expect(screen.getByText('first recorded')).toBeInTheDocument();
});

it('draws no wave for fewer than three months, and initials without a picture', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      events: 197,
      months: [month('2026-09', 197, 1)],
      selection_events: 697,
    },
  });
  open({ query: 'timezone=UTC&range=custom&from=2026-09-01&to=2026-09-30' });
  expect(await screen.findByText('28.3%')).toBeInTheDocument();
  expect(
    screen.queryByRole('img', { name: /Counted listens/ }),
  ).not.toBeInTheDocument();
  expect(screen.getByText('first recorded')).toBeInTheDocument();
  expect(screen.getByText(/chart peak among your artists/)).toBeInTheDocument();
  // No saved picture: the deck shows the initials on the artist's colour.
  // The record's label repeats it, hidden: the picture is read once.
  const art = screen.getByRole('img', { name: 'No saved artwork for Beta' });
  expect(art).toHaveTextContent('BE');
  expect(document.querySelector('.details-art')).toContainElement(art);
  expect(document.querySelector('.details-vinyl')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(screen.getByText(/2026-09-01 – 2026-09-30/)).toBeInTheDocument();
  expect(
    screen.getByText('Not certified in this selection'),
  ).toBeInTheDocument();
});

it('keeps the deck in place when Artist options moves it to a new key', async () => {
  const user = userEvent.setup();
  let release: (body: Detail) => void = () => {};
  const candidate = {
    kind: 'artist' as const,
    id: 'c'.repeat(22),
    name: 'Beta',
    artist: 'Beta',
    image: null,
    album: null,
    album_id: null,
    genres: [],
    release_date: null,
    source: 'spotify-api' as const,
    recovered_at: '2026-01-01T00:00:00Z',
  };
  const fetcher = vi.fn(async (input: string) => {
    if (input.startsWith('/api/artists/profile'))
      return new Response(JSON.stringify({ key: 'beta group' }));
    if (input.includes('key=beta%20group'))
      return new Promise<Response>((resolve) => {
        release = (body) => resolve(new Response(JSON.stringify(body)));
      });
    if (input.startsWith('/api/entity'))
      return new Response(
        JSON.stringify({
          ...ARTIST,
          artist_config: {
            key: 'beta',
            name: 'Beta',
            revision: 7,
            group: null,
            profile: null,
            members: [
              { key: 'beta', name: 'Beta', count: 6200, group_key: null },
            ],
            candidates: [candidate],
          },
        }),
      );
    return new Response('{}', { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);
  open();
  expect(await screen.findByText('6,200')).toBeInTheDocument();
  const wave = document.querySelector('.details-wave');
  await user.click(screen.getByRole('tab', { name: 'Catalog & options' }));
  await user.click(screen.getByText('Choose metadata profile'));
  await user.click(screen.getByRole('button', { name: 'Use this profile' }));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(([url]) => url.includes('key=beta%20group')),
    ).toBe(true),
  );
  // While the new key loads, the last details stay: nothing empties, and
  // the months are the same element, so their entrance does not play again.
  expect(screen.getByText('6,200')).toBeInTheDocument();
  expect(document.querySelector('.details-wave')).toBe(wave);
  release({ ...ARTIST, key: 'beta group', name: 'Beta', events: 7000 });
  expect(await screen.findByText('7,000')).toBeInTheDocument();
  expect(document.querySelector('.details-wave')).toBe(wave);
});

it('details an album: its marks and its chart, with no eras and no date', async () => {
  const fetcher = serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'album',
      key: 'beta:first',
      name: 'First',
      music_artist: undefined,
      events: 1200,
    },
  });
  open({ kind: 'album', entity: item('album', 'beta:first', 'First') });
  expect(
    await screen.findByText('Certified bronze at 1,000 counted listens'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/An album is certified at 1,000, 5,000 and 10,000/),
  ).toBeInTheDocument();
  expect(screen.getByText(/chart peak among your albums/)).toBeInTheDocument();
  expect(document.querySelector('.details-kicker')).toHaveTextContent(
    'Album · All history',
  );
  expect(
    screen.getByText('Beta', { selector: '.details-by' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Eras it led on the shelf'),
  ).not.toBeInTheDocument();
  expect(
    fetcher.mock.calls.some(([url]) => url.startsWith('/api/on-this-day')),
  ).toBe(false);
});

it('fits CJK and long names, and a single listen is the whole selection', async () => {
  serve({
    '/api/entity': {
      ...ARTIST,
      key: 'ueda',
      name: '植田真梨恵',
      events: 1,
      selection_events: 1,
      measured_events: 0,
      months: [month('2025-01', 1, 1)],
    },
  });
  open({ entity: item('artist', 'ueda', '植田真梨恵') });
  const name = await screen.findByRole('heading', {
    level: 2,
    name: '植田真梨恵',
  });
  expect(name).toHaveAttribute('data-cjk');
  expect(name).not.toHaveAttribute('data-long');
  expect(await screen.findByText('100.0%')).toBeInTheDocument();
  expect(screen.getByText('unknown')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/NaN|Infinity/);
  cleanup();
  serve({
    '/api/entity': { ...ARTIST, name: 'The Artist Formerly Known As Beta' },
  });
  open();
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'The Artist Formerly Known As Beta',
    }),
  ).toHaveAttribute('data-long');
});

it('presses the eras alone when the chapters fail', async () => {
  const user = userEvent.setup();
  serve({
    '/api/entity': ARTIST,
    '/api/listening-stories/eras': STORIES,
    '/api/chapters': new Error('down'),
  });
  open();
  await user.click(
    await screen.findByRole('button', { name: 'Find its eras on the shelf' }),
  );
  expect(
    await screen.findByText('Beta led 1 record of the shelf’s 3.'),
  ).toBeInTheDocument();
});

it('gives tied years on this day the same place and falls back passively to cached on-this-day data on legacy payloads', async () => {
  const embeddedFetch = serve({
    '/api/entity': {
      ...ARTIST,
      on_this_day: {
        day: '2026-11-20',
        places: [
          {
            year: 2025,
            place: 1,
            events: 12,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    },
  });
  open();
  const embeddedDay = (
    await screen.findByRole('heading', { name: 'On this day' })
  ).closest('section')!;
  expect(within(embeddedDay).getByRole('listitem')).toHaveTextContent(
    '2025number 1 · 12 listens',
  );
  expect(
    embeddedFetch.mock.calls.some(([url]) =>
      url.startsWith('/api/on-this-day'),
    ),
  ).toBe(false);
  cleanup();

  // Legacy cached entity payload without `on_this_day` reads already-cached
  // `['on-this-day', query]` passively without triggering a network fetch.
  const tied = {
    ...DAY,
    years: [
      {
        ...DAY.years[0],
        artists: [
          {
            key: 'alpha',
            name: 'Alpha',
            events: 12,
            measured_ms: 0,
            measured_events: 0,
          },
          {
            key: 'beta',
            name: 'Beta',
            events: 12,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    ],
  };
  const client = createQueryClient();
  client.setQueryData(['on-this-day', ALL], tied);
  const legacyFetch = serve({ '/api/entity': ARTIST });
  open({ client });
  const day = (
    await screen.findByRole('heading', { name: 'On this day' })
  ).closest('section')!;
  expect(within(day).getByRole('listitem')).toHaveTextContent(
    '2025number 1 · 12 listens',
  );
  expect(
    legacyFetch.mock.calls.some(([url]) => url.startsWith('/api/on-this-day')),
  ).toBe(false);
});

it('leads a named era with its name, and folds a long run of eras', async () => {
  const user = userEvent.setup();
  // Gamma leads the named era; then eight more of its own, one a month.
  const months = [
    ...STORIES.months,
    ...Array.from({ length: 8 }, (_, k) => ({
      month: new Date(Date.UTC(2026, 2 + k, 1)).toISOString().slice(0, 7),
      events: 100,
      measured_ms: 6000000,
      leaders: [leader('gamma', 40)],
    })),
  ];
  serve({
    '/api/entity': { ...ARTIST, key: 'gamma', name: 'Gamma' },
    '/api/listening-stories/eras': {
      ...STORIES,
      months,
      turning_points: [
        ...STORIES.turning_points,
        ...months.slice(14).map((m) => ({ month: m.month })),
      ],
    },
    '/api/chapters': { chapters: [] },
  });
  open({ entity: item('artist', 'gamma', 'Gamma') });
  await user.click(
    await screen.findByRole('button', { name: 'Find its eras on the shelf' }),
  );
  expect(
    await screen.findByText('Gamma led 9 records of the shelf’s 11.'),
  ).toBeInTheDocument();
  const eras = screen
    .getByRole('heading', { name: 'Eras it led on the shelf' })
    .closest('section')!;
  const items = within(eras).getAllByRole('listitem');
  expect(items).toHaveLength(6);
  expect(items[0]).toHaveTextContent(
    'Winter tapesEP · November 2025 to February 2026 · led 4 of 4 months',
  );
  await user.click(
    within(eras).getByRole('button', { name: 'Show all 9 records' }),
  );
  expect(within(eras).getAllByRole('listitem')).toHaveLength(9);
});

it('drills into tracks inside the same modal with Back and breadcrumb history and restores focus on backdrop close', async () => {
  const user = userEvent.setup();
  const trackKey = `spotify:track:${String(1).padStart(22, '0')}`;
  const TRACK: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 1',
    artist: 'Beta',
    music_artist: undefined,
    music_track: true,
    events: 99,
    tracks: [],
    albums: [],
  };
  const fetcher = vi.fn(async (input: string) => {
    if (input.includes('kind=track'))
      return new Response(JSON.stringify(TRACK));
    if (input.startsWith('/api/entity'))
      return new Response(JSON.stringify(ARTIST));
    return new Response('{}', { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);

  const opener = document.createElement('button');
  opener.textContent = 'Open Beta';
  document.body.append(opener);
  opener.focus();

  const close = vi.fn();
  const onOpenJourney = vi.fn();
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item('artist', 'beta', 'Beta')}
      query={ALL}
      timezone="UTC"
      close={close}
      returnFocusTo={opener}
      onOpenJourney={onOpenJourney}
    />,
  );

  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  expect(
    within(dialog).queryByRole('button', { name: 'Back' }),
  ).not.toBeInTheDocument();

  // Secondary Discovery journey button appears for artists.
  await user.click(
    within(dialog).getByRole('button', { name: 'Discovery journey' }),
  );
  expect(onOpenJourney).toHaveBeenCalledWith('beta');

  // Drill into Song 1 inside the same dialog.
  const tracksSection = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(within(tracksSection).getAllByRole('button')[0]);
  expect(
    await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(
    within(dialog).getByRole('button', { name: 'Back' }),
  ).toBeInTheDocument();
  const nav = within(dialog).getByRole('navigation', { name: 'Breadcrumb' });
  expect(nav).toHaveTextContent('Beta');
  expect(nav).toHaveTextContent('Song 1');

  // Click Back to return to Beta.
  await user.click(within(dialog).getByRole('button', { name: 'Back' }));
  expect(
    await within(dialog).findByRole('heading', { level: 2, name: 'Beta' }),
  ).toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Back' }),
  ).not.toBeInTheDocument();

  // Drill in again, then dismiss by clicking the backdrop; focus restores to opener.
  const tracksAgain = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(within(tracksAgain).getAllByRole('button')[0]);
  await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' });
  await user.click(dialog);
  expect(close).toHaveBeenCalledOnce();
  expect(opener).toHaveFocus();
  opener.remove();
});

function drillSetup() {
  const trackKey = `spotify:track:${String(1).padStart(22, '0')}`;
  const TRACK: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 1',
    artist: 'Beta',
    music_artist: undefined,
    music_track: true,
    events: 99,
    tracks: [],
    albums: [],
  };
  let release: () => void = () => {};
  const trackGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetcher = vi.fn(async (input: string) => {
    if (input.includes('kind=track')) {
      await trackGate;
      return new Response(JSON.stringify(TRACK));
    }
    if (input.startsWith('/api/entity'))
      return new Response(JSON.stringify(ARTIST));
    return new Response('{}', { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);
  const close = vi.fn();
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item('artist', 'beta', 'Beta')}
      query={ALL}
      timezone="UTC"
      close={close}
    />,
  );
  return { close, release: () => release() };
}

async function drillIntoFirstTrack(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
) {
  const tracks = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(within(tracks).getAllByRole('button')[0]);
}

it('never shows the last entity’s figures under the entity drilled into', async () => {
  const user = userEvent.setup();
  const { release } = drillSetup();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  await within(dialog).findByRole('heading', {
    name: 'Tracks in this selection',
  });
  await drillIntoFirstTrack(user, dialog);

  // The song is still loading: its own name, no borrowed artist figures.
  expect(
    within(dialog).getByRole('heading', { level: 2, name: 'Song 1' }),
  ).toBeInTheDocument();
  const nav = within(dialog).getByRole('navigation', { name: 'Breadcrumb' });
  expect(nav).toHaveTextContent(/^Beta\s*\/\s*Song 1$/);
  expect(
    within(dialog).queryByRole('heading', {
      name: 'Tracks in this selection',
    }),
  ).not.toBeInTheDocument();
  expect(within(dialog).getByText('Loading listening details…')).toBeVisible();

  release();
  expect(
    await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' }),
  ).toBeInTheDocument();
});

it('opens with a sticky header bar carrying the title and round close button, adding Back when drilled in', async () => {
  const user = userEvent.setup();
  const { release } = drillSetup();
  release();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  const header = dialog.querySelector<HTMLElement>('.ui-dialog-header')!;
  expect(header).not.toBeNull();
  expect(header.querySelector('.details-header-title')).toHaveTextContent(
    'Beta',
  );
  expect(
    within(header).queryByRole('button', { name: 'Back' }),
  ).not.toBeInTheDocument();
  const close = within(header).getByRole('button', { name: 'Close details' });
  expect(close).toHaveClass('ui-dialog-close-floating');
  expect(close.querySelector('svg')).toHaveAttribute('width', '20');

  // Drilled in, the header bar swaps the title for Back and the breadcrumb,
  // keeping the same close button.
  await drillIntoFirstTrack(user, dialog);
  const drilledHeader = dialog.querySelector<HTMLElement>('.ui-dialog-header')!;
  expect(drilledHeader.querySelector('.details-header-title')).toBeNull();
  expect(
    within(drilledHeader).getByRole('button', { name: 'Back' }),
  ).toBeVisible();
  expect(
    within(drilledHeader).getByRole('button', { name: 'Close details' }),
  ).toHaveClass('ui-dialog-close-floating');
});

it('keeps focus in the dialog: on Back after drilling, on the title after Back reaches the top', async () => {
  const user = userEvent.setup();
  const { release, close } = drillSetup();
  release();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  await drillIntoFirstTrack(user, dialog);
  await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' });
  // The row drilled into is gone; focus waits on Back, not the page behind.
  expect(within(dialog).getByRole('button', { name: 'Back' })).toHaveFocus();

  await user.keyboard('{Enter}');
  const title = await within(dialog).findByRole('heading', {
    level: 2,
    name: 'Beta',
  });
  expect(title).toHaveFocus();

  // Escape from there still closes the details.
  await user.keyboard('{Escape}');
  expect(close).toHaveBeenCalledOnce();
});

it('scrolls a non-sticky anchor above the tab bar into view on tab selection while keeping the wave mounted', async () => {
  const user = userEvent.setup();
  serve({ '/api/entity': ARTIST });
  open();
  expect(await screen.findByText('6,200')).toBeInTheDocument();

  const anchor = document.querySelector<HTMLElement>('.details-tabs-anchor')!;
  const tabs = document.querySelector<HTMLElement>('.details-tabs')!;
  const wave = document.querySelector('.details-wave');
  expect(anchor).toBeInTheDocument();
  expect(anchor).toHaveAttribute('aria-hidden', 'true');
  expect(anchor.nextElementSibling).toBe(tabs);

  const anchorScrollIntoView = vi.fn();
  const tabsScrollIntoView = vi.fn();
  anchor.scrollIntoView = anchorScrollIntoView;
  tabs.scrollIntoView = tabsScrollIntoView;

  await user.click(screen.getByRole('tab', { name: 'Catalog & options' }));
  expect(anchorScrollIntoView).toHaveBeenCalledWith({
    block: 'start',
    behavior: 'smooth',
  });
  expect(tabsScrollIntoView).not.toHaveBeenCalled();
  expect(document.querySelector('.details-wave')).toBe(wave);

  anchorScrollIntoView.mockClear();
  document.documentElement.setAttribute('data-reduce-motion', '');
  try {
    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(anchorScrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: 'auto',
    });
    expect(tabsScrollIntoView).not.toHaveBeenCalled();
    expect(document.querySelector('.details-wave')).toBe(wave);
  } finally {
    document.documentElement.removeAttribute('data-reduce-motion');
  }
});

it('links entity detail tabs to the tabpanel and switches sections with arrow keys', async () => {
  const user = userEvent.setup();
  serve({ '/api/entity': ARTIST });
  open();
  expect(await screen.findByText('6,200')).toBeInTheDocument();

  const tablist = screen.getByRole('tablist', {
    name: 'Entity details sections',
  });
  expect(tablist).toHaveAttribute('aria-orientation', 'horizontal');
  const overviewTab = screen.getByRole('tab', { name: 'Overview' });
  const catalogTab = screen.getByRole('tab', { name: 'Catalog & options' });
  const panel = screen.getByRole('tabpanel', { name: 'Overview' });

  expect(overviewTab).toHaveAttribute('aria-selected', 'true');
  expect(overviewTab).toHaveAttribute('aria-controls', panel.id);
  expect(panel).toHaveAttribute('aria-labelledby', overviewTab.id);

  overviewTab.focus();
  await user.keyboard('{ArrowRight}');
  expect(catalogTab).toHaveFocus();
  expect(catalogTab).toHaveAttribute('aria-selected', 'true');
  const catalogPanel = screen.getByRole('tabpanel', {
    name: 'Catalog & options',
  });
  expect(catalogTab).toHaveAttribute('aria-controls', catalogPanel.id);
  expect(catalogPanel).toHaveAttribute('aria-labelledby', catalogTab.id);
  expect(
    screen.getByRole('heading', { name: 'Saved catalog data' }),
  ).toBeInTheDocument();

  await user.keyboard('{ArrowLeft}');
  expect(overviewTab).toHaveFocus();
  expect(overviewTab).toHaveAttribute('aria-selected', 'true');
  expect(
    screen.getByRole('tabpanel', { name: 'Overview' }),
  ).toBeInTheDocument();
});

it('embeds the artwork frame editor inside the details hero deck while keeping the live artwork mounted', async () => {
  const user = userEvent.setup();
  serve({ '/api/entity': ARTIST });
  open();
  expect(await screen.findByText('6,200')).toBeInTheDocument();

  const dialog = screen.getByRole('dialog', { name: 'Beta' });
  const deckTop = dialog.querySelector('.details-deck-top')!;
  const art = deckTop.querySelector('.details-art > .artist-art')!;
  expect(art).toHaveAttribute('data-finish', 'Sleeve');

  await user.click(within(dialog).getByRole('button', { name: 'Frame art' }));
  const heading = await within(dialog).findByRole('heading', {
    name: 'Artwork frame',
  });
  expect(heading).toHaveFocus();
  expect(deckTop.querySelector('.details-meta .artist-editor')).not.toBeNull();
  expect(deckTop.querySelector('.artist-preview')).toBeNull();
  expect(deckTop.querySelector('.details-art > .artist-art')).toBe(art);
  expect(screen.getByRole('dialog', { name: 'Beta' })).toBe(dialog);

  await user.click(within(dialog).getByRole('button', { name: 'Gallery' }));
  expect(art).toHaveAttribute('data-finish', 'Gallery');

  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(art).toHaveAttribute('data-finish', 'Sleeve');
  expect(deckTop.querySelector('.artist-editor')).toBeNull();
  expect(
    within(dialog).getByRole('button', { name: 'Frame art' }),
  ).toHaveFocus();
});

it('scrolls a tall details deck clipped behind the sticky dialog header to start when opening the frame editor', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const origRect = HTMLElement.prototype.getBoundingClientRect;
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'DIALOG') {
        return { top: 0, bottom: 800, height: 800 } as DOMRect;
      }
      if (this.classList.contains('ui-dialog-header')) {
        return { top: 0, bottom: 64, height: 64 } as DOMRect;
      }
      if (this.classList.contains('details-deck-top')) {
        return { top: 24, bottom: 860, height: 836 } as DOMRect;
      }
      return origRect.call(this);
    });
  try {
    serve({ '/api/entity': ARTIST });
    open();
    expect(await screen.findByText('6,200')).toBeInTheDocument();

    const dialog = screen.getByRole('dialog', { name: 'Beta' });
    const deckTop = dialog.querySelector('.details-deck-top')!;
    expect(dialog.querySelector('.ui-dialog-header')).not.toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Frame art' }));
    const heading = await within(dialog).findByRole('heading', {
      name: 'Artwork frame',
    });
    await vi.waitFor(() => {
      expect(heading).toHaveFocus();
      expect(scroll).toHaveBeenCalledTimes(1);
    });
    expect(scroll.mock.contexts[0]).toBe(deckTop);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'start',
      behavior: 'smooth',
    });
  } finally {
    rectSpy.mockRestore();
    // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
    delete Element.prototype.scrollIntoView;
  }
});

it('navigates from a song modal to its parent artist and primary album and opens Discovery journey with artist_key', async () => {
  const user = userEvent.setup();
  const trackKey = `spotify:track:${String(1).padStart(22, '0')}`;
  const albumKey = 'beta:con todo el mundo';
  const ALBUM_RANKING: Ranking = {
    key: albumKey,
    name: 'Con Todo El Mundo',
    artist: 'Beta',
    uri: null,
    count: 42,
    measured_ms: 42 * 60000,
    measured_events: 42,
    first_observed: '2025-01-01',
  };
  const TRACK: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 1',
    artist: 'Beta',
    artist_key: 'group:beta-canonical',
    music_artist: undefined,
    music_track: true,
    events: 99,
    tracks: [],
    albums: [ALBUM_RANKING],
    catalog: {
      kind: 'track',
      id: '1'.padStart(22, '0'),
      name: 'Song 1',
      artist: 'Beta',
      album: 'Catalog Fallback Album',
      album_id: null,
      image: null,
      genres: [],
      release_date: null,
      source: 'spotify-api',
      recovered_at: '2025-01-01',
    },
  };
  const ALBUM: Detail = {
    ...ARTIST,
    kind: 'album',
    key: albumKey,
    name: 'Con Todo El Mundo',
    artist: 'Beta',
    artist_key: 'group:beta-canonical',
    music_artist: undefined,
    events: 120,
    tracks: [ranking(1)],
    albums: [],
  };
  const GROUPED_ARTIST: Detail = {
    ...ARTIST,
    key: 'group:beta-canonical',
    artist_key: 'group:beta-canonical',
    albums: [ALBUM_RANKING],
  };

  const fetcher = vi.fn(async (input: string) => {
    if (input.includes('kind=track'))
      return new Response(JSON.stringify(TRACK));
    if (input.includes('kind=album'))
      return new Response(JSON.stringify(ALBUM));
    if (input.includes('kind=artist'))
      return new Response(JSON.stringify(GROUPED_ARTIST));
    return new Response('{}', { status: 500 });
  });
  vi.stubGlobal('fetch', fetcher);

  const onOpenJourney = vi.fn();
  renderWithQuery(
    <EntityDetails
      kind="track"
      item={item('track', trackKey, 'Song 1')}
      query={ALL}
      timezone="UTC"
      close={vi.fn()}
      onOpenJourney={onOpenJourney}
    />,
  );

  const dialog = await screen.findByRole('dialog', { name: 'Song 1' });
  const deck = dialog.querySelector<HTMLElement>('.details-deck')!;

  // Discovery journey pill is exposed on songs and passes the canonical artist_key.
  const journeyBtn = await within(deck).findByRole('button', {
    name: 'Discovery journey',
  });
  await user.click(journeyBtn);
  expect(onOpenJourney).toHaveBeenCalledWith('group:beta-canonical');

  // History-backed primary album (Con Todo El Mundo) is preferred over catalog.album.
  const by = deck.querySelector<HTMLElement>('.details-by')!;
  expect(by).not.toHaveTextContent('Catalog Fallback Album');
  const albumLink = within(by).getByRole('button', {
    name: 'Con Todo El Mundo',
  });
  await user.click(albumLink);

  expect(
    await within(dialog).findByRole('heading', {
      level: 2,
      name: 'Con Todo El Mundo',
    }),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Back' })).toHaveFocus();
  expect(
    within(dialog).getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveTextContent(/^Song 1\s*\/\s*Con Todo El Mundo$/);

  // Album modal also exposes Discovery journey and an interactive artist credit.
  await user.click(
    await within(deck).findByRole('button', { name: 'Discovery journey' }),
  );
  expect(onOpenJourney).toHaveBeenCalledTimes(2);
  expect(onOpenJourney).toHaveBeenLastCalledWith('group:beta-canonical');

  const albumBy = deck.querySelector<HTMLElement>('.details-by')!;
  await user.click(within(albumBy).getByRole('button', { name: 'Beta' }));
  expect(
    await within(dialog).findByRole('heading', { level: 2, name: 'Beta' }),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Back' })).toHaveFocus();
  expect(
    within(dialog).getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveTextContent(/^Song 1\s*\/\s*Con Todo El Mundo\s*\/\s*Beta$/);
});

it('falls back to plain text credits and hides Discovery journey while loading or without canonical keys', async () => {
  const trackKey = `spotify:track:${String(2).padStart(22, '0')}`;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const TRACK_NO_KEYS: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 2',
    artist: 'Beta',
    artist_key: undefined,
    music_artist: undefined,
    music_track: true,
    events: 10,
    tracks: [],
    albums: [],
    catalog: {
      kind: 'track',
      id: '2'.padStart(22, '0'),
      name: 'Song 2',
      artist: 'Beta',
      album: 'Plain Catalog Album',
      album_id: null,
      image: null,
      genres: [],
      release_date: null,
      source: 'spotify-api',
      recovered_at: '2025-01-01',
    },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      await gate;
      return new Response(JSON.stringify(TRACK_NO_KEYS));
    }),
  );

  renderWithQuery(
    <EntityDetails
      kind="track"
      item={item('track', trackKey, 'Song 2')}
      query={ALL}
      timezone="UTC"
      close={vi.fn()}
      onOpenJourney={vi.fn()}
    />,
  );

  const dialog = await screen.findByRole('dialog', { name: 'Song 2' });
  const deck = dialog.querySelector<HTMLElement>('.details-deck')!;
  // While loading: artist is plain text, no interactive credit buttons, no Discovery journey.
  expect(deck.querySelector('.details-by')).toHaveTextContent('Beta');
  expect(
    within(deck.querySelector<HTMLElement>('.details-by')!).queryAllByRole(
      'button',
    ),
  ).toHaveLength(0);
  expect(
    within(deck).queryByRole('button', { name: 'Discovery journey' }),
  ).not.toBeInTheDocument();

  // After loading without artist_key or history-backed albums: catalog.album is plain text.
  release();
  expect(await within(deck).findByText('Plain Catalog Album')).toBeVisible();
  expect(
    within(deck.querySelector<HTMLElement>('.details-by')!).queryAllByRole(
      'button',
    ),
  ).toHaveLength(0);
  expect(
    within(deck).queryByRole('button', { name: 'Discovery journey' }),
  ).not.toBeInTheDocument();
});

it('pops back to an existing stack entry instead of pushing duplicates when navigating upward', async () => {
  const user = userEvent.setup();
  const trackKey = `spotify:track:${String(1).padStart(22, '0')}`;
  const albumKey = 'beta:first album';
  const ALBUM_RANKING: Ranking = {
    key: albumKey,
    name: 'First Album',
    artist: 'Beta',
    uri: null,
    count: 50,
    measured_ms: 50 * 60000,
    measured_events: 50,
    first_observed: '2025-01-01',
  };
  const ARTIST_WITH_ALBUM: Detail = {
    ...ARTIST,
    artist_key: 'beta',
    albums: [ALBUM_RANKING],
  };
  const ALBUM_DETAIL: Detail = {
    ...ARTIST,
    kind: 'album',
    key: albumKey,
    name: 'First Album',
    artist: 'Beta',
    artist_key: 'beta',
    music_artist: undefined,
    events: 50,
    tracks: [ranking(1)],
    albums: [],
  };
  const TRACK_DETAIL: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 1',
    artist: 'Beta',
    artist_key: 'beta',
    music_artist: undefined,
    music_track: true,
    events: 25,
    tracks: [],
    albums: [ALBUM_RANKING],
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.includes('kind=track'))
        return new Response(JSON.stringify(TRACK_DETAIL));
      if (input.includes('kind=album'))
        return new Response(JSON.stringify(ALBUM_DETAIL));
      if (input.includes('kind=artist'))
        return new Response(JSON.stringify(ARTIST_WITH_ALBUM));
      return new Response('{}', { status: 500 });
    }),
  );

  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item('artist', 'beta', 'Beta')}
      query={ALL}
      timezone="UTC"
      close={vi.fn()}
    />,
  );

  const dialog = await screen.findByRole('dialog', { name: 'Beta' });

  // Drill Artist -> Album -> Song.
  const albumsSection = (
    await within(dialog).findByRole('heading', {
      name: 'Albums in your history',
    })
  ).closest('section')!;
  await user.click(
    within(albumsSection).getByRole('button', { name: /First Album/ }),
  );
  await within(dialog).findByRole('heading', { level: 2, name: 'First Album' });

  const tracksSection = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(
    within(tracksSection).getByRole('button', { name: /Song 1/ }),
  );
  await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' });

  expect(
    within(dialog).getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveTextContent(/^Beta\s*\/\s*First Album\s*\/\s*Song 1$/);

  // Clicking the album credit pops back to First Album (stack length 2), not a duplicate.
  const byOnSong = dialog.querySelector<HTMLElement>('.details-by')!;
  await user.click(
    within(byOnSong).getByRole('button', { name: 'First Album' }),
  );
  await within(dialog).findByRole('heading', { level: 2, name: 'First Album' });
  expect(
    within(dialog).getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveTextContent(/^Beta\s*\/\s*First Album$/);
  expect(within(dialog).getByRole('button', { name: 'Back' })).toHaveFocus();

  // Drill into Song 1 again, then click Beta artist credit -> pops directly to root Artist.
  const tracksAgain = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(within(tracksAgain).getByRole('button', { name: /Song 1/ }));
  await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' });

  const byOnSongAgain = dialog.querySelector<HTMLElement>('.details-by')!;
  await user.click(within(byOnSongAgain).getByRole('button', { name: 'Beta' }));
  const artistTitle = await within(dialog).findByRole('heading', {
    level: 2,
    name: 'Beta',
  });
  expect(
    within(dialog).queryByRole('button', { name: 'Back' }),
  ).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole('navigation', { name: 'Breadcrumb' }),
  ).not.toBeInTheDocument();
  expect(artistTitle).toHaveFocus();
});

it('omits the empty Overview tab for a standard Spotify-URI track and shows catalog sections immediately', async () => {
  const trackKey = 'spotify:track:' + 'c'.repeat(22);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      await gate;
      return new Response(
        JSON.stringify({
          ...ARTIST,
          kind: 'track',
          key: trackKey,
          name: 'Midnight City',
          artist: 'M83',
          music_artist: undefined,
          music_track: true,
          tracks: [],
          albums: [],
          on_this_day: null,
          catalog: {
            kind: 'track',
            id: 'c'.repeat(22),
            name: 'Midnight City',
            artist: 'M83',
            album: "Hurry Up, We're Dreaming",
            album_id: null,
            image: null,
            genres: [],
            release_date: '2011-10-18',
            source: 'spotify-api',
            recovered_at: '2026-01-01T00:00:00Z',
          },
        }),
      );
    }),
  );

  open({
    kind: 'track',
    entity: {
      ...item('track', trackKey, 'Midnight City'),
      artist: 'M83',
      uri: trackKey,
    },
  });

  const dialog = await screen.findByRole('dialog', { name: 'Midnight City' });
  // While loading, no empty tab bar flashes and catalog section is shown immediately.
  expect(within(dialog).queryByRole('tablist')).not.toBeInTheDocument();
  expect(dialog.querySelector('.details-tabs')).toBeNull();
  expect(dialog.querySelector('.details-tabs-anchor')).toBeNull();
  const tiles = dialog.querySelector('.details-tiles')!;
  expect(tiles).not.toHaveAttribute('role');
  expect(tiles).not.toHaveAttribute('id');
  expect(tiles).not.toHaveAttribute('aria-labelledby');
  expect(
    within(dialog).getByRole('heading', { name: 'Saved catalog data' }),
  ).toBeInTheDocument();

  release();
  expect(
    await within(dialog).findByText('Release date: 2011-10-18'),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole('tablist')).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('tabpanel')).not.toBeInTheDocument();
  expect(
    within(dialog).getByRole('button', { name: 'Exclude song Midnight City' }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole('button', { name: 'Review this track’s groups' }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole('button', { name: 'Fetch missing details' }),
  ).toBeInTheDocument();
});

it('keeps Overview and Catalog & options tabs for grouped, name-only, and On this day tracks', async () => {
  const user = userEvent.setup();
  const trackKey = 'spotify:track:' + 'd'.repeat(22);
  const trackItem: Ranking = {
    ...item('track', trackKey, 'Grouped Song'),
    uri: trackKey,
  };

  // 1. Grouped Spotify-URI track keeps both tabs with Overview selected.
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: trackKey,
      name: 'Grouped Song',
      music_artist: undefined,
      music_track: true,
      tracks: [],
      albums: [],
      on_this_day: null,
      grouping: {
        key: 'group:1',
        name: 'Grouped Song',
        artist: 'Beta',
        album: null,
        members: [ranking(1), ranking(2)],
      },
    },
  });
  open({ kind: 'track', entity: trackItem });
  expect(
    await screen.findByText(/These statistics combine 2 Spotify IDs/),
  ).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    screen.getByRole('tab', { name: 'Catalog & options' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('tab', { name: 'Catalog & options' }));
  expect(
    screen.getByRole('heading', { name: 'Saved catalog data' }),
  ).toBeInTheDocument();
  cleanup();

  // 2. Name-only track without uri keeps both tabs with Overview selected.
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: 'local:music:beta:name-only',
      name: 'Name Only Song',
      music_artist: undefined,
      music_track: true,
      tracks: [],
      albums: [],
      on_this_day: null,
    },
  });
  open({
    kind: 'track',
    entity: item('track', 'local:music:beta:name-only', 'Name Only Song'),
  });
  expect(
    await screen.findByText(/This history identity uses source names/),
  ).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    screen.getByRole('tab', { name: 'Catalog & options' }),
  ).toBeInTheDocument();
  cleanup();

  // 3. Spotify-URI track with embedded on_this_day data keeps both tabs.
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: trackKey,
      name: 'Anniversary Song',
      music_artist: undefined,
      music_track: true,
      tracks: [],
      albums: [],
      on_this_day: {
        day: '2026-11-20',
        places: [
          {
            year: 2024,
            place: 1,
            events: 9,
            measured_ms: 540000,
            measured_events: 9,
          },
        ],
      },
    },
  });
  open({ kind: 'track', entity: { ...trackItem, name: 'Anniversary Song' } });
  expect(
    await screen.findByRole('heading', { name: 'On this day' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    screen.getByRole('tab', { name: 'Catalog & options' }),
  ).toBeInTheDocument();
  cleanup();

  // 4. Legacy payload without on_this_day falls back passively to cached ['on-this-day', query].
  const client = createQueryClient();
  client.setQueryData(['on-this-day', ALL], {
    ...DAY,
    years: [
      {
        ...DAY.years[0],
        songs: [
          {
            key: trackKey,
            name: 'Cached Song',
            events: 15,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    ],
  });
  serve({
    '/api/entity': {
      ...ARTIST,
      kind: 'track',
      key: trackKey,
      name: 'Cached Song',
      music_artist: undefined,
      music_track: true,
      tracks: [],
      albums: [],
    },
  });
  open({
    kind: 'track',
    entity: { ...trackItem, name: 'Cached Song' },
    client,
  });
  expect(
    await screen.findByRole('heading', { name: 'On this day' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

it('hides the tab bar when drilling from an artist into a standard Spotify-URI track and restores Overview on Back', async () => {
  const user = userEvent.setup();
  const trackKey = `spotify:track:${String(1).padStart(22, '0')}`;
  const artistWithUriTrack: Detail = {
    ...ARTIST,
    tracks: [{ ...ranking(1), uri: trackKey }],
  };
  const standardTrack: Detail = {
    ...ARTIST,
    kind: 'track',
    key: trackKey,
    name: 'Song 1',
    artist: 'Beta',
    music_artist: undefined,
    music_track: true,
    events: 99,
    tracks: [],
    albums: [],
    on_this_day: null,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.includes('kind=track'))
        return new Response(JSON.stringify(standardTrack));
      if (input.startsWith('/api/entity'))
        return new Response(JSON.stringify(artistWithUriTrack));
      return new Response('{}', { status: 500 });
    }),
  );

  open();
  const dialog = await screen.findByRole('dialog', { name: 'Beta' });
  expect(within(dialog).getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  const tracksSection = (
    await within(dialog).findByRole('heading', {
      name: 'Tracks in this selection',
    })
  ).closest('section')!;
  await user.click(
    within(tracksSection).getByRole('button', { name: /Song 1/ }),
  );
  await within(dialog).findByRole('heading', { level: 2, name: 'Song 1' });

  expect(within(dialog).queryByRole('tablist')).not.toBeInTheDocument();
  expect(
    within(dialog).getByRole('heading', { name: 'Saved catalog data' }),
  ).toBeInTheDocument();

  await user.click(within(dialog).getByRole('button', { name: 'Back' }));
  await within(dialog).findByRole('heading', { level: 2, name: 'Beta' });
  expect(within(dialog).getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(
    within(dialog).getByRole('tab', { name: 'Catalog & options' }),
  ).toBeInTheDocument();
});

it('stays on the catalog sections when joining tracks makes the tab bar appear', async () => {
  const user = userEvent.setup();
  const uris = ['e', 'f'].map((id) => 'spotify:track:' + id.repeat(22));
  const group = {
    key: 'pair',
    name: 'Joined Song',
    artist: 'Beta',
    album: 'Debut',
    members: uris.map((uri) => ({
      ...item('track', uri, 'Joined Song'),
      uri,
      album: 'Debut',
    })),
  };
  let joined = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('/api/entity'))
        return new Response(
          JSON.stringify({
            ...ARTIST,
            kind: 'track',
            key: uris[0],
            name: 'Joined Song',
            music_artist: undefined,
            music_track: true,
            tracks: [],
            albums: [],
            on_this_day: null,
            grouping: joined ? group : null,
          }),
        );
      if (input.startsWith('/api/track-groups')) {
        if (init?.method === 'POST') {
          joined = true;
          return new Response(JSON.stringify({ updated: true }));
        }
        return new Response(
          JSON.stringify({
            revision: joined ? 2 : 1,
            suggestions: joined ? [] : [group],
            groups: joined ? [group] : [],
          }),
        );
      }
      return new Response('{}', { status: 500 });
    }),
  );
  open({
    kind: 'track',
    entity: { ...item('track', uris[0], 'Joined Song'), uri: uris[0] },
  });

  expect(await screen.findByText('6,200')).toBeInTheDocument();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Review this track’s groups' }),
  );
  await user.click(
    await screen.findByRole('checkbox', {
      name: 'Joined Song · Beta · Debut',
    }),
  );
  await user.click(
    screen.getByRole('button', { name: 'Join selected groups (1)' }),
  );

  expect(
    await screen.findByText(
      'Selected groups joined. Statistics now combine their IDs.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('tab', { name: 'Catalog & options' }),
  ).toHaveAttribute('aria-selected', 'true');
  expect(
    screen.getByRole('button', { name: 'Undo this group' }),
  ).toBeInTheDocument();
});

it('links each led era row to Life chapters with distinct accessible names and preserves modified clicks', async () => {
  const onOpenLifeChapter = vi.fn();
  serve({
    '/api/entity': ARTIST,
    '/api/chapters': {
      chapters: [
        {
          id: 'summer-chapter',
          title: 'Summer chapter',
          note: '',
          from_day: '2025-06-01',
          to_day: '2025-07-31',
          created_at: '',
          updated_at: '',
        },
      ],
    },
  });
  const client = createQueryClient();
  client.setQueryData(
    ['listening-stories', 'timezone=UTC&range=12m&content=all&minimum_ms=0'],
    STORIES,
  );
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item('artist', 'beta', 'Beta')}
      query="timezone=UTC&range=12m&content=all&minimum_ms=0"
      timezone="UTC"
      close={() => {}}
      onOpenLifeChapter={onOpenLifeChapter}
    />,
    client,
  );

  const eras = (
    await screen.findByRole('heading', { name: 'Eras it led on the shelf' })
  ).closest('section')!;
  const chapterLink = await within(eras).findByRole('link', {
    name: 'Open in Life chapters for Summer chapter',
  });
  const eraLink = within(eras).getByRole('link', {
    name: 'Open in Life chapters for August to October 2025',
  });

  expect(chapterLink).toHaveClass(
    'ui-button',
    'is-link',
    'is-compact',
    'details-row-link',
  );
  expect(chapterLink).toHaveAttribute(
    'href',
    '?tab=explore&section=chapters&chapter=chapter%3Asummer-chapter&range=12m&content=all',
  );
  expect(eraLink).toHaveAttribute(
    'href',
    '?tab=explore&section=chapters&chapter=era%3A2025-08&range=12m&content=all',
  );
  expect(chapterLink.textContent?.trim()).toBe('Open in Life chapters');
  expect(
    chapterLink.getAttribute('aria-label')?.startsWith('Open in Life chapters'),
  ).toBe(true);

  for (const init of [
    { ctrlKey: true, button: 0 },
    { metaKey: true, button: 0 },
    { shiftKey: true, button: 0 },
    { altKey: true, button: 0 },
    { button: 1 },
  ]) {
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    chapterLink.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(onOpenLifeChapter).not.toHaveBeenCalled();

  const plainClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  chapterLink.dispatchEvent(plainClick);
  expect(plainClick.defaultPrevented).toBe(true);
  expect(onOpenLifeChapter).toHaveBeenCalledTimes(1);
  expect(onOpenLifeChapter).toHaveBeenCalledWith('chapter:summer-chapter');

  const eraClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  eraLink.dispatchEvent(eraClick);
  expect(eraClick.defaultPrevented).toBe(true);
  expect(onOpenLifeChapter).toHaveBeenLastCalledWith('era:2025-08');
});

it('links valid On this day rows to Activity and omits links for invalid anniversary calendar dates', async () => {
  const onOpenActivityDay = vi.fn();
  serve({
    '/api/entity': {
      ...ARTIST,
      on_this_day: {
        day: '2024-02-29',
        places: [
          {
            year: 2023,
            place: 2,
            events: 5,
            measured_ms: 0,
            measured_events: 0,
          },
          {
            year: 2020,
            place: 1,
            events: 18,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    },
  });
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item('artist', 'beta', 'Beta')}
      query={ALL}
      timezone="UTC"
      close={() => {}}
      onOpenActivityDay={onOpenActivityDay}
    />,
  );

  const section = (
    await screen.findByRole('heading', { name: 'On this day' })
  ).closest('section')!;
  const rows = within(section).getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  // 2023-02-29 is not a valid calendar date: row still renders without a broken link.
  expect(rows[0]).toHaveTextContent('2023number 2 · 5 listens');
  expect(within(rows[0]).queryByRole('link')).not.toBeInTheDocument();

  const leapLink = within(rows[1]).getByRole('link', {
    name: 'View in Activity for 2020-02-29',
  });
  expect(leapLink).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2020-02-29&to=2020-02-29&content=all',
  );
  expect(leapLink).toHaveClass(
    'ui-button',
    'is-link',
    'is-compact',
    'details-row-link',
  );

  const ctrlClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
    button: 0,
  });
  leapLink.dispatchEvent(ctrlClick);
  expect(ctrlClick.defaultPrevented).toBe(false);
  expect(onOpenActivityDay).not.toHaveBeenCalled();

  const plainClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  leapLink.dispatchEvent(plainClick);
  expect(plainClick.defaultPrevented).toBe(true);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
  expect(onOpenActivityDay).toHaveBeenCalledWith('2020-02-29');
});

it('closes the EntityDetailsProvider dialog before running Activity and Life chapters callbacks', async () => {
  const user = userEvent.setup();
  const onOpenActivityDay = vi.fn();
  const onOpenLifeChapter = vi.fn();
  serve({
    '/api/entity': {
      ...ARTIST,
      on_this_day: {
        day: '2026-11-20',
        places: [
          {
            year: 2025,
            place: 1,
            events: 12,
            measured_ms: 0,
            measured_events: 0,
          },
        ],
      },
    },
    '/api/chapters': { chapters: [] },
  });
  const client = createQueryClient();
  client.setQueryData(['listening-stories', ALL], STORIES);

  function Trigger() {
    const controller = useEntityDetails();
    return (
      <button
        type="button"
        onClick={() =>
          controller?.openEntityDetails({
            kind: 'artist',
            item: item('artist', 'beta', 'Beta'),
          })
        }
      >
        Open Beta
      </button>
    );
  }

  renderWithQuery(
    <EntityDetailsProvider
      query={ALL}
      timezone="UTC"
      onOpenActivityDay={onOpenActivityDay}
      onOpenLifeChapter={onOpenLifeChapter}
    >
      <Trigger />
    </EntityDetailsProvider>,
    client,
  );

  await user.click(screen.getByRole('button', { name: 'Open Beta' }));
  const eraLink = await screen.findByRole('link', {
    name: 'Open in Life chapters for June to October 2025',
  });
  await user.click(eraLink);
  expect(onOpenLifeChapter).toHaveBeenCalledTimes(1);
  expect(onOpenLifeChapter).toHaveBeenCalledWith('era:2025-06');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Open Beta' }));
  const dayLink = await screen.findByRole('link', {
    name: 'View in Activity for 2025-11-20',
  });
  await user.click(dayLink);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
  expect(onOpenActivityDay).toHaveBeenCalledWith('2025-11-20');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows distinct custom URL and hidden artwork notices in Catalog & options and syncs MetadataControls', async () => {
  const user = userEvent.setup();
  const trackId = '1M9TBUjYiUhtjJWAZtlddn';
  const customUrl = 'https://i.scdn.co/image/ab67616d0000b273a1b2c3d4e5f60718';
  const baseTrackDetail: Detail = {
    kind: 'track',
    key: `spotify:track:${trackId}`,
    name: 'Gamma Knife',
    artist: 'King Gizzard',
    music_track: true,
    catalog: {
      kind: 'track',
      id: trackId,
      name: 'Gamma Knife',
      artist: 'King Gizzard',
      album: 'Nonagon Infinity',
      album_id: null,
      image: customUrl,
      genres: [],
      release_date: '2016-04-29',
      source: 'spotify-api',
      recovered_at: '2026-12-27T00:00:00Z',
      fetched_at: '2026-12-27T00:00:00Z',
      overrides: { image: customUrl },
    },
    events: 24,
    measured_ms: 24 * 260000,
    measured_events: 24,
    first: '2025-01-03T12:00:00Z',
    last: '2026-02-20T12:00:00Z',
    tracks: [],
    albums: [],
    selection_events: 1000,
    months: [month('2026-02', 24, 1)],
  };

  serve({ '/api/entity': baseTrackDetail });
  open({
    kind: 'track',
    entity: {
      ...item('track', `spotify:track:${trackId}`, 'Gamma Knife'),
      uri: `spotify:track:${trackId}`,
    },
  });

  const dialog = await screen.findByRole('dialog', { name: 'Gamma Knife' });
  expect(
    await within(dialog).findByText('Using a custom artwork URL override.'),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByText('Refresh or correct artwork'));
  expect(within(dialog).getByText('Custom URL active')).toBeInTheDocument();
  expect(within(dialog).getByLabelText('Spotify artwork URL')).toHaveValue(
    customUrl,
  );
  expect(
    within(dialog).getByRole('button', { name: 'Restore Spotify artwork' }),
  ).toBeInTheDocument();

  cleanup();

  serve({
    '/api/entity': {
      ...baseTrackDetail,
      catalog: {
        ...baseTrackDetail.catalog!,
        image: null,
        overrides: { image: null },
      },
    },
  });
  open({
    kind: 'track',
    entity: {
      ...item('track', `spotify:track:${trackId}`, 'Gamma Knife'),
      uri: `spotify:track:${trackId}`,
    },
  });

  const hiddenDialog = await screen.findByRole('dialog', {
    name: 'Gamma Knife',
  });
  expect(
    await within(hiddenDialog).findByText(
      'Artwork is hidden by a manual override.',
    ),
  ).toBeInTheDocument();
  await user.click(
    within(hiddenDialog).getByText('Refresh or correct artwork'),
  );
  expect(within(hiddenDialog).getByText('Artwork hidden')).toBeInTheDocument();
  expect(
    within(hiddenDialog).getByLabelText('Spotify artwork URL'),
  ).toHaveValue('');
  expect(
    within(hiddenDialog).getByRole('button', { name: 'Hide artwork' }),
  ).toBeDisabled();
});
