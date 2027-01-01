import '@testing-library/jest-dom/vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import { RediscoveryQueue } from '../../src/components/explore/RediscoveryQueue';
import { MOTION_EVENT, MOTION_KEY } from '../../src/preference-storage';
import type { RediscoveryItem } from '../../src/shared/explore';
import { renderWithQuery } from './fixtures/query-harness';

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

function mount(items: RediscoveryItem[] = ITEMS, onJourney = vi.fn()) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/entity')) {
        const params = new URL(input, 'http://local').searchParams;
        const kind = params.get('kind');
        if (kind === 'track') {
          return new Response(
            JSON.stringify({
              kind: 'track',
              key: 'track-1',
              name: 'Song 1',
              artist: 'Artist 1',
              catalog: null,
              events: 11,
              measured_ms: 120000,
              measured_events: 1,
              first: '2025-01-01T00:00:00Z',
              last: '2025-01-01T00:00:00Z',
              tracks: [],
              albums: [],
            }),
          );
        }
        return new Response(
          JSON.stringify({
            kind: 'artist',
            key: 'artist-1',
            name: 'Artist 1',
            catalog: null,
            events: 11,
            measured_ms: 120000,
            measured_events: 1,
            first: '2025-01-01T00:00:00Z',
            last: '2025-01-01T00:00:00Z',
            tracks: [],
            albums: [],
          }),
        );
      }
      return new Response(JSON.stringify({ anchor: '2026-09-12', items }));
    }),
  );
  renderWithQuery(
    <EntityDetailsProvider
      query="timezone=UTC"
      timezone="UTC"
      onOpenJourney={onJourney}
    >
      <RediscoveryQueue
        active
        query="timezone=UTC"
        onArtistJourney={onJourney}
      />
    </EntityDetailsProvider>,
  );
  return onJourney;
}
const front = () =>
  screen.getByRole('article', { name: 'The record at the front' });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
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

it('scrolls the crate stage into view on pointer index pick only when offscreen, respecting reduced motion', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  const originalScroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scroll;
  let stageTop = -600;
  const box = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('crate-body') ? stageTop : 0;
      return {
        top,
        bottom: top,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
      } as DOMRect;
    });
  try {
    mount();
    const crate = await screen.findByRole('group', { name: 'The crate' });
    const list = screen.getByRole('list');
    const picks = within(list).getAllByRole('button');
    const stage = document.querySelector('.crate-body');
    expect(stage).not.toBeNull();

    // Pointer pick while .crate-body is offscreen scrolls smoothly to start.
    await user.click(picks[2]);
    expect(within(front()).getByRole('heading')).toHaveTextContent('Song 3');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.instances[0]).toBe(stage);
    expect(scroll).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      block: 'start',
    });

    // Pointer pick while .crate-body is already in the top half of the viewport is a no-op.
    scroll.mockClear();
    stageTop = 100;
    await user.click(picks[1]);
    expect(within(front()).getByRole('heading')).toHaveTextContent('Song 2');
    expect(scroll).not.toHaveBeenCalled();

    // Keyboard activation on the index never scrolls, even when offscreen.
    stageTop = -600;
    picks[3].focus();
    await user.keyboard('{Enter}');
    expect(within(front()).getByRole('heading')).toHaveTextContent('Song 4');
    expect(picks[3]).toHaveFocus();
    expect(scroll).not.toHaveBeenCalled();

    // Previous, Next, and arrow keys do not scroll even when offscreen.
    await user.click(within(crate).getByRole('button', { name: 'Previous' }));
    await user.click(within(crate).getByRole('button', { name: 'Next' }));
    await user.keyboard('{ArrowRight}');
    expect(scroll).not.toHaveBeenCalled();

    // Reduced-motion preference uses 'auto' instead of 'smooth'.
    act(() => {
      localStorage.setItem(MOTION_KEY, 'true');
      window.dispatchEvent(new Event(MOTION_EVENT));
    });
    await user.click(picks[0]);
    expect(within(front()).getByRole('heading')).toHaveTextContent('Song 1');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenLastCalledWith({
      behavior: 'auto',
      block: 'start',
    });
  } finally {
    box.mockRestore();
    if (originalScroll) {
      Element.prototype.scrollIntoView = originalScroll;
    } else {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  }
});

it('opens track and artist details, separates the Spotify link, and keeps counts, lookup and URI download', async () => {
  const user = userEvent.setup();
  const onJourney = mount([
    item(1),
    item(2, {
      uri: null,
      catalog: {
        kind: 'track',
        id: 'B'.repeat(22),
        name: 'Song 2',
        image: 'https://i.scdn.co/image/cover',
      },
    }),
  ]);
  await screen.findByRole('group', { name: 'The crate' });
  expect(
    within(front()).getByRole('link', { name: 'Open on Spotify: Song 1' }),
  ).toHaveAttribute(
    'href',
    `https://open.spotify.com/track/${'1'.padStart(22, 'A')}`,
  );
  expect(
    within(front()).queryByRole('button', { name: 'Discovery journey' }),
  ).toBeNull();
  expect(front()).toHaveTextContent('Recorded plays11');
  expect(front()).toHaveTextContent('Days away101');
  expect(front()).toHaveTextContent('Last heard Jan 1, 2025');
  expect(document.querySelector('.explore-reference')).toHaveTextContent(
    'Reference day Sep 12, 2026',
  );
  expect(
    within(front()).getByRole('button', { name: 'Find cover' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Select a track or artist to inspect listening details\./),
  ).toBeInTheDocument();
  await user.click(within(front()).getByRole('button', { name: 'Song 1' }));
  const trackDialog = await screen.findByRole('dialog', { name: 'Song 1' });
  expect(
    within(trackDialog).getByRole('heading', { level: 2, name: 'Song 1' }),
  ).toBeInTheDocument();
  await user.click(
    within(trackDialog).getByRole('button', { name: 'Close details' }),
  );
  await user.click(within(front()).getByRole('button', { name: 'Artist 1' }));
  const dialog = await screen.findByRole('dialog', { name: 'Artist 1' });
  expect(
    within(dialog).getByRole('heading', { level: 2, name: 'Artist 1' }),
  ).toBeInTheDocument();
  expect(onJourney).not.toHaveBeenCalled();
  await user.click(
    within(dialog).getByRole('button', { name: 'Discovery journey' }),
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

it('opens track and artist details with full-history music scope even when the provider has a 28-day period', async () => {
  const user = userEvent.setup();
  const onJourney = vi.fn();
  const entityRequests: URLSearchParams[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/entity')) {
        const params = new URL(input, 'http://local').searchParams;
        entityRequests.push(params);
        if (params.get('range') && params.get('range') !== 'all') {
          return new Response(
            JSON.stringify({
              error: 'No events for this entity in the selected period.',
            }),
            { status: 404 },
          );
        }
        const kind = params.get('kind');
        return new Response(
          JSON.stringify(
            kind === 'track'
              ? {
                  kind: 'track',
                  key: 'track-1',
                  name: 'Song 1',
                  artist: 'Artist 1',
                  catalog: null,
                  events: 11,
                  measured_ms: 120000,
                  measured_events: 1,
                  first: '2025-01-01T00:00:00Z',
                  last: '2025-01-01T00:00:00Z',
                  tracks: [],
                  albums: [],
                }
              : {
                  kind: 'artist',
                  key: 'artist-1',
                  name: 'Artist 1',
                  catalog: null,
                  events: 11,
                  measured_ms: 120000,
                  measured_events: 1,
                  first: '2025-01-01T00:00:00Z',
                  last: '2025-01-01T00:00:00Z',
                  tracks: [],
                  albums: [],
                },
          ),
        );
      }
      return new Response(
        JSON.stringify({ anchor: '2026-09-12', items: [item(1)] }),
      );
    }),
  );
  renderWithQuery(
    <EntityDetailsProvider
      query="range=28d&content=podcast&minimum_ms=30000&timezone=UTC"
      timezone="UTC"
      onOpenJourney={onJourney}
    >
      <RediscoveryQueue
        active
        query="timezone=UTC"
        onArtistJourney={onJourney}
      />
    </EntityDetailsProvider>,
  );
  await screen.findByRole('group', { name: 'The crate' });

  await user.click(within(front()).getByRole('button', { name: 'Song 1' }));
  const trackDialog = await screen.findByRole('dialog', { name: 'Song 1' });
  expect(
    await within(trackDialog).findByText('counted listens'),
  ).toBeInTheDocument();
  expect(within(trackDialog).getByText('All history')).toBeInTheDocument();
  expect(within(trackDialog).queryByRole('alert')).toBeNull();
  expect(entityRequests).toHaveLength(1);
  expect(entityRequests[0].get('kind')).toBe('track');
  expect(entityRequests[0].get('key')).toBe('track-1');
  expect(entityRequests[0].get('range')).toBeNull();
  expect(entityRequests[0].get('content')).toBe('music');
  expect(entityRequests[0].get('minimum_ms')).toBeNull();
  expect(entityRequests[0].get('timezone')).toBe('UTC');

  await user.click(
    within(trackDialog).getByRole('button', { name: 'Close details' }),
  );

  await user.click(within(front()).getByRole('button', { name: 'Artist 1' }));
  const artistDialog = await screen.findByRole('dialog', { name: 'Artist 1' });
  expect(
    await within(artistDialog).findByText('counted listens'),
  ).toBeInTheDocument();
  expect(within(artistDialog).getByText('All history')).toBeInTheDocument();
  expect(within(artistDialog).queryByRole('alert')).toBeNull();
  expect(entityRequests).toHaveLength(2);
  expect(entityRequests[1].get('kind')).toBe('artist');
  expect(entityRequests[1].get('key')).toBe('artist-1');
  expect(entityRequests[1].get('range')).toBeNull();
  expect(entityRequests[1].get('content')).toBe('music');
  expect(entityRequests[1].get('minimum_ms')).toBeNull();
  expect(entityRequests[1].get('timezone')).toBe('UTC');

  await user.click(
    within(artistDialog).getByRole('button', { name: 'Discovery journey' }),
  );
  expect(onJourney).toHaveBeenCalledWith('artist-1');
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
  expect(document.querySelector('.crate-download-note')).toBeNull();
});

it('disables URI download and explains when a non-empty crate has zero valid Spotify track URIs', async () => {
  const user = userEvent.setup();
  mount([
    item(1, { uri: null }),
    item(2, { uri: 'spotify:local:Artist:Album:Track:180' }),
    item(3, { uri: 'spotify:episode:1234567890123456789012' }),
    item(4, { uri: 'spotify:track:short' }),
  ]);
  await screen.findByRole('group', { name: 'The crate' });

  const downloadButton = screen.getByRole('button', {
    name: 'Download Spotify URI list',
  });
  expect(downloadButton).toBeDisabled();
  expect(downloadButton).toHaveAttribute('type', 'button');
  expect(downloadButton).toHaveAccessibleDescription(
    'No Spotify URIs in this queue. Standard Spotify exports omit track URIs.',
  );
  expect(
    screen.getByText(
      'No Spotify URIs in this queue. Standard Spotify exports omit track URIs.',
    ),
  ).toHaveClass('crate-download-note');

  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  const created = vi.fn(() => 'blob:uris');
  const original = URL.createObjectURL;
  URL.createObjectURL = created;
  try {
    await user.click(downloadButton);
    expect(click).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
  } finally {
    URL.createObjectURL = original;
  }
});

it('counts tracks with valid URIs before deduplicating the exported URI list', async () => {
  const user = userEvent.setup();
  const validUri1 = `spotify:track:${'1'.padStart(22, 'A')}`;
  const validUri2 = `spotify:track:${'2'.padStart(22, 'B')}`;
  mount([
    item(1, { uri: validUri1 }),
    item(2, { uri: validUri1 }),
    item(3, { uri: null }),
    item(4, { uri: 'spotify:local:Artist:Album:Track:120' }),
    item(5, { uri: validUri2 }),
  ]);
  await screen.findByRole('group', { name: 'The crate' });

  const downloadButton = screen.getByRole('button', {
    name: 'Download Spotify URI list',
  });
  expect(downloadButton).toBeEnabled();
  expect(downloadButton).toHaveAccessibleDescription(
    '3 of 5 tracks in this queue have a valid Spotify URI.',
  );

  let capturedBlob: Blob | null = null;
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  const created = vi.fn((blob: Blob) => {
    capturedBlob = blob;
    return 'blob:uris';
  });
  const original = URL.createObjectURL;
  URL.createObjectURL = created as unknown as typeof URL.createObjectURL;
  try {
    await user.click(downloadButton);
    expect(click).toHaveBeenCalledTimes(1);
    expect(created).toHaveBeenCalledTimes(1);
    expect(capturedBlob).not.toBeNull();
    expect(await capturedBlob!.text()).toBe(`${validUri1}\n${validUri2}\n`);
  } finally {
    URL.createObjectURL = original;
  }
});

it('omits the inline download note when every track has a valid Spotify URI, even with duplicate URIs', async () => {
  const validUri = `spotify:track:${'1'.padStart(22, 'A')}`;
  mount([item(1, { uri: validUri }), item(2, { uri: validUri })]);
  await screen.findByRole('group', { name: 'The crate' });
  const downloadButton = screen.getByRole('button', {
    name: 'Download Spotify URI list',
  });
  expect(downloadButton).toBeEnabled();
  expect(downloadButton).not.toHaveAttribute('aria-describedby');
  expect(document.querySelector('.crate-download-note')).toBeNull();
});
