import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ListeningContext } from '../../src/components/explore/ListeningContext';
import { ReadOnlyContext } from '../../src/read-only';
import type { Filters, Ranking } from '../../src/shared/types';
import type {
  ContextStarts,
  StartEntity,
} from '../../src/shared/explore-context';
import { stubResizeObserver } from './fixtures/observer';
import { renderWithQuery } from './fixtures/query-harness';

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    kind,
    item,
    query,
    timezone,
  }: {
    kind: string;
    item: Ranking;
    query: string;
    timezone: string;
  }) => (
    <div role="dialog" aria-label={item.name}>
      {kind} · {item.key} · {query} · {timezone}
    </div>
  ),
}));

const query =
  'timezone=Europe%2FMadrid&range=all&content=music&minimum_ms=0&anchor=latest';
const entity = (
  key: string,
  name: string,
  artist: string,
  counts: Partial<StartEntity>,
): StartEntity => ({
  key,
  name,
  artist,
  uri: null,
  starts: 0,
  chosen: 0,
  continued: 0,
  skipped: 0,
  other: 0,
  ...counts,
});
const fields = {
  eligible: 1500,
  fields: {
    platform: { supplied: 1400, values: [{ name: 'Linux', count: 1400 }] },
  },
};
const starts: ContextStarts = {
  selection: 2000,
  eligible: 1500,
  supplied: 1000,
  split: { chosen: 250, continued: 600, skipped: 100, other: 50 },
  reasons: [
    { name: 'trackdone', kind: 'continued', count: 600 },
    { name: 'clickrow', kind: 'chosen', count: 250 },
    { name: 'fwdbtn', kind: 'skipped', count: 100 },
    { name: 'brand-new-reason', kind: 'other', count: 50 },
  ],
  reasons_more: { values: 0, events: 0 },
  minimum: { songs: 5, artists: 20 },
  songs: {
    tracked: 40,
    qualifying: 12,
    chosen: [
      entity('spotify:track:picked', 'Picked song', 'Alpha', {
        starts: 20,
        chosen: 12,
        continued: 8,
      }),
    ],
    continued: [
      entity('spotify:track:arrives', 'Arriving song', 'Beta', {
        starts: 10,
        chosen: 1,
        continued: 9,
      }),
    ],
  },
  artists: {
    tracked: 9,
    qualifying: 1,
    chosen: [
      entity('artist-group:1', 'My artist', 'My artist', {
        starts: 40,
        chosen: 10,
        continued: 30,
      }),
    ],
    continued: [],
  },
};

function mount(responses: Record<string, unknown>) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      requests.push(input);
      const view = new URL(input, 'http://local').searchParams.get('view');
      return new Response(JSON.stringify(responses[view ?? 'details']), {
        status: 200,
      });
    }),
  );
  renderWithQuery(<ListeningContext active query={query} />);
  return requests;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps recorded details as the first view and loads start reasons only when opened', async () => {
  const user = userEvent.setup();
  const requests = mount({ details: fields, starts });
  expect(
    await screen.findByText('1,500 extended-export events'),
  ).toBeInTheDocument();
  const views = screen.getByRole('group', { name: 'Listening context views' });
  expect(
    within(views).getByRole('button', { name: 'Recorded details' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(requests).toHaveLength(1);
  expect(requests[0]).not.toContain('view=');

  await user.click(
    within(views).getByRole('button', { name: 'How plays started' }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'Songs you choose vs. songs that just play',
    }),
  ).toBeInTheDocument();
  expect(requests[1]).toContain('view=starts');
  expect(requests[1]).toContain('timezone=Europe%2FMadrid');
  // Every share names its denominator.
  expect(
    screen.getByText('1,000 of 1,500 extended-export music events'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /500 more counted music events come from sources that do not record it/,
    ),
  ).toBeInTheDocument();
  const split = screen.getByRole('list', {
    name: 'How plays started in this selection',
  });
  expect(within(split).getByText('250 · 25.0%')).toBeInTheDocument();
  expect(within(split).getByText('600 · 60.0%')).toBeInTheDocument();
  expect(
    within(split).getByRole('img', {
      name: 'Skipped to: 100 of 1,000 events with a start reason',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Shares are of the 1,000 events that supplied a start reason.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/12 of 40 songs with a recorded start reason reach/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/1 of 9 artists with a recorded start reason reaches/),
  ).toBeInTheDocument();
  expect(
    screen.getByText('12 of 20 starts chosen · 60.0%'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('9 of 10 starts continued · 90.0%'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'No artist with at least 20 events with a start reason mostly followed the previous track.',
    ),
  ).toBeInTheDocument();
  // Unexpected values stay visible as evidence, counted as Other.
  const evidence = screen.getByRole('table', {
    name: 'Raw start reasons in this selection and how each is counted',
  });
  const unexpected = within(evidence)
    .getByText('brand-new-reason')
    .closest('tr')!;
  expect(within(unexpected).getByText('Other')).toBeInTheDocument();
  expect(within(unexpected).getByText('50')).toBeInTheDocument();
});

it('opens song and artist details from the start-reason lists with the dashboard filters', async () => {
  const user = userEvent.setup();
  mount({ details: fields, starts });
  await user.click(
    await screen.findByRole('button', { name: 'How plays started' }),
  );
  await user.click(await screen.findByRole('button', { name: 'Picked song' }));
  expect(
    await screen.findByRole('dialog', { name: 'Picked song' }),
  ).toHaveTextContent(
    `track · spotify:track:picked · ${query} · Europe/Madrid`,
  );
  await user.click(screen.getByRole('button', { name: 'My artist' }));
  expect(
    await screen.findByRole('dialog', { name: 'My artist' }),
  ).toHaveTextContent('artist · artist-group:1');
});

it('explains an archive without extended rows instead of showing zero shares', async () => {
  const user = userEvent.setup();
  mount({
    details: { eligible: 0, fields: {} },
    starts: {
      ...starts,
      selection: 30,
      eligible: 0,
      supplied: 0,
      split: { chosen: 0, continued: 0, skipped: 0, other: 0 },
      reasons: [],
      songs: { tracked: 0, qualifying: 0, chosen: [], continued: [] },
      artists: { tracked: 0, qualifying: 0, chosen: [], continued: [] },
    },
  });
  await user.click(
    await screen.findByRole('button', { name: 'How plays started' }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'No extended-export music events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Only extended streaming-history exports record how a play started/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/30 more counted music events come from sources/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('list', { name: 'How plays started in this selection' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
});

it('renders EmptySelectionState with recovery actions in details and starts views when eligible is zero', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onClearMinimumMs = vi.fn();
  const onResetFilters = vi.fn();
  const onOpenImport = vi.fn();
  const narrowedQuery =
    'timezone=Europe%2FMadrid&range=28d&content=music&minimum_ms=30000&anchor=latest';
  const narrowedFilters: Filters = {
    timezone: 'Europe/Madrid',
    range: '28d',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 30000,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const view = new URL(input, 'http://local').searchParams.get('view');
      const body =
        view === 'starts'
          ? {
              ...starts,
              selection: 0,
              eligible: 0,
              supplied: 0,
              split: { chosen: 0, continued: 0, skipped: 0, other: 0 },
              reasons: [],
              songs: { tracked: 0, qualifying: 0, chosen: [], continued: [] },
              artists: { tracked: 0, qualifying: 0, chosen: [], continued: [] },
            }
          : {
              eligible: 0,
              fields: {
                platform: { supplied: 0, values: [] },
              },
            };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );

  renderWithQuery(
    <ListeningContext
      active
      query={narrowedQuery}
      filters={narrowedFilters}
      archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
      recovery={{
        onAllHistory,
        onClearMinimumMs,
        onResetFilters,
        onOpenData: onOpenImport,
      }}
    />,
  );

  expect(
    await screen.findByRole('heading', {
      name: 'No extended-export events in this selection',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByText('RECORDED SIGNAL')).not.toBeInTheDocument();
  expect(
    screen.getByText(
      'Only extended streaming-history exports supply these fields.',
    ),
  ).toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(screen.getByRole('button', { name: 'Show every event' }));
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  await user.click(screen.getByRole('button', { name: 'Open your data' }));

  expect(onAllHistory).toHaveBeenCalledTimes(1);
  expect(onClearMinimumMs).toHaveBeenCalledTimes(1);
  expect(onResetFilters).toHaveBeenCalledTimes(1);
  expect(onOpenImport).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole('button', { name: 'How plays started' }));
  expect(
    await screen.findByRole('heading', {
      name: 'No extended-export music events in this selection',
    }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledTimes(2);
});

it('shows extended-export note and Open your data without recovery buttons on default filters, and hides Open your data when read-only', async () => {
  const onAllHistory = vi.fn();
  const onOpenImport = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ eligible: 0, fields: {} }), {
          status: 200,
        }),
    ),
  );

  const view = renderWithQuery(
    <ListeningContext
      active
      query={query}
      archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
      recovery={{ onAllHistory, onOpenData: onOpenImport }}
    />,
  );

  expect(
    await screen.findByRole('heading', {
      name: 'No extended-export events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Only extended streaming-history exports supply these fields.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Reset filters' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Open your data' }),
  ).toBeInTheDocument();

  view.rerender(
    <ReadOnlyContext value={{}}>
      <ListeningContext
        active
        query={query}
        archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
        recovery={{ onAllHistory, onOpenData: onOpenImport }}
      />
    </ReadOnlyContext>,
  );
  expect(
    screen.queryByRole('button', { name: 'Open your data' }),
  ).not.toBeInTheDocument();
});

it('shows the overflow row in the start-reason evidence table when less common values exist', async () => {
  const user = userEvent.setup();
  mount({
    details: fields,
    starts: {
      ...starts,
      reasons_more: { values: 1, events: 7 },
    },
  });
  await user.click(
    await screen.findByRole('button', { name: 'How plays started' }),
  );
  expect(
    await screen.findByText('Every recorded start reason (5 values)'),
  ).toBeInTheDocument();
  const evidence = screen.getByRole('table', {
    name: 'Raw start reasons in this selection and how each is counted',
  });
  const overflow = within(evidence)
    .getByText('1 less common value')
    .closest('tr')!;
  expect(within(overflow).getByText('Other')).toBeInTheDocument();
  expect(within(overflow).getByText('7')).toBeInTheDocument();
});

it('renders plain-language headings, translated labels, and collapsed raw evidence disclosures on recorded details', async () => {
  const user = userEvent.setup();
  mount({
    details: {
      eligible: 1415,
      fields: {
        platform: {
          supplied: 1415,
          values: [
            { name: 'TV / console / speaker', count: 301 },
            { name: 'macOS', count: 291 },
          ],
          raw: [
            {
              name: 'Partner cast_tv;Google_Chromecast',
              label: 'TV / console / speaker',
              count: 301,
            },
            { name: 'OSX 14.3', label: 'macOS', count: 291 },
          ],
          raw_more: { values: 3, events: 823 },
        },
        shuffle: {
          supplied: 1415,
          values: [
            { name: 'No', count: 731 },
            { name: 'Yes', count: 684 },
          ],
        },
        offline: {
          supplied: 1415,
          values: [
            { name: 'No', count: 1400 },
            { name: 'Yes', count: 15 },
          ],
        },
        reason_start: {
          supplied: 1415,
          values: [{ name: 'Previous track finished', count: 900 }],
          raw: [
            {
              name: 'trackdone',
              label: 'Previous track finished',
              count: 900,
            },
          ],
          raw_more: { values: 0, events: 0 },
        },
        reason_end: {
          supplied: 1415,
          values: [{ name: 'App closed while paused', count: 120 }],
          raw: [
            {
              name: 'unexpected-exit-while-paused',
              label: 'App closed while paused',
              count: 120,
            },
          ],
          raw_more: { values: 0, events: 0 },
        },
        country: {
          supplied: 1415,
          values: [
            { name: 'United States', count: 1400 },
            { name: 'Unknown', count: 15 },
          ],
          raw: [
            { name: 'US', label: 'United States', count: 1400 },
            { name: 'ZZ', label: 'Unknown', count: 15 },
          ],
          raw_more: { values: 0, events: 0 },
        },
      },
    },
    starts,
  });

  expect(
    await screen.findByText('1,415 extended-export events'),
  ).toBeInTheDocument();

  // Plain-language headings on all six cards.
  for (const heading of [
    'Devices',
    'Shuffle',
    'Offline listening',
    'How plays started',
    'How plays ended',
    'Connection country',
  ]) {
    expect(
      screen.getByRole('heading', { level: 3, name: heading }),
    ).toBeInTheDocument();
  }

  // Raw schema keys are not shown as headings.
  expect(
    screen.queryByRole('heading', { name: /reason_start|reason_end/i }),
  ).not.toBeInTheDocument();

  // Translated labels appear in the main list of each translated card.
  const devicesCard = screen
    .getByRole('heading', { level: 3, name: 'Devices' })
    .closest('article')!;
  expect(
    within(devicesCard.querySelector('ul')!).getByText(
      'TV / console / speaker',
    ),
  ).toBeInTheDocument();
  const startCard = screen
    .getByRole('heading', { level: 3, name: 'How plays started' })
    .closest('article')!;
  expect(
    within(startCard.querySelector('ul')!).getByText('Previous track finished'),
  ).toBeInTheDocument();
  const endCard = screen
    .getByRole('heading', { level: 3, name: 'How plays ended' })
    .closest('article')!;
  expect(
    within(endCard.querySelector('ul')!).getByText('App closed while paused'),
  ).toBeInTheDocument();
  const countryCard = screen
    .getByRole('heading', { level: 3, name: 'Connection country' })
    .closest('article')!;
  expect(
    within(countryCard.querySelector('ul')!).getByText('United States'),
  ).toBeInTheDocument();

  // Shuffle and Offline listening do not render redundant raw disclosures.
  const shuffleCard = screen
    .getByRole('heading', { level: 3, name: 'Shuffle' })
    .closest('article')!;
  expect(
    within(shuffleCard).queryByText(/Show raw export values/),
  ).not.toBeInTheDocument();
  const offlineCard = screen
    .getByRole('heading', { level: 3, name: 'Offline listening' })
    .closest('article')!;
  expect(
    within(offlineCard).queryByText(/Show raw export values/),
  ).not.toBeInTheDocument();

  // Each translated card starts with its raw disclosure collapsed and expands on click.
  const devicesDetails = devicesCard.querySelector('details')!;
  expect(devicesDetails).not.toHaveAttribute('open');
  const devicesSummary = within(devicesCard).getByText(
    'Show raw export values (5)',
  );
  await user.click(devicesSummary);
  expect(devicesDetails).toHaveAttribute('open');

  const devicesTable = within(devicesCard).getByRole('table', {
    name: 'Raw devices export values in this selection and how each is counted',
  });
  const castRow = within(devicesTable)
    .getByText('Partner cast_tv;Google_Chromecast')
    .closest('tr')!;
  expect(
    within(castRow).getByText('TV / console / speaker'),
  ).toBeInTheDocument();
  expect(within(castRow).getByText('301')).toBeInTheDocument();
  const overflowRow = within(devicesTable)
    .getByText('3 less common values')
    .closest('tr')!;
  expect(
    within(overflowRow).getByText('Grouped by the same rules'),
  ).toBeInTheDocument();
  expect(within(overflowRow).getByText('823')).toBeInTheDocument();

  const endDetails = endCard.querySelector('details')!;
  expect(endDetails).not.toHaveAttribute('open');
  await user.click(within(endCard).getByText('Show raw export values (1)'));
  expect(endDetails).toHaveAttribute('open');
  const endTable = within(endCard).getByRole('table', {
    name: 'Raw how plays ended export values in this selection and how each is counted',
  });
  const exitRow = within(endTable)
    .getByText('unexpected-exit-while-paused')
    .closest('tr')!;
  expect(
    within(exitRow).getByText('App closed while paused'),
  ).toBeInTheDocument();
  expect(within(exitRow).getByText('120')).toBeInTheDocument();
});

it('tracks horizontal overflow attributes on the listening context view switcher across resize and scroll', async () => {
  const ro = stubResizeObserver();
  mount({ details: fields, starts });

  const measure = (
    scroller: HTMLElement,
    scrollLeft: number,
    clientWidth: number,
    scrollWidth: number,
  ) => {
    Object.defineProperties(scroller, {
      scrollLeft: { configurable: true, value: scrollLeft },
      clientWidth: { configurable: true, value: clientWidth },
      scrollWidth: { configurable: true, value: scrollWidth },
    });
    ro.trigger();
  };

  const frame = document.querySelector<HTMLDivElement>('.context-views-frame')!;
  const scroller = frame.querySelector<HTMLDivElement>('.context-views')!;
  expect(frame).toBeInTheDocument();
  expect(scroller).toBeInTheDocument();

  // Fits without horizontal overflow: neither edge cue is set.
  measure(scroller, 0, 440, 440);
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');

  // Overflows past the trailing edge: only data-more-end is set.
  measure(scroller, 0, 316, 433);
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // Scrolled mid-way: both start and end cues are set.
  Object.defineProperty(scroller, 'scrollLeft', {
    configurable: true,
    value: 60,
  });
  fireEvent.scroll(scroller);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // Scrolled to the trailing edge: only data-more-start is set.
  measure(scroller, 117, 316, 433);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');
});

it('degrades safely without ResizeObserver and scrolls an off-screen active view chip into view', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(fields), { status: 200 })),
  );

  const rendered = renderWithQuery(
    <ListeningContext active query={query} view="details" />,
  );
  const frame = document.querySelector<HTMLDivElement>('.context-views-frame')!;
  const scroller = frame.querySelector<HTMLDivElement>('.context-views')!;
  expect(frame).toBeInTheDocument();
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');

  const scrollTo = vi.fn();
  scroller.scrollTo = scrollTo;
  Object.defineProperty(scroller, 'scrollLeft', {
    configurable: true,
    value: 0,
  });
  scroller.getBoundingClientRect = () =>
    ({ left: 0, right: 316, width: 316 }) as DOMRect;
  const placesButton = within(scroller).getByRole('button', {
    name: 'Places and devices',
  });
  placesButton.getBoundingClientRect = () =>
    ({ left: 290, right: 433, width: 143 }) as DOMRect;

  rendered.rerender(<ListeningContext active query={query} view="places" />);
  expect(scrollTo).toHaveBeenCalledWith({ left: 203.5 });
});

it('clears overflow edge cues when only inline container padding remains off-edge', () => {
  const ro = stubResizeObserver();
  mount({ details: fields, starts });

  const frame = document.querySelector<HTMLDivElement>('.context-views-frame')!;
  const scroller = frame.querySelector<HTMLDivElement>('.context-views')!;
  scroller.style.paddingLeft = '2px';
  scroller.style.paddingRight = '2px';

  const measure = (
    scrollLeft: number,
    clientWidth: number,
    scrollWidth: number,
  ) => {
    Object.defineProperties(scroller, {
      scrollLeft: { configurable: true, value: scrollLeft },
      clientWidth: { configurable: true, value: clientWidth },
      scrollWidth: { configurable: true, value: scrollWidth },
    });
    ro.trigger();
  };

  // Native focus scrolling stops 2px short (115 of 117): trailing padding alone clears data-more-end.
  measure(115, 316, 433);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');

  // More than padding + 1px remaining off-edge keeps data-more-end active.
  measure(113, 316, 433);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // Leading padding alone (2px) clears data-more-start.
  measure(2, 316, 433);
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // More than padding + 1px scrolled past start keeps data-more-start active.
  measure(4, 316, 433);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');
});

it('snaps first and last active view chips to the scrollport edge even when already inside the frame', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(fields), { status: 200 })),
  );

  const rendered = renderWithQuery(
    <ListeningContext active query={query} view="details" />,
  );
  const frame = document.querySelector<HTMLDivElement>('.context-views-frame')!;
  const scroller = frame.querySelector<HTMLDivElement>('.context-views')!;

  const scrollTo = vi.fn();
  scroller.scrollTo = scrollTo;
  scroller.getBoundingClientRect = () =>
    ({ left: 0, right: 316, width: 316 }) as DOMRect;
  const detailsButton = within(scroller).getByRole('button', {
    name: 'Recorded details',
  });
  const placesButton = within(scroller).getByRole('button', {
    name: 'Places and devices',
  });
  // Both edge buttons fit within the frame (simulating browser focus scroll stopping 2px short).
  detailsButton.getBoundingClientRect = () =>
    ({ left: 0, right: 140, width: 140 }) as DOMRect;
  placesButton.getBoundingClientRect = () =>
    ({ left: 173, right: 314, width: 141 }) as DOMRect;

  Object.defineProperties(scroller, {
    scrollLeft: { configurable: true, value: 115 },
    clientWidth: { configurable: true, value: 316 },
    scrollWidth: { configurable: true, value: 433 },
  });

  // Selecting the last chip snaps to maxScroll (117) despite already fitting in frame.
  rendered.rerender(<ListeningContext active query={query} view="places" />);
  expect(scrollTo).toHaveBeenCalledWith({ left: 117 });

  // Selecting the first chip when scrolled 2px past start snaps cleanly to 0.
  scrollTo.mockClear();
  Object.defineProperty(scroller, 'scrollLeft', {
    configurable: true,
    value: 2,
  });
  rendered.rerender(<ListeningContext active query={query} view="details" />);
  expect(scrollTo).toHaveBeenCalledWith({ left: 0 });

  // No horizontal overflow (desktop): selecting an edge chip does not call scrollTo.
  scrollTo.mockClear();
  Object.defineProperties(scroller, {
    scrollLeft: { configurable: true, value: 0 },
    clientWidth: { configurable: true, value: 440 },
    scrollWidth: { configurable: true, value: 440 },
  });
  rendered.rerender(<ListeningContext active query={query} view="places" />);
  expect(scrollTo).not.toHaveBeenCalled();
});
