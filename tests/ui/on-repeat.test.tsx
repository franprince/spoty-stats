import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import App from '../../src/App';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import { identityColor } from '../../src/components/motion/identityColor';
import { OnRepeat } from '../../src/components/OnRepeat';
import * as exports from '../../src/components/weekly-favorites';
import type { ReactNode } from 'react';
import type { DashboardReport, Ranking } from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';

// OnRepeat hosts SoundtrackStudio, which needs a query client.
function render(ui: ReactNode) {
  return renderWithQuery(ui, {
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

const item: Ranking = {
  key: 'song',
  name: 'A song',
  artist: 'An artist',
  uri: null,
  count: 20,
  measured_ms: 120000,
  measured_events: 1,
  first_observed: '2026-09-01',
};
const report: DashboardReport = {
  filters: {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
  },
  period: { from: null, to: null },
  coverage: {
    first: '2026-09-01',
    last: '2026-09-28',
    revision: 1,
  } as DashboardReport['coverage'],
  summary: {
    events: 20,
    measured_ms: 120000,
    measured_events: 1,
    estimated_ms: 0,
    estimated_events: 0,
    unique_tracks: 1,
    unique_artists: 1,
    active_days: 1,
    longest_observed_streak: 1,
    first_observed_artists: 1,
  },
  tracks: [item],
  artists: [{ ...item, key: 'artist', name: 'An artist' }],
  albums: [],
  daily: [],
  hours: [],
  weekly: [
    {
      week: '2026-09-21',
      key: 'weekly',
      title: 'Weekly favorite',
      artist: 'An artist',
      artist_key: 'artist',
      album: null,
      music: true,
      count: 2,
      tied_tracks: 1,
      daily: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-09-${21 + i}`,
        count: i === 0 ? 2 : 0,
        in_period: i < 5,
      })),
    },
  ],
};
afterEach(() => {
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

const songs = (count: number): Ranking[] =>
  Array.from({ length: count }, (_, i) => ({
    ...item,
    key: `song-${i + 1}`,
    name: `Song ${i + 1}`,
    count: 120 - i * 10,
  }));
const deck = () => document.querySelector<HTMLElement>('.repeat-deck')!;

it('loads the top song on the deck and swaps tapes from the rack', async () => {
  const user = userEvent.setup();
  render(<OnRepeat report={{ ...report, tracks: songs(12) }} />);
  const rack = screen.getByRole('list', { name: 'Songs on repeat' });
  const tapes = within(rack).getAllByRole('button');
  // The rack holds the selection's ten most-played songs.
  expect(tapes).toHaveLength(10);
  expect(tapes[0]).toHaveAttribute('aria-current', 'true');
  expect(deck()).toHaveTextContent(
    'Song 1 by An artist: 120 listens, number 1 in this selection.',
  );
  await user.click(tapes[3]);
  expect(tapes[3]).toHaveAttribute('aria-current', 'true');
  expect(tapes[0]).not.toHaveAttribute('aria-current');
  expect(tapes[3].querySelector('.kit-spine')).toHaveAttribute('data-current');
  expect(deck()).toHaveTextContent(
    'Song 4 by An artist: 90 listens, number 4 in this selection.',
  );
  expect(deck().querySelector('.kit-deck')).toHaveAttribute(
    'data-reels',
    'play',
  );
});

it('turns a more-played tape faster', async () => {
  const user = userEvent.setup();
  render(<OnRepeat report={{ ...report, tracks: songs(10) }} />);
  const turn = () =>
    parseInt(
      deck()
        .querySelector<HTMLElement>('.kit-deck')!
        .style.getPropertyValue('--deck-turn'),
      10,
    );
  expect(turn()).toBe(800);
  const tapes = within(
    screen.getByRole('list', { name: 'Songs on repeat' }),
  ).getAllByRole('button');
  await user.click(tapes[9]);
  // 30 listens against the top's 120: a quarter of the way up.
  expect(turn()).toBe(2900);
});

it('says so when the selection has no songs', () => {
  render(<OnRepeat report={{ ...report, tracks: [] }} />);
  expect(
    screen.getByText('No songs recorded in this selection.'),
  ).toBeInTheDocument();
  expect(document.querySelector('.kit-deck')).toBeNull();
});

it('shows period totals and missing albums honestly, without the video studio', () => {
  render(<OnRepeat report={report} />);
  expect(screen.getAllByText('All recorded history').length).toBeGreaterThan(0);
  const albums = screen.getByRole('article', { name: 'Albums recap' });
  expect(within(albums).getByText('No albums recorded')).toBeInTheDocument();
  expect(within(albums).queryByText('A song')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Your week. Their soundtrack.'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Soundtrack video' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Play' }),
  ).not.toBeInTheDocument();
});

it('uses all four palette choices and shows the same filtered rankings in the trio', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<OnRepeat report={report} />);
  const select = screen.getByLabelText('Songs palette');
  expect(within(select).getAllByRole('option')).toHaveLength(4);
  await user.selectOptions(select, 'Sky blue');
  const songCard = screen.getByRole('article', { name: 'Songs recap' });
  expect(within(songCard).getByText('ON REPEAT')).toHaveAttribute(
    'fill',
    '#a9dce9',
  );
  await user.click(screen.getByRole('button', { name: 'Trio', exact: true }));
  expect(
    screen.getByRole('article', { name: 'Trio recap' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('article', { name: 'Songs recap' }),
  ).not.toBeInTheDocument();
  rerender(
    <OnRepeat
      report={{
        ...report,
        period: { from: '2026-09-01', to: '2026-09-28' },
        tracks: [{ ...item, name: 'New filtered song' }],
      }}
    />,
  );
  expect(
    within(screen.getByRole('article', { name: 'Trio recap' })).getAllByText(
      'New filtered song',
    ),
  ).toHaveLength(2);
  expect(
    within(screen.getByRole('article', { name: 'Trio recap' })).getByText(
      'Sep 1 – Sep 28, 2026',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText('A song')).not.toBeInTheDocument();
});

it('formats bounded, start-only, and end-only periods in RepeatTapes and poster cards', () => {
  const { rerender } = render(
    <OnRepeat
      report={{
        ...report,
        period: { from: '2025-01-01', to: '2025-12-31' },
      }}
    />,
  );
  expect(screen.getByText('Jan 1 – Dec 31, 2025 · UTC')).toBeInTheDocument();
  const songsCard = screen.getByRole('article', { name: 'Songs recap' });
  expect(
    within(songsCard).getByText('Jan 1 – Dec 31, 2025'),
  ).toBeInTheDocument();

  rerender(
    <OnRepeat
      report={{
        ...report,
        period: { from: '2025-01-01', to: null },
      }}
    />,
  );
  expect(screen.getByText('Since Jan 1, 2025 · UTC')).toBeInTheDocument();
  expect(within(songsCard).getByText('Since Jan 1, 2025')).toBeInTheDocument();

  rerender(
    <OnRepeat
      report={{
        ...report,
        period: { from: null, to: '2025-12-31' },
      }}
    />,
  );
  expect(screen.getByText('Through Dec 31, 2025 · UTC')).toBeInTheDocument();
  expect(
    within(songsCard).getByText('Through Dec 31, 2025'),
  ).toBeInTheDocument();
});

it('recovers from export failures and passes the trio aspect ratio to the exporter', async () => {
  const user = userEvent.setup();
  const save = vi
    .spyOn(exports, 'favoritePng')
    .mockRejectedValue(new Error('Artwork unavailable'));
  render(<OnRepeat report={report} />);
  await user.click(screen.getByRole('button', { name: 'Save songs' }));
  const songsAlert = await screen.findByRole('alert');
  expect(songsAlert).toHaveTextContent('Artwork unavailable');
  expect(songsAlert).toHaveClass(
    'weekly-export-error',
    'ui-notice',
    'is-error',
  );
  expect(screen.getByRole('button', { name: 'Save songs' })).toBeEnabled();
  expect(save).toHaveBeenLastCalledWith(expect.any(SVGSVGElement), {
    width: 1080,
    height: 1350,
  });
  await user.click(screen.getByRole('button', { name: 'Trio', exact: true }));
  await user.click(screen.getByRole('button', { name: 'Save trio' }));
  const trioAlert = await screen.findByRole('alert');
  expect(trioAlert).toHaveTextContent('Artwork unavailable');
  expect(trioAlert).toHaveClass('weekly-export-error', 'ui-notice', 'is-error');
  expect(save).toHaveBeenLastCalledWith(expect.any(SVGSVGElement), {
    width: 1080,
    height: 840,
  });
});

it('falls back to record sleeves during export on RankingCard and TrioCard while keeping on-screen artwork', async () => {
  const user = userEvent.setup();
  const names: string[] = [];
  URL.createObjectURL = vi.fn(() => 'blob:repeat-card');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  const save = vi
    .spyOn(exports, 'favoritePng')
    .mockRejectedValueOnce(new Error('Artwork host refused'))
    .mockResolvedValueOnce(new Blob(['songs'], { type: 'image/png' }))
    .mockRejectedValueOnce(new Error('Artwork host refused'))
    .mockResolvedValueOnce(new Blob(['trio'], { type: 'image/png' }));
  const catalog = { image: 'https://i.scdn.co/image/cover.jpg' } as NonNullable<
    Ranking['catalog']
  >;
  const withArtwork: DashboardReport = {
    ...report,
    tracks: [{ ...item, catalog }],
    artists: [{ ...item, key: 'artist', name: 'An artist', catalog }],
  };

  render(<OnRepeat report={withArtwork} />);
  const songsCard = screen.getByRole('article', { name: 'Songs recap' });
  await user.click(
    within(songsCard).getByRole('button', { name: 'Save songs' }),
  );
  expect(
    await within(songsCard).findByText(
      'Card saved with the record sleeve: the artwork could not be downloaded.',
    ),
  ).toHaveRole('status');
  expect(within(songsCard).queryByRole('alert')).not.toBeInTheDocument();
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1][0].querySelector('image')).toBeNull();
  expect(songsCard.querySelector('image')).not.toBeNull();
  expect(names).toEqual(['music-stats-songs.png']);

  await user.click(screen.getByRole('button', { name: 'Trio', exact: true }));
  const trioCard = screen.getByRole('article', { name: 'Trio recap' });
  await user.click(within(trioCard).getByRole('button', { name: 'Save trio' }));
  expect(
    await within(trioCard).findByText(
      'Card saved with the record sleeve: the artwork could not be downloaded.',
    ),
  ).toHaveRole('status');
  expect(within(trioCard).queryByRole('alert')).not.toBeInTheDocument();
  expect(save).toHaveBeenCalledTimes(4);
  expect(save.mock.calls[3][0].querySelector('image')).toBeNull();
  expect(trioCard.querySelectorAll('image').length).toBeGreaterThan(0);
  expect(names).toEqual(['music-stats-songs.png', 'music-stats-trio.png']);
});

it('replaces unexpected TypeError export failures with plain alert copy', async () => {
  const user = userEvent.setup();
  vi.spyOn(exports, 'favoritePng').mockRejectedValue(
    new TypeError('Failed to fetch'),
  );
  const catalog = { image: 'https://i.scdn.co/image/cover.jpg' } as NonNullable<
    Ranking['catalog']
  >;
  render(<OnRepeat report={{ ...report, tracks: [{ ...item, catalog }] }} />);
  const songsCard = screen.getByRole('article', { name: 'Songs recap' });
  await user.click(
    within(songsCard).getByRole('button', { name: 'Save songs' }),
  );
  const alert = await within(songsCard).findByRole('alert');
  expect(alert).toHaveTextContent(
    'This browser could not export the card. Try another browser.',
  );
  expect(alert).not.toHaveTextContent('Failed to fetch');
  expect(within(songsCard).getByRole('status')).toHaveTextContent('');
  expect(
    within(songsCard).getByRole('button', { name: 'Save songs' }),
  ).toBeEnabled();
});

it('falls back after broken artwork and honors removed artwork overrides', () => {
  const catalog = { image: 'https://example.invalid/cover.jpg' } as NonNullable<
    Ranking['catalog']
  >;
  const { container, rerender } = render(
    <OnRepeat report={{ ...report, tracks: [{ ...item, catalog }] }} />,
  );
  const image = container.querySelector('image')!;
  // The browser reports load failures; user-event has no equivalent.
  fireEvent.error(image);
  expect(container.querySelector('image')).toBeNull();
  rerender(
    <OnRepeat
      report={{
        ...report,
        tracks: [
          {
            ...item,
            catalog: { ...catalog, overrides: { image: null } },
            album_artwork: { image: 'fallback.jpg', source_track_id: 'id' },
          },
        ],
      }}
    />,
  );
  expect(container.querySelector('image')).toBeNull();
});

it('opens the direct route, loads /api/on-repeat without /api/report, and respects changed filters', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=on-repeat');
  const calls: string[] = [];
  const onRepeatPayload = (tracks = report.tracks) => ({
    filters: report.filters,
    period: report.period,
    empty: false,
    tracks,
    artists: report.artists,
    albums: report.albums,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/session'
            ? { authenticated: true }
            : url.startsWith('/api/analytics/revision')
              ? { revision: 1 }
              : url === '/api/archive'
                ? { coverage: report.coverage }
                : url.startsWith('/api/on-repeat')
                  ? url.includes('range=28d')
                    ? onRepeatPayload([{ ...item, name: 'Recent song' }])
                    : onRepeatPayload()
                  : {},
        ),
      );
    }),
  );
  renderWithQuery(<App />);
  expect(
    await screen.findByRole('article', { name: 'Songs recap' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /^On repeat/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(window.location.search).toBe('?tab=favorites&section=on-repeat');
  expect(calls.some((url) => url.startsWith('/api/on-repeat?'))).toBe(true);
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  // The period and filters sit behind one control in the top bar.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: '28 days' }));
  await screen.findAllByText('Recent song');
  expect(screen.queryByText('A song')).not.toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('uses track.artist_key for identityColor even when the artist is outside top 3 and computes tie-aware rank', async () => {
  const user = userEvent.setup();
  const tiedTracks = [
    {
      ...item,
      key: 'song-1',
      name: 'Lead Song',
      artist: 'Top Artist',
      artist_key: 'artist-top',
      count: 30,
    },
    {
      ...item,
      key: 'song-2',
      name: 'Tie A',
      artist: 'Outside Top 3',
      artist_key: 'artist:outside-key',
      count: 15,
    },
    {
      ...item,
      key: 'song-3',
      name: 'Tie B',
      artist: 'Outside Top 3',
      artist_key: 'artist:outside-key',
      count: 15,
    },
  ];
  render(
    <OnRepeat
      report={{
        filters: report.filters,
        period: report.period,
        tracks: tiedTracks,
        artists: [{ ...item, key: 'artist-top', name: 'Top Artist' }],
        albums: [],
      }}
    />,
  );
  const tapes = within(
    screen.getByRole('list', { name: 'Songs on repeat' }),
  ).getAllByRole('button');
  await user.click(tapes[2]);
  // Tie B shares count=15 with Tie A, so its tie-aware rank is 2.
  expect(deck()).toHaveTextContent(
    'Tie B by Outside Top 3: 15 listens, number 2 in this selection.',
  );
  const expectedColor = identityColor('artist:outside-key');
  expect(
    deck()
      .querySelector<HTMLElement>('.kit-deck')!
      .style.getPropertyValue('--deck-color'),
  ).toBe(expectedColor);
});

it('opens song details from the active cassette deck when wrapped in EntityDetailsProvider', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/entity')) {
        return new Response(
          JSON.stringify({
            kind: 'track',
            key: 'song',
            name: 'A song',
            artist: 'An artist',
            catalog: null,
            events: 20,
            measured_ms: 120000,
            measured_events: 1,
            first: '2026-09-01T00:00:00Z',
            last: '2026-09-28T00:00:00Z',
            tracks: [],
            albums: [],
          }),
        );
      }
      return new Response('{}', { status: 404 });
    }),
  );
  render(
    <EntityDetailsProvider query="timezone=UTC&range=all" timezone="UTC">
      <OnRepeat report={report} />
    </EntityDetailsProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Song details' }));
  const dialog = await screen.findByRole('dialog', { name: 'A song' });
  expect(
    within(dialog).getByRole('heading', { level: 2, name: 'A song' }),
  ).toBeInTheDocument();
});
