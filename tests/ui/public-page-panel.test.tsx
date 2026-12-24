import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { PublicPagePanel } from '../../src/components/archive/PublicPagePanel';
import { listenToApi } from '../../src/api';
import type { PublicPageState } from '../../src/shared/public-page';
import { json, renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});

const token = 'A'.repeat(22);
const off: PublicPageState = {
  available: true,
  enabled: false,
  path: null,
  built_at: null,
  empty: false,
};
const on: PublicPageState = {
  available: true,
  enabled: true,
  path: `/share/${token}`,
  built_at: '2026-12-15T04:00:00.000Z',
  empty: false,
};
function mount(
  handler: (url: string, init?: RequestInit) => Response,
  refreshMs?: number,
) {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) =>
    handler(url, init),
  );
  vi.stubGlobal('fetch', fetcher);
  renderWithQuery(<PublicPagePanel refreshMs={refreshMs} />);
  return fetcher;
}

it('off: shows the switch and no link', async () => {
  mount(() => json(off));
  const toggle = await screen.findByRole('switch', { name: 'Public page' });
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(screen.queryByText(/\/share\//)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Copy link' }),
  ).not.toBeInTheDocument();
});

it('switching on shows the full link and when it was built', async () => {
  const user = userEvent.setup();
  const fetcher = mount((_url, init) =>
    init?.method === 'PUT' ? json(on) : json(off),
  );
  await user.click(await screen.findByRole('switch', { name: 'Public page' }));
  expect(
    await screen.findByText(location.origin + on.path!),
  ).toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Public page' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(screen.getByText(/^Last built:/)).toHaveTextContent(
    new Date(on.built_at!).toLocaleString(),
  );
  const put = fetcher.mock.calls.find(([, init]) => init?.method === 'PUT')!;
  expect(JSON.parse(put[1]!.body as string)).toEqual({ enabled: true });
});

it('says the page is being built while the copy is missing', async () => {
  mount(() => json({ ...on, built_at: null }));
  expect(await screen.findByText(/^Last built:/)).toHaveTextContent(
    'The page is being built.',
  );
});

it('shows that the page is being built and picks up the build when it finishes', async () => {
  let built = false;
  const fetcher = mount(() => json(built ? on : { ...on, built_at: null }), 20);
  expect(await screen.findByText(/^Last built:/)).toHaveTextContent(
    'The page is being built.',
  );
  built = true;
  await waitFor(() =>
    expect(screen.getByText(/^Last built:/)).toHaveTextContent(
      new Date(on.built_at!).toLocaleString(),
    ),
  );
  const calls = fetcher.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fetcher.mock.calls.length).toBe(calls);
});

it('Copy link writes the link to the clipboard', async () => {
  const user = userEvent.setup();
  mount(() => json(on));
  await user.click(await screen.findByRole('button', { name: 'Copy link' }));
  expect(await navigator.clipboard.readText()).toBe(location.origin + on.path!);
  expect(await screen.findByText('Link copied.')).toHaveAttribute(
    'role',
    'status',
  );
});

it('offers the link in a text field when the clipboard is refused', async () => {
  const user = userEvent.setup();
  mount(() => json(on));
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'));
  await user.click(await screen.findByRole('button', { name: 'Copy link' }));
  const field = await screen.findByRole('textbox', { name: 'Public link' });
  expect(field).toHaveAttribute('readonly');
  expect(field).toHaveValue(location.origin + on.path!);
});

it('Replace link asks for confirmation, then shows the new link', async () => {
  const user = userEvent.setup();
  const next = `/share/${'B'.repeat(22)}`;
  const fetcher = mount((url, init) =>
    url === '/api/public-page/link' && init?.method === 'POST'
      ? json({ ...on, path: next })
      : json(on),
  );
  const trigger = await screen.findByRole('button', { name: 'Replace link' });
  expect(trigger).toHaveClass('is-destructive');
  await user.click(trigger);
  expect(fetcher.mock.calls.some(([u]) => u === '/api/public-page/link')).toBe(
    false,
  );
  const group = screen.getByRole('group', { name: 'Replace public link?' });
  expect(group).toHaveClass('ui-confirm');
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  const commit = screen.getByRole('button', {
    name: 'Replace and cut off the old link',
  });
  expect(commit).toHaveClass('ui-confirm-commit');
  await user.click(commit);
  expect(await screen.findByText(location.origin + next)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Cancel' }),
  ).not.toBeInTheDocument();
});

it('Cancel and Escape dismiss Replace link confirmation and restore focus', async () => {
  const user = userEvent.setup();
  const fetcher = mount(() => json(on));
  await user.click(await screen.findByRole('button', { name: 'Replace link' }));
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Replace link' })).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'Replace link' }));
  expect(
    screen.getByRole('group', { name: 'Replace public link?' }),
  ).toBeVisible();
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('group', { name: 'Replace public link?' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Replace link' })).toHaveFocus();
  expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(
    false,
  );
});

it('says a CDN may show the old page for up to an hour after switching off or replacing', async () => {
  mount(() => json(on));
  expect(
    await screen.findByText(
      /After you switch the page off or replace the link, a CDN may keep showing the old page for up to an hour\./,
    ),
  ).toBeInTheDocument();
});

it('unavailable: explains that a production build is needed and offers no switch', async () => {
  mount(() => json({ ...off, available: false }));
  expect(
    await screen.findByText(/needs a production build/),
  ).toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});

it('empty archive: says there is nothing to share yet', async () => {
  mount(() => json({ ...off, empty: true }));
  expect(
    await screen.findByText(/There is nothing to share yet/),
  ).toBeInTheDocument();
});

it('a failed change shows the server’s message and leaves the switch as it was', async () => {
  const user = userEvent.setup();
  mount((_url, init) =>
    init?.method === 'PUT'
      ? json({ error: 'The archive is busy.' }, 409)
      : json(off),
  );
  await user.click(await screen.findByRole('switch', { name: 'Public page' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The archive is busy.',
  );
  expect(screen.getByRole('switch', { name: 'Public page' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
});

it('a switch change is not announced as an archive mutation', async () => {
  const user = userEvent.setup();
  const events: string[] = [];
  const stop = listenToApi((event) => events.push(event.type));
  mount((_url, init) => (init?.method === 'PUT' ? json(on) : json(off)));
  await user.click(await screen.findByRole('switch', { name: 'Public page' }));
  await screen.findByText(location.origin + on.path!);
  stop();
  expect(events).not.toContain('mutation');
});

it('renders the shared URL and Open public page as new-tab links with noopener noreferrer', async () => {
  mount(() => json(on));
  const fullUrl = location.origin + on.path!;
  const urlLink = await screen.findByRole('link', { name: fullUrl });
  expect(urlLink).toHaveAttribute('href', fullUrl);
  expect(urlLink).toHaveAttribute('target', '_blank');
  expect(urlLink).toHaveAttribute('rel', 'noopener noreferrer');

  const openButton = screen.getByRole('link', { name: 'Open public page' });
  expect(openButton).toHaveAttribute('href', fullUrl);
  expect(openButton).toHaveAttribute('target', '_blank');
  expect(openButton).toHaveAttribute('rel', 'noopener noreferrer');
});

const liveRegion = () =>
  screen
    .getAllByRole('status')
    .find((element) => element.classList.contains('sr-only'))!;
const cdnNote = () => screen.getByText(/a CDN may keep showing the old page/);

it('Refresh now keeps its label and layout while pending, then shows the new Last built and announces it', async () => {
  const user = userEvent.setup();
  const rebuiltAt = '2026-12-16T10:15:00.000Z';
  let resolveRefresh: ((res: Response) => void) | undefined;
  const fetcher = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/public-page/refresh' && init?.method === 'POST') {
      return new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
    }
    return Promise.resolve(json(on));
  });
  vi.stubGlobal('fetch', fetcher);
  const events: string[] = [];
  const stop = listenToApi((event) => events.push(event.type));
  renderWithQuery(<PublicPagePanel />);

  const button = await screen.findByRole('button', { name: 'Refresh now' });
  const region = liveRegion();
  expect(region).toBeEmptyDOMElement();
  const before = cdnNote().previousElementSibling;
  expect(before).toHaveClass('ui-actions');
  await user.click(button);

  expect(screen.getByRole('button', { name: 'Refresh now' })).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByText(/Refreshing/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('status')).toEqual([region]);
  expect(cdnNote().previousElementSibling).toBe(before);
  await user.click(button);
  expect(
    fetcher.mock.calls.filter(([u]) => u === '/api/public-page/refresh'),
  ).toHaveLength(1);

  resolveRefresh!(json({ ...on, built_at: rebuiltAt }));
  await waitFor(() =>
    expect(screen.getByText(/^Last built:/)).toHaveTextContent(
      new Date(rebuiltAt).toLocaleString(),
    ),
  );
  expect(liveRegion()).toBe(region);
  expect(region).toHaveTextContent(
    `Public page refreshed. Last built ${new Date(rebuiltAt).toLocaleString()}.`,
  );
  expect(screen.getAllByRole('status')).toEqual([region]);
  expect(cdnNote().previousElementSibling).toBe(before);
  expect(button).toHaveAttribute('aria-busy', 'false');
  expect(button).toBeEnabled();
  stop();
  expect(events).not.toContain('mutation');
});

it('a failed rebuild shows the error, not success, and keeps the last build time', async () => {
  const user = userEvent.setup();
  mount((url, init) =>
    url === '/api/public-page/refresh' && init?.method === 'POST'
      ? json(
          {
            error:
              "Couldn't rebuild the public page. Visitors still see the last build. Try again in a minute.",
          },
          500,
        )
      : json(on),
  );
  await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't rebuild the public page.",
  );
  expect(liveRegion()).toBeEmptyDOMElement();
  expect(screen.queryByText(/refreshed/)).not.toBeInTheDocument();
  expect(screen.getByText(/^Last built:/)).toHaveTextContent(
    new Date(on.built_at!).toLocaleString(),
  );
});

it('shows an actionable error and keeps the link when Refresh now fails with 409', async () => {
  const user = userEvent.setup();
  mount((url, init) =>
    url === '/api/public-page/refresh' && init?.method === 'POST'
      ? json(
          {
            error:
              'History import is running. Retry refreshing the public page after it finishes.',
          },
          409,
        )
      : json(on),
  );
  await user.click(await screen.findByRole('button', { name: 'Refresh now' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'History import is running. Retry refreshing the public page after it finishes.',
  );
  expect(
    screen.getByRole('link', { name: location.origin + on.path! }),
  ).toBeInTheDocument();
});
