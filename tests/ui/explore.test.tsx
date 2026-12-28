import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import type { DashboardReport } from '../../src/shared/types';
import { Explore } from '../../src/components/Explore';
import { ArtworkLookup } from '../../src/components/explore/ArtworkLookup';
import { DiscoveryJourneys } from '../../src/components/explore/DiscoveryJourneys';
import { RediscoveryQueue } from '../../src/components/explore/RediscoveryQueue';
import { searchDelayMs } from '../../src/retained-query';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

const report = {
  coverage: {
    first: '2025-01-01T00:00:00.000Z',
    last: '2026-06-01T00:00:00.000Z',
    revision: 1,
  },
  filters: {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
  },
  summary: { events: 1 },
} as DashboardReport;

function ControlledExplore({ initial = 'compare' }: { initial?: string }) {
  const [section, setSection] = useState(initial);
  return (
    <Explore
      archive={{ first_day: '2025-01-01', last_day: '2026-06-01' }}
      query="timezone=UTC&range=all&content=music&minimum_ms=0"
      section={section}
      month=""
      onSection={setSection}
    />
  );
}
function mount(initial = 'compare') {
  renderWithQuery(<ControlledExplore initial={initial} />);
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('compares editable local date ranges and explains measured time', async () => {
  const user = userEvent.setup();
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      requests.push(input);
      if (input.startsWith('/api/explore/journeys'))
        return new Response(
          JSON.stringify({
            choices: [
              { key: 'artist', name: 'Artist', events: 5, music_artist: true },
            ],
            journey: {
              key: 'artist',
              name: 'Artist',
              first_day: '2025-01-01',
              last_day: '2026-01-01',
              events: 5,
              measured_ms: 120000,
              months: [
                { month: '2025-01', events: 3 },
                { month: '2025-03', events: 2 },
              ],
              returns: [],
              music_artist: true,
              catalog: {
                kind: 'artist',
                id: 'A'.repeat(22),
                image: 'https://i.scdn.co/image/portrait',
              },
            },
          }),
          { status: 200 },
        );
      if (String(input).startsWith('/api/entity'))
        return new Response(
          JSON.stringify({
            kind: 'artist',
            key: 'artist',
            name: 'Artist',
            artist: 'Artist',
            music_artist: true,
            catalog: {
              kind: 'artist',
              id: 'A'.repeat(22),
              image: 'https://i.scdn.co/image/portrait',
            },
            events: 5,
            measured_ms: 120000,
            measured_events: 1,
            first: '2025-01-01T00:00:00Z',
            last: '2026-01-01T00:00:00Z',
            tracks: [],
            albums: [],
          }),
          { status: 200 },
        );
      return new Response(
        JSON.stringify({
          earlier: {
            from: '2025-01-01',
            to: '2025-12-31',
            events: 2,
            measured_ms: 120000,
            measured_events: 1,
            active_days: 1,
          },
          later: {
            from: '2026-01-01',
            to: '2026-06-01',
            events: 3,
            measured_ms: 0,
            measured_events: 0,
            active_days: 2,
          },
          relationship: {
            shared_artists: 1,
            new_artists: 0,
            past_artists: 0,
            overlap_percent: 100,
          },
          leaders: [
            {
              key: 'artist',
              name: 'Artist',
              earlier: 2,
              later: 3,
              change: 1,
              earlier_rank: 1,
              later_rank: 1,
              music_artist: true,
              catalog: {
                kind: 'artist',
                id: 'A'.repeat(22),
                image: 'https://i.scdn.co/image/portrait',
              },
            },
          ],
        }),
        { status: 200 },
      );
    }),
  );
  mount();
  expect(
    await screen.findByText('Artists that changed most'),
  ).toBeInTheDocument();
  expect(screen.getAllByText(/measured hours/i).length).toBeGreaterThan(0);
  expect(screen.getByText('100% artist overlap')).toBeInTheDocument();
  expect(screen.getByAltText('Artist artist image')).toHaveAttribute(
    'src',
    'https://i.scdn.co/image/portrait',
  );
  await user.clear(screen.getAllByLabelText('From')[1]);
  await user.type(screen.getAllByLabelText('From')[1], '2026-03-01');
  await waitFor(() =>
    expect(requests.some((url) => url.includes('later_from=2026-03-01'))).toBe(
      true,
    ),
  );
  // Clicking the artist name opens EntityDetails by default.
  await user.click(await screen.findByRole('button', { name: 'Artist' }));
  const detailsDialog = await screen.findByRole('dialog', { name: 'Artist' });
  expect(detailsDialog).toBeInTheDocument();
  await user.click(
    within(detailsDialog).getByRole('button', { name: 'Close details' }),
  );
  // Secondary Discovery journey button opens journeys with a contextual return link.
  await user.click(
    await screen.findByRole('button', {
      name: 'Discovery journey for Artist',
    }),
  );
  expect(await screen.findByText('A LISTENING HISTORY')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Back to Compare eras' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Artist details' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Listening stories' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Play' }),
  ).not.toBeInTheDocument();
  const monthSlider = screen.getByLabelText('Month');
  expect(monthSlider).toHaveAttribute('max', '2');
  expect(monthSlider).toHaveAttribute(
    'aria-valuetext',
    '2025-01: 3 recorded events',
  );
  const monthSummary = screen.getByText(/2025-01: 3 recorded events/);
  expect(monthSummary).toHaveAttribute('aria-live', 'polite');
  expect(monthSummary).toHaveAttribute('aria-atomic', 'true');
  // user-event cannot move a range input in jsdom.
  fireEvent.change(monthSlider, { target: { value: '1' } });
  expect(monthSlider).toHaveAttribute(
    'aria-valuetext',
    '2025-02: 0 recorded events',
  );
  expect(monthSummary).toHaveTextContent(
    /2025-02: 0 recorded events\. No artist events recorded; archive completeness unknown/,
  );
  fireEvent.change(monthSlider, { target: { value: '2' } });
  expect(monthSlider).toHaveAttribute(
    'aria-valuetext',
    '2025-03: 2 recorded events',
  );
  expect(monthSummary).toHaveTextContent(/2025-03: 2 recorded events/);
  await user.clear(screen.getByLabelText('Find an artist'));
  await user.type(screen.getByLabelText('Find an artist'), 'previous search');
  await user.click(
    screen.getByRole('button', { name: 'Back to Compare eras' }),
  );
  await user.click(
    await screen.findByRole('button', {
      name: 'Discovery journey for Artist',
    }),
  );
  await screen.findByText('A LISTENING HISTORY');
  expect(screen.getByLabelText('Find an artist')).toHaveValue('');
  expect(
    requests.some(
      (url) =>
        url.includes('/api/explore/journeys?') && url.includes('key=artist'),
    ),
  ).toBe(true);
});

it('opens chapters, saves a private note and shows the saved period', async () => {
  const user = userEvent.setup();
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push({ url: input, method: init?.method ?? 'GET' });
      const value = input.startsWith('/api/explore/compare')
        ? { earlier: {}, later: {}, leaders: [] }
        : input === '/api/chapters' && init?.method === 'POST'
          ? {
              id: '00000000-0000-4000-8000-000000000001',
              title: 'New city',
              note: 'Private memory',
              from_day: '2026-01-01',
              to_day: '2026-02-01',
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            }
          : input === '/api/chapters'
            ? {
                chapters: calls.some((call) => call.method === 'POST')
                  ? [
                      {
                        id: '00000000-0000-4000-8000-000000000001',
                        title: 'New city',
                        note: 'Private memory',
                        from_day: '2026-01-01',
                        to_day: '2026-02-01',
                        created_at: '2026-01-01T00:00:00.000Z',
                        updated_at: '2026-01-01T00:00:00.000Z',
                      },
                    ]
                  : [],
              }
            : {
                ...report,
                summary: { events: 1, measured_ms: 120000 },
                artists: [{ name: 'Artist' }],
              };
      return new Response(JSON.stringify(value), { status: 200 });
    }),
  );
  mount('chapters');
  expect(await screen.findByText(/No chapters yet/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  await user.clear(screen.getByLabelText('Chapter name'));
  await user.type(screen.getByLabelText('Chapter name'), 'New city');
  await user.clear(screen.getByLabelText('Private note'));
  await user.type(screen.getByLabelText('Private note'), 'Private memory');
  await user.clear(screen.getByLabelText('From'));
  await user.type(screen.getByLabelText('From'), '2026-01-01');
  await user.clear(screen.getByLabelText('Through'));
  await user.type(screen.getByLabelText('Through'), '2026-02-01');
  await user.click(screen.getByRole('button', { name: 'Add chapter' }));
  expect(await screen.findByText('Private memory')).toBeInTheDocument();
  expect(
    calls.some(
      (call) => call.url === '/api/chapters' && call.method === 'POST',
    ),
  ).toBe(true);
  await waitFor(() =>
    expect(
      calls.some(
        (call) =>
          call.url.includes('from=2026-01-01') &&
          call.url.includes('to=2026-02-01'),
      ),
    ).toBe(true),
  );
});

it('looks up artwork only after an explicit click and refreshes saved results', async () => {
  const user = userEvent.setup();
  const client = createQueryClient();
  client.setQueryData(['explore-rediscovery'], { items: [] });
  const fetch = vi.fn(
    async () =>
      new Response(JSON.stringify({ job: { status: 'done', error: null } })),
  );
  vi.stubGlobal('fetch', fetch);
  const id = 'A'.repeat(22);
  const view = renderWithQuery(<ArtworkLookup kind="track" id={id} />, client);
  expect(fetch).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByText('Artwork updated.')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    '/api/metadata/resolve',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ kind: 'track', id, provider: 'spotify-oembed' }),
    }),
  );
  expect(client.getQueryState(['explore-rediscovery'])?.isInvalidated).toBe(
    true,
  );
  view.rerender(<ArtworkLookup kind="track" id="unknown" />);
  expect(
    screen.queryByRole('button', { name: 'Find cover' }),
  ).not.toBeInTheDocument();
});

it('renders artwork lookup failures as error alerts and clears them on retry', async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Spotify oEmbed unavailable.' },
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Network timeout.' }), {
        status: 504,
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ job: { status: 'done', error: null } })),
    );
  vi.stubGlobal('fetch', fetch);
  renderWithQuery(<ArtworkLookup kind="track" id={'B'.repeat(22)} />);

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  const jobAlert = await screen.findByRole('alert');
  expect(jobAlert).toHaveClass('ui-notice', 'is-error');
  expect(jobAlert).toHaveTextContent('Spotify oEmbed unavailable.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  const errorAlert = await screen.findByRole('alert');
  expect(errorAlert).toHaveClass('ui-notice', 'is-error');
  expect(errorAlert).toHaveTextContent('Network timeout.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Artwork updated.',
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it.each([
  ['queued', 'Provider cooldown is active.'],
  ['unavailable', 'Spotify has no page for this ID.'],
])(
  'reports a %s artwork job as plain status, not an error',
  async (status, error) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ job: { status, error } })),
      ),
    );
    renderWithQuery(<ArtworkLookup kind="track" id={'B'.repeat(22)} />);
    await user.click(screen.getByRole('button', { name: 'Find cover' }));
    expect(await screen.findByRole('status')).toHaveTextContent(error);
    expect(screen.getByRole('status')).not.toHaveClass('is-error');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  },
);

it('shows artwork status and errors before query invalidation settles while keeping the button disabled', async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ job: { status: 'done', error: null } })),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Spotify oEmbed unavailable.' },
        }),
      ),
    );
  vi.stubGlobal('fetch', fetch);

  let resolveInvalidation!: () => void;
  const { client } = renderWithQuery(
    <ArtworkLookup kind="track" id={'C'.repeat(22)} />,
  );
  vi.spyOn(client, 'invalidateQueries').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveInvalidation = resolve;
      }),
  );

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Artwork updated.',
  );
  expect(
    screen.getByRole('button', { name: 'Finding artwork…' }),
  ).toBeDisabled();

  await act(async () => {
    resolveInvalidation();
  });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled(),
  );

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Spotify oEmbed unavailable.',
  );
  expect(
    screen.getByRole('button', { name: 'Finding artwork…' }),
  ).toBeDisabled();

  await act(async () => {
    resolveInvalidation();
  });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled(),
  );
});

it('clears ArtworkLookup error and status notices immediately on valid-to-valid entity switch without a key prop', async () => {
  const user = userEvent.setup();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Spotify oEmbed unavailable.' },
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: { status: 'queued', error: 'Provider cooldown is active.' },
        }),
      ),
    );
  vi.stubGlobal('fetch', fetch);

  const firstId = 'D'.repeat(22);
  const secondId = 'E'.repeat(22);
  const view = renderWithQuery(<ArtworkLookup kind="track" id={firstId} />);

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Spotify oEmbed unavailable.',
  );

  view.rerender(<ArtworkLookup kind="track" id={secondId} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Provider cooldown is active.',
  );

  // Switching back to the first entity also starts clean.
  view.rerender(<ArtworkLookup kind="track" id={firstId} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();
});

it('aborts in-flight ArtworkLookup requests on entity switch and ignores late settlements without a key prop', async () => {
  const user = userEvent.setup();
  const client = createQueryClient();
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
  let capturedSignal: AbortSignal | undefined;
  let resolveFirst!: (res: Response) => void;
  let rejectSecond!: (err: unknown) => void;
  let callCount = 0;

  const fetch = vi.fn((_input: string, init?: RequestInit) => {
    callCount += 1;
    capturedSignal = init?.signal ?? undefined;
    if (callCount === 1) {
      return new Promise<Response>((resolve) => {
        resolveFirst = resolve;
      });
    }
    return new Promise<Response>((_resolve, reject) => {
      rejectSecond = reject;
    });
  });
  vi.stubGlobal('fetch', fetch);

  const firstId = 'F'.repeat(22);
  const secondId = 'G'.repeat(22);
  const thirdId = 'H'.repeat(22);
  const view = renderWithQuery(
    <ArtworkLookup kind="track" id={firstId} />,
    client,
  );

  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(
    screen.getByRole('button', { name: 'Finding artwork…' }),
  ).toBeDisabled();
  const firstSignal = capturedSignal;
  expect(firstSignal?.aborted).toBe(false);

  view.rerender(<ArtworkLookup kind="track" id={secondId} />);
  expect(firstSignal?.aborted).toBe(true);
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  // Late response from the canceled first request must not leak onto the second item.
  await act(async () => {
    resolveFirst(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Stale error from track 1' },
        }),
      ),
    );
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();
  expect(invalidateSpy).not.toHaveBeenCalled();

  // Start a lookup on the second item, switch to a third, and reject late.
  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  const secondSignal = capturedSignal;
  expect(secondSignal?.aborted).toBe(false);

  view.rerender(<ArtworkLookup kind="artist" id={thirdId} />);
  expect(secondSignal?.aborted).toBe(true);
  expect(screen.getByRole('button', { name: 'Find portrait' })).toBeEnabled();

  await act(async () => {
    rejectSecond(new Error('Late failure from track 2'));
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find portrait' })).toBeEnabled();

  // Unmounting during an active lookup aborts the request.
  await user.click(screen.getByRole('button', { name: 'Find portrait' }));
  const thirdSignal = capturedSignal;
  expect(thirdSignal?.aborted).toBe(false);
  view.unmount();
  expect(thirdSignal?.aborted).toBe(true);
});

it('resets ArtworkLookup and aborts stale lookups across track flips in RediscoveryQueue', async () => {
  const user = userEvent.setup();
  const track1Id = '1'.repeat(22);
  const track2Id = '2'.repeat(22);
  let resolveLookup!: (res: Response) => void;
  let lookupSignal: AbortSignal | undefined;

  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      if (input.startsWith('/api/explore/rediscovery')) {
        return Promise.resolve(
          Response.json({
            anchor: '2026-06-01',
            items: [
              {
                key: 'track:1',
                title: 'First Track',
                artist: 'Artist One',
                artist_key: 'artist:1',
                uri: `spotify:track:${track1Id}`,
                plays: 40,
                days_away: 300,
                last_day: '2025-08-01',
                catalog: null,
              },
              {
                key: 'track:2',
                title: 'Second Track',
                artist: 'Artist Two',
                artist_key: 'artist:2',
                uri: `spotify:track:${track2Id}`,
                plays: 25,
                days_away: 210,
                last_day: '2025-11-01',
                catalog: null,
              },
            ],
          }),
        );
      }
      if (input === '/api/metadata/resolve') {
        lookupSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveLookup = resolve;
        });
      }
      return Promise.resolve(Response.json({}));
    }),
  );

  renderWithQuery(
    <RediscoveryQueue
      active
      query="timezone=UTC&range=all&content=music&minimum_ms=0"
      onArtistJourney={() => {}}
    />,
  );

  await screen.findByRole('button', { name: 'First Track' });
  await user.click(screen.getByRole('button', { name: 'Find cover' }));
  expect(
    screen.getByRole('button', { name: 'Finding artwork…' }),
  ).toBeDisabled();
  expect(lookupSignal?.aborted).toBe(false);

  await user.click(screen.getByRole('button', { name: /Second Track/ }));
  expect(lookupSignal?.aborted).toBe(true);
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  await act(async () => {
    resolveLookup(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Track 1 failed late' },
        }),
      ),
    );
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find cover' })).toBeEnabled();
});

it('resets ArtworkLookup and aborts stale lookups across artist switches in DiscoveryJourneys', async () => {
  const user = userEvent.setup();
  const artist1Id = '3'.repeat(22);
  const artist2Id = '4'.repeat(22);
  let resolveLookup!: (res: Response) => void;
  let lookupSignal: AbortSignal | undefined;

  vi.stubGlobal(
    'fetch',
    vi.fn((input: string, init?: RequestInit) => {
      if (input.startsWith('/api/explore/journeys')) {
        const params = new URLSearchParams(input.split('?')[1] ?? '');
        const selected = params.get('key') || 'artist:alpha';
        const isBeta = selected === 'artist:beta';
        return Promise.resolve(
          Response.json({
            choices: [
              { key: 'artist:alpha', name: 'Alpha', events: 20 },
              { key: 'artist:beta', name: 'Beta', events: 15 },
            ],
            journey: {
              key: isBeta ? 'artist:beta' : 'artist:alpha',
              name: isBeta ? 'Beta' : 'Alpha',
              first_day: '2025-01-01',
              last_day: '2026-01-01',
              events: isBeta ? 15 : 20,
              measured_ms: 120000,
              months: [{ month: '2025-01', events: 5 }],
              returns: [],
              music_artist: true,
              catalog: {
                kind: 'artist',
                id: isBeta ? artist2Id : artist1Id,
                name: isBeta ? 'Beta' : 'Alpha',
                image: null,
              },
            },
          }),
        );
      }
      if (input === '/api/metadata/resolve') {
        lookupSignal = init?.signal ?? undefined;
        return new Promise<Response>((resolve) => {
          resolveLookup = resolve;
        });
      }
      return Promise.resolve(Response.json({}));
    }),
  );

  function ControlledJourneys() {
    const [selectedKey, setSelectedKey] = useState('artist:alpha');
    return (
      <DiscoveryJourneys
        active
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        selectedKey={selectedKey}
        onSelectKey={setSelectedKey}
      />
    );
  }

  renderWithQuery(<ControlledJourneys />);
  await screen.findByRole('heading', { name: 'Alpha' });
  await user.click(screen.getByRole('button', { name: 'Find portrait' }));
  expect(
    screen.getByRole('button', { name: 'Finding artwork…' }),
  ).toBeDisabled();
  expect(lookupSignal?.aborted).toBe(false);

  await user.click(screen.getByRole('button', { name: /Beta/ }));
  await screen.findByRole('heading', { name: 'Beta' });
  expect(lookupSignal?.aborted).toBe(true);
  expect(screen.getByRole('button', { name: 'Find portrait' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  await act(async () => {
    resolveLookup(
      new Response(
        JSON.stringify({
          job: { status: 'failed', error: 'Alpha portrait failed late' },
        }),
      ),
    );
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find portrait' })).toBeEnabled();
});

it('holds Compare eras in its own loading state until the archive span arrives', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ error: 'unused' }))),
  );
  const props = {
    query: 'timezone=UTC&range=all&content=music&minimum_ms=0',
    section: 'compare',
    month: '',
    onSection: () => {},
  };
  const view = renderWithQuery(<Explore {...props} />);
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Loading compare eras…',
  );
  view.rerender(
    <Explore
      {...props}
      archive={{ first_day: '2025-01-01', last_day: '2026-06-01' }}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByText('Loading compare eras…')).not.toBeInTheDocument(),
  );
  // Other tools never show it, with or without the archive span.
  view.rerender(<Explore {...props} section="chapters" />);
  expect(screen.queryByText('Loading compare eras…')).not.toBeInTheDocument();
});

it('keeps Compare eras and its choices mounted across report-free tools', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) =>
      Response.json(
        input.startsWith('/api/explore/compare')
          ? {
              earlier: ERA('2025-01-01', '2025-12-31', 10),
              later: ERA('2026-01-01', '2026-06-01', 12),
              leaders: [],
            }
          : input === '/api/chapters'
            ? { chapters: [] }
            : {},
      ),
    ),
  );
  // As in the app: the report-free tools get the archive span, never the report.
  const props = {
    query: 'timezone=UTC&range=all&content=music&minimum_ms=0',
    archive: { first_day: '2025-01-01', last_day: '2026-06-01' },
    archiveSettled: true,
    month: '',
    onSection: () => {},
  };
  const view = renderWithQuery(<Explore {...props} section="compare" />);
  const swap = await screen.findByRole('button', { name: 'Swap sides' });
  await user.click(swap);
  expect(swap).toHaveAttribute('aria-pressed', 'true');
  view.rerender(<Explore {...props} section="chapters" />);
  await screen.findByRole('heading', { name: 'Your discography' });
  expect(screen.queryByRole('button', { name: 'Swap sides' })).toBeNull();
  view.rerender(<Explore {...props} section="compare" />);
  // A remount would have reset the swap.
  expect(
    await screen.findByRole('button', { name: 'Swap sides' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

const ERA = (from: string, to: string, events: number) => ({
  from,
  to,
  events,
  measured_ms: events * 60000,
  measured_events: events,
  active_days: 3,
});
const LEADER = (
  key: string,
  earlier: number,
  later: number,
  earlier_rank: number | null = null,
  later_rank: number | null = null,
) => ({
  key,
  name: key.toUpperCase(),
  earlier,
  later,
  change: later - earlier,
  earlier_rank,
  later_rank,
  music_artist: true,
});

it('plays each era on its own turntable, a groove per top artist', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            earlier: ERA('2025-01-01', '2025-12-31', 100),
            later: ERA('2026-01-01', '2026-06-01', 50),
            relationship: {
              shared_artists: 1,
              new_artists: 1,
              past_artists: 1,
              overlap_percent: 50,
            },
            // Listed by change, not by rank; Delta, earlier's tenth, and
            // the later number one are left out of the list.
            leaders: [
              LEADER('gamma', 0, 25, null, 2),
              LEADER('alpha', 60, 0, 1, null),
              LEADER('beta', 30, 20, 2, 3),
              LEADER('delta', 5, 1, 10, 9),
            ],
          }),
        ),
    ),
  );
  mount();
  expect(await screen.findByText('Artists that changed most')).toBeVisible();
  const decks = document.querySelectorAll('.duo-deck');
  expect(decks).toHaveLength(2);
  const grooves = (deck: Element) =>
    [...deck.querySelectorAll<SVGElement>('.kit-tt-groove')].map((g) =>
      g.getAttribute('stroke-dasharray'),
    );
  // By each era's rank: Alpha 60 then Beta 30 of 100 earlier; later,
  // Gamma (2nd) 25 then Beta (3rd) 20 of 50. Delta ranks past eight.
  expect(grooves(decks[0])).toEqual(['0.6 1', '0.3 1']);
  expect(grooves(decks[1])).toEqual(['0.5 1', '0.4 1']);
  for (const deck of decks)
    expect(deck.querySelector('.kit-tt')).toHaveAttribute('data-playing');
  expect(decks[0]).toHaveTextContent('On top: ALPHA');
  // The later number one isn't listed, so nobody is named on top.
  expect(decks[1]).not.toHaveTextContent('On top');
  expect(decks[1].querySelector('.duo-label-plain')).not.toBeNull();
  const duo = document.querySelector('.duo') as HTMLElement;
  expect(duo.style.getPropertyValue('--duo-later')).toBe('var(--text)');
  expect(duo.style.getPropertyValue('--duo-earlier')).not.toBe(
    duo.style.getPropertyValue('--duo-later'),
  );
  expect(
    within(decks[0] as HTMLElement).getByRole('group', { name: 'Earlier era' }),
  ).toBeInTheDocument();
  expect(screen.getByText('50% artist overlap')).toBeInTheDocument();
});

it('opens a Discography record’s days in Compare eras', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem('spotystats-moment:explore-discography', '1');
  const requests: string[] = [];
  const months = Array.from({ length: 6 }, (_, k) => ({
    month: `2025-0${k + 1}`,
    events: 10,
    measured_ms: 600000,
    leaders: [
      {
        key: k < 3 ? 'alpha' : 'beta',
        name: k < 3 ? 'Alpha' : 'Beta',
        events: 5,
        measured_ms: 0,
        share: 0.5,
        time_share: 0.5,
      },
    ],
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      requests.push(input);
      const value = input.startsWith('/api/listening-stories')
        ? {
            months,
            turning_points: [{ month: '2025-04' }],
            era_names: [],
            media: {},
          }
        : input === '/api/chapters'
          ? { chapters: [] }
          : {
              earlier: ERA('2025-01-01', '2025-03-31', 30),
              later: ERA('2025-04-01', '2025-06-30', 30),
              leaders: [],
            };
      return new Response(JSON.stringify(value));
    }),
  );
  mount('chapters');
  const shelf = await screen.findByRole('list', {
    name: 'Records, oldest first',
  });
  await user.click(within(shelf).getAllByRole('button')[1]);
  await user.click(screen.getByText('Compare with the record before'));
  await user.click(
    screen.getByRole('button', { name: 'Open in Compare eras' }),
  );
  const earlier = await screen.findByRole('group', { name: 'Earlier era' });
  expect(within(earlier).getByLabelText('From')).toHaveValue('2025-01-01');
  expect(within(earlier).getByLabelText('Through')).toHaveValue('2025-03-31');
  const later = screen.getByRole('group', { name: 'Later era' });
  expect(within(later).getByLabelText('From')).toHaveValue('2025-04-01');
  expect(within(later).getByLabelText('Through')).toHaveValue('2025-06-30');
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.startsWith('/api/explore/compare?') &&
          url.includes('earlier_from=2025-01-01') &&
          url.includes('later_to=2025-06-30'),
      ),
    ).toBe(true),
  );
  sessionStorage.clear();
});

it('debounces DiscoveryJourneys search, aborts superseded requests, retains results with aria-busy, and clears immediately', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const pending: {
    url: string;
    signal?: AbortSignal;
    resolve: (res: Response) => void;
  }[] = [];
  const fetcher = vi.fn((input: string, init?: RequestInit) => {
    return new Promise<Response>((resolve) => {
      pending.push({ url: input, signal: init?.signal ?? undefined, resolve });
    });
  });
  vi.stubGlobal('fetch', fetcher);

  const journeyPayload = (key: string, name: string) => ({
    choices: [{ key, name, events: 5, music_artist: true }],
    journey: {
      key,
      name,
      first_day: '2025-01-01',
      last_day: '2026-01-01',
      events: 5,
      measured_ms: 120000,
      months: [{ month: '2025-01', events: 5 }],
      returns: [],
      music_artist: true,
    },
  });

  function Wrapper() {
    const [selectedKey, setSelectedKey] = useState('alpha');
    return (
      <DiscoveryJourneys
        active
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        selectedKey={selectedKey}
        onSelectKey={setSelectedKey}
      />
    );
  }

  renderWithQuery(<Wrapper />);

  await act(async () => {
    pending[0].resolve(Response.json(journeyPayload('alpha', 'Alpha Artist')));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(
    screen.getByRole('heading', { name: 'Alpha Artist' }),
  ).toBeInTheDocument();

  const input = screen.getByLabelText('Find an artist');
  await user.click(input);
  await user.type(input, 'B');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  await user.type(input, 'e');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs - 1);
  });
  // No intermediate request while typing rapidly.
  expect(fetcher).toHaveBeenCalledTimes(1);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(pending[1].url).toContain('search=Be');
  expect(pending[1].url).not.toContain('key=');
  expect(
    screen.getByRole('heading', { name: 'Alpha Artist' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Updating your listening data…')).toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(document.activeElement).toBe(input);

  // Typing again aborts the in-flight request.
  await user.type(input, 'ta');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(pending[1].signal?.aborted).toBe(true);
  expect(pending[2].url).toContain('search=Beta');

  await act(async () => {
    pending[2].resolve(Response.json(journeyPayload('beta', 'Beta Artist')));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(
    screen.getByRole('heading', { name: 'Beta Artist' }),
  ).toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'false',
  );

  // Clearing restores the unfiltered query immediately without waiting 250ms.
  await user.clear(input);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(pending[3].url).not.toContain('search=');
});

it('spaces Discovery journeys results on the panel rhythm while they can dim', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        choices: [
          { key: 'alpha', name: 'Alpha', events: 5, music_artist: true },
        ],
        journey: {
          key: 'alpha',
          name: 'Alpha',
          first_day: '2025-01-01',
          last_day: '2026-01-01',
          events: 5,
          measured_ms: 120000,
          months: [{ month: '2025-01', events: 5 }],
          returns: [],
          music_artist: true,
        },
      }),
    ),
  );
  renderWithQuery(
    <DiscoveryJourneys
      active
      query="timezone=UTC&range=all&content=music&minimum_ms=0"
      selectedKey=""
      onSelectKey={() => {}}
    />,
  );
  await screen.findByRole('heading', { name: 'Alpha' });
  // The dimming wrapper sits where the results did: straight in the panel.
  const results = document.querySelector('.query-results')!;
  expect(results).toHaveClass('explore-journey-results');
  expect(results.parentElement).toHaveClass('ui-panel', 'is-tool');
  expect(results.querySelector('.explore-artist-strip')).not.toBeNull();
  // The panel spaces its children with a grid gap; the wrapper repeats it for
  // the results inside and takes no row of its own while still empty.
  const declarations = new Map<string, string>();
  parse(readFileSync('src/components/explore.css', 'utf8')).walkDecls(
    (decl) => {
      const selector = (decl.parent as { selector?: string }).selector;
      declarations.set(`${selector} :: ${decl.prop}`, decl.value);
    },
  );
  expect(declarations.get('.explore-journey-results :: display')).toBe('grid');
  expect(declarations.get('.explore-journey-results :: gap')).toBe('inherit');
  expect(declarations.get('.explore-journey-results:empty :: display')).toBe(
    'none',
  );
});

it('buffers invalid Compare eras dates inline, keeps previous data mounted, and recovers via Swap dates', async () => {
  const user = userEvent.setup();
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/chapters'))
        return Response.json({ chapters: [] });
      requests.push(input);
      const params = new URLSearchParams(input.split('?')[1] ?? '');
      return Response.json({
        earlier: {
          from: params.get('earlier_from') ?? '2025-01-01',
          to: params.get('earlier_to') ?? '2025-12-31',
          events: 2890,
          measured_ms: 120000,
          measured_events: 100,
          active_days: 300,
        },
        later: {
          from: params.get('later_from') ?? '2026-01-01',
          to: params.get('later_to') ?? '2026-06-01',
          events: 2578,
          measured_ms: 90000,
          measured_events: 80,
          active_days: 150,
        },
        relationship: {
          shared_artists: 5,
          new_artists: 7,
          past_artists: 5,
          overlap_percent: 42,
        },
        leaders: [
          {
            key: 'artist',
            name: 'Artist',
            earlier: 20,
            later: 30,
            change: 10,
            earlier_rank: 1,
            later_rank: 1,
            music_artist: true,
          },
        ],
      });
    }),
  );
  mount();

  expect(
    await screen.findByText('Artists that changed most'),
  ).toBeInTheDocument();
  expect(requests).toHaveLength(1);

  const earlierFieldset = screen.getByRole('group', { name: 'Earlier era' });
  const laterFieldset = screen.getByRole('group', { name: 'Later era' });
  const earlierFrom = within(earlierFieldset).getByLabelText('From');
  const earlierThrough = within(earlierFieldset).getByLabelText('Through');
  const laterFrom = within(laterFieldset).getByLabelText('From');
  const laterThrough = within(laterFieldset).getByLabelText('Through');

  // Invert Earlier era: From past Through.
  fireEvent.change(earlierFrom, { target: { value: '2026-06-01' } });

  // No invalid request is fired and previous data stays mounted.
  expect(requests).toHaveLength(1);
  expect(document.querySelectorAll('.duo-tt')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument();
  expect(
    screen.getByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('LATER · 2026 · 2026-01-01 to 2026-06-01'),
  ).toBeInTheDocument();
  expect(screen.getByText('42% artist overlap')).toBeInTheDocument();
  expect(screen.getByText('Artists that changed most')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Artist' })).toBeInTheDocument();

  // Earlier era fieldset exposes an inline alert + Swap dates + aria attributes.
  const earlierAlert = within(earlierFieldset).getByRole('alert');
  expect(earlierAlert).toHaveTextContent(/Earlier era/i);
  expect(earlierAlert.id).toBeTruthy();
  expect(earlierFrom).toHaveAttribute('aria-invalid', 'true');
  expect(earlierFrom).toHaveAttribute('aria-describedby', earlierAlert.id);
  expect(earlierThrough).toHaveAttribute('aria-invalid', 'true');
  expect(earlierThrough).toHaveAttribute('aria-describedby', earlierAlert.id);
  const swapButton = within(earlierFieldset).getByRole('button', {
    name: 'Swap dates',
  });
  expect(swapButton).toBeInTheDocument();

  // Later era fieldset stays clean.
  expect(within(laterFieldset).queryByRole('alert')).not.toBeInTheDocument();
  expect(laterFrom).not.toHaveAttribute('aria-invalid');
  expect(laterThrough).not.toHaveAttribute('aria-invalid');

  // Clicking Swap dates fixes the order, clears the alert, moves focus to Earlier From, and queries the new valid range.
  await user.click(swapButton);
  expect(earlierFrom).toHaveValue('2025-12-31');
  expect(earlierThrough).toHaveValue('2026-06-01');
  expect(earlierFrom).toHaveFocus();
  expect(laterFrom).not.toHaveFocus();
  expect(within(earlierFieldset).queryByRole('alert')).not.toBeInTheDocument();
  expect(earlierFrom).not.toHaveAttribute('aria-invalid');
  expect(earlierThrough).not.toHaveAttribute('aria-invalid');
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.includes('earlier_from=2025-12-31') &&
          url.includes('earlier_to=2026-06-01'),
      ),
    ).toBe(true),
  );
  expect(
    await screen.findByText('EARLIER · 2025-12-31 to 2026-06-01'),
  ).toBeInTheDocument();

  // Inverting Later era and clicking its Swap dates focuses Later From (not Earlier From).
  fireEvent.change(laterFrom, { target: { value: '2026-09-01' } });
  const laterSwapButton = within(laterFieldset).getByRole('button', {
    name: 'Swap dates',
  });
  await user.click(laterSwapButton);
  expect(laterFrom).toHaveValue('2026-06-01');
  expect(laterThrough).toHaveValue('2026-09-01');
  expect(laterFrom).toHaveFocus();
  expect(earlierFrom).not.toHaveFocus();
});

it('commits sequential cross-year edits automatically and keeps previous data while fetching or incomplete', async () => {
  const requests: string[] = [];
  let resolveSecond!: (value: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.startsWith('/api/chapters'))
        return Promise.resolve(Response.json({ chapters: [] }));
      requests.push(input);
      const params = new URLSearchParams(input.split('?')[1] ?? '');
      const body = {
        earlier: {
          from: params.get('earlier_from') ?? '2025-01-01',
          to: params.get('earlier_to') ?? '2025-12-31',
          events: 100,
          measured_ms: 60000,
          measured_events: 50,
          active_days: 30,
        },
        later: {
          from: params.get('later_from') ?? '2026-01-01',
          to: params.get('later_to') ?? '2026-06-01',
          events: 120,
          measured_ms: 70000,
          measured_events: 60,
          active_days: 40,
        },
        relationship: {
          shared_artists: 2,
          new_artists: 3,
          past_artists: 2,
          overlap_percent: 29,
        },
        leaders: [
          {
            key: 'artist',
            name: 'Artist',
            earlier: 10,
            later: 15,
            change: 5,
            earlier_rank: 1,
            later_rank: 1,
            music_artist: true,
          },
        ],
      };
      if (requests.length === 2) {
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      }
      return Promise.resolve(Response.json(body));
    }),
  );
  mount();

  expect(
    await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
  ).toBeInTheDocument();

  const earlierFieldset = screen.getByRole('group', { name: 'Earlier era' });
  const earlierFrom = within(earlierFieldset).getByLabelText('From');
  const earlierThrough = within(earlierFieldset).getByLabelText('Through');

  // Clearing a date shows incomplete alert without a Swap dates button and keeps previous data.
  fireEvent.change(earlierFrom, { target: { value: '' } });
  const incompleteAlert = within(earlierFieldset).getByRole('alert');
  expect(incompleteAlert).toHaveTextContent(/Earlier era/i);
  expect(
    within(earlierFieldset).queryByRole('button', { name: 'Swap dates' }),
  ).not.toBeInTheDocument();
  expect(screen.getByText('29% artist overlap')).toBeInTheDocument();
  expect(requests).toHaveLength(1);

  // Move From past Through, then move Through past From across the year boundary.
  fireEvent.change(earlierFrom, { target: { value: '2026-06-01' } });
  expect(requests).toHaveLength(1);
  fireEvent.change(earlierThrough, { target: { value: '2026-12-31' } });
  expect(within(earlierFieldset).queryByRole('alert')).not.toBeInTheDocument();

  // New valid query is in flight; keepPreviousData keeps previous comparison mounted.
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]).toContain('earlier_from=2026-06-01');
  expect(requests[1]).toContain('earlier_to=2026-12-31');
  expect(
    screen.getByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
  ).toBeInTheDocument();
  expect(screen.getByText('29% artist overlap')).toBeInTheDocument();

  resolveSecond(
    Response.json({
      earlier: {
        from: '2026-06-01',
        to: '2026-12-31',
        events: 200,
        measured_ms: 80000,
        measured_events: 80,
        active_days: 50,
      },
      later: {
        from: '2026-01-01',
        to: '2026-06-01',
        events: 120,
        measured_ms: 70000,
        measured_events: 60,
        active_days: 40,
      },
      relationship: {
        shared_artists: 3,
        new_artists: 2,
        past_artists: 1,
        overlap_percent: 50,
      },
      leaders: [
        {
          key: 'artist',
          name: 'Artist',
          earlier: 20,
          later: 15,
          change: -5,
          earlier_rank: 1,
          later_rank: 1,
          music_artist: true,
        },
      ],
    }),
  );
  expect(
    await screen.findByText('EARLIER · 2026-06-01 to 2026-12-31'),
  ).toBeInTheDocument();
  expect(screen.getByText('50% artist overlap')).toBeInTheDocument();
});

it('shows EmptySelectionState inset with content-only diagnostics in DiscoveryJourneys', async () => {
  const user = userEvent.setup();
  const onShowAllMusic = vi.fn();
  const onOpenData = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        choices: [],
        journey: null,
      }),
    ),
  );
  renderWithQuery(
    <DiscoveryJourneys
      active
      query="timezone=UTC&content=audiobook"
      archive={{ first_day: '2022-01-15', last_day: '2026-12-18' }}
      recovery={{ onShowAllMusic, onOpenData }}
      selectedKey=""
      onSelectKey={vi.fn()}
    />,
  );

  const heading = await screen.findByRole('heading', {
    level: 3,
    name: 'No artists in this selection',
  });
  expect(heading.closest('section')).toHaveClass(
    'ui-empty-selection',
    'ui-empty',
    'is-inset',
  );
  const summary = screen.getByRole('list', { name: 'Active filter summary' });
  expect(within(summary).getByText('Content: Audiobooks')).toBeInTheDocument();
  expect(within(summary).queryByText(/Selected period:/)).toBeNull();
  expect(within(summary).queryByText(/Count:/)).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Show all music' }));
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onShowAllMusic).toHaveBeenCalledOnce();
  expect(onOpenData).toHaveBeenCalledOnce();
});

it('separates artist search misses in DiscoveryJourneys and restores choices via Clear search', async () => {
  const user = userEvent.setup();
  const onShowAllMusic = vi.fn();
  const artistJourney = {
    key: 'alpha',
    name: 'Alpha',
    first_day: '2025-01-01',
    last_day: '2026-01-01',
    events: 12,
    measured_ms: 240000,
    months: [{ month: '2025-01', events: 12 }],
    returns: [],
    music_artist: true,
    catalog: null,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost');
      if (url.searchParams.get('search')) {
        return Response.json({ choices: [], journey: null });
      }
      return Response.json({
        choices: [
          { key: 'alpha', name: 'Alpha', events: 12, music_artist: true },
        ],
        journey: artistJourney,
      });
    }),
  );
  renderWithQuery(
    <DiscoveryJourneys
      active
      query="timezone=UTC&content=podcast"
      recovery={{ onShowAllMusic }}
      selectedKey=""
      onSelectKey={vi.fn()}
    />,
  );

  expect(await screen.findByText('A LISTENING HISTORY')).toBeInTheDocument();

  const searchInput = screen.getByLabelText('Find an artist');
  await user.type(searchInput, 'zzzz');

  const emptyHeading = await screen.findByRole(
    'heading',
    { level: 3, name: 'No artists match “zzzz”' },
    { timeout: searchDelayMs + 1500 },
  );
  expect(emptyHeading).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Show all music' }),
  ).toBeInTheDocument();

  const emptySection = emptyHeading.closest('section')!;
  await user.click(
    within(emptySection).getByRole('button', { name: 'Clear search' }),
  );
  expect(searchInput).toHaveValue('');
  expect(
    await screen.findByText(
      'A LISTENING HISTORY',
      {},
      { timeout: searchDelayMs + 1500 },
    ),
  ).toBeInTheDocument();

  // Inline clear button clears the query and restores focus to the input.
  await user.type(searchInput, 'alpha');
  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  expect(inlineClear).toBeVisible();
  await user.click(inlineClear);
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
});

it('labels Discovery journeys quick-pick chips, adds full-name tooltips, and defines desktop wrap and mobile fade rules', async () => {
  const user = userEvent.setup();
  const longName = 'King Gizzard & The Lizard Wizard';
  const defaultChoices = [
    { key: 'massive', name: 'Massive Attack', events: 24, music_artist: true },
    { key: 'kendrick', name: 'Kendrick Lamar', events: 18, music_artist: true },
    { key: 'kglw', name: longName, events: 14, music_artist: true },
  ];
  const makeJourney = (key: string, name: string) => ({
    key,
    name,
    first_day: '2025-01-01',
    last_day: '2026-01-01',
    events: 24,
    measured_ms: 120000,
    months: [{ month: '2025-01', events: 24 }],
    returns: [],
    music_artist: true,
    catalog: null,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost');
      if (url.searchParams.get('search')) {
        return Response.json({
          choices: [defaultChoices[1]],
          journey: makeJourney('kendrick', 'Kendrick Lamar'),
        });
      }
      return Response.json({
        choices: defaultChoices,
        journey: makeJourney('massive', 'Massive Attack'),
      });
    }),
  );

  renderWithQuery(
    <DiscoveryJourneys
      active
      query="timezone=UTC&range=all&content=music&minimum_ms=0"
      selectedKey=""
      onSelectKey={() => {}}
    />,
  );

  const quickPicksStrip = await screen.findByRole('group', {
    name: 'Quick picks',
  });
  expect(quickPicksStrip).toHaveClass('explore-artist-strip');
  const label = document.querySelector('.explore-artist-picks-label')!;
  expect(label).toHaveTextContent('Quick picks');
  expect(quickPicksStrip.getAttribute('aria-labelledby')).toBe(label.id);
  expect(
    within(quickPicksStrip).getByRole('button', { name: /Massive Attack/ }),
  ).toHaveAttribute('title', 'Massive Attack');
  expect(
    within(quickPicksStrip).getByRole('button', { name: new RegExp(longName) }),
  ).toHaveAttribute('title', longName);

  await user.type(screen.getByLabelText('Find an artist'), 'Kendrick');
  const topMatchesStrip = await screen.findByRole(
    'group',
    { name: 'Top matches' },
    { timeout: searchDelayMs + 1500 },
  );
  expect(label).toHaveTextContent('Top matches');
  expect(topMatchesStrip.getAttribute('aria-labelledby')).toBe(label.id);
  expect(
    within(topMatchesStrip).getByRole('button', { name: /Kendrick Lamar/ }),
  ).toHaveAttribute('title', 'Kendrick Lamar');

  const desktopDecls = new Map<string, string>();
  const mobileDecls = new Map<string, string>();
  parse(readFileSync('src/components/explore.css', 'utf8')).walkDecls(
    (decl) => {
      const rule = decl.parent as {
        selector?: string;
        parent?: { type?: string; name?: string; params?: string };
      };
      const selector = rule.selector ?? '';
      const isMobile =
        rule.parent?.type === 'atrule' &&
        rule.parent.name === 'media' &&
        rule.parent.params === '(max-width: 750px)';
      (isMobile ? mobileDecls : desktopDecls).set(
        `${selector} :: ${decl.prop}`,
        decl.value,
      );
    },
  );
  expect(desktopDecls.get('.explore-artist-strip :: flex-wrap')).toBe('wrap');
  expect(desktopDecls.get('.explore-artist-strip :: overflow-x')).toBe(
    'visible',
  );
  expect(desktopDecls.get('.explore-artist-strip > button :: max-width')).toBe(
    'min(100%, 260px)',
  );
  expect(mobileDecls.get('.explore-artist-strip :: flex-wrap')).toBe('nowrap');
  expect(mobileDecls.get('.explore-artist-strip :: overflow-x')).toBe('auto');
  expect(mobileDecls.get('.explore-artist-strip :: scroll-snap-type')).toBe(
    'x proximity',
  );
  expect(mobileDecls.get('.explore-artist-strip :: padding-inline-end')).toBe(
    'var(--space-32)',
  );
  expect(mobileDecls.get('.explore-artist-strip :: mask-image')).toContain(
    'linear-gradient',
  );
  expect(mobileDecls.get('.explore-artist-strip :: mask-image')).toContain(
    'var(--text)',
  );
  expect(mobileDecls.get('.explore-artist-strip :: mask-image')).toContain(
    'var(--space-32)',
  );
  expect(
    mobileDecls.get('.explore-artist-strip > button :: scroll-snap-align'),
  ).toBe('start');
  expect(mobileDecls.get('.explore-artist-strip > button :: max-width')).toBe(
    'min(78vw, 240px)',
  );
});

it('scrubs Discovery journeys directly on the SVG chart and syncs clickable comeback cards', async () => {
  const user = userEvent.setup();
  const makeMultiMonthJourney = () => ({
    key: 'artist:radiohead',
    name: 'Radiohead',
    first_day: '2025-01-05',
    last_day: '2025-05-20',
    events: 28,
    measured_ms: 600000,
    months: [
      { month: '2025-01', events: 10 },
      { month: '2025-04', events: 8 },
      { month: '2025-05', events: 10 },
    ],
    returns: [
      { day: '2025-04-10', days_away: 95 },
      { day: '2025-04-28', days_away: 18 },
      { day: '2025-05-15', days_away: 42 },
    ],
    music_artist: true,
    catalog: null,
  });
  const makeSingleMonthJourney = () => ({
    key: 'artist:solo',
    name: 'Solo Act',
    first_day: '2025-06-01',
    last_day: '2025-06-02',
    events: 4,
    measured_ms: 120000,
    months: [{ month: '2025-06', events: 4 }],
    returns: [],
    music_artist: true,
    catalog: null,
  });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost');
      const key = url.searchParams.get('key') || 'artist:radiohead';
      const isSolo = key === 'artist:solo';
      return Response.json({
        choices: [
          { key: 'artist:radiohead', name: 'Radiohead', events: 28 },
          { key: 'artist:solo', name: 'Solo Act', events: 4 },
        ],
        journey: isSolo ? makeSingleMonthJourney() : makeMultiMonthJourney(),
      });
    }),
  );

  function ControlledJourneys() {
    const [selectedKey, setSelectedKey] = useState('artist:radiohead');
    return (
      <DiscoveryJourneys
        active
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        selectedKey={selectedKey}
        onSelectKey={setSelectedKey}
      />
    );
  }

  renderWithQuery(<ControlledJourneys />);
  await screen.findByRole('heading', { name: 'Radiohead' });

  const chart = document.querySelector('svg.journey-story') as SVGSVGElement;
  expect(chart).toBeInTheDocument();
  const slider = screen.getByLabelText('Month') as HTMLInputElement;
  const readout = document.querySelector('p[aria-live="polite"]')!;
  const aprilReturnA = screen.getByRole('button', {
    name: /95 days\s*away before 2025-04-10/,
  });
  const aprilReturnB = screen.getByRole('button', {
    name: /18 days\s*away before 2025-04-28/,
  });
  const mayReturn = screen.getByRole('button', {
    name: /42 days\s*away before 2025-05-15/,
  });

  // Initially at index 0 (2025-01); no comeback card is active.
  expect(slider).toHaveValue('0');
  expect(aprilReturnA).toHaveAttribute('aria-pressed', 'false');
  expect(aprilReturnB).toHaveAttribute('aria-pressed', 'false');
  expect(mayReturn).toHaveAttribute('aria-pressed', 'false');

  // Guard against zero-width bounding rect (e.g. hidden/unmeasured layout).
  vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 0,
    bottom: 180,
    width: 0,
    height: 180,
    x: 0,
    y: 0,
    toJSON: () => {},
  });
  fireEvent.pointerDown(chart, { clientX: 50, pointerId: 1, button: 0 });
  expect(slider).toHaveValue('0');
  fireEvent.pointerUp(chart, { clientX: 50, pointerId: 1 });

  // Mock a 500px wide chart for the 5 calendar months (2025-01 .. 2025-05; 100px per month).
  vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
    left: 100,
    top: 0,
    right: 600,
    bottom: 180,
    width: 500,
    height: 180,
    x: 100,
    y: 0,
    toJSON: () => {},
  });

  // Moving without pressing should not scrub.
  fireEvent.pointerMove(chart, { clientX: 450, pointerId: 1 });
  expect(slider).toHaveValue('0');

  // Pointer down on month index 3 (2025-04: clientX = 100 + 350 = 450).
  fireEvent.pointerDown(chart, { clientX: 450, pointerId: 1, button: 0 });
  expect(slider).toHaveValue('3');
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    '2025-04: 8 recorded events',
  );
  expect(chart.querySelector('line')).toHaveAttribute(
    'x1',
    String((3.5 * 720) / 5),
  );
  expect(readout).toHaveTextContent(
    /2025-04: 8 recorded events\..*Return on 2025-04-10, 95 days since the previous recorded event\./,
  );
  // Both April comeback buttons highlight when 2025-04 is selected.
  expect(aprilReturnA).toHaveAttribute('aria-pressed', 'true');
  expect(aprilReturnB).toHaveAttribute('aria-pressed', 'true');
  expect(mayReturn).toHaveAttribute('aria-pressed', 'false');

  // Drag to month index 4 (2025-05: clientX = 100 + 450 = 550).
  fireEvent.pointerMove(chart, { clientX: 550, pointerId: 1 });
  expect(slider).toHaveValue('4');
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    '2025-05: 10 recorded events',
  );
  expect(chart.querySelector('line')).toHaveAttribute(
    'x1',
    String((4.5 * 720) / 5),
  );
  expect(readout).toHaveTextContent(
    /2025-05: 10 recorded events\..*Return on 2025-05-15, 42 days since the previous recorded event\./,
  );
  expect(aprilReturnA).toHaveAttribute('aria-pressed', 'false');
  expect(aprilReturnB).toHaveAttribute('aria-pressed', 'false');
  expect(mayReturn).toHaveAttribute('aria-pressed', 'true');

  // Release pointer; subsequent moves should not scrub.
  fireEvent.pointerUp(chart, { clientX: 550, pointerId: 1 });
  fireEvent.pointerMove(chart, { clientX: 150, pointerId: 1 });
  expect(slider).toHaveValue('4');

  // Pointer cancel also stops scrubbing.
  fireEvent.pointerDown(chart, { clientX: 250, pointerId: 2, button: 0 });
  expect(slider).toHaveValue('1');
  fireEvent.pointerCancel(chart, { clientX: 250, pointerId: 2 });
  fireEvent.pointerMove(chart, { clientX: 550, pointerId: 2 });
  expect(slider).toHaveValue('1');

  // Wide container (920x180) letterboxes the 720x180 viewBox by 100px on each side
  // (plot spans x=100..820, 144px per month). Interior points x=200 (2025-01) and
  // x=720 (2025-05) would map to 2025-02 and 2025-04 if letterboxing were ignored.
  vi.spyOn(chart, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 920,
    bottom: 180,
    width: 920,
    height: 180,
    x: 0,
    y: 0,
    toJSON: () => {},
  });
  fireEvent.pointerDown(chart, { clientX: 200, pointerId: 4, button: 0 });
  expect(slider).toHaveValue('0');
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    '2025-01: 10 recorded events',
  );
  fireEvent.pointerMove(chart, { clientX: 720, pointerId: 4 });
  expect(slider).toHaveValue('4');
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    '2025-05: 10 recorded events',
  );
  // Edges of the rendered bars: x=100 selects index 0; x=819 selects index 4.
  fireEvent.pointerMove(chart, { clientX: 100, pointerId: 4 });
  expect(slider).toHaveValue('0');
  fireEvent.pointerMove(chart, { clientX: 819, pointerId: 4 });
  expect(slider).toHaveValue('4');
  fireEvent.pointerUp(chart, { clientX: 819, pointerId: 4 });

  // Clicking a comeback card jumps directly to its month and syncs slider, line, pressed state, and readout.
  await user.click(aprilReturnA);
  expect(slider).toHaveValue('3');
  expect(chart.querySelector('line')).toHaveAttribute(
    'x1',
    String((3.5 * 720) / 5),
  );
  expect(aprilReturnA).toHaveAttribute('aria-pressed', 'true');
  expect(aprilReturnB).toHaveAttribute('aria-pressed', 'true');
  expect(mayReturn).toHaveAttribute('aria-pressed', 'false');
  expect(readout).toHaveTextContent(/Return on 2025-04-10, 95 days/);

  // Switching to a single-month artist resets selection to index 0 and keeps it pinned to 0.
  await user.click(screen.getByRole('button', { name: /Solo Act/ }));
  await screen.findByRole('heading', { name: 'Solo Act' });
  const soloSlider = screen.getByLabelText('Month') as HTMLInputElement;
  expect(soloSlider).toHaveValue('0');
  expect(soloSlider).toBeDisabled();
  const soloChart = document.querySelector(
    'svg.journey-story',
  ) as SVGSVGElement;
  vi.spyOn(soloChart, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 500,
    bottom: 180,
    width: 500,
    height: 180,
    x: 0,
    y: 0,
    toJSON: () => {},
  });
  fireEvent.pointerDown(soloChart, { clientX: 480, pointerId: 3, button: 0 });
  expect(soloSlider).toHaveValue('0');
  expect(soloChart.querySelector('line')).toHaveAttribute('x1', '360');

  // Verify interactive CSS affordances in explore.css.
  const decls = new Map<string, string>();
  parse(readFileSync('src/components/explore.css', 'utf8')).walkDecls(
    (decl) => {
      const rule = decl.parent as { selector?: string };
      decls.set(`${rule.selector ?? ''} :: ${decl.prop}`, decl.value);
    },
  );
  expect(decls.get('.journey-story :: cursor')).toBe('pointer');
  expect(decls.get('.journey-story :: touch-action')).toBe('pan-y');
  expect(decls.get('.explore-return-grid > button :: cursor')).toBe('pointer');
  expect(decls.get('.explore-return-grid > button :: text-align')).toBe('left');
  expect(decls.get('.explore-return-grid > button :: transition')).toContain(
    'var(--motion-quick)',
  );
  expect(
    decls.get(
      ".explore-return-grid > button[aria-pressed='true'] :: border-color",
    ),
  ).toBe('var(--purple)');
  // Muted text misses 4.5:1 on the tinted hover and pressed backgrounds.
  const tintedLabel = [...decls].find(
    ([name]) =>
      name.includes('.explore-return-grid > button:hover > span') &&
      name.includes(
        ".explore-return-grid > button[aria-pressed='true'] > span",
      ) &&
      name.endsWith(':: color'),
  );
  expect(tintedLabel?.[1]).toBe('var(--text)');
});
