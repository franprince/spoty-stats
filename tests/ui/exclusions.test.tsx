import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { refreshAfterExclusion } from '../../src/analytics-queries';
import { EntityDetails } from '../../src/components/EntityDetails';
import {
  EntityDetailsDialog,
  type EntityDetailTarget,
} from '../../src/components/EntityDetailsDialog';
import {
  EntityDetailsProvider,
  useEntityDetails,
} from '../../src/components/entity-details-context';
import { ExclusionsPanel } from '../../src/components/archive/ExclusionsPanel';
import type { ListeningExclusion } from '../../src/shared/exclusions';
import type { Ranking } from '../../src/shared/types';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';
import { restoreDialog, stubDialog } from './fixtures/dialog';

afterEach(() => {
  vi.useRealTimers();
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
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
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
  await user.click(screen.getByRole('tab', { name: 'Catalog & options' }));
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
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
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
  expect(await screen.findByText('1 excluded entry')).toBeInTheDocument();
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

it('shows a post-close undo toast through EntityDetailsProvider, focuses Undo, and retries failed undo requests', async () => {
  const user = userEvent.setup();
  stubDialog();
  let failDelete = true;
  let resolveDelete: (() => void) | null = null;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url === '/api/exclusions') {
      return response(rule);
    }
    if (init?.method === 'DELETE' && url === '/api/exclusions') {
      if (!failDelete && resolveDelete === null) {
        await new Promise<void>((resolve) => {
          resolveDelete = resolve;
        });
      }
      return failDelete
        ? response({ error: 'Temporarily unavailable. Retry.' }, 503)
        : response({ removed: true });
    }
    if (url.startsWith('/api/entity')) return response(detail);
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetcher);

  function OpenerHarness() {
    const controller = useEntityDetails();
    return (
      <main id="main-content" tabIndex={-1}>
        <button
          type="button"
          onClick={() => controller?.openEntityDetails({ kind: 'track', item })}
        >
          Open {item.name}
        </button>
      </main>
    );
  }

  const client = mount(
    <EntityDetailsProvider query="timezone=UTC" timezone="UTC">
      <OpenerHarness />
    </EntityDetailsProvider>,
  );
  const invalidate = vi.spyOn(client, 'invalidateQueries');

  await user.click(
    screen.getByRole('button', { name: 'Open Accidental song' }),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  // Dialog closes, toast announces exclusion with role="status", and Undo gets focus.
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  const statusToast = screen.getByRole('status');
  expect(statusToast).toHaveTextContent(
    'Excluded “Accidental song” from listening calculations.',
  );
  const undoBtn = screen.getByRole('button', { name: 'Undo' });
  expect(undoBtn).toHaveFocus();
  expect(invalidate).toHaveBeenCalledTimes(1);

  // First Undo attempt fails with 503 -> switches to role="alert" and stays retryable.
  await user.click(undoBtn);
  const alertToast = await screen.findByRole('alert');
  expect(alertToast).toHaveTextContent('Temporarily unavailable. Retry.');
  expect(alertToast).toHaveClass('ui-toast', 'is-error');
  const retryUndoBtn = screen.getByRole('button', { name: 'Undo' });
  expect(retryUndoBtn).toBeEnabled();
  expect(retryUndoBtn).toHaveFocus();
  expect(invalidate).toHaveBeenCalledTimes(1);

  // Second Undo attempt disables button while pending, sends DELETE with rule id, and confirms restoration.
  failDelete = false;
  const retryClick = user.click(retryUndoBtn);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled(),
  );
  resolveDelete!();
  await retryClick;

  const restoredToast = await screen.findByRole('status');
  expect(restoredToast).toHaveTextContent(
    'Restored “Accidental song” to listening calculations.',
  );
  expect(
    screen.queryByRole('button', { name: 'Undo' }),
  ).not.toBeInTheDocument();
  expect(invalidate).toHaveBeenCalledTimes(2);
  const deleteCalls = fetcher.mock.calls.filter(
    ([url, init]) => url === '/api/exclusions' && init?.method === 'DELETE',
  );
  expect(deleteCalls).toHaveLength(2);
  expect(JSON.parse(deleteCalls[1][1]!.body as string)).toEqual({
    id: rule.id,
  });
});

it('replaces an open toast on a second exclusion and restores focus to #main-content on Escape when the opener row is gone', async () => {
  const user = userEvent.setup();
  stubDialog();
  const secondItem: Ranking = {
    ...item,
    key: 'spotify:track:' + 'b'.repeat(22),
    name: 'Second accidental song',
    uri: 'spotify:track:' + 'b'.repeat(22),
  };
  const secondRule: ListeningExclusion = {
    ...rule,
    id: 'b'.repeat(64),
    name: secondItem.name,
    members: [secondItem.key],
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url === '/api/exclusions') {
        const body = JSON.parse(init.body as string) as { key: string };
        return response(body.key === secondItem.key ? secondRule : rule);
      }
      if (url.startsWith('/api/entity')) {
        const isSecond = url.includes(encodeURIComponent(secondItem.key));
        return response({
          ...detail,
          key: isSecond ? secondItem.key : item.key,
          name: isSecond ? secondItem.name : item.name,
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    }),
  );

  function NestedDialogHarness() {
    const [selected, setSelected] = useState<EntityDetailTarget | null>(null);
    const [removedKeys, setRemovedKeys] = useState<string[]>([]);
    return (
      <main id="main-content" tabIndex={-1}>
        {!removedKeys.includes(item.key) && (
          <button
            type="button"
            onClick={() => setSelected({ kind: 'track', item })}
          >
            Row {item.name}
          </button>
        )}
        {!removedKeys.includes(secondItem.key) && (
          <button
            type="button"
            onClick={() => setSelected({ kind: 'track', item: secondItem })}
          >
            Row {secondItem.name}
          </button>
        )}
        <button
          type="button"
          onClick={() => setRemovedKeys([item.key, secondItem.key])}
        >
          Remove rows
        </button>
        <EntityDetailsDialog
          detail={selected}
          query="timezone=UTC"
          timezone="UTC"
          onClose={() => setSelected(null)}
        />
      </main>
    );
  }

  mount(
    <EntityDetailsProvider query="timezone=UTC" timezone="UTC">
      <NestedDialogHarness />
    </EntityDetailsProvider>,
  );

  // Exclude first song through a nested EntityDetailsDialog.
  await user.click(screen.getByRole('button', { name: 'Row Accidental song' }));
  await user.click(
    await screen.findByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Excluded “Accidental song” from listening calculations.',
  );
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();

  // Exclude second song while the first toast is still open -> toast replaces and focuses Undo.
  await user.click(
    screen.getByRole('button', { name: 'Row Second accidental song' }),
  );
  await user.click(
    await screen.findByRole('button', {
      name: 'Exclude song Second accidental song',
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Excluded “Second accidental song” from listening calculations.',
    ),
  );
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();

  // Simulate analytics refresh disconnecting the opener row, then dismiss with Escape.
  fireEvent.click(screen.getByRole('button', { name: 'Remove rows' }));
  expect(
    screen.queryByRole('button', { name: 'Row Second accidental song' }),
  ).not.toBeInTheDocument();
  screen.getByRole('button', { name: 'Undo' }).focus();
  await user.keyboard('{Escape}');

  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(document.getElementById('main-content')).toHaveFocus();
});

it('pauses toast auto-dismiss while focused or hovered and dismisses once idle', async () => {
  await import('../../src/components/EntityDetails');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({
    advanceTimers: (ms) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  });
  stubDialog();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url === '/api/exclusions') {
        return response(rule);
      }
      if (url.startsWith('/api/entity')) return response(detail);
      throw new Error(`Unexpected request: ${url}`);
    }),
  );

  function OpenerHarness() {
    const controller = useEntityDetails();
    return (
      <main id="main-content" tabIndex={-1}>
        <button
          type="button"
          onClick={() => controller?.openEntityDetails({ kind: 'track', item })}
        >
          Open {item.name}
        </button>
        <button type="button">Outside target</button>
      </main>
    );
  }

  mount(
    <EntityDetailsProvider query="timezone=UTC" timezone="UTC">
      <OpenerHarness />
    </EntityDetailsProvider>,
  );

  await user.click(
    screen.getByRole('button', { name: 'Open Accidental song' }),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  const toast = await screen.findByRole('status');
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();

  // Stays open while focused.
  await act(async () => {
    vi.advanceTimersByTime(15000);
  });
  expect(screen.getByRole('status')).toBeInTheDocument();

  // Hovering and blurring keeps auto-dismiss paused.
  fireEvent.mouseEnter(toast);
  fireEvent.blur(toast, {
    relatedTarget: screen.getByRole('button', { name: 'Outside target' }),
  });
  await act(async () => {
    vi.advanceTimersByTime(15000);
  });
  expect(screen.getByRole('status')).toBeInTheDocument();

  // Once unhovered and blurred, auto-dismiss fires.
  fireEvent.mouseLeave(toast);
  await act(async () => {
    vi.advanceTimersByTime(8100);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('recovers focus to the connected opener or #main-content and auto-dismisses the Restored toast after keyboard Undo', async () => {
  await import('../../src/components/EntityDetails');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({
    advanceTimers: (ms) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  });
  let resolveDelete: (() => void) | null = null;
  stubDialog();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url === '/api/exclusions') {
        return response(rule);
      }
      if (init?.method === 'DELETE' && url === '/api/exclusions') {
        await new Promise<void>((resolve) => {
          resolveDelete = resolve;
        });
        return response({ removed: true });
      }
      if (url.startsWith('/api/entity')) return response(detail);
      throw new Error(`Unexpected request: ${url}`);
    }),
  );

  function OpenerHarness() {
    const controller = useEntityDetails();
    const [showOpener, setShowOpener] = useState(true);
    return (
      <main id="main-content" tabIndex={-1}>
        {showOpener && (
          <button
            type="button"
            onClick={() =>
              controller?.openEntityDetails({ kind: 'track', item })
            }
          >
            Open {item.name}
          </button>
        )}
        <button type="button" onClick={() => setShowOpener(false)}>
          Disconnect opener
        </button>
      </main>
    );
  }

  mount(
    <EntityDetailsProvider query="timezone=UTC" timezone="UTC">
      <OpenerHarness />
    </EntityDetailsProvider>,
  );

  // Case 1: Opener remains connected -> keyboard Undo restores focus to opener and auto-dismisses.
  const opener = screen.getByRole('button', { name: 'Open Accidental song' });
  await user.click(opener);
  await user.click(
    await screen.findByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Excluded “Accidental song” from listening calculations.',
  );
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();

  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled(),
  );
  resolveDelete!();
  resolveDelete = null;

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Restored “Accidental song” to listening calculations.',
    ),
  );
  expect(opener).toHaveFocus();

  await act(async () => {
    vi.advanceTimersByTime(4100);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();

  // Case 2: Opener is disconnected -> keyboard Undo restores focus to #main-content and auto-dismisses.
  await user.click(opener);
  await user.click(
    await screen.findByRole('button', { name: 'Exclude song Accidental song' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Excluded “Accidental song” from listening calculations.',
  );
  const undoBtn = screen.getByRole('button', { name: 'Undo' });
  expect(undoBtn).toHaveFocus();

  fireEvent.click(screen.getByRole('button', { name: 'Disconnect opener' }));
  expect(
    screen.queryByRole('button', { name: 'Open Accidental song' }),
  ).not.toBeInTheDocument();
  undoBtn.focus();

  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled(),
  );
  resolveDelete!();
  resolveDelete = null;

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Restored “Accidental song” to listening calculations.',
    ),
  );
  expect(document.getElementById('main-content')).toHaveFocus();

  await act(async () => {
    vi.advanceTimersByTime(4100);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(document.getElementById('main-content')).toHaveFocus();
});

it('accesses Catalog & options as a tab for artist exclusion, recovers focus with and without the opener on keyboard Undo, and auto-dismisses', async () => {
  await import('../../src/components/EntityDetails');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({
    advanceTimers: (ms) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  });
  const artistItem: Ranking = {
    ...item,
    key: 'artist',
    name: 'Artist',
    artist: 'Artist',
    uri: null,
  };
  const artistRule: ListeningExclusion = {
    id: 'c'.repeat(64),
    kind: 'artist',
    name: 'Artist',
    artist: 'Artist',
    members: ['artist'],
    created_at: '2026-09-28T12:00:00Z',
  };
  let resolveDelete: (() => void) | null = null;
  stubDialog();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' && url === '/api/exclusions') {
      return response(artistRule);
    }
    if (init?.method === 'DELETE' && url === '/api/exclusions') {
      await new Promise<void>((resolve) => {
        resolveDelete = resolve;
      });
      return response({ removed: true });
    }
    if (url.startsWith('/api/entity')) {
      return response({
        ...detail,
        kind: 'artist',
        key: 'artist',
        music_track: undefined,
        music_artist: true,
        name: 'Artist',
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetcher);

  function ArtistOpenerHarness() {
    const controller = useEntityDetails();
    const [showOpener, setShowOpener] = useState(true);
    return (
      <main id="main-content" tabIndex={-1}>
        {showOpener && (
          <button
            type="button"
            onClick={() =>
              controller?.openEntityDetails({
                kind: 'artist',
                item: artistItem,
              })
            }
          >
            Open artist {artistItem.name}
          </button>
        )}
        <button type="button" onClick={() => setShowOpener(false)}>
          Disconnect artist opener
        </button>
      </main>
    );
  }

  mount(
    <EntityDetailsProvider query="content=music&timezone=UTC" timezone="UTC">
      <ArtistOpenerHarness />
    </EntityDetailsProvider>,
  );

  // Case 1: Access Catalog & options as a tab with opener connected -> keyboard Undo recovers focus to opener and auto-dismisses.
  const opener = screen.getByRole('button', { name: 'Open artist Artist' });
  await user.click(opener);
  const catalogTab = await screen.findByRole('tab', {
    name: 'Catalog & options',
  });
  await user.click(catalogTab);
  expect(catalogTab).toHaveAttribute('aria-selected', 'true');
  await user.click(
    await screen.findByRole('button', { name: 'Exclude artist Artist' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Excluded “Artist” from listening calculations.',
  );
  expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();

  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled(),
  );
  await act(async () => {
    resolveDelete!();
    resolveDelete = null;
  });

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Restored “Artist” to listening calculations.',
    ),
  );
  expect(
    screen.queryByRole('button', { name: 'Undo' }),
  ).not.toBeInTheDocument();
  expect(opener).toHaveFocus();

  await act(async () => {
    vi.advanceTimersByTime(4100);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();

  // Case 2: Access Catalog & options as a tab with opener disconnected -> keyboard Undo recovers focus to #main-content and auto-dismisses.
  await user.click(opener);
  const catalogTabAgain = await screen.findByRole('tab', {
    name: 'Catalog & options',
  });
  await user.click(catalogTabAgain);
  expect(catalogTabAgain).toHaveAttribute('aria-selected', 'true');
  await user.click(
    await screen.findByRole('button', { name: 'Exclude artist Artist' }),
  );
  await user.click(screen.getByRole('button', { name: 'Confirm exclude' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Excluded “Artist” from listening calculations.',
  );
  const undoBtn = screen.getByRole('button', { name: 'Undo' });
  expect(undoBtn).toHaveFocus();

  fireEvent.click(
    screen.getByRole('button', { name: 'Disconnect artist opener' }),
  );
  expect(
    screen.queryByRole('button', { name: 'Open artist Artist' }),
  ).not.toBeInTheDocument();
  undoBtn.focus();

  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Undoing…' })).toBeDisabled(),
  );
  await act(async () => {
    resolveDelete!();
    resolveDelete = null;
  });

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Restored “Artist” to listening calculations.',
    ),
  );
  expect(
    screen.queryByRole('button', { name: 'Undo' }),
  ).not.toBeInTheDocument();
  expect(document.getElementById('main-content')).toHaveFocus();

  await act(async () => {
    vi.advanceTimersByTime(4100);
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(document.getElementById('main-content')).toHaveFocus();

  const deleteCalls = fetcher.mock.calls.filter(
    ([url, init]) => url === '/api/exclusions' && init?.method === 'DELETE',
  );
  expect(deleteCalls).toHaveLength(2);
  expect(JSON.parse(deleteCalls[0][1]!.body as string)).toEqual({
    id: artistRule.id,
  });
  expect(JSON.parse(deleteCalls[1][1]!.body as string)).toEqual({
    id: artistRule.id,
  });
});
