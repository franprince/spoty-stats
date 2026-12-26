import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ExportControls } from '../../src/components/ExportControls';
import type { PreparedExport } from '../../src/shared/archive-export';
import type { Coverage } from '../../src/shared/types';
import { json } from './fixtures/query-harness';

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('renders inside .archive-export-embedded without a standalone section or heading', () => {
  const { container } = render(<ExportControls />);
  expect(container.firstElementChild).toHaveClass('archive-export-embedded');
  expect(container.querySelector('section')).toBeNull();
  expect(container.querySelector('h2')).toBeNull();
});

it('prepares, downloads, verifies byte size, and releases slot in one click when incremental is unchecked', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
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
    screen.getByLabelText('New observations since confirmed export'),
  ).not.toBeChecked();
  const helpDetails = screen
    .getByText('How selective exports work')
    .closest('details');
  expect(helpDetails).not.toHaveAttribute('open');
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(`Exported 3 observations (${file.length} B).`),
  ).toBeInTheDocument();
  expect(clicked).toEqual([
    { href: 'blob:prepared-export-1', filename: prepared.filename },
  ]);
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${prepared.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  expect(
    screen.queryByRole('button', { name: 'I saved this export' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Cancel' }),
  ).not.toBeInTheDocument();
  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:prepared-export-1');
});

it('downloads incremental exports and requires explicit saved confirmation or cancel', async () => {
  const user = userEvent.setup();
  const incrementalPrepared: PreparedExport = {
    ...prepared,
    incremental: true,
    source: 'standard',
    from: '2024-02-29',
    to: '2024-03-01',
  };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(incrementalPrepared);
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
  render(<ExportControls />);
  await user.selectOptions(screen.getByLabelText('Export source'), 'standard');
  await user.clear(screen.getByLabelText('From date (UTC)'));
  await user.type(screen.getByLabelText('From date (UTC)'), '2024-02-29');
  await user.clear(screen.getByLabelText('To date (UTC)'));
  await user.type(screen.getByLabelText('To date (UTC)'), '2024-03-01');
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(
      `3 observations · ${file.length} B (exact JSON size)`,
    ),
  ).toBeInTheDocument();
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    source: 'standard',
    from: '2024-02-29',
    to: '2024-03-01',
    incremental: true,
  });
  expect(clicked).toEqual([
    { href: 'blob:prepared-export-1', filename: incrementalPrepared.filename },
  ]);
  const confirmation = screen.getByRole('button', {
    name: 'I saved this export',
  });
  expect(confirmation).toBeEnabled();
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  expect(fetcher.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(
    false,
  );
  expect(
    screen.getByText(
      /Prepared selection: Standard history; Feb 29, 2024 to Mar 1, 2024 \(UTC\); new observations since confirmed export\. Expires Jan 1, 2099, 12:00 UTC\./,
    ),
  ).toBeInTheDocument();
  // The browser can't tell a saved file from a cancelled Save dialog, so the
  // file stays downloadable after a handoff, without confirming anything.
  await user.click(screen.getByRole('button', { name: 'Download again' }));
  await waitFor(() => expect(clicked).toHaveLength(2));
  expect(clicked[1]).toEqual({
    href: 'blob:prepared-export-2',
    filename: incrementalPrepared.filename,
  });
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/confirm'))).toBe(
    false,
  );
  expect(confirmation).toBeEnabled();
  await user.click(confirmation);
  expect(
    await screen.findByText(/Saved export confirmed\./),
  ).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${incrementalPrepared.id}/confirm`,
    expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
  );
  expect(confirmation).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Cancel' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'I saved this export' }),
    ).not.toBeInTheDocument(),
  );
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${incrementalPrepared.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );
});

it('keeps confirmation disabled for incremental HTTP download errors and allows retry', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/exports') return json({ ...prepared, incremental: true });
    return ++attempts === 1
      ? json({ error: 'Export expired. Prepare it again.' }, 410)
      : new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Export expired');
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
  expect(createObjectURL).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Download again' }));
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
    url === '/api/exports'
      ? json({ ...prepared, incremental: true })
      : response,
  );
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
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

it('rejects truncated downloads without handing an incomplete file to the browser and releases non-incremental slot', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response('{');
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'download was incomplete',
  );
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${prepared.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );
});

it('shows browser handoff failures without enabling confirmation', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/exports'
        ? json({ ...prepared, incremental: true })
        : new Response(file),
    ),
  );
  vi.mocked(HTMLAnchorElement.prototype.click).mockImplementation(() => {
    throw new Error('Browser download unavailable');
  });
  render(<ExportControls />);
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Browser download unavailable',
  );
  expect(
    screen.getByRole('button', { name: 'I saved this export' }),
  ).toBeDisabled();
});

it('shows preparation failures and guards zero-observation non-incremental exports', async () => {
  const user = userEvent.setup();
  let exportRequests = 0;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') {
      exportRequests += 1;
      return exportRequests === 1
        ? json({ error: 'Invalid export date.' }, 400)
        : json({ ...prepared, observations: 0 });
    }
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid export date',
  );
  expect(createObjectURL).not.toHaveBeenCalled();

  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(/No observations match this selection/),
  ).toBeInTheDocument();
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledWith(
    `/api/exports/${prepared.id}`,
    expect.objectContaining({ method: 'DELETE' }),
  );

  await user.click(
    screen.getByRole('button', { name: 'Download empty file anyway' }),
  );
  expect(
    await screen.findByText(/empty partial export is still importable/),
  ).toBeInTheDocument();
  expect(createObjectURL).toHaveBeenCalledTimes(1);
});

it('reports confirmation failures and retains incremental preview on cancel errors', async () => {
  const user = userEvent.setup();
  let failConfirm = true;
  let failCancel = true;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json({ ...prepared, incremental: true });
    if (url.endsWith('/confirm'))
      return failConfirm
        ? json({ error: 'Archive import is running.' }, 409)
        : json({ confirmed: true });
    if (init?.method === 'DELETE')
      return failCancel
        ? json({ error: 'Could not discard this export.' }, 400)
        : json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ExportControls />);
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  const confirmation = await screen.findByRole('button', {
    name: 'I saved this export',
  });
  await waitFor(() => expect(confirmation).toBeEnabled());
  await user.click(confirmation);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Archive import is running',
  );
  expect(confirmation).toBeEnabled();
  failConfirm = false;
  await user.click(confirmation);
  await screen.findByText(/Saved export confirmed\./);
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not discard',
  );
  expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
  failCancel = false;
  await user.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Done' }),
    ).not.toBeInTheDocument(),
  );
});

it('keeps detailed selective export notes inside a closed disclosure', async () => {
  const user = userEvent.setup();
  render(<ExportControls />);
  const summary = screen.getByText('How selective exports work');
  const disclosure = summary.closest('details');
  expect(disclosure).not.toHaveAttribute('open');
  await user.click(summary);
  expect(disclosure).toHaveAttribute('open');
  expect(screen.getByText(/not a full archive backup/)).toBeInTheDocument();
  expect(
    screen.getByText(/Dates filter observation timestamps in UTC/),
  ).toBeInTheDocument();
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
      name: /New observations since confirmed export/,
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

it('reports a single exported observation in the singular', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/exports') return json({ ...prepared, observations: 1 });
      if (init?.method === 'DELETE') return json({ discarded: true });
      return new Response(file);
    }),
  );
  render(<ExportControls />);
  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(`Exported 1 observation (${file.length} B).`),
  ).toBeInTheDocument();
});

it('blocks inverted UTC date ranges on the client and recovers via inline Swap', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  render(<ExportControls />);
  const fromInput = screen.getByLabelText('From date (UTC)');
  const toInput = screen.getByLabelText('To date (UTC)');
  const submit = screen.getByRole('button', { name: 'Export selection' });

  await user.type(fromInput, '2025-06-15');
  await user.type(toInput, '2025-05-01');

  const alert = screen.getByRole('alert');
  expect(alert).toHaveTextContent('Start date must be on or before end date.');
  const alertId = alert.getAttribute('id')!;
  expect(alertId).toBeTruthy();
  expect(fromInput).toHaveAttribute('aria-invalid', 'true');
  expect(fromInput).toHaveAttribute('aria-describedby', alertId);
  expect(toInput).toHaveAttribute('aria-invalid', 'true');
  expect(toInput).toHaveAttribute('aria-describedby', alertId);
  expect(submit).toBeDisabled();

  // Programmatic form submit while inverted must not call POST /api/exports.
  fireEvent.submit(fromInput.closest('form')!);
  expect(fetcher).not.toHaveBeenCalled();

  const swapButton = screen.getByRole('button', { name: 'Swap' });
  expect(
    fromInput.compareDocumentPosition(swapButton) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    swapButton.compareDocumentPosition(toInput) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  await user.click(swapButton);

  expect(fromInput).toHaveValue('2025-05-01');
  expect(toInput).toHaveValue('2025-06-15');
  expect(fromInput).toHaveFocus();
  expect(fromInput).not.toHaveAttribute('aria-invalid');
  expect(fromInput).not.toHaveAttribute('aria-describedby');
  expect(toInput).not.toHaveAttribute('aria-invalid');
  expect(toInput).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();
  expect(submit).toBeEnabled();

  await user.click(submit);
  expect(
    await screen.findByText(`Exported 3 observations (${file.length} B).`),
  ).toBeInTheDocument();
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    source: 'recent',
    from: '2025-05-01',
    to: '2025-06-15',
    incremental: false,
  });
});

it('allows single-bound UTC exports with only From or only To filled', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  render(<ExportControls />);
  const fromInput = screen.getByLabelText('From date (UTC)');
  const toInput = screen.getByLabelText('To date (UTC)');
  const submit = screen.getByRole('button', { name: 'Export selection' });

  await user.type(fromInput, '2025-06-15');
  expect(fromInput).not.toHaveAttribute('aria-invalid');
  expect(toInput).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();
  expect(submit).toBeEnabled();

  await user.click(submit);
  await screen.findByText(`Exported 3 observations (${file.length} B).`);
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    source: 'recent',
    from: '2025-06-15',
    incremental: false,
  });

  await user.clear(fromInput);
  await user.type(toInput, '2025-05-01');
  expect(fromInput).not.toHaveAttribute('aria-invalid');
  expect(toInput).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();
  expect(submit).toBeEnabled();

  await user.click(submit);
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/exports'),
    ).toHaveLength(2),
  );
  const secondPost = fetcher.mock.calls.filter(
    ([url]) => url === '/api/exports',
  )[1];
  expect(JSON.parse(String(secondPost[1]?.body))).toEqual({
    source: 'recent',
    to: '2025-05-01',
    incremental: false,
  });
});

it('renders migrated UI primitives across normal and inverted UTC date states', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports') return json(prepared);
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  render(<ExportControls />);
  const sourceSelect = screen.getByLabelText('Export source');
  const fromInput = screen.getByLabelText('From date (UTC)');
  const toInput = screen.getByLabelText('To date (UTC)');
  const submit = screen.getByRole('button', { name: 'Export selection' });

  expect(sourceSelect).toHaveClass('ui-input');
  expect(sourceSelect.closest('label')).toHaveClass('ui-field');
  expect(fromInput).toHaveClass('ui-input');
  expect(fromInput.closest('label')).toHaveClass('ui-field');
  expect(toInput).toHaveClass('ui-input');
  expect(toInput.closest('label')).toHaveClass('ui-field');
  expect(submit).toHaveClass('ui-button', 'is-primary');

  await user.type(fromInput, '2025-08-10');
  await user.type(toInput, '2025-08-01');

  const swap = screen.getByRole('button', { name: 'Swap' });
  expect(swap).toHaveClass('ui-button', 'is-compact', 'archive-export-swap');
  expect(fromInput).toHaveAttribute('aria-invalid', 'true');
  expect(toInput).toHaveAttribute('aria-invalid', 'true');
  expect(submit).toBeDisabled();

  await user.click(swap);
  expect(fromInput).toHaveValue('2025-08-01');
  expect(toInput).toHaveValue('2025-08-10');
  expect(submit).toBeEnabled();

  await user.click(submit);
  expect(
    await screen.findByText(`Exported 3 observations (${file.length} B).`),
  ).toBeInTheDocument();
});

it('shows exact byte count alongside rounded KB size in incremental export confirmation', async () => {
  const user = userEvent.setup();
  const largeFile = `{"padding":"${'x'.repeat(1523)}"}`;
  expect(largeFile.length).toBe(1537);
  const largePrepared: PreparedExport = {
    ...prepared,
    incremental: true,
    bytes: largeFile.length,
  };
  const fetcher = vi.fn(async (url: string) =>
    url === '/api/exports' ? json(largePrepared) : new Response(largeFile),
  );
  vi.stubGlobal('fetch', fetcher);

  render(<ExportControls />);
  await user.click(
    screen.getByLabelText('New observations since confirmed export'),
  );
  await user.click(screen.getByRole('button', { name: 'Export selection' }));

  expect(
    await screen.findByText(
      '3 observations · 1.5 KB (1,537 bytes, exact JSON size)',
    ),
  ).toBeInTheDocument();
});

function makeCoverage(overrides: Partial<Coverage> = {}): Coverage {
  return {
    first: '2020-01-01T00:00:00.000Z',
    last: '2025-01-01T00:00:00.000Z',
    observations: 0,
    effective: 0,
    sources: [],
    reconciled: 0,
    review: 0,
    rejected: 0,
    revision: 1,
    ...overrides,
  };
}

it('defaults to the single populated source and formats per-source counts', async () => {
  const user = userEvent.setup();
  const extendedOnly = makeCoverage({
    observations: 4323,
    effective: 4323,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports')
      return json({ ...prepared, source: 'extended', observations: 4323 });
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  render(<ExportControls coverage={extendedOnly} />);
  const sourceSelect = screen.getByLabelText('Export source');
  expect(sourceSelect).toHaveValue('extended');

  const options = Array.from(
    sourceSelect.querySelectorAll('option'),
    (option) => option.textContent,
  );
  expect(options).toEqual([
    'Recent activity (Spotify API) (0)',
    'All sources (4,323)',
    'Standard history (0)',
    'Extended history (4,323)',
  ]);

  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(`Exported 4,323 observations (${file.length} B).`),
  ).toBeInTheDocument();
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    source: 'extended',
    incremental: false,
  });
});

it('defaults to all sources when multiple sources are populated', () => {
  const multiSource = makeCoverage({
    observations: 4523,
    effective: 4523,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2024-12-31T00:00:00.000Z',
      },
      {
        source: 'recent',
        count: 200,
        first: '2025-01-01T00:00:00.000Z',
        last: '2025-02-01T00:00:00.000Z',
      },
    ],
  });

  render(<ExportControls coverage={multiSource} />);
  const sourceSelect = screen.getByLabelText('Export source');
  expect(sourceSelect).toHaveValue('all');
  const options = Array.from(
    sourceSelect.querySelectorAll('option'),
    (option) => option.textContent,
  );
  expect(options).toEqual([
    'Recent activity (Spotify API) (200)',
    'All sources (4,523)',
    'Standard history (0)',
    'Extended history (4,323)',
  ]);
});

it('defaults to all sources on an empty archive without offering a switch button', () => {
  const emptyArchive = makeCoverage({
    first: null,
    last: null,
    observations: 0,
    effective: 0,
    sources: [],
  });

  render(<ExportControls coverage={emptyArchive} />);
  expect(screen.getByLabelText('Export source')).toHaveValue('all');
  expect(
    screen.getByText('This archive has 0 observations to export.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^Switch to / }),
  ).not.toBeInTheDocument();
});

it('updates default source when coverage arrives asynchronously without overwriting manual choices', async () => {
  const user = userEvent.setup();
  const extendedOnly = makeCoverage({
    observations: 4323,
    effective: 4323,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  const firstRender = render(<ExportControls />);
  expect(screen.getByLabelText('Export source')).toHaveValue('recent');
  firstRender.rerender(<ExportControls coverage={extendedOnly} />);
  expect(screen.getByLabelText('Export source')).toHaveValue('extended');
  firstRender.unmount();

  const manualRender = render(<ExportControls />);
  await user.selectOptions(screen.getByLabelText('Export source'), 'standard');
  manualRender.rerender(<ExportControls coverage={extendedOnly} />);
  expect(screen.getByLabelText('Export source')).toHaveValue('standard');
});

it('shows an inline notice and one-click switch button when an empty source is chosen', async () => {
  const user = userEvent.setup();
  const extendedOnly = makeCoverage({
    observations: 4323,
    effective: 4323,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  render(<ExportControls coverage={extendedOnly} />);
  const sourceSelect = screen.getByLabelText('Export source');
  await user.selectOptions(sourceSelect, 'recent');

  expect(
    screen.getByText(
      'Recent activity (Spotify API) has 0 observations in this archive.',
    ),
  ).toBeInTheDocument();
  const switchButton = screen.getByRole('button', {
    name: 'Switch to Extended history',
  });
  await user.click(switchButton);

  expect(sourceSelect).toHaveValue('extended');
  expect(sourceSelect).toHaveFocus();
  expect(
    screen.queryByText(/has 0 observations in this archive/),
  ).not.toBeInTheDocument();
});

it('clears the zero-match export guard notice when filters are edited', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports')
      return json({
        ...prepared,
        source: 'extended',
        from: '2018-01-01',
        to: '2018-01-02',
        observations: 0,
      });
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  const extendedOnly = makeCoverage({
    observations: 4323,
    effective: 4323,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  render(<ExportControls coverage={extendedOnly} />);
  const fromInput = screen.getByLabelText('From date (UTC)');
  const toInput = screen.getByLabelText('To date (UTC)');
  await user.type(fromInput, '2018-01-01');
  await user.type(toInput, '2018-01-02');
  await user.click(screen.getByRole('button', { name: 'Export selection' }));

  expect(
    await screen.findByText(
      /No observations match this selection \(Extended history; Jan 1, 2018 to Jan 2, 2018 UTC\)\. No file was downloaded\./,
    ),
  ).toBeInTheDocument();
  expect(createObjectURL).not.toHaveBeenCalled();

  await user.clear(fromInput);
  expect(
    screen.queryByText(/No observations match this selection/),
  ).not.toBeInTheDocument();
});

it('invalidates the zero-match export guard notice when coverage changes the default source', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/exports')
      return json({
        ...prepared,
        source: 'recent',
        observations: 0,
      });
    if (init?.method === 'DELETE') return json({ discarded: true });
    return new Response(file);
  });
  vi.stubGlobal('fetch', fetcher);

  const extendedOnly = makeCoverage({
    observations: 4323,
    effective: 4323,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });
  const recentOnly = makeCoverage({
    observations: 12,
    effective: 12,
    sources: [
      {
        source: 'recent',
        count: 12,
        first: '2025-01-01T00:00:00.000Z',
        last: '2025-01-02T00:00:00.000Z',
      },
    ],
  });

  const view = render(<ExportControls />);
  expect(screen.getByLabelText('Export source')).toHaveValue('recent');

  await user.click(screen.getByRole('button', { name: 'Export selection' }));
  expect(
    await screen.findByText(
      /No observations match this selection \(Recent activity \(Spotify API\)\)\. No file was downloaded\./,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Download empty file anyway' }),
  ).toBeInTheDocument();

  view.rerender(<ExportControls coverage={extendedOnly} />);
  expect(screen.getByLabelText('Export source')).toHaveValue('extended');
  expect(
    screen.queryByText(/No observations match this selection/),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Download empty file anyway' }),
  ).not.toBeInTheDocument();

  // Changing coverage back to the original default source must not resurrect the stale notice.
  view.rerender(<ExportControls coverage={recentOnly} />);
  expect(screen.getByLabelText('Export source')).toHaveValue('recent');
  expect(
    screen.queryByText(/No observations match this selection/),
  ).not.toBeInTheDocument();
});

it('defaults to all sources and omits per-source counts and empty notices when recent or standard observations are fully reconciled', async () => {
  const user = userEvent.setup();
  const reconciledCoverage = makeCoverage({
    observations: 4523,
    effective: 4323,
    reconciled: 200,
    review: 0,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  render(<ExportControls coverage={reconciledCoverage} />);
  const sourceSelect = screen.getByLabelText('Export source');
  expect(sourceSelect).toHaveValue('all');

  const options = Array.from(
    sourceSelect.querySelectorAll('option'),
    (option) => option.textContent,
  );
  expect(options).toEqual([
    'Recent activity (Spotify API)',
    'All sources (4,523)',
    'Standard history',
    'Extended history',
  ]);
  expect(
    screen.getByText('4,523 observations across all sources.'),
  ).toBeInTheDocument();

  for (const source of ['recent', 'standard'] as const) {
    await user.selectOptions(sourceSelect, source);
    expect(sourceSelect).toHaveValue(source);
    expect(
      screen.queryByText(/has 0 observations in this archive/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Switch to / }),
    ).not.toBeInTheDocument();
  }
});

it('defaults to all sources and omits per-source counts and empty notices when observations are in review', async () => {
  const user = userEvent.setup();
  const reviewCoverage = makeCoverage({
    observations: 4338,
    effective: 4323,
    reconciled: 0,
    review: 15,
    sources: [
      {
        source: 'extended',
        count: 4323,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  render(<ExportControls coverage={reviewCoverage} />);
  const sourceSelect = screen.getByLabelText('Export source');
  expect(sourceSelect).toHaveValue('all');

  const options = Array.from(
    sourceSelect.querySelectorAll('option'),
    (option) => option.textContent,
  );
  expect(options).toEqual([
    'Recent activity (Spotify API)',
    'All sources (4,338)',
    'Standard history',
    'Extended history',
  ]);

  await user.selectOptions(sourceSelect, 'recent');
  expect(
    screen.queryByText(/has 0 observations in this archive/),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^Switch to / }),
  ).not.toBeInTheDocument();
});
