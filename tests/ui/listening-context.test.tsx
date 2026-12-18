import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ListeningContext } from '../../src/components/explore/ListeningContext';
import { ReadOnlyContext } from '../../src/read-only';
import type { Filters, Ranking } from '../../src/shared/types';
import type {
  ContextStarts,
  StartEntity,
} from '../../src/shared/explore-context';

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
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ListeningContext active query={query} />
    </QueryClientProvider>,
  );
  return requests;
}
afterEach(() => {
  cleanup();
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

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ListeningContext
        active
        query={narrowedQuery}
        filters={narrowedFilters}
        archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
        onOpenImport={onOpenImport}
        onAllHistory={onAllHistory}
        onClearMinimumMs={onClearMinimumMs}
        onResetFilters={onResetFilters}
      />
    </QueryClientProvider>,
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

  const view = render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ListeningContext
        active
        query={query}
        archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
        onAllHistory={onAllHistory}
        onOpenImport={onOpenImport}
      />
    </QueryClientProvider>,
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
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ReadOnlyContext value={{}}>
        <ListeningContext
          active
          query={query}
          archive={{ first_day: '2023-01-01', last_day: '2026-12-16' }}
          onAllHistory={onAllHistory}
          onOpenImport={onOpenImport}
        />
      </ReadOnlyContext>
    </QueryClientProvider>,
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
