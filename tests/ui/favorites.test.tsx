import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
