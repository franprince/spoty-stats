import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { RediscoveryQueue } from '../../src/components/explore/RediscoveryQueue';
import type { RediscoveryItem } from '../../src/shared/explore';

const item = (n: number, extra: Partial<RediscoveryItem> = {}) =>
  ({
    key: `track-${n}`,
    title: `Song ${n}`,
    artist: `Artist ${n}`,
    artist_key: `artist-${n}`,
    uri: `spotify:track:${String(n).padStart(22, 'A')}`,
    plays: 10 + n,
    last_day: `2025-0${n}-01`,
    days_away: 100 + n,
    catalog: null,
    ...extra,
  }) satisfies RediscoveryItem;
const ITEMS = [1, 2, 3, 4].map((n) => item(n));

function mount(
  items: RediscoveryItem[] = ITEMS,
  onJourney = vi.fn(),
  onOpenEntity?: ReturnType<typeof vi.fn>,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () => new Response(JSON.stringify({ anchor: '2026-09-12', items })),
    ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RediscoveryQueue
        active
        query="timezone=UTC"
        onArtistJourney={onJourney}
        onOpenEntity={onOpenEntity}
      />
    </QueryClientProvider>,
  );
  return onJourney;
}
const front = () =>
  screen.getByRole('article', { name: 'The record at the front' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it('flips through the crate with Next and Previous, round the ends', async () => {
  const user = userEvent.setup();
  mount();
  const crate = await screen.findByRole('group', { name: 'The crate' });
  expect(front()).toHaveTextContent('FORMER FAVORITE · 01');
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 1');
  expect(crate).toHaveTextContent('1 of 4');
  // The next three stand behind the front one, as decoration.
  expect(crate.querySelectorAll('.crate-behind')).toHaveLength(3);
  expect(crate.querySelector('.kit-sleeve')).not.toHaveAttribute('data-enter');
  // The front sleeve's case fills the crate, not the kit's 160px default.
  expect(
    (crate.querySelector('.kit-sleeve') as HTMLElement).style.getPropertyValue(
      '--sleeve-size',
    ),
  ).toBe('100%');
  await user.click(within(crate).getByRole('button', { name: 'Next' }));
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 2');
  expect(crate).toHaveTextContent('2 of 4');
  // Each flip replays the sleeve's entrance.
  expect(crate.querySelector('.kit-sleeve')).toHaveAttribute('data-enter');
  await user.click(within(crate).getByRole('button', { name: 'Previous' }));
  await user.click(within(crate).getByRole('button', { name: 'Previous' }));
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 4');
  expect(crate).toHaveTextContent('4 of 4');
  await user.click(within(crate).getByRole('button', { name: 'Next' }));
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 1');
  // Arrow keys flip too.
  await user.keyboard('{ArrowRight}');
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 2');
});

it('picking from the crate list brings a record to the front', async () => {
  const user = userEvent.setup();
  mount();
  const list = await screen.findByRole('list');
  const picks = within(list).getAllByRole('button');
  expect(picks).toHaveLength(4);
  expect(picks[0]).toHaveAttribute('aria-current', 'true');
  await user.click(picks[2]);
  expect(within(front()).getByRole('heading')).toHaveTextContent('Song 3');
  expect(picks[2]).toHaveAttribute('aria-current', 'true');
  expect(picks[0]).not.toHaveAttribute('aria-current');
});

it('keeps the Spotify link, artist details, journey, counts, lookup and URI download', async () => {
  const user = userEvent.setup();
  const onOpenEntity = vi.fn();
  const onJourney = mount(
    [
      item(1),
      item(2, {
        uri: null,
        catalog: {
          kind: 'track',
          id: 'B'.repeat(22),
          image: 'https://i.scdn.co/image/cover',
        },
      }),
    ],
    vi.fn(),
    onOpenEntity,
  );
  await screen.findByRole('group', { name: 'The crate' });
  expect(within(front()).getByRole('link', { name: /Song 1/ })).toHaveAttribute(
    'href',
    `https://open.spotify.com/track/${'1'.padStart(22, 'A')}`,
  );
  expect(front()).toHaveTextContent('Recorded plays11');
  expect(front()).toHaveTextContent('Days away101');
  expect(front()).toHaveTextContent('Last heard 2025-01-01');
  expect(
    within(front()).getByRole('button', { name: 'Find cover' }),
  ).toBeInTheDocument();
  await user.click(within(front()).getByRole('button', { name: 'Artist 1' }));
  expect(onOpenEntity).toHaveBeenCalledWith({
    kind: 'artist',
    item: {
      key: 'artist-1',
      name: 'Artist 1',
    },
  });
  expect(onJourney).not.toHaveBeenCalled();
  await user.click(
    within(front()).getByRole('button', { name: 'Discovery journey' }),
  );
  expect(onJourney).toHaveBeenCalledWith('artist-1');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(within(front()).queryByRole('link')).toBeNull();
  expect(
    within(front()).queryByRole('button', { name: 'Find cover' }),
  ).toBeNull();
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  const created = vi.fn(() => 'blob:uris');
  const original = URL.createObjectURL;
  URL.createObjectURL = created;
  await user.click(
    screen.getByRole('button', { name: 'Download Spotify URI list' }),
  );
  expect(click).toHaveBeenCalledTimes(1);
  expect(created).toHaveBeenCalledTimes(1);
  URL.createObjectURL = original;
});

it('keeps its message for an empty crate', async () => {
  mount([]);
  expect(
    await screen.findByText('No former favorites meet this rule yet.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'The crate' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Download Spotify URI list' }),
  ).toBeNull();
});
