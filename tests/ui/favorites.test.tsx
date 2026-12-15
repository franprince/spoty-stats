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
function mount(section: string) {
  const onSection = vi.fn();
  const client = new QueryClient();
  const view = (section: string) => (
    <QueryClientProvider client={client}>
      <Favorites
        coverage={<p>Coverage may contain gaps.</p>}
        report={withWeek}
        query="timezone=UTC"
        section={section}
        rankingKind="tracks"
        onSection={onSection}
        onKindChange={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(section));
  return { onSection, select: (next: string) => rerender(view(next)) };
}

it('Top lists counts the chart down above the rankings', async () => {
  mount('top');
  const warning = screen.getByText('Coverage may contain gaps.');
  expect(warning).toBeVisible();
  expect(
    screen.getByRole('heading', { name: 'The all-time countdown' }),
  ).toAppearBefore(warning);
  expect(warning).toAppearBefore(
    screen.getByRole('heading', { name: 'The full chart' }),
  );
  // The latest week's number one links to its own section.
  expect(
    screen.getByRole('complementary', {
      name: 'Weekly favorite, A familiar artist',
    }),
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
    screen.getByRole('button', { name: 'See weeks at number one' }),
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
