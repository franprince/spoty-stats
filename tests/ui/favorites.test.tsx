import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Favorites } from '../../src/components/favorites/Favorites';
import type { DashboardReport } from '../../src/shared/types';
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

function mount(section: string, rankingKind: 'tracks' | 'artists' = 'tracks') {
  const onSection = vi.fn();
  const onKindChange = vi.fn();
  const client = new QueryClient();
  const view = (currentSection: string) => (
    <QueryClientProvider client={client}>
      <Favorites
        report={withWeek}
        query="timezone=UTC"
        section={currentSection}
        rankingKind={rankingKind}
        onSection={onSection}
        onKindChange={onKindChange}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(section));
  return {
    onSection,
    onKindChange,
    select: (next: string) => rerender(view(next)),
  };
}

it('Top lists renders one unified rankings view with a compact spotlight and on-demand countdown', async () => {
  const user = userEvent.setup();
  mount('top');
  // One unified category switcher and heading, no stacked countdown or full chart.
  expect(
    screen.getByRole('heading', { name: 'Your most recorded tracks' }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole('group', { name: 'Ranking category' }),
  ).toHaveLength(1);
  expect(
    screen.queryByRole('heading', { name: 'The all-time countdown' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'The full chart' }),
  ).not.toBeInTheDocument();

  const spotlight = screen.getByRole('region', {
    name: 'Number one spotlight',
  });
  expect(within(spotlight).getByText('No. 1')).toBeInTheDocument();
  expect(
    within(spotlight).getByRole('button', { name: 'Play countdown' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
  expect(screen.getByRole('table')).toBeInTheDocument();

  // Clicking Play countdown opens the countdown modal on demand.
  await user.click(
    within(spotlight).getByRole('button', { name: 'Play countdown' }),
  );
  const dialog = await screen.findByRole('dialog');
  expect(
    within(dialog).getByRole('heading', { name: 'The all-time countdown' }),
  ).toBeInTheDocument();
  await user.click(
    within(dialog).getByRole('button', { name: 'Close countdown' }),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('switches sections through the shared tabs', async () => {
  const user = userEvent.setup();
  const { onSection } = mount('top');
  const nav = within(
    screen.getByRole('navigation', { name: 'Favorites sections' }),
  );
  expect(
    nav.getByRole('button', { name: 'Top lists', current: 'page' }),
  ).toBeVisible();
  await user.click(nav.getByRole('button', { name: 'Weekly favorites' }));
  expect(onSection).toHaveBeenCalledWith('weekly');
});

it('the soundtrack video and weekly favorites each have their own tab', async () => {
  const fetcher = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetcher);
  const { select } = mount('on-repeat');
  expect(
    await screen.findByRole('heading', { name: 'On repeat.' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Weeks at number one' }),
  ).not.toBeInTheDocument();
  // The video studio only fetches on its own tab.
  expect(fetcher).not.toHaveBeenCalled();
  select('video');
  expect(
    await screen.findByRole('heading', { name: 'Soundtrack video' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'On repeat.' }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
});

it('opens and focuses the weekly board without the video studio from Top lists', async () => {
  const user = userEvent.setup();
  const { onSection, select } = mount('top');
  await user.click(
    screen.getByRole('button', { name: 'See weekly favorites' }),
  );
  expect(onSection).toHaveBeenCalledWith('weekly');
  select('weekly');
  expect(
    await screen.findByRole('heading', { name: 'Weeks at number one' }),
  ).toHaveFocus();
  expect(
    screen.getByRole('img', { name: /Weekly favorite.*weekly favorite/ }),
  ).toHaveAccessibleDescription(/Partial week/);
  expect(
    screen.queryByRole('heading', { name: 'Soundtrack video' }),
  ).not.toBeInTheDocument();
});

it('keeps Rankings mounted and preserves the search input when rankingKind changes', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local');
      return Response.json({
        kind: url.searchParams.get('kind') ?? 'tracks',
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
      });
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onKindChange = vi.fn();
  const renderFavorites = (rankingKind: 'tracks' | 'artists') => (
    <QueryClientProvider client={client}>
      <Favorites
        report={withWeek}
        query="timezone=UTC"
        section="top"
        rankingKind={rankingKind}
        onSection={vi.fn()}
        onKindChange={onKindChange}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(renderFavorites('tracks'));
  const searchInput = screen.getByLabelText('Search these rankings');
  await user.type(searchInput, 'radiohead');
  expect(searchInput).toHaveValue('radiohead');

  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  expect(onKindChange).toHaveBeenCalledWith('artists');
  rerender(renderFavorites('artists'));

  expect(
    screen.getByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBe(searchInput);
  expect(searchInput).toHaveValue('radiohead');
});
