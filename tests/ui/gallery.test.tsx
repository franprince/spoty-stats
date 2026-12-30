// tests/ui/gallery.test.tsx — the Gallery shell pieces and the artwork-first Home.
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { renderWithQuery } from './fixtures/query-harness';
import {
  PeriodControl,
  periodSummary,
} from '../../src/components/filters/PeriodControl';
import { Dialog } from '../../src/components/ui';
import { Frame } from '../../src/components/home/Frame';
import { Home } from '../../src/components/home/Home';
import { leadRun } from '../../src/components/home/lead-run';
import { PreferenceContext } from '../../src/preferences';
import { spotifySrcSet } from '../../src/components/spotify-image';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';
import type { Filters } from '../../src/shared/types';
import { leader, month as baseMonth } from './fixtures/home-timeline';

let mockWall:
  | ((props: { onChoose: (month: string, whole: boolean) => void }) => unknown)
  | null = null;

vi.mock('../../src/components/home/record-wall-loader', () => ({
  useRecordWall: (ready: boolean) => (ready ? mockWall : null),
}));

const base: Filters = {
  timezone: 'UTC',
  range: 'all',
  anchor: 'latest',
  from: '',
  to: '',
  content: 'music',
  minimum_ms: 0,
};
const portrait =
  'https://i.scdn.co/image/ab6761610000e5ebe431fb8ba17cdee73e4ce08a';
const sleeve =
  'https://i.scdn.co/image/ab67616d0000b2737b9e5a9d697bcb8bf86a83b4';
const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth =>
  baseMonth(m, {
    events: 100,
    measured_events: 100,
    active_days: 20,
    leaders: [leader('alpha', 40, 0.4), leader('beta', 20, 0.2)],
    ...extra,
  });
const gap = (m: string) =>
  month(m, { events: 0, leaders: [], active_days: 0, supported: false });

afterEach(() => {
  mockWall = null;
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('style');
});

it('names the selection in a few words', () => {
  expect(periodSummary(base)).toBe('All history · Music');
  expect(periodSummary({ ...base, range: '28d', content: 'podcast' })).toBe(
    '28 days · Podcasts',
  );
  expect(
    periodSummary({
      ...base,
      range: 'custom',
      from: '2023-01-01',
      to: '2023-12-31',
    }),
  ).toBe('2023 · Music');
  expect(
    periodSummary({
      ...base,
      range: 'custom',
      from: '2023-02-01',
      to: '2023-03-15',
      content: 'all',
    }),
  ).toBe('2023-02-01 – 2023-03-15 · All content');
  // Custom dates that are not chosen yet or are inverted are not shown as a range.
  expect(periodSummary({ ...base, range: 'custom' })).toBe(
    'Custom dates · Music',
  );
  expect(
    periodSummary({
      ...base,
      range: 'custom',
      from: '2026-06-01',
      to: '2025-01-01',
    }),
  ).toBe('Custom dates · Music');
});

function Control({ start = base }: { start?: Filters }) {
  const [filters, setFilters] = useState(start);
  return (
    <PeriodControl
      filters={filters}
      defaultTimezone="UTC"
      update={(key, value) => setFilters((old) => ({ ...old, [key]: value }))}
      archive={{
        day: '2026-11-18',
        first_day: '2022-01-01',
        last_day: '2026-11-17',
      }}
    />
  );
}

it('keeps period, year and filters behind one button that names the selection', async () => {
  const user = userEvent.setup();
  render(<Control />);
  const toggle = screen.getByRole('button', { name: /^Period and filters/ });
  expect(toggle).toHaveTextContent('All history · Music');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  // Closed means out of reach for everyone, not just out of sight.
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.queryByRole('button', { name: /More filters/ })).toBeNull();
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBe(
    screen.getByRole('group', { name: 'Period' }).parentElement,
  );
  await user.click(screen.getByRole('button', { name: '6 months' }));
  expect(toggle).toHaveTextContent('6 months · Music');
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Calendar year' }),
    '2023',
  );
  expect(toggle).toHaveTextContent('2023 · Music');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  await user.selectOptions(screen.getByLabelText('Content'), 'podcast');
  expect(toggle).toHaveTextContent('2023 · Podcasts');
  // Closing keeps the selection and hides the controls again.
  await user.click(toggle);
  expect(toggle).toHaveTextContent('2023 · Podcasts');
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
});

it('counts filters the summary cannot name', () => {
  render(
    <Control
      start={{
        ...base,
        content: 'podcast',
        minimum_ms: 30000,
        timezone: 'Asia/Tokyo',
      }}
    />,
  );
  // Content is named; the count covers the minimum duration and the timezone.
  const toggle = screen.getByRole('button', { name: /^Period and filters/ });
  expect(toggle).toHaveTextContent('All history · Podcasts+2');
  expect(toggle).toHaveAccessibleName(
    expect.stringMatching(
      /^Period and filters: ?All history · Podcasts ?, 2 more filters changed$/,
    ),
  );
});

it('adapts PeriodControl summary and controls to capabilities and dismisses on Escape or outside click', async () => {
  const user = userEvent.setup();
  expect(
    periodSummary(
      { ...base, range: '28d', content: 'music' },
      { period: false, content: true, count: true, timezone: true },
    ),
  ).toBe('Music');
  expect(
    periodSummary(
      { ...base, range: 'all', content: 'music' },
      { period: true, content: false, count: true, timezone: true },
    ),
  ).toBe('All history');
  expect(
    periodSummary(
      { ...base, timezone: 'Asia/Tokyo' },
      { period: false, content: false, count: false, timezone: true },
    ),
  ).toBe('Asia/Tokyo');

  const { container, rerender } = render(
    <PeriodControl
      filters={base}
      defaultTimezone="UTC"
      update={vi.fn()}
      capabilities={{
        period: false,
        content: false,
        count: false,
        timezone: false,
      }}
    />,
  );
  expect(container).toBeEmptyDOMElement();

  rerender(
    <div>
      <PeriodControl
        filters={{ ...base, range: '28d', minimum_ms: 30000 }}
        defaultTimezone="UTC"
        update={vi.fn()}
        capabilities={{
          period: false,
          content: true,
          count: true,
          timezone: true,
        }}
      />
      <button type="button">Outside</button>
    </div>,
  );
  const toggle = screen.getByRole('button', { name: /^Filters:/ });
  expect(toggle).toHaveTextContent('Music+1');
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.getByLabelText('Content')).toBeVisible();
  expect(screen.getByLabelText('Count')).toBeVisible();
  expect(screen.getByLabelText('Timezone')).toBeVisible();

  // Escape closes the popover and returns focus to the toggle button.
  await user.keyboard('{Escape}');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();

  // Reopen and dismiss with an outside click.
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

it('leaves the period panel open when Escape or a tap belongs to a dialog above it', async () => {
  const user = userEvent.setup();
  function WithDialog() {
    const [details, setDetails] = useState(false);
    return (
      <>
        <Control />
        <button type="button" onClick={() => setDetails(true)}>
          Artist details
        </button>
        {details && (
          <Dialog label="Artist details" onClose={() => setDetails(false)}>
            <p>Artist</p>
          </Dialog>
        )}
      </>
    );
  }
  render(<WithDialog />);
  const toggle = screen.getByRole('button', { name: /^Period and filters:/ });
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // Open the dialog from the keyboard, as a tap outside would close the panel.
  screen.getByRole('button', { name: 'Artist details' }).focus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog', { name: 'Artist details' });
  // A tap inside the dialog drops focus to the body; neither it nor an
  // Escape from there (the native dialog cancel) touches the menu.
  await user.click(within(dialog).getByText('Artist'));
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard('{Escape}');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // Escape inside the dialog closes only the dialog.
  within(dialog).getByRole('button', { name: 'Close' }).focus();
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('dialog', { name: 'Artist details' }),
  ).not.toBeInTheDocument();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // With the dialog gone, Escape closes the panel as before.
  await user.keyboard('{Escape}');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
});

it('counts consecutive months at the top and stops at a recording gap', () => {
  const gamma = [leader('gamma', 30, 0.3)];
  const months = [
    month('2024-10', { leaders: gamma }),
    month('2024-11'),
    gap('2024-12'),
    month('2025-01'),
    month('2025-02'),
    month('2025-03'),
    month('2025-04', { leaders: gamma }),
  ];
  expect(leadRun(months, '2025-03')).toEqual({ months: 3, open: false });
  expect(leadRun(months, '2025-01')).toEqual({ months: 1, open: false });
  expect(leadRun(months, '2025-04')).toEqual({ months: 1, open: false });
  // A run that reaches the first month shown may have started earlier.
  expect(leadRun(months, '2024-10')).toEqual({ months: 1, open: true });
  expect(leadRun(months.slice(3), '2025-03')).toEqual({
    months: 3,
    open: true,
  });
  // No artist names, no run.
  expect(leadRun([month('2025-05', { leaders: [] })], '2025-05')).toBeNull();
  expect(leadRun(months, '2025-12')).toBeNull();
  // A month missing from the list ends the run without calling it open.
  expect(
    leadRun([month('2024-01'), month('2025-02'), month('2025-03')], '2025-03'),
  ).toEqual({ months: 2, open: false });
});

it('keeps a picture slot filled when there is no image or it fails to load', () => {
  const { container } = render(
    <>
      <Frame name="Khruangbin" identity="k" />
      <Frame
        name="Björk"
        image={portrait}
        media={{
          image: portrait,
          kind: 'artist',
          name: 'Björk',
          artwork_kind: 'artist',
        }}
        width="100px"
      />
    </>,
  );
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Khruangbin' }),
  ).toHaveTextContent('KH');
  const image = screen.getByAltText('Björk · artist portrait');
  expect(image).toHaveAttribute('loading', 'lazy');
  expect(image).toHaveAttribute('decoding', 'async');
  expect(image).toHaveAttribute('srcset', spotifySrcSet(portrait));
  expect(image).toHaveAttribute('sizes', 'auto, 100px');
  expect(image).not.toHaveAttribute('fetchpriority');
  // A failed size is retried as the saved URL alone before giving up.
  fireEvent.error(image);
  const saved = screen.getByAltText('Björk · artist portrait');
  expect(saved).toHaveAttribute('src', portrait);
  expect(saved).not.toHaveAttribute('srcset');
  fireEvent.error(saved);
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Björk' }),
  ).toHaveTextContent('BJ');
  // Both states live in the same box, coloured by the identity.
  for (const frame of container.querySelectorAll<HTMLElement>('.frame'))
    expect(frame.style.getPropertyValue('--frame-color')).toMatch(
      /^var\(--identity-/,
    );
});

const many = [
  leader('alpha', 40, 0.4),
  leader('beta', 20, 0.2),
  leader('gamma', 12, 0.12),
  leader('delta', 9, 0.09),
  leader('epsilon', 6, 0.06),
  leader('zeta', 6, 0.06),
];
const timeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2025-01-01',
  to: '2025-03-20',
  truncated: false,
  summary: {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    months: 0,
    leaders: [],
    songs: [],
    albums: [],
  },
  months: [
    month('2025-01', { leaders: [leader('beta', 50, 0.5)] }),
    month('2025-02'),
    month('2025-03', {
      partial: true,
      leaders: many,
      songs: [
        { key: 's1', name: 'Song one', artist: '', events: 7, measured_ms: 0 },
      ],
      albums: [
        {
          key: 'a1',
          name: 'First LP',
          artist: 'ALPHA',
          image: sleeve,
          events: 12,
          measured_ms: 0,
        },
        {
          key: 'a2',
          name: 'Second LP',
          artist: 'BETA',
          image: null,
          events: 5,
          measured_ms: 0,
        },
      ],
    }),
  ],
  media: {
    'artist:alpha': {
      image: portrait,
      kind: 'artist',
      name: 'ALPHA',
      artwork_kind: 'artist',
    },
  },
};
function mountHome(
  body: HomeTimeline = timeline,
  options?: { savePreferences?: () => Promise<void> },
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/home-timeline')
        ? new Response(JSON.stringify(body))
        : new Response('{}', { status: 500 }),
    ),
  );
  const onPlayStory = vi.fn();
  const content = (
    <Home
      query="range=all&timezone=UTC"
      timezone="UTC"
      onPlayStory={onPlayStory}
    />
  );
  renderWithQuery(
    options?.savePreferences ? (
      <PreferenceContext.Provider
        value={{ values: {}, save: options.savePreferences, failed: false }}
      >
        {content}
      </PreferenceContext.Provider>
    ) : (
      content
    ),
  );
  return onPlayStory;
}

/** Home opens on the selection's summary: open a month from the strip. */
async function openMonth(name: string, user = userEvent.setup()) {
  await user.click(
    await screen.findByRole('button', { name: new RegExp(`^${name}`) }),
  );
  return screen.getByRole('region', { name });
}

it('opens a month on its leading artist with the month’s figures on the plate', async () => {
  mountHome();
  const detail = await openMonth('March 2025');
  expect(
    within(detail).getByRole('heading', {
      name: 'On the deck · March 2025',
    }),
  ).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'ALPHA' }),
  ).toBeInTheDocument();
  // Every figure states what it is a share or a count of.
  const figure = (term: string) =>
    within(detail).getByText(term).parentElement!;
  expect(figure('of the month’s counted listens')).toHaveTextContent('40.0%');
  expect(figure('counted listens that month')).toHaveTextContent(
    /^counted listens that month100$/,
  );
  expect(figure('months running at the top')).toHaveTextContent(
    /^months running at the top2$/,
  );
  expect(figure('measured hours that month')).toHaveTextContent(
    /^measured hours that month1$/,
  );
  expect(within(detail).getByText(/^Partial month:/)).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'Play as story' }),
  ).toBeEnabled();
  expect(
    within(detail).getByRole('button', { name: 'Save card' }),
  ).toHaveAttribute('aria-expanded', 'false');
  // The view's accent follows the leading artist and is released on leaving.
  expect(
    document.documentElement.style.getPropertyValue('--view-accent'),
  ).toMatch(/^var\(--identity-/);
  cleanup();
  expect(document.documentElement.style.getPropertyValue('--view-accent')).toBe(
    '',
  );
});

it('loads the hero image first and every other picture lazily, at its slot’s size', async () => {
  mountHome();
  const detail = await openMonth('March 2025');
  const hero = within(detail).getByAltText('ALPHA · artist portrait');
  expect(hero).toHaveAttribute('loading', 'eager');
  expect(hero).toHaveAttribute('fetchpriority', 'high');
  expect(hero).toHaveAttribute('decoding', 'async');
  expect(hero).toHaveAttribute('srcset', spotifySrcSet(portrait));
  // An eager image cannot measure its slot, so it lists its widths itself.
  expect(hero.getAttribute('sizes')).toMatch(
    /^\(max-width: 750px\) 64vw, 420px$/,
  );
  expect(hero.getAttribute('sizes')).not.toMatch(/auto/);
  const sky = detail.querySelector('.home-deck-amb')!;
  expect(sky).toHaveAttribute('aria-hidden', 'true');
  expect(sky.querySelector('img')).toHaveAttribute('alt', '');
  expect(sky.querySelector('img')?.getAttribute('src')).toContain(
    'orbit-sky.webp',
  );
  const others = [...document.querySelectorAll('img')].filter(
    (img) => img !== hero && !sky.contains(img),
  );
  expect(others.length).toBeGreaterThan(0);
  for (const img of others) {
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
    expect(img.getAttribute('sizes')).toMatch(/^auto, \d+px$/);
    expect(img).not.toHaveAttribute('fetchpriority');
  }
});

it('previews a frame without changing the catalog image, and cancels the draft', async () => {
  mountHome();
  const view = await openMonth('March 2025');
  const art = view.querySelector('.home-deck-art > .artist-art');
  const click = (name: string) =>
    fireEvent.click(within(view).getByRole('button', { name }));
  expect(art).toHaveAttribute('data-finish', 'Sleeve');
  click('Frame art');
  fireEvent.click(await within(view).findByRole('button', { name: 'Gallery' }));
  click('Lilac');
  expect(art).toHaveAttribute('data-finish', 'Gallery');
  expect(within(view).getByAltText('ALPHA · artist portrait')).toHaveAttribute(
    'src',
    portrait,
  );
  click('Initials');
  expect(within(view).queryByAltText('ALPHA · artist portrait')).toBeNull();
  click('Bare');
  expect(within(view).getByRole('button', { name: 'Lilac' })).toBeDisabled();
  click('Reset');
  expect(art).toHaveAttribute('data-finish', 'Sleeve');
  click('Gallery');
  click('Cancel');
  expect(art).toHaveAttribute('data-finish', 'Sleeve');
  expect(within(view).getByAltText('ALPHA · artist portrait')).toHaveAttribute(
    'src',
    portrait,
  );
  expect(view.querySelector('.artist-editor')).toBeNull();
});

it('shows every next leader as a card and keeps the songs reachable', async () => {
  mountHome();
  const detail = await openMonth('March 2025');
  const leaders = within(detail).getByRole('list', {
    name: 'Next leaders in March 2025',
  });
  // One row of cards; ranks five and six share a rank.
  expect(
    within(leaders)
      .getAllByRole('button')
      .map((card) => card.textContent),
  ).toEqual([
    'BE02BETA20.0%20 listens',
    'GA03GAMMA12.0%12 listens',
    'DE04DELTA9.0%9 listens',
    'EP05EPSILON6.0%6 listens',
    'ZE05ZETA6.0%6 listens',
  ]);
  // Each card says how far it trails the one above it.
  expect(
    within(leaders)
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.home-queue-gap')!.textContent),
  ).toEqual([
    '20 listens behind ALPHA',
    '8 listens behind BETA',
    '3 listens behind GAMMA',
    '3 listens behind DELTA',
    'Level with EPSILON',
  ]);
  const zeta = within(leaders)
    .getByRole('button', { name: /ZETA/ })
    .closest('li')!;
  expect(zeta.querySelectorAll('.kit-eq .is-lit')).toHaveLength(12);
  // The caption sits beside the picture, never on it.
  const card = within(leaders).getAllByRole('listitem')[0];
  const [picture, caption] = card.querySelector('button')!.children;
  expect(picture).toHaveClass('home-card-art');
  expect(caption).toHaveClass('home-card-text');
  const songs = within(detail).getByRole('heading', {
    name: 'Top songs',
  }).parentElement!;
  expect(
    within(songs).getByRole('button', { name: 'Song one' }),
  ).toBeInTheDocument();
  expect(within(songs).getByText('Unknown artist')).toBeInTheDocument();
  expect(within(songs).getByText('7 listens')).toBeInTheDocument();
});

it('shows the albums as equal cover cards with their figures underneath', async () => {
  mountHome();
  const detail = await openMonth('March 2025');
  const albums = within(detail)
    .getByRole('list', { name: 'Top albums' })
    .querySelectorAll('li');
  expect(albums).toHaveLength(2);
  for (const album of albums) {
    expect(album).toHaveClass('home-card');
    expect(album.firstElementChild).toHaveClass('home-card-art');
    expect(album.firstElementChild).toHaveClass('kit-vinyl');
  }
  expect(albums[0]).toHaveTextContent('01 · 12 listens');
  expect(
    within(albums[0]).getByRole('button', { name: 'First LP' }),
  ).toBeInTheDocument();
  expect(
    within(albums[0]).getByAltText('First LP · cover artwork'),
  ).toHaveAttribute('sizes', 'auto, 120px');
  expect(albums[1]).toHaveTextContent('02 · 5 listens');
  expect(
    within(albums[1]).getByRole('button', { name: 'Second LP' }),
  ).toBeInTheDocument();
  // No saved cover: the frame is still there.
  expect(
    within(albums[1]).getByRole('img', {
      name: 'No saved artwork for Second LP',
    }),
  ).toBeInTheDocument();
});

it('says when a run at the top may be longer than the selection shows', async () => {
  mountHome({
    ...timeline,
    period: { from: '2025-01-10', to: '2025-03-20' },
    months: [month('2025-02', { partial: true }), month('2025-03')],
  });
  const detail = await openMonth('March 2025');
  const run = within(detail).getByText(
    'months running at the top, counted within this selection',
  ).parentElement!;
  expect(run).toHaveTextContent(/selection2\+$/);
});

it('keeps a month without artist names honest', async () => {
  mountHome({
    ...timeline,
    months: [
      month('2025-03', { leaders: [], measured_events: 0, measured_ms: 0 }),
    ],
  });
  const detail = await openMonth('March 2025');
  const figure = (term: string) =>
    within(detail).getByText(term).parentElement!;
  expect(
    within(detail).getByText('No artist names recorded in this month.'),
  ).toBeInTheDocument();
  expect(within(detail).queryByText(/running at the top/)).toBeNull();
  expect(within(detail).queryByText(/%$/)).toBeNull();
  expect(figure('measured hours that month')).toHaveTextContent(/unknown$/);
  expect(
    within(detail).getByText('Album names aren’t available for this month.'),
  ).toBeInTheDocument();
  expect(document.documentElement.style.getPropertyValue('--view-accent')).toBe(
    '',
  );
});

it('brings the deck’s words back on a click only when they are above the screen and the waveform fits under them, and lets arrow keys browse in place', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  mountHome();
  const january = await screen.findByRole('button', { name: /^January 2025/ });
  const heading = screen.getByRole('heading', { name: /^Now playing/ });
  const top = vi.spyOn(heading, 'getBoundingClientRect');
  // The deck's heading is on screen: a click leaves the page where it is,
  // so the bar stays under the finger.
  top.mockReturnValue({ top: 120 } as DOMRect);
  await user.click(january);
  expect(scroll).not.toHaveBeenCalled();
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toHaveTextContent('50.0%');
  // Scrolled down past it: the heading comes back into view.
  top.mockReturnValue({ top: -300 } as DOMRect);
  await user.click(screen.getByRole('button', { name: /^March 2025/ }));
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(scroll.mock.contexts[0]).toBe(heading);
  // On a phone the deck is taller than the screen: bringing its words back
  // would push the waveform away, so the bar stays under the finger.
  expect(window.innerHeight).toBeLessThan(900);
  top.mockReturnValue({ top: -900 } as DOMRect);
  await user.click(screen.getByRole('button', { name: /^January 2025/ }));
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(scroll).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: /^March 2025/ }));
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByRole('button', { name: /^February 2025/ })).toHaveFocus();
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
  expect(scroll).toHaveBeenCalledTimes(1);
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

it('embeds the artwork frame editor inside the hero deck, scrolls the deck with block nearest only when clipped, and manages focus', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  let deckRect = { top: -120, bottom: 380, height: 500 } as DOMRect;
  const origRect = HTMLElement.prototype.getBoundingClientRect;
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('home-deck-top')) return deckRect;
      return origRect.call(this);
    });
  try {
    localStorage.removeItem('spotystats-reduced-motion');
    const save = vi.fn().mockResolvedValue(undefined);
    mountHome(timeline, { savePreferences: save });
    const view = await openMonth('March 2025', user);

    // When the hero deck is clipped above the viewport, opening Frame art embeds the
    // editor inside .home-deck-top, removes the thumbnail preview, focuses its heading,
    // and scrolls the parent deck with block: 'nearest'.
    await user.click(within(view).getByRole('button', { name: 'Frame art' }));
    const heading = await within(view).findByRole('heading', {
      name: 'Artwork frame',
    });
    const deckTop = view.querySelector('.home-deck-top')!;
    const editor = deckTop.querySelector('.home-deck-meta .artist-editor');
    expect(editor).not.toBeNull();
    expect(deckTop.querySelector('.artist-preview')).toBeNull();
    expect(
      deckTop.querySelector('.home-deck-art > .artist-art'),
    ).not.toBeNull();
    expect(heading).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(deckTop);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'nearest',
      behavior: 'smooth',
    });

    // Closing with Cancel returns focus to the Frame art trigger, and reopening when
    // the hero deck fits in view focuses the heading without scrolling.
    await user.click(within(view).getByRole('button', { name: 'Cancel' }));
    const frameTrigger = within(view).getByRole('button', {
      name: 'Frame art',
    });
    expect(frameTrigger).toHaveFocus();
    deckRect = { top: 80, bottom: 560, height: 480 } as DOMRect;
    await user.click(frameTrigger);
    const fittedHeading = await within(view).findByRole('heading', {
      name: 'Artwork frame',
    });
    expect(fittedHeading).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(1);

    // Under reduced motion, a clipped hero deck jumps with behavior: 'auto'.
    await user.click(within(view).getByRole('button', { name: 'Cancel' }));
    deckRect = { top: -120, bottom: 380, height: 500 } as DOMRect;
    localStorage.setItem('spotystats-reduced-motion', 'true');
    act(() => {
      window.dispatchEvent(new Event('spotystats-motion-change'));
    });
    await user.click(within(view).getByRole('button', { name: 'Frame art' }));
    const reducedHeading = await within(view).findByRole('heading', {
      name: 'Artwork frame',
    });
    expect(reducedHeading).toHaveFocus();
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll.mock.contexts[1]).toBe(deckTop);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'nearest',
      behavior: 'auto',
    });

    // Saving with Done also closes the editor and returns focus to Frame art.
    await user.click(within(view).getByRole('button', { name: 'Done' }));
    expect(view.querySelector('.artist-editor')).toBeNull();
    expect(
      within(view).getByRole('button', { name: 'Frame art' }),
    ).toHaveFocus();
  } finally {
    rectSpy.mockRestore();
    localStorage.removeItem('spotystats-reduced-motion');
    act(() => {
      window.dispatchEvent(new Event('spotystats-motion-change'));
    });
    // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
    delete Element.prototype.scrollIntoView;
  }
});

it('uses block start when a framing deck taller than the viewport is clipped at the top, and keeps the deck heading target when choosing a same-leader month from the wall', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const tallClippedRect = {
    top: -120,
    bottom: window.innerHeight + 240,
    height: window.innerHeight + 360,
  } as DOMRect;
  const origRect = HTMLElement.prototype.getBoundingClientRect;
  const rectSpy = vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('home-deck-top')) return tallClippedRect;
      return origRect.call(this);
    });
  mockWall = ({ onChoose }) => (
    <button type="button" onClick={() => onChoose('2025-02', true)}>
      Wall February 2025
    </button>
  );
  try {
    localStorage.removeItem('spotystats-reduced-motion');
    mountHome();
    const view = await openMonth('March 2025', user);

    // Deck exceeds viewport height and is clipped both top and bottom: must use
    // block: 'start' so artwork and title scroll back into view.
    await user.click(within(view).getByRole('button', { name: 'Frame art' }));
    const editorHeading = await within(view).findByRole('heading', {
      name: 'Artwork frame',
    });
    const deckTop = view.querySelector('.home-deck-top')!;
    await waitFor(() => {
      expect(editorHeading).toHaveFocus();
      expect(scroll).toHaveBeenCalledTimes(1);
    });
    expect(scroll.mock.contexts[0]).toBe(deckTop);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'start',
      behavior: 'smooth',
    });

    // While framing ALPHA on March 2025, choosing February 2025 (same leader)
    // from the wall must still scroll to and focus the deck's heading.
    scroll.mockClear();
    await user.click(
      await screen.findByRole('button', { name: 'Wall February 2025' }),
    );
    const febView = screen.getByRole('region', { name: 'February 2025' });
    expect(febView.querySelector('.artist-editor')).not.toBeNull();
    const deckHeading = within(febView).getByRole('heading', {
      level: 2,
      name: /February 2025/,
    });
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(deckHeading);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'start',
      behavior: 'smooth',
    });
    expect(deckHeading).toHaveFocus();
  } finally {
    rectSpy.mockRestore();
    // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
    delete Element.prototype.scrollIntoView;
  }
});

it('shows saving progress with aria-busy during slow saves and restores controls on error', async () => {
  const user = userEvent.setup();
  let finishSave!: () => void;
  let failSave!: (err: Error) => void;
  const savePreferences = vi
    .fn<() => Promise<void>>()
    .mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          failSave = reject;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );

  mountHome(timeline, { savePreferences });
  const view = await openMonth('March 2025', user);
  await user.click(within(view).getByRole('button', { name: 'Frame art' }));
  await within(view).findByRole('heading', { name: 'Artwork frame' });
  const editor = within(view).getByRole('region', { name: 'Artwork frame' });

  await user.click(within(editor).getByRole('button', { name: 'Gallery' }));
  await user.click(within(editor).getByRole('button', { name: 'Done' }));

  const savingButton = within(editor).getByRole('button', {
    name: 'Saving...',
  });
  expect(savingButton).toBeDisabled();
  expect(savingButton).toHaveAttribute('aria-busy', 'true');
  const status = within(editor).getByRole('status');
  expect(status).toHaveAttribute('aria-live', 'polite');
  expect(status).toHaveTextContent('Saving artwork frame...');

  // If saving fails, pending resets to idle and the alert remains for retry.
  act(() => {
    failSave(new Error('network down'));
  });
  expect(await within(editor).findByRole('alert')).toHaveTextContent(
    /Could not save this frame/,
  );
  const retryButton = within(editor).getByRole('button', { name: 'Done' });
  expect(retryButton).toBeEnabled();
  expect(retryButton).toHaveAttribute('aria-busy', 'false');
  expect(within(editor).queryByRole('status')).toBeNull();

  // Retrying succeeds and closes the editor.
  await user.click(retryButton);
  const secondSaving = within(editor).getByRole('button', {
    name: 'Saving...',
  });
  expect(secondSaving).toHaveAttribute('aria-busy', 'true');
  act(() => {
    finishSave();
  });
  await waitFor(() => {
    expect(view.querySelector('.artist-editor')).toBeNull();
  });
});

it('announces Opening photo... while decoding a chosen local image', async () => {
  const user = userEvent.setup();
  let finishDecode!: () => void;
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:1');
  const revokeUrl = vi
    .spyOn(URL, 'revokeObjectURL')
    .mockImplementation(() => {});
  class DeferredImage {
    src = '';
    decode() {
      return new Promise<void>((resolve) => {
        finishDecode = resolve;
      });
    }
  }
  vi.stubGlobal('Image', DeferredImage);

  try {
    mountHome();
    const view = await openMonth('March 2025', user);
    await user.click(within(view).getByRole('button', { name: 'Frame art' }));
    await within(view).findByRole('heading', { name: 'Artwork frame' });
    const editor = within(view).getByRole('region', { name: 'Artwork frame' });

    const input = editor.querySelector<HTMLInputElement>(
      '.artist-upload input[type="file"]',
    )!;
    const file = new File(['png-bytes'], 'cover.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });

    expect(editor.querySelector('.artist-upload')).toHaveTextContent(
      'Opening photo...',
    );
    const status = within(editor).getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Opening photo...');
    const doneButton = within(editor).getByRole('button', { name: 'Done' });
    expect(doneButton).toBeDisabled();
    expect(doneButton).toHaveAttribute('aria-busy', 'false');

    act(() => {
      finishDecode();
    });
    await waitFor(() => {
      expect(editor.querySelector('.artist-upload')).toHaveTextContent(
        'Choose photo',
      );
    });
    expect(within(editor).queryByRole('status')).toBeNull();
    expect(
      within(editor).getByRole('button', { name: 'Photo' }),
    ).toHaveAttribute('aria-pressed', 'true');
  } finally {
    createUrl.mockRestore();
    revokeUrl.mockRestore();
  }
});

it('stages Reset with Confirm reset, clears on edit, discards on Cancel, and announces Resetting...', async () => {
  const user = userEvent.setup();
  let finishReset!: () => void;
  const savePreferences = vi.fn().mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishReset = resolve;
      }),
  );

  mountHome(timeline, { savePreferences });
  const view = await openMonth('March 2025', user);
  await user.click(within(view).getByRole('button', { name: 'Frame art' }));
  await within(view).findByRole('heading', { name: 'Artwork frame' });
  const editor = within(view).getByRole('region', { name: 'Artwork frame' });

  // Clicking Reset stages the reset without saving yet and moves focus to Cancel.
  await user.click(within(editor).getByRole('button', { name: 'Reset' }));
  expect(within(editor).getByRole('button', { name: 'Reset' })).toBeDisabled();
  const cancelButton = within(editor).getByRole('button', { name: 'Cancel' });
  const confirmResetButton = within(editor).getByRole('button', {
    name: 'Confirm reset',
  });
  expect(cancelButton).toHaveFocus();
  expect(view.contains(document.activeElement)).toBe(true);
  expect(confirmResetButton).toBeEnabled();
  expect(within(editor).getByRole('status')).toHaveTextContent(
    /Reset staged for ALPHA/,
  );
  expect(savePreferences).not.toHaveBeenCalled();

  // Pressing Tab once from Cancel reaches Confirm reset (Reset is disabled).
  await user.tab();
  expect(confirmResetButton).toHaveFocus();

  // Adjusting any frame control clears pendingReset, restores Done, and keeps focus on the edited control.
  const galleryButton = within(editor).getByRole('button', { name: 'Gallery' });
  await user.click(galleryButton);
  expect(galleryButton).toHaveFocus();
  expect(within(editor).getByRole('button', { name: 'Reset' })).toBeEnabled();
  expect(within(editor).getByRole('button', { name: 'Done' })).toBeEnabled();
  expect(within(editor).queryByRole('status')).toBeNull();

  // Clicking Reset and then Cancel discards the pending reset without saving.
  await user.click(within(editor).getByRole('button', { name: 'Reset' }));
  expect(
    within(editor).getByRole('button', { name: 'Confirm reset' }),
  ).toBeEnabled();
  await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
  expect(view.querySelector('.artist-editor')).toBeNull();
  expect(savePreferences).not.toHaveBeenCalled();

  // Reopening, clicking Reset, and confirming shows Resetting... until save resolves.
  await user.click(within(view).getByRole('button', { name: 'Frame art' }));
  await within(view).findByRole('heading', { name: 'Artwork frame' });
  const reopenedEditor = within(view).getByRole('region', {
    name: 'Artwork frame',
  });
  await user.click(
    within(reopenedEditor).getByRole('button', { name: 'Reset' }),
  );
  await user.click(
    within(reopenedEditor).getByRole('button', { name: 'Confirm reset' }),
  );

  const resettingButton = within(reopenedEditor).getByRole('button', {
    name: 'Resetting...',
  });
  expect(resettingButton).toBeDisabled();
  expect(resettingButton).toHaveAttribute('aria-busy', 'true');
  expect(within(reopenedEditor).getByRole('status')).toHaveTextContent(
    'Resetting artwork frame...',
  );

  act(() => {
    finishReset();
  });
  await waitFor(() => {
    expect(view.querySelector('.artist-editor')).toBeNull();
  });
  expect(savePreferences).toHaveBeenCalledTimes(1);
  expect(savePreferences).toHaveBeenCalledWith(
    expect.objectContaining({
      artistKey: 'alpha',
      frame: null,
    }),
  );
});
