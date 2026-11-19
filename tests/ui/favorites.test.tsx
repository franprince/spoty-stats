import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Favorites } from '../../src/components/favorites/Favorites';
import type { DashboardReport, Ranking } from '../../src/shared/types';
import { report } from './fixtures/report';

const withWeek: DashboardReport = {
  ...report,
  weekly: [
    {
      week: '2026-09-21',
      key: 'weekly',
      title: 'Weekly favorite',
      artist: 'A familiar artist',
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
  cleanup();
  vi.unstubAllGlobals();
  for (const name of ['showModal', 'close'])
    Reflect.deleteProperty(HTMLDialogElement.prototype, name);
});
const mount = (section: string, onSection = vi.fn()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Favorites
        report={withWeek}
        query="timezone=UTC"
        section={section}
        rankingKind="tracks"
        onSection={onSection}
        onKindChange={vi.fn()}
      />
    </QueryClientProvider>,
  );

it('Top lists shows the former Overview top artists, songs and albums above the rankings', async () => {
  mount('top');
  expect(
    screen.getByRole('heading', { name: 'Top artists' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Top songs' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Top albums' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Ranked from records that identify an album.'),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('heading', { name: /Your most recorded/ }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /All artists/ }),
  ).not.toBeInTheDocument();
});

it('switches sections through the shared tabs', async () => {
  const user = userEvent.setup();
  const onSection = vi.fn();
  mount('top', onSection);
  const nav = screen.getByRole('navigation', { name: 'Favorites sections' });
  expect(nav).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Top lists' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await user.click(screen.getByRole('button', { name: 'Weekly favorites' }));
  expect(onSection).toHaveBeenCalledWith('weekly');
});

it('On repeat holds the soundtrack video; weekly favorites have their own tab', async () => {
  const fetcher = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetcher);
  mount('on-repeat');
  expect(
    await screen.findByRole('heading', { name: 'On repeat.' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Create a shareable video')).toBeInTheDocument();
  expect(
    screen.queryByText('Your week. Their soundtrack.'),
  ).not.toBeInTheDocument();
  // The soundtrack studio only fetches once opened.
  expect(fetcher).not.toHaveBeenCalled();
  cleanup();
  mount('weekly');
  expect(
    await screen.findByText('Your week. Their soundtrack.'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: /Weekly favorite.*weekly favorite/ }),
  ).toHaveAccessibleDescription(/Partial week/);
  expect(
    screen.queryByText('Create a shareable video'),
  ).not.toBeInTheDocument();
});

it('Top artists puts the leader in a double frame with figures on its plate', async () => {
  const at = (n: number, extra: Partial<Ranking> = {}): Ranking => ({
    key: 'artist-' + n,
    name: 'Artist ' + n,
    count: 100 - n * 10,
    measured_ms: n === 2 ? 0 : 3600000 * (10 - n),
    measured_events: n === 2 ? 0 : 100 - n * 10,
    first_observed: '2026-01-01',
    music_artist: true,
    ...extra,
  });
  const artists = [
    at(1, {
      catalog: {
        kind: 'artist',
        id: 'a'.repeat(22),
        name: 'Artist 1',
        artist: 'Artist 1',
        album: null,
        album_id: null,
        image: 'https://i.scdn.co/image/ab6761610000e5eb' + '1'.repeat(24),
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01',
      },
    }),
    ...Array.from({ length: 10 }, (_, i) => at(i + 2)),
  ];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Favorites
        report={{
          ...withWeek,
          artists,
          summary: { ...withWeek.summary, events: 400 },
        }}
        query="timezone=UTC"
        section="top"
        rankingKind="tracks"
        onSection={vi.fn()}
        onKindChange={vi.fn()}
      />
    </QueryClientProvider>,
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  // jsdom has no modal dialogs; the details dialog opens with showModal.
  for (const name of ['showModal', 'close'] as const)
    Object.defineProperty(HTMLDialogElement.prototype, name, {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = name === 'showModal';
      },
    });
  const tiles = within(
    screen.getByRole('list', { name: 'Top artists' }),
  ).getAllByRole('listitem');
  // The leader and eight more; the tenth artist onwards stays in the rankings.
  expect(tiles).toHaveLength(9);
  expect(tiles[0]).toHaveClass('artist-tile-lead');
  expect(tiles[0]).toHaveTextContent('No. 01 · Most recorded artist');
  // Share divides by every counted event in the selection, and says so.
  expect(tiles[0]).toHaveTextContent('90 events · 22.5% · 9 h measured');
  expect(screen.getByText(/out of all 400 counted events/)).toBeInTheDocument();
  // No measured time: the figure is left out rather than shown as zero.
  expect(tiles[1]).toHaveTextContent('80 events · 20.0%');
  expect(tiles[1]).not.toHaveTextContent('measured');
  // Without a saved portrait the frame shows initials instead of a picture.
  expect(tiles[0].querySelector('img')).toHaveAttribute(
    'alt',
    'Artist 1 · artist portrait',
  );
  expect(
    within(tiles[1] as HTMLElement).getByRole('img', {
      name: 'No saved artwork for Artist 2',
    }),
  ).toBeInTheDocument();
  // Names open the usual details.
  await userEvent.click(
    within(tiles[1] as HTMLElement).getByRole('button', { name: 'Artist 2' }),
  );
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});
