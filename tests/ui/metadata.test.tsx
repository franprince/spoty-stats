import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { MetadataControls } from '../../src/components/MetadataControls';
import { MetadataPanel } from '../../src/components/MetadataPanel';
import { EditionChooser } from '../../src/components/EditionChooser';
import type { CatalogItem } from '../../src/shared/types';
import { SpotifyLink } from '../../src/components/Artwork';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});
const id = '1M9TBUjYiUhtjJWAZtlddn';
function mount(element: React.ReactNode) {
  return renderWithQuery(element);
}
it('loads artwork only on explicit action and constructs the exact-ID player instead of using returned HTML or URLs', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          job: { status: 'done', error: null },
          embed_url: 'https://evil.test',
        }),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataControls kind="track" id={id} />);
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Load artwork / Spotify player' }),
  );
  expect(await screen.findByTitle('Spotify player')).toHaveAttribute(
    'src',
    'https://open.spotify.com/embed/track/' + id,
  );
  expect(screen.getByTitle('Spotify player')).not.toHaveAttribute(
    'allow',
    'autoplay',
  );
  await user.click(screen.getByRole('button', { name: 'Hide Spotify player' }));
  await waitFor(() =>
    expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument(),
  );
});
it('shows connection or quota failures without pretending metadata was completed', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            job: {
              status: 'blocked',
              error: 'Connect Spotify to fetch catalog details.',
            },
          }),
        ),
    ),
  );
  mount(<MetadataControls kind="track" id={id} />);
  await user.click(
    screen.getByRole('button', { name: 'Fetch missing details' }),
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveClass('ui-notice', 'is-error');
  expect(alert).toHaveTextContent('Connect Spotify to fetch catalog details.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument();
});
it.each([
  ['queued', 'Provider cooldown is active.'],
  ['unavailable', 'Spotify has no page for this ID.'],
])(
  'reports a %s metadata job as plain status, not an error',
  async (status, error) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ job: { status, error }, embed_url: null }),
          ),
      ),
    );
    mount(<MetadataControls kind="track" id={id} />);
    await user.click(
      screen.getByRole('button', { name: 'Fetch missing details' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(error);
    expect(screen.getByRole('status')).not.toHaveClass('is-error');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.ui-notice.is-error')).toBeNull();
  },
);
it('shows completion message, Spotify player, and errors before query invalidation settles while keeping buttons disabled', async () => {
  const user = userEvent.setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: { status: 'done', error: null },
          embed_url: null,
        }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          job: {
            status: 'blocked',
            error: 'Connect Spotify to fetch catalog details.',
          },
        }),
      ),
    );
  vi.stubGlobal('fetch', fetcher);

  let resolveInvalidation!: () => void;
  const { client } = mount(<MetadataControls kind="track" id={id} />);
  vi.spyOn(client, 'invalidateQueries').mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveInvalidation = resolve;
      }),
  );

  await user.click(
    screen.getByRole('button', { name: 'Load artwork / Spotify player' }),
  );
  expect(await screen.findByText('Artwork lookup saved.')).toBeInTheDocument();
  expect(screen.getByTitle('Spotify player')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Hide Spotify player' }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Fetch missing details' }),
  ).toBeDisabled();

  await act(async () => {
    resolveInvalidation();
  });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Fetch missing details' }),
    ).toBeEnabled(),
  );

  await user.click(
    screen.getByRole('button', { name: 'Fetch missing details' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Connect Spotify to fetch catalog details.',
  );
  expect(
    screen.getByRole('button', { name: 'Fetch missing details' }),
  ).toBeDisabled();

  await act(async () => {
    resolveInvalidation();
  });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Fetch missing details' }),
    ).toBeEnabled(),
  );
});
it('keeps a Spotify link available from a known URI without a catalog row', () => {
  render(<SpotifyLink uri={'spotify:track:' + id} />);
  const link = screen.getByRole('link', { name: 'Open on Spotify' });
  expect(link).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);
  expect(link).not.toHaveAttribute('aria-label');
});
it('derives entity-specific Spotify link names from name or catalog item and falls back for blank names', () => {
  const { rerender } = render(
    <SpotifyLink uri={'spotify:track:' + id} name="  Blue Hour  " />,
  );
  expect(
    screen.getByRole('link', { name: 'Open on Spotify: Blue Hour' }),
  ).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);

  const catalogItem: CatalogItem = {
    kind: 'track',
    id,
    name: 'Catalog Song',
    artist: 'Artist A',
    album: null,
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'spotify-api',
    recovered_at: '2026-01-01T00:00:00Z',
  };
  rerender(<SpotifyLink item={catalogItem} />);
  expect(
    screen.getByRole('link', { name: 'Open on Spotify: Catalog Song' }),
  ).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);

  rerender(<SpotifyLink uri={'spotify:track:' + id} name="   " />);
  const fallback = screen.getByRole('link', { name: 'Open on Spotify' });
  expect(fallback).not.toHaveAttribute('aria-label');
});
it('shows background limits and sends no completion request until explicitly started', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url === '/api/metadata'
            ? {
                enabled: false,
                connected: true,
                running: false,
                pause_reason: null,
                cooldown_until: 0,
                budget: { used: 4, limit: 50 },
                jobs: [],
                recent: [],
                coverage: {
                  tracks: 100,
                  events: 1000,
                  tracks_with_artwork: 50,
                  events_with_artwork: 700,
                },
              }
            : { selected: 100 },
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel />);
  expect(
    await screen.findByText(/4 \/ 50 catalog requests/),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls.every(([url]) => url === '/api/metadata')).toBe(
    true,
  );
  await user.click(
    screen.getByRole('button', { name: 'Queue next 100 tracks' }),
  );
  expect(await screen.findByText(/100 tracks selected/)).toBeInTheDocument();
  expect(
    fetcher.mock.calls.some(([url]) => url === '/api/metadata/backlog'),
  ).toBe(true);
});

it('shows album candidates without making a request and saves only an explicit edition choice', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn<
    (url: string, options: RequestInit) => Promise<Response>
  >(async () => new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetcher);
  const candidate: CatalogItem = {
    kind: 'track',
    id,
    name: "WHAT's",
    artist: '植田真梨恵',
    album: 'ハートブレイカー',
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'legacy-cache',
    recovered_at: '2026-09-09',
  };
  mount(
    <EditionChooser
      name={candidate.name}
      artist={candidate.artist}
      candidates={[
        candidate,
        { ...candidate, id: 'z'.repeat(22), album: "WHAT's" },
      ]}
    />,
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByText('ハートブレイカー')).toBeInTheDocument();
  await user.click(
    screen.getAllByRole('button', { name: 'Use this edition' })[0],
  );
  expect(
    await screen.findByText(
      'Display edition saved. Listening history is unchanged.',
    ),
  ).toBeInTheDocument();
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toEqual({
    name: "WHAT's",
    artist: '植田真梨恵',
    id,
  });
});

it('lets the owner remove a saved association', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn<
    (url: string, options: RequestInit) => Promise<Response>
  >(async () => new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetcher);
  mount(
    <EditionChooser
      name="Song"
      artist="Artist"
      candidates={[]}
      selected={id}
    />,
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove display association' }),
  );
  expect(
    await screen.findByText('Display association removed.'),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls[0]![1].method).toBe('DELETE');
});

it('explains why a name-only entry has no local edition candidates', () => {
  mount(
    <EditionChooser name="Uncached song" artist="Artist" candidates={[]} />,
  );
  expect(screen.getByText(/No matching edition is saved/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Use this edition' }),
  ).not.toBeInTheDocument();
});

it('says a pending edition save on its button and renders save errors as alerts', async () => {
  const user = userEvent.setup();
  let resolveRequest!: (response: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  const candidate: CatalogItem = {
    kind: 'track',
    id,
    name: 'Song',
    artist: 'Artist',
    album: 'Album',
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'legacy-cache',
    recovered_at: '2026-09-09',
  };
  mount(
    <EditionChooser name="Song" artist="Artist" candidates={[candidate]} />,
  );
  const chooseButton = screen.getByRole('button', { name: 'Use this edition' });
  await user.click(chooseButton);
  // The pending save is said on the button itself: no line appears below.
  expect(chooseButton).toBeDisabled();
  expect(chooseButton).toHaveAccessibleName('Saving…');
  expect(chooseButton).toHaveAttribute('aria-busy', 'true');
  expect(chooseButton.closest('section')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  resolveRequest(
    new Response(JSON.stringify({ error: 'Edition could not be saved.' }), {
      status: 500,
    }),
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveClass('ui-notice', 'is-error');
  expect(alert).toHaveTextContent('Edition could not be saved.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(chooseButton).toBeEnabled();
  expect(chooseButton).toHaveAccessibleName('Use this edition');
  expect(chooseButton).toHaveAttribute('aria-busy', 'false');
});

it('shows retryable query errors and separates mutation failures into role=alert in MetadataPanel', async () => {
  const user = userEvent.setup();
  let failQuery = true;
  let failMutation = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/metadata') {
      if (failQuery) {
        return new Response(
          JSON.stringify({ error: 'Metadata service offline.' }),
          { status: 503 },
        );
      }
      return new Response(
        JSON.stringify({
          enabled: false,
          connected: true,
          running: false,
          pause_reason: null,
          cooldown_until: 0,
          budget: { used: 2, limit: 50 },
          jobs: [],
          recent: [],
          coverage: {
            tracks: 54,
            events: 385,
            tracks_with_artwork: 10,
            events_with_artwork: 100,
          },
        }),
      );
    }
    if (failMutation) {
      return new Response(
        JSON.stringify({ error: 'Queueing tracks failed.' }),
        { status: 500 },
      );
    }
    return new Response(JSON.stringify({ selected: 25 }));
  });
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel />);
  const queryAlert = await screen.findByRole('alert');
  expect(queryAlert).toHaveTextContent('Metadata service offline.');
  failQuery = false;
  await user.click(
    within(queryAlert).getByRole('button', { name: 'Try again' }),
  );
  expect(
    await screen.findByText(/2 \/ 50 catalog requests/),
  ).toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Queue next 100 tracks' }),
  );
  const mutationAlert = await screen.findByRole('alert');
  expect(mutationAlert).toHaveTextContent('Queueing tracks failed.');
  failMutation = false;
  await user.click(
    within(mutationAlert).getByRole('button', { name: 'Try again' }),
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    '25 tracks selected',
  );
});

it('allows clearing and validating the daily limit, syncs after save and refetch, and preserves drafts on error or toggle', async () => {
  const user = userEvent.setup();
  let serverLimit = 50;
  let serverEnabled = false;
  let failSettings = false;
  const fetcher = vi.fn<
    (url: string, options?: RequestInit) => Promise<Response>
  >(async (url, options) => {
    if (url === '/api/metadata') {
      return new Response(
        JSON.stringify({
          enabled: serverEnabled,
          connected: true,
          running: false,
          pause_reason: null,
          cooldown_until: 0,
          budget: { used: 4, limit: serverLimit },
          jobs: [],
          recent: [],
          coverage: {
            tracks: 100,
            events: 1000,
            tracks_with_artwork: 50,
            events_with_artwork: 700,
          },
        }),
      );
    }
    if (url === '/api/metadata/settings') {
      if (failSettings) {
        return new Response(
          JSON.stringify({ error: 'Could not save settings.' }),
          { status: 500 },
        );
      }
      const body = JSON.parse(options?.body as string) as {
        enabled: boolean;
        daily_limit?: number;
      };
      serverEnabled = body.enabled;
      if (body.daily_limit !== undefined) serverLimit = body.daily_limit;
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify({}));
  });
  vi.stubGlobal('fetch', fetcher);
  const { client: queryClient } = renderWithQuery(<MetadataPanel />);

  const input = await screen.findByLabelText('Daily catalog request limit');
  const saveButton = screen.getByRole('button', {
    name: 'Save request limit',
  });
  const hint = screen.getByText('Whole numbers from 1 to 500.');
  expect(input).toHaveDisplayValue('50');
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAttribute('aria-describedby', hint.id);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(saveButton).toBeEnabled();

  // Clearing keeps the input empty instead of snapping back, marks it invalid, and disables save.
  await user.clear(input);
  expect(input).toHaveDisplayValue('');
  expect(input).toHaveAttribute('aria-invalid', 'true');
  const emptyAlert = screen.getByRole('alert');
  expect(emptyAlert).toHaveTextContent('Enter a whole number from 1 to 500.');
  expect(input).toHaveAttribute(
    'aria-describedby',
    `${hint.id} ${emptyAlert.id}`,
  );
  expect(saveButton).toBeDisabled();

  // Out-of-range and decimal values keep save disabled with inline validation.
  for (const invalid of ['0', '501', '-5', '12.5']) {
    await user.clear(input);
    await user.type(input, invalid);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const validationAlert = screen.getByRole('alert');
    expect(validationAlert).toHaveTextContent(
      'Enter a whole number from 1 to 500.',
    );
    expect(input).toHaveAttribute(
      'aria-describedby',
      `${hint.id} ${validationAlert.id}`,
    );
    expect(saveButton).toBeDisabled();
  }

  // Typing a valid limit enables save, clears invalid state, and sends the parsed integer.
  await user.clear(input);
  await user.type(input, '120');
  expect(input).toHaveDisplayValue('120');
  expect(input).not.toHaveAttribute('aria-invalid');
  expect(input).toHaveAttribute('aria-describedby', hint.id);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(saveButton).toBeEnabled();
  await user.click(saveButton);
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Metadata settings saved.',
  );
  const settingsCalls = fetcher.mock.calls.filter(
    ([url]) => url === '/api/metadata/settings',
  );
  expect(JSON.parse(settingsCalls[0]![1]?.body as string)).toEqual({
    enabled: false,
    daily_limit: 120,
  });
  expect(input).toHaveDisplayValue('120');

  // After a successful save, draft state resets so subsequent server updates sync.
  serverLimit = 200;
  await queryClient.invalidateQueries({ queryKey: ['metadata-status'] });
  await waitFor(() => expect(input).toHaveDisplayValue('200'));

  // Pause/resume leaves an unsaved typed draft untouched.
  await user.clear(input);
  await user.type(input, '175');
  await user.click(screen.getByRole('button', { name: 'Resume completion' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Metadata settings saved.',
  );
  expect(input).toHaveDisplayValue('175');

  // Failed save preserves the typed draft.
  failSettings = true;
  await user.click(saveButton);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save settings.');
  expect(input).toHaveDisplayValue('175');

  // Retrying the failed save succeeds and resets the draft so future refetches sync.
  failSettings = false;
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Metadata settings saved.',
  );
  serverLimit = 300;
  await queryClient.invalidateQueries({ queryKey: ['metadata-status'] });
  await waitFor(() => expect(input).toHaveDisplayValue('300'));
});

it('refreshes only metadata-status on settings and backlog actions without invalidating cached analytics', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/metadata') {
      return new Response(
        JSON.stringify({
          enabled: false,
          connected: true,
          running: false,
          pause_reason: null,
          cooldown_until: 0,
          budget: { used: 0, limit: 50 },
          jobs: [],
          recent: [],
          coverage: {
            tracks: 10,
            events: 100,
            tracks_with_artwork: 5,
            events_with_artwork: 50,
          },
        }),
      );
    }
    if (url === '/api/metadata/backlog') {
      return new Response(JSON.stringify({ selected: 12 }));
    }
    return new Response(JSON.stringify({ ok: true }));
  });
  vi.stubGlobal('fetch', fetcher);
  const { client } = renderWithQuery(<MetadataPanel />);
  client.setQueryData(['report', 'range=all'], { events: 100 });
  client.setQueryData(['archive'], { coverage: { total_events: 100 } });

  await user.click(
    await screen.findByRole('button', { name: 'Resume completion' }),
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Metadata settings saved.',
  );
  expect(client.getQueryState(['report', 'range=all'])?.isInvalidated).toBe(
    false,
  );
  expect(client.getQueryState(['archive'])?.isInvalidated).toBe(false);

  await user.click(
    screen.getByRole('button', { name: 'Queue next 100 tracks' }),
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    '12 tracks selected.',
  );
  expect(client.getQueryState(['report', 'range=all'])?.isInvalidated).toBe(
    false,
  );
  expect(client.getQueryState(['archive'])?.isInvalidated).toBe(false);
});

it('renders empty state when recent metadata jobs is empty and shows resolved job names with raw-ID fallback', async () => {
  const user = userEvent.setup();
  let recent: Array<{
    job_key: string;
    kind: string;
    entity_id: string;
    display_name?: string | null;
    status: string;
    error: string | null;
    next_attempt: number;
  }> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/metadata') {
        return new Response(
          JSON.stringify({
            enabled: false,
            connected: false,
            running: false,
            pause_reason: 'Connect Spotify to fetch catalog details.',
            cooldown_until: 0,
            budget: { used: 0, limit: 50 },
            jobs: [],
            recent,
            coverage: {
              tracks: 106,
              events: 2620,
              tracks_with_artwork: 0,
              events_with_artwork: 0,
            },
          }),
        );
      }
      return new Response(JSON.stringify({}));
    }),
  );

  const { client } = renderWithQuery(<MetadataPanel />);
  const summary = await screen.findByText('Recent metadata jobs');
  await user.click(summary);
  expect(screen.getByText('No recent metadata jobs yet.')).toBeInTheDocument();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();

  recent = [
    {
      job_key: 'spotify-api:track:1111111111111111111111',
      kind: 'track',
      entity_id: '1111111111111111111111',
      display_name: 'Exit Music (For a Film) by Radiohead',
      status: 'done',
      error: null,
      next_attempt: 0,
    },
    {
      job_key: 'spotify-api:album:2222222222222222222222',
      kind: 'album',
      entity_id: '2222222222222222222222',
      display_name: 'In Rainbows by Radiohead',
      status: 'failed',
      error: 'rate limited',
      next_attempt: 0,
    },
    {
      job_key: 'spotify-api:track:3333333333333333333333',
      kind: 'track',
      entity_id: '3333333333333333333333',
      display_name: null,
      status: 'queued',
      error: null,
      next_attempt: 0,
    },
  ];
  await client.invalidateQueries({ queryKey: ['metadata-status'] });

  const resolvedTrackLink = await screen.findByRole('link', {
    name: 'Exit Music (For a Film) by Radiohead',
  });
  expect(resolvedTrackLink).toHaveAttribute(
    'href',
    'https://open.spotify.com/track/1111111111111111111111',
  );
  const resolvedAlbumLink = screen.getByRole('link', {
    name: 'In Rainbows by Radiohead',
  });
  expect(resolvedAlbumLink).toHaveAttribute(
    'href',
    'https://open.spotify.com/album/2222222222222222222222',
  );
  const fallbackLink = screen.getByRole('link', {
    name: 'track 3333333333333333333333',
  });
  expect(fallbackLink).toHaveAttribute(
    'href',
    'https://open.spotify.com/track/3333333333333333333333',
  );
  expect(
    screen.queryByText('No recent metadata jobs yet.'),
  ).not.toBeInTheDocument();
});

function metadataStatus(
  overrides: Partial<{
    enabled: boolean;
    connected: boolean;
    running: boolean;
    pause_reason: string | null;
    cooldown_until: number;
    budget: { used: number; limit: number };
    jobs: { status: string; count: number }[];
  }> = {},
) {
  return {
    enabled: false,
    connected: true,
    running: false,
    pause_reason: null,
    cooldown_until: 0,
    budget: { used: 0, limit: 50 },
    jobs: [],
    recent: [],
    coverage: {
      tracks: 100,
      events: 1000,
      tracks_with_artwork: 50,
      events_with_artwork: 700,
    },
    ...overrides,
  };
}

it.each([
  [
    'disconnected',
    metadataStatus({
      enabled: true,
      connected: false,
      jobs: [{ status: 'queued', count: 5 }],
    }),
  ],
  [
    'paused',
    metadataStatus({
      enabled: false,
      connected: true,
      jobs: [{ status: 'queued', count: 5 }],
    }),
  ],
  [
    'pause-reason-blocked',
    metadataStatus({
      enabled: true,
      connected: true,
      pause_reason: 'Spotify quota reached.',
      jobs: [{ status: 'queued', count: 5 }],
    }),
  ],
  [
    'empty queue',
    metadataStatus({
      enabled: true,
      connected: true,
      jobs: [],
    }),
  ],
  [
    'completed queue only',
    metadataStatus({
      enabled: true,
      connected: true,
      jobs: [
        { status: 'done', count: 12 },
        { status: 'queued', count: 0 },
      ],
    }),
  ],
])(
  'does not poll /api/metadata after initial load when %s',
  async (_label, status) => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(status)));
    vi.stubGlobal('fetch', fetcher);
    mount(<MetadataPanel refreshMs={20} />);
    expect(
      await screen.findByText(/0 \/ 50 catalog requests/),
    ).toBeInTheDocument();
    const initialCalls = fetcher.mock.calls.length;
    expect(initialCalls).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetcher.mock.calls.length).toBe(initialCalls);
  },
);

it('does not poll /api/metadata after an initial load failure', async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ error: 'Metadata service offline.' }), {
        status: 503,
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel refreshMs={20} />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Metadata service offline.',
  );
  const initialCalls = fetcher.mock.calls.length;
  expect(initialCalls).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fetcher.mock.calls.length).toBe(initialCalls);
});

it('polls /api/metadata while queued work is active and stops once jobs finish', async () => {
  let finished = false;
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify(
          finished
            ? metadataStatus({
                enabled: true,
                connected: true,
                budget: { used: 2, limit: 50 },
                jobs: [{ status: 'done', count: 2 }],
              })
            : metadataStatus({
                enabled: true,
                connected: true,
                budget: { used: 0, limit: 50 },
                jobs: [{ status: 'queued', count: 2 }],
              }),
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel refreshMs={20} />);
  expect(await screen.findByText('2 queued')).toBeInTheDocument();

  finished = true;
  await waitFor(() => expect(screen.getByText('2 done')).toBeInTheDocument());

  const callsAfterFinish = fetcher.mock.calls.length;
  expect(callsAfterFinish).toBeGreaterThan(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fetcher.mock.calls.length).toBe(callsAfterFinish);
});

it('polls /api/metadata while a single-entity job is running even when background completion is paused, then stops', async () => {
  let running = true;
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify(
          metadataStatus({
            enabled: false,
            connected: true,
            running,
            budget: { used: running ? 0 : 1, limit: 50 },
            jobs: running
              ? [{ status: 'running', count: 1 }]
              : [{ status: 'done', count: 1 }],
          }),
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel refreshMs={20} />);
  expect(await screen.findByText('1 running')).toBeInTheDocument();

  running = false;
  await waitFor(() => expect(screen.getByText('1 done')).toBeInTheDocument());

  const callsAfterFinish = fetcher.mock.calls.length;
  expect(callsAfterFinish).toBeGreaterThan(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fetcher.mock.calls.length).toBe(callsAfterFinish);
});

it.each(['track', 'artist', 'album'] as const)(
  'prefills saved custom artwork URL, validates blank submits, and supports explicit hide and restore for %s',
  async (kind) => {
    const user = userEvent.setup();
    const savedUrl = 'https://i.scdn.co/image/ab67616d0000b273saved00000000001';
    const updatedUrl =
      'https://i.scdn.co/image/ab67616d0000b273updated000000002';
    const fetcher = vi.fn<
      (url: string, options?: RequestInit) => Promise<Response>
    >(async () => new Response(JSON.stringify({ updated: true })));
    vi.stubGlobal('fetch', fetcher);

    const baseCatalog = {
      kind,
      id,
      name: 'Gamma Knife',
      image: savedUrl,
      overrides: { image: savedUrl },
    };
    const { rerender, client } = mount(
      <MetadataControls kind={kind} id={id} catalog={baseCatalog} />,
    );

    await user.click(screen.getByText('Refresh or correct artwork'));
    expect(screen.getByText('Custom URL active')).toBeInTheDocument();
    expect(
      screen.getByText('Protected from provider refreshes'),
    ).toBeInTheDocument();

    const input = screen.getByLabelText('Spotify artwork URL');
    expect(input).toHaveValue(savedUrl);

    const saveButton = screen.getByRole('button', {
      name: 'Save artwork URL',
    });
    const hideButton = screen.getByRole('button', { name: 'Hide artwork' });
    const restoreButton = screen.getByRole('button', {
      name: 'Restore Spotify artwork',
    });
    expect(hideButton).toBeEnabled();
    expect(restoreButton).toBeEnabled();

    // Clearing or entering whitespace blocks submission and shows inline validation.
    await user.clear(input);
    await user.type(input, '   ');
    await user.click(saveButton);
    expect(fetcher).not.toHaveBeenCalled();
    const validationAlert = screen.getByRole('alert');
    expect(validationAlert).toHaveTextContent(
      'Enter a Spotify artwork URL, or click Hide artwork.',
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', validationAlert.id);

    // Typing a valid URL with surrounding whitespace trims and saves via POST.
    await user.clear(input);
    await user.type(input, `  ${updatedUrl}  `);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(saveButton);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Custom artwork URL saved; provider refreshes will not replace it.',
    );
    expect(input).toHaveValue(updatedUrl);
    expect(fetcher).toHaveBeenCalledWith(
      '/api/metadata/artwork',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ kind, id, image: updatedUrl }),
      }),
    );

    // Clicking Hide artwork explicitly sends image: null via POST and clears input.
    await user.click(hideButton);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Artwork hidden; provider refreshes will not replace it.',
    );
    expect(input).toHaveValue('');
    expect(fetcher).toHaveBeenLastCalledWith(
      '/api/metadata/artwork',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ kind, id, image: null }),
      }),
    );

    // When catalog reflects hidden artwork, badge shows Artwork hidden and Hide artwork is disabled.
    rerender(
      <MetadataControls
        kind={kind}
        id={id}
        catalog={{ ...baseCatalog, image: null, overrides: { image: null } }}
      />,
    );
    expect(screen.getByText('Artwork hidden')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Hide artwork' })).toBeDisabled();

    // Clicking Restore Spotify artwork calls DELETE /api/metadata/artwork.
    await user.click(
      screen.getByRole('button', { name: 'Restore Spotify artwork' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Automatic Spotify artwork restored.',
    );
    expect(fetcher).toHaveBeenLastCalledWith(
      '/api/metadata/artwork',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ kind, id }),
      }),
    );

    // When catalog returns to automatic Spotify artwork, badge updates and Restore disappears.
    rerender(
      <MetadataControls
        kind={kind}
        id={id}
        catalog={{
          kind,
          id,
          name: 'Gamma Knife',
          image: savedUrl,
        }}
      />,
    );
    expect(screen.getByText('Automatic from Spotify')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Restore Spotify artwork' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide artwork' })).toBeEnabled();
    expect(client).toBeDefined();
  },
);

it('syncs the artwork URL input when catalog transitions from automatic to custom override and back', () => {
  const customUrl = 'https://i.scdn.co/image/ab67616d0000b273sync000000000001';
  const { rerender } = mount(
    <MetadataControls
      kind="track"
      id={id}
      catalog={{ kind: 'track', id, name: 'Song', image: null }}
    />,
  );
  const input = screen.getByLabelText('Spotify artwork URL');
  expect(input).toHaveValue('');
  expect(screen.getByText('Automatic from Spotify')).toBeInTheDocument();

  rerender(
    <MetadataControls
      kind="track"
      id={id}
      catalog={{
        kind: 'track',
        id,
        name: 'Song',
        image: customUrl,
        overrides: { image: customUrl },
      }}
    />,
  );
  expect(input).toHaveValue(customUrl);
  expect(screen.getByText('Custom URL active')).toBeInTheDocument();

  rerender(
    <MetadataControls
      kind="track"
      id={id}
      catalog={{
        kind: 'track',
        id,
        name: 'Song',
        image: null,
        overrides: { image: null },
      }}
    />,
  );
  expect(input).toHaveValue('');
  expect(screen.getByText('Artwork hidden')).toBeInTheDocument();
});

it.each([
  {
    label: 'save',
    buttonName: 'Save artwork URL',
    expectedMethod: 'POST',
    expectedBody: {
      kind: 'track',
      id,
      image: 'https://i.scdn.co/image/ab67616d0000b273draft00000000003',
    },
  },
  {
    label: 'hide',
    buttonName: 'Hide artwork',
    expectedMethod: 'POST',
    expectedBody: { kind: 'track', id, image: null },
  },
  {
    label: 'restore',
    buttonName: 'Restore Spotify artwork',
    expectedMethod: 'DELETE',
    expectedBody: { kind: 'track', id },
  },
])(
  'shows error message, keeps input intact, and re-enables buttons when $label artwork override fails',
  async ({ buttonName, expectedMethod, expectedBody }) => {
    const user = userEvent.setup();
    const savedUrl = 'https://i.scdn.co/image/ab67616d0000b273saved00000000001';
    const draftUrl = 'https://i.scdn.co/image/ab67616d0000b273draft00000000003';
    let resolveRequest!: (response: Response) => void;
    const fetcher = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetcher);

    mount(
      <MetadataControls
        kind="track"
        id={id}
        catalog={{
          kind: 'track',
          id,
          name: 'Gamma Knife',
          image: savedUrl,
          overrides: { image: savedUrl },
        }}
      />,
    );

    await user.click(screen.getByText('Refresh or correct artwork'));
    const input = screen.getByLabelText('Spotify artwork URL');
    await user.clear(input);
    await user.type(input, draftUrl);

    const saveButton = screen.getByRole('button', {
      name: 'Save artwork URL',
    });
    const hideButton = screen.getByRole('button', { name: 'Hide artwork' });
    const restoreButton = screen.getByRole('button', {
      name: 'Restore Spotify artwork',
    });

    await user.click(screen.getByRole('button', { name: buttonName }));
    expect(saveButton).toBeDisabled();
    expect(hideButton).toBeDisabled();
    expect(restoreButton).toBeDisabled();

    await act(async () => {
      resolveRequest(
        new Response(
          JSON.stringify({ error: 'Artwork override request failed.' }),
          { status: 500 },
        ),
      );
    });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveClass('ui-notice', 'is-error');
    expect(alert).toHaveTextContent('Artwork override request failed.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(input).toHaveValue(draftUrl);
    expect(saveButton).toBeEnabled();
    expect(hideButton).toBeEnabled();
    expect(restoreButton).toBeEnabled();
    expect(fetcher).toHaveBeenCalledWith(
      '/api/metadata/artwork',
      expect.objectContaining({
        method: expectedMethod,
        body: JSON.stringify(expectedBody),
      }),
    );
  },
);

it('falls back to "Override failed." on non-Error rejections from api and query invalidation', async () => {
  const user = userEvent.setup();
  const savedUrl = 'https://i.scdn.co/image/ab67616d0000b273saved00000000001';
  const fetcher = vi
    .fn<() => Promise<Response>>()
    .mockRejectedValueOnce('network failure')
    .mockResolvedValueOnce(new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetcher);

  const { client } = mount(
    <MetadataControls
      kind="track"
      id={id}
      catalog={{
        kind: 'track',
        id,
        name: 'Gamma Knife',
        image: savedUrl,
        overrides: { image: savedUrl },
      }}
    />,
  );

  await user.click(screen.getByText('Refresh or correct artwork'));
  const input = screen.getByLabelText('Spotify artwork URL');
  const saveButton = screen.getByRole('button', { name: 'Save artwork URL' });
  const hideButton = screen.getByRole('button', { name: 'Hide artwork' });
  const restoreButton = screen.getByRole('button', {
    name: 'Restore Spotify artwork',
  });

  // Non-Error rejection from fetch/api
  await user.click(hideButton);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Override failed.',
  );
  expect(input).toHaveValue(savedUrl);
  expect(saveButton).toBeEnabled();
  expect(hideButton).toBeEnabled();
  expect(restoreButton).toBeEnabled();

  // Blank URL submit clears the previous alert error without calling fetch or toggling busy.
  await user.clear(input);
  await user.click(saveButton);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Enter a Spotify artwork URL, or click Hide artwork.',
  );
  expect(saveButton).toBeEnabled();

  // Non-Error rejection from client.invalidateQueries()
  vi.spyOn(client, 'invalidateQueries').mockRejectedValueOnce(
    'invalidation failed',
  );
  await user.click(restoreButton);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Override failed.',
  );
  expect(saveButton).toBeEnabled();
  expect(hideButton).toBeEnabled();
  expect(restoreButton).toBeEnabled();
});
