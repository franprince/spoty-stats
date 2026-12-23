import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { refreshAfterExclusion } from '../../src/analytics-queries';
import { EntityDetails } from '../../src/components/EntityDetails';
import { ExclusionsPanel } from '../../src/components/archive/ExclusionsPanel';
import type { ListeningExclusion } from '../../src/shared/exclusions';
import type { Ranking } from '../../src/shared/types';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';
import { restoreDialog, stubDialog } from './fixtures/dialog';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});
const item: Ranking = {
  key: 'spotify:track:' + 'a'.repeat(22),
  name: 'Accidental song',
  artist: 'Artist',
  uri: 'spotify:track:' + 'a'.repeat(22),
  count: 1,
  measured_ms: 180000,
  measured_events: 1,
  first_observed: '2026-01-01',
};
const rule: ListeningExclusion = {
  id: 'a'.repeat(64),
  kind: 'track',
  name: item.name,
  artist: item.artist,
  members: [item.key],
  created_at: '2026-09-28T12:00:00Z',
};
const detail = {
  kind: 'track',
  music_track: true,
  key: item.key,
  name: item.name,
  artist: item.artist,
  catalog: null,
  events: 1,
  measured_ms: 180000,
  measured_events: 1,
  first: '2026-01-01T12:00:00Z',
  last: '2026-01-01T12:00:00Z',
  tracks: [],
  albums: [],
};
function mount(element: React.ReactNode) {
  return renderWithQuery(element).client;
}
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });

it('excludes a song from details with two-step confirmation, keeps failed actions retryable and closes before refreshing', async () => {
  const user = userEvent.setup();
  stubDialog();
  const close = vi.fn();
  let fail = true;
  let resolvePost: (() => void) | null = null;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (!fail && resolvePost === null) {
        await new Promise<void>((resolve) => {
          resolvePost = resolve;
        });
      }
      return fail
        ? response({ error: 'Import is running. Try again.' }, 409)
        : response(rule);
    }
    if (url.startsWith('/api/entity')) return response(detail);
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', fetcher);
  const client = mount(
    <EntityDetails
      kind="track"
      item={item}
      query="timezone=UTC"
      timezone="UTC"
      close={close}
    />,
  );
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  const trigger = await screen.findByRole('button', {
    name: 'Exclude song Accidental song',
  });
  // Red, but still the full-height surface button (see the style contract).
  expect(trigger).toHaveClass('is-destructive', 'catalog-note-exclude');
  expect(
    screen.getByText(/Restore it in Your data → Library\./),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Your data → Exclusions/)).not.toBeInTheDocument();

  // First click opens inline confirmation without sending POST /api/exclusions.
  await user.click(trigger);
  expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(
    false,
  );
  expect(
    screen.getByText(
      'Exclude Accidental song from all listening calculations?',
    ),
  ).toBeInTheDocument();
  const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
  expect(cancelBtn).toHaveFocus();

  // Cancel dismisses confirmation and returns focus to the trigger.
  await user.click(cancelBtn);
  expect(
    screen.queryByRole('button', { name: 'Confirm exclude' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  ).toHaveFocus();

  // Escape dismisses confirmation without closing the parent EntityDetails modal.
  await user.click(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  );
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('button', { name: 'Confirm exclude' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  ).toHaveFocus();
  expect(close).not.toHaveBeenCalled();

  // Confirming sends POST, surfaces error via role="alert", and resets confirmation state.
  await user.click(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Import is running',
  );
  expect(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  ).toBeEnabled();
  // Focus goes back to the trigger instead of dropping out of the dialog.
  expect(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  ).toHaveFocus();
  expect(close).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();

  // Retry: controls disable while pending, then close before refreshing.
  fail = false;
  await user.click(
    screen.getByRole('button', { name: 'Exclude song Accidental song' }),
  );
  const confirmClick = user.click(
    screen.getByRole('button', { name: 'Confirm exclude' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Excluding…' })).toBeDisabled(),
  );
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  resolvePost!();
  await confirmClick;
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(invalidate).toHaveBeenCalledOnce();
  const post = fetcher.mock.calls.find(([, init]) => init?.method === 'POST')!;
  expect(post[0]).toBe('/api/exclusions');
  expect(JSON.parse(post[1]!.body as string)).toEqual({
    kind: 'track',
    key: item.key,
  });
  expect(close.mock.invocationCallOrder[0]).toBeLessThan(
    invalidate.mock.invocationCallOrder[0],
  );
});

it('offers artist exclusion for music and no song control for podcasts', async () => {
  const user = userEvent.setup();
  stubDialog();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response({
        ...detail,
        kind: 'artist',
        key: 'artist',
        music_track: undefined,
        music_artist: true,
        name: 'Artist',
      }),
    ),
  );
  const mounted = renderWithQuery(
    <EntityDetails
      kind="artist"
      item={{ ...item, key: 'artist', name: 'Artist' }}
      query="content=music"
      timezone="UTC"
      close={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  expect(
    await screen.findByRole('button', { name: 'Exclude artist Artist' }),
  ).toBeEnabled();
  mounted.unmount();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response({ ...detail, music_track: false })),
  );
  mount(
    <EntityDetails
      kind="track"
      item={item}
      query="content=podcast"
      timezone="UTC"
      close={vi.fn()}
    />,
  );
  expect(await screen.findByText('first recorded')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  expect(
    screen.queryByRole('button', { name: /Exclude song/ }),
  ).not.toBeInTheDocument();
});

it('reviews searchable exclusions and retries failed removal without losing the rule', async () => {
  const user = userEvent.setup();
  let entries = [
    rule,
    {
      ...rule,
      id: 'b'.repeat(64),
      kind: 'artist' as const,
      name: 'Unwanted artist',
      members: ['unwanted artist'],
    },
  ];
  let fail = true;
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      if (fail) return response({ error: 'Could not save. Retry.' }, 503);
      const { id } = JSON.parse(init.body as string);
      entries = entries.filter((entry) => entry.id !== id);
      return response({ removed: true });
    }
    return response({ exclusions: entries });
  });
  vi.stubGlobal('fetch', fetcher);
  const client = mount(<ExclusionsPanel />);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  expect(await screen.findByText('2 excluded entries')).toBeInTheDocument();
  await user.clear(screen.getByRole('textbox', { name: 'Search exclusions' }));
  await user.type(
    screen.getByRole('textbox', { name: 'Search exclusions' }),
    'unwanted',
  );
  expect(screen.queryByText('Accidental song')).not.toBeInTheDocument();
  const button = screen.getByRole('button', {
    name: 'Remove exclusion for Unwanted artist',
  });
  await user.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
  expect(screen.getByText('Unwanted artist')).toBeInTheDocument();
  expect(invalidate).not.toHaveBeenCalled();
  fail = false;
  await user.click(button);
  expect(await screen.findByText('1 excluded entries')).toBeInTheDocument();
  const emptyHeading = screen.getByRole('heading', {
    name: 'No exclusions match your search.',
  });
  expect(emptyHeading).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(invalidate).toHaveBeenCalledOnce();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Other matching exclusions still apply',
  );

  // Clicking the empty-state Clear search recovery button restores the full list.
  const emptySection = emptyHeading.closest('section')!;
  const clearRecovery = emptySection.querySelector(
    'button',
  ) as HTMLButtonElement;
  expect(clearRecovery).toHaveTextContent('Clear search');
  await user.click(clearRecovery);
  const searchInput = screen.getByRole('textbox', {
    name: 'Search exclusions',
  });
  expect(searchInput).toHaveValue('');
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(screen.getByText('Accidental song')).toBeInTheDocument();

  // Typing a query reveals the inline clear button, which clears and restores focus.
  await user.type(searchInput, 'accidental');
  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  expect(inlineClear).toBeVisible();
  await user.click(inlineClear);
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
});

it('shows empty and retry states for the exclusion list', async () => {
  const user = userEvent.setup();
  let fail = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      fail
        ? response({ error: 'Unavailable' }, 503)
        : response({ exclusions: [] }),
    ),
  );
  mount(<ExclusionsPanel />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Unavailable');
  fail = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByText('No songs or artists excluded.'),
  ).toBeInTheDocument();
});

it('discards a late calculation started before an exclusion change', async () => {
  const client = createQueryClient();
  let resolveOld!: (value: { events: number }) => void;
  const pending = client
    .fetchQuery({
      queryKey: ['report', 'all'],
      queryFn: () =>
        new Promise<{ events: number }>((resolve) => {
          resolveOld = resolve;
        }),
    })
    .catch(() => undefined);
  await refreshAfterExclusion(client);
  await client.fetchQuery({
    queryKey: ['report', 'all'],
    queryFn: async () => ({ events: 2 }),
  });
  resolveOld({ events: 3 });
  await pending;
  expect(client.getQueryData(['report', 'all'])).toEqual({ events: 2 });
});
