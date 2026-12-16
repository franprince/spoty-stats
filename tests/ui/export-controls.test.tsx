import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ExportControls } from '../../src/components/ExportControls';
import type { PreparedExport } from '../../src/shared/archive-export';

const file = '{"format":"spoty-stats-archive","version":5}';
const prepared: PreparedExport = {
  id: 'a0000000-0000-4000-8000-000000000000',
  observations: 3,
  bytes: file.length,
  expires_at: '2099-01-01T12:00:00.000Z',
  filename: 'spoty-stats-partial-recent.json',
  watermark: 17,
  source: 'recent',
  from: null,
  to: null,
  incremental: false,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
beforeEach(() => {
  let nextURL = 0;
  createObjectURL = vi.fn(() => `blob:prepared-export-${++nextURL}`);
  revokeObjectURL = vi.fn();
  class BrowserURL extends URL {}
  BrowserURL.createObjectURL = createObjectURL;
  BrowserURL.revokeObjectURL = revokeObjectURL;
  vi.stubGlobal('URL', BrowserURL);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('previews count/exact bytes and confirms only after a checked download and an explicit saved action', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
    if (url.endsWith('/confirm')) return json({ confirmed: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  const clicked: { href: string; filename: string }[] = [];
  vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push({ href: this.href, filename: this.download });
  });
  const { unmount } = render(<ExportControls />);
  expect(screen.getByLabelText('Export source')).toHaveValue('recent');
  expect(
    screen.getByLabelText(
      'Only new entries since confirmed export (same filters)',
    ),
  ).not.toBeChecked();
  expect(screen.getByText(/not a full archive backup/)).toBeInTheDocument();
  expect(screen.getByText(/Rejected records are omitted/)).toHaveTextContent(
    'Original import manifests may refer to larger imports',
  );
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  expect(
    await screen.findByText(
      `3 imported entries · ${file.length} bytes (exact JSON size)`,
    ),
  ).toBeInTheDocument();
  const confirmation = screen.getByRole('button', {
    name: 'I saved this export',
  });
  expect(confirmation).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(screen.getByText(/Your browser cannot verify/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Download file' }));
  await waitFor(() => expect(confirmation).toBeEnabled());
  expect(fetcher).toHaveBeenCalledWith(`/api/exports/${prepared.id}`, {
    credentials: 'same-origin',
  });
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  expect(clicked).toEqual([
    { href: 'blob:prepared-export-1', filename: prepared.filename },
  ]);
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  await user.click(confirmation);
  expect(
    await screen.findByText(/Saved export confirmed\./),
  ).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${prepared.id}/confirm`,
    expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
  );
  expect(confirmation).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Download file' }));
  await waitFor(() => expect(clicked).toHaveLength(2));
  expect(
    fetcher.mock.calls.filter(([url]) => url.endsWith('/confirm')),
  ).toHaveLength(1);
  await user.click(
    screen.getByRole('button', { name: 'Discard prepared export' }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Download file' }),
    ).not.toBeInTheDocument(),
  );
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${prepared.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );
  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:prepared-export-1');
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:prepared-export-2');
});

it('sends UTC date filters and incremental selection without treating metadata updates as new observations', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) =>
    json({ ...prepared, ...JSON.parse(String(init?.body)) }),
  );
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.selectOptions(screen.getByLabelText('Export source'), 'standard');
  await user.clear(screen.getByLabelText('From date (UTC)'));
  await user.type(screen.getByLabelText('From date (UTC)'), '2024-02-29');
  await user.clear(screen.getByLabelText('To date (UTC)'));
  await user.type(screen.getByLabelText('To date (UTC)'), '2024-03-01');
  await user.click(
    screen.getByLabelText(
      'Only new entries since confirmed export (same filters)',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await screen.findByRole('button', { name: 'Download file' });
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    source: 'standard',
    from: '2024-02-29',
    to: '2024-03-01',
    incremental: true,
  });
  expect(
    screen.getByText(
      /Dates filter listens in UTC, including both selected days/,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/This does not track metadata changes/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Prepared selection: Standard export; 2024-02-29 to 2024-03-01/,
    ),
  ).toBeInTheDocument();
});

it('keeps confirmation disabled for HTTP download errors and allows a checked retry', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/exports') return json(prepared);
    return ++attempts === 1
      ? json({ error: 'Export expired. Prepare it again.' }, 410)
      : new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await user.click(
    await screen.findByRole('button', { name: 'Download file' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Export expired');
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  await user.click(screen.getByRole('button', { name: 'Download file' }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'I saved this export' }),
    ).toBeEnabled(),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('waits for the complete blob before enabling saved confirmation', async () => {
  const user = userEvent.setup();
  let finish!: (blob: Blob) => void;
  const response = new Response(file);
  vi.spyOn(response, 'blob').mockImplementation(
    () =>
      new Promise<Blob>((resolve) => {
        finish = resolve;
      }),
  );
  const fetcher = vi.fn(async (url: string) =>
    url === '/api/exports' ? json(prepared) : response,
  );
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await user.click(
    await screen.findByRole('button', { name: 'Download file' }),
  );
  await screen.findByText('Downloading export…');
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  expect(createObjectURL).not.toHaveBeenCalled();
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  await act(async () => finish(new Blob([file])));
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeEnabled();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
});

it('rejects truncated downloads without handing an incomplete file to the browser', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/exports' ? json(prepared) : new Response('{'),
    ),
  );
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await user.click(
    await screen.findByRole('button', { name: 'Download file' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'download was incomplete',
  );
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  expect(createObjectURL).not.toHaveBeenCalled();
});

it('shows browser handoff failures without enabling confirmation', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/exports' ? json(prepared) : new Response(file),
    ),
  );
  vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => {
    throw new Error('Browser download unavailable');
  });
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await user.click(
    await screen.findByRole('button', { name: 'Download file' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Browser download unavailable',
  );
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
});

it('shows preparation failures and empty selections without confirming or downloading automatically', async () => {
  const user = userEvent.setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json({ error: 'Invalid export date.' }, 400))
    .mockResolvedValueOnce(json({ ...prepared, observations: 0 }));
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid export date',
  );
  expect(
    screen.queryByRole('button', { name: 'Download file' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  expect(
    await screen.findByText(/No entries match this selection/),
  ).toHaveTextContent('empty partial export is still importable');
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('reports confirmation failures and resets prior confirmation when another export is prepared', async () => {
  const user = userEvent.setup();
  let fail = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/exports') return json(prepared);
    if (url.endsWith('/confirm'))
      return fail
        ? json({ error: 'Archive import is running.' }, 409)
        : json({ confirmed: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await user.click(
    await screen.findByRole('button', { name: 'Download file' }),
  );
  const confirmation = screen.getByRole('button', {
    name: 'I saved this export',
  });
  await waitFor(() => expect(confirmation).toBeEnabled());
  await user.click(confirmation);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Archive import is running',
  );
  expect(
    screen.queryByText(/Saved export confirmed\./),
  ).not.toBeInTheDocument();
  expect(confirmation).toBeEnabled();
  fail = false;
  await user.click(confirmation);
  await screen.findByText(/Saved export confirmed\./);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await waitFor(() =>
    expect(
      screen.queryByText(/Saved export confirmed\./),
    ).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
});

it('retains a preview after capacity or discard errors, and clears it only after successful explicit discard', async () => {
  const user = userEvent.setup();
  let preparations = 0;
  let deletions = 0;
  let finish!: (response: Response) => void;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports')
      return ++preparations === 1
        ? json(prepared)
        : json({ error: 'Two exports are already prepared or running.' }, 400);
    if (init?.method === 'DELETE')
      return ++deletions === 1
        ? json({ error: 'Could not discard this export.' }, 400)
        : new Promise<Response>((resolve) => {
            finish = resolve;
          });
    throw new Error('Unexpected request');
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  await screen.findByRole('button', { name: 'Download file' });
  expect(
    screen.getByText(/Discard frees a prepared export slot/),
  ).toHaveTextContent(
    'It does not delete a file you saved or advance the confirmed export',
  );
  await user.click(screen.getByRole('button', { name: 'Prepare export' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Two exports');
  const discard = screen.getByRole('button', {
    name: 'Discard prepared export',
  });
  expect(discard).toBeEnabled();
  await user.click(discard);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Could not discard'),
  );
  expect(screen.getByRole('button', { name: 'Download file' })).toBeEnabled();
  expect(discard).toBeEnabled();
  await user.click(discard);
  expect(
    await screen.findByText('Discarding prepared export…'),
  ).toBeInTheDocument();
  expect(discard).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Download file' })).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  await act(async () => finish(json({ discarded: true })));
  expect(
    screen.queryByRole('button', { name: 'Download file' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Discard prepared export' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Prepare export' })).toBeEnabled();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  expect(createObjectURL).not.toHaveBeenCalled();
});

it('draws the new-observations tick box at its own size, beside its label', () => {
  // The app's global sheets, in layer order. jsdom does not apply rules inside
  // a cascade layer, so each is read without its wrapper: the element
  // defaults first, then the shell, gives the same winners.
  const sheet = document.createElement('style');
  sheet.textContent = ['styles/base', 'shell']
    .map((name) =>
      readFileSync(`src/${name}.css`, 'utf8')
        .replace(/@font-face \{[^}]*\}/, '')
        .replace(/@layer [a-z]+ \{/, '')
        .replace(/\}\s*$/, ''),
    )
    .join('\n');
  document.head.append(sheet);
  try {
    render(
      <main className="main">
        <ExportControls />
      </main>,
    );
    const field = getComputedStyle(screen.getByLabelText('From date (UTC)'));
    const box = screen.getByRole('checkbox', {
      name: /Only new entries since confirmed export/,
    });
    const drawn = getComputedStyle(box);
    // A text field's chrome is in force here; the tick box takes none of it.
    // jsdom reports a token as written; a browser resolves it to pixels.
    const minimum = /^(var\(--control-[sml]\)|[1-9]\d*px)$/;
    expect(field.minHeight).toMatch(minimum);
    expect(drawn.minHeight).not.toMatch(minimum);
    expect(drawn.paddingTop).toBe('0px');
    expect(drawn.paddingLeft).toBe('0px');
    expect(getComputedStyle(box.closest('label')!).flexDirection).toBe('row');
  } finally {
    sheet.remove();
  }
});
