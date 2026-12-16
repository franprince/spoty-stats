import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SoundtrackStudio } from '../../src/components/SoundtrackStudio';
import type {
  SoundtrackData,
  SoundtrackOptions,
} from '../../src/shared/soundtrack';

vi.mock('../../src/components/SoundtrackPlayer', () => ({
  default: ({ data }: { data: SoundtrackData }) => (
    <div>
      Preview: {data.options.from} to {data.options.to}
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const bounds = {
  revision: 2,
  timezone: 'UTC',
  from: '2015-09-06',
  to: '2026-09-12',
  first: '2015-09-06T12:00:00Z',
  last: '2026-09-12T12:00:00Z',
  genres: ['indie rock', 'jazz', 'rock', 'rock argentino', 'tango'],
  artists: [
    { key: 'vera molina', name: 'Vera Molina' },
    { key: 'group:1', name: 'Los Verdes' },
  ],
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
async function mount() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <SoundtrackStudio timezone="UTC" revision={2} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
it('defaults to real history bounds and sends independent configurable custom dates into a frozen preview', async () => {
  const user = userEvent.setup();
  let payload: SoundtrackOptions | undefined;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/jobs' && !init?.method)
      return json({ jobs: [] });
    payload = JSON.parse(init!.body as string);
    return json({
      id: 'preview',
      expires_at: '2099-01-01',
      data: { options: payload, revision: 2 },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  await mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  expect(start).toHaveValue(bounds.from);
  expect(start).toBeDisabled();
  expect(end).toHaveValue(bounds.to);
  expect(end).toHaveAttribute('max', bounds.to);
  await user.click(screen.getByLabelText(/Full history/));
  await user.clear(start);
  await user.type(start, '2020-01-01');
  await user.clear(end);
  await user.type(end, '2022-12-31');
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  await user.selectOptions(screen.getByLabelText('Rank artists by'), 'events');
  await user.selectOptions(screen.getByLabelText('Artists shown'), '10');
  await user.clear(screen.getByLabelText('Video length (seconds)'));
  await user.type(screen.getByLabelText('Video length (seconds)'), '30');
  const theme = screen.getByLabelText('Video theme');
  expect(theme).toHaveValue('mixtape');
  await user.selectOptions(theme, 'Phase Shift');
  expect(theme).toHaveValue('phase-shift');
  await user.selectOptions(theme, 'Night Drive');
  await user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  expect(
    await screen.findByText('Preview: 2020-01-01 to 2022-12-31'),
  ).toBeInTheDocument();
  expect(payload).toMatchObject({
    period: 'custom',
    from: '2020-01-01',
    to: '2022-12-31',
    timezone: 'UTC',
    mode: 'year',
    metric: 'events',
    top: 10,
    seconds: 30,
    theme: 'night-drive',
  });
  expect(screen.getByRole('button', { name: 'Export MP4' })).toBeEnabled();
  await user.clear(screen.getByLabelText('Video title'));
  await user.type(screen.getByLabelText('Video title'), 'New title');
  expect(screen.getByRole('button', { name: 'Export MP4' })).toBeDisabled();
  await user.clear(start);
  await user.type(start, '2010-01-01');
  expect(
    screen.getByRole('button', { name: 'Update video preview' }),
  ).toBeDisabled();
});
it('switches the video to Spanish and excludes genres suggested while typing', async () => {
  const user = userEvent.setup();
  let payload: SoundtrackOptions | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      payload = JSON.parse(init!.body as string);
      return json({
        id: 'preview',
        expires_at: '2099-01-01',
        data: { options: payload, revision: 2 },
      });
    }),
  );
  await mount();
  const title = await screen.findByLabelText('Video title');
  await user.selectOptions(screen.getByLabelText('Video language'), 'Español');
  expect(title).toHaveValue('Mi banda sonora');
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  await user.type(genres, 'ro');
  const options = () =>
    within(screen.getByRole('listbox', { name: 'Matching genres' }))
      .getAllByRole('option')
      .map((option) => option.textContent);
  // Genres that start with the typed text come first.
  expect(options()).toEqual(['rock', 'rock argentino', 'indie rock']);
  await user.click(screen.getByRole('button', { name: 'rock argentino' }));
  expect(genres).toHaveValue('');
  await user.type(genres, 'Tan{Enter}');
  await user.type(genres, 'ro');
  expect(options()).toEqual(['rock', 'indie rock']);
  await user.clear(genres);
  await user.type(genres, 'polka');
  expect(
    screen.getByText('No matching genre in your archive.'),
  ).toBeInTheDocument();
  await user.clear(genres);
  // Artists are found by name and sent by key.
  await user.type(
    screen.getByRole('combobox', { name: 'Exclude artists' }),
    'ver',
  );
  await user.click(screen.getByRole('button', { name: 'Los Verdes' }));
  expect(
    screen.getByRole('button', { name: 'Stop excluding Los Verdes' }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  const exportButton = await screen.findByRole('button', {
    name: 'Export MP4',
  });
  expect(payload).toMatchObject({
    language: 'es',
    title: 'Mi banda sonora',
    exclude_genres: ['rock argentino', 'tango'],
    exclude_artists: ['group:1'],
  });
  expect(exportButton).toBeEnabled();
  await user.click(
    screen.getByRole('button', { name: 'Stop excluding tango' }),
  );
  expect(exportButton).toBeDisabled();
  // An edited title survives a language change.
  await user.clear(title);
  await user.type(title, 'Mine');
  await user.selectOptions(screen.getByLabelText('Video language'), 'English');
  expect(title).toHaveValue('Mine');
});
it('tracks progress, supports cancellation, and makes only completed MP4s downloadable', async () => {
  const user = userEvent.setup();
  let job = {
    id: 'job',
    preview_id: 'preview',
    status: 'rendering',
    progress: 0.42,
    error: null,
    expires_at: '2099-01-01',
    bytes: null,
  };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/jobs' && !init?.method)
      return json({ jobs: [] });
    if (url.endsWith('/previews'))
      return json({
        id: 'preview',
        expires_at: '2099-01-01',
        data: { options: JSON.parse(init!.body as string), revision: 2 },
      });
    if (init?.method === 'DELETE') job = { ...job, status: 'cancelled' };
    return json(job);
  });
  vi.stubGlobal('fetch', fetcher);
  const { client } = await mount();
  await user.click(
    await screen.findByRole('button', { name: 'Update video preview' }),
  );
  await user.click(await screen.findByRole('button', { name: 'Export MP4' }));
  expect(await screen.findByText('Rendering video: 42%')).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Download MP4' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel video export' }));
  expect(
    await screen.findByText('Video export cancelled.'),
  ).toBeInTheDocument();
  job = { ...job, status: 'done', progress: 1 };
  await client.invalidateQueries({ queryKey: ['soundtrack-job'] });
  expect(
    await screen.findByRole('link', { name: 'Download MP4' }),
  ).toHaveAttribute('href', '/api/soundtrack/jobs/job/download');
  expect(fetcher).toHaveBeenCalledWith(
    '/api/soundtrack/jobs',
    expect.objectContaining({
      body: JSON.stringify({ preview_id: 'preview' }),
    }),
  );
});
it('keeps Export available when new listens arrived just before the preview was built', async () => {
  const user = userEvent.setup();
  const later = { ...bounds, revision: 3, to: '2026-09-13' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs') return json({ jobs: [] });
      const sent = JSON.parse(init!.body as string);
      return json({
        id: 'preview',
        expires_at: '2099-01-01',
        data: {
          options: { ...sent, to: later.to },
          bounds: later,
          revision: 3,
        },
      });
    }),
  );
  await mount();
  await user.click(
    await screen.findByRole('button', { name: 'Update video preview' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Export MP4' }),
  ).toBeEnabled();
  expect(screen.getByLabelText('Video ends')).toHaveValue('2026-09-13');
});
it('refreshes full-history dates when the archive changes and surfaces empty archives and preview errors', async () => {
  const user = userEvent.setup();
  let current = { ...bounds };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/soundtrack?')
        ? json(current)
        : json({ error: 'No music records in this period.' }, 400),
    ),
  );
  const { client } = await mount();
  expect(await screen.findByLabelText('Video ends')).toHaveValue('2026-09-12');
  current = { ...bounds, revision: 3, to: '2026-10-01' };
  await client.invalidateQueries({ queryKey: ['soundtrack-bounds'] });
  await waitFor(() =>
    expect(screen.getByLabelText('Video ends')).toHaveValue('2026-10-01'),
  );
  await user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No music records',
  );
  cleanup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      json({ ...bounds, from: null, to: null, first: null, last: null }),
    ),
  );
  await mount();
  expect(
    await screen.findByText('Import music history to create your video.'),
  ).toBeInTheDocument();
});

it('recovers a rendering job after remount and permits a fresh export after the server loses an expired job', async () => {
  const user = userEvent.setup();
  const previousJob = {
    id: 'old',
    preview_id: 'previous',
    status: 'rendering',
    progress: 0.3,
    error: null,
    expires_at: '2099-01-01',
    bytes: null,
  };
  let expired = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs') return json({ jobs: [previousJob] });
      if (url.endsWith('/previews'))
        return json({
          id: 'new',
          expires_at: '2099-01-01',
          data: { options: JSON.parse(init!.body as string), revision: 2 },
        });
      return expired
        ? json(
            { error: 'Video expired. Create a new preview and export.' },
            410,
          )
        : json(previousJob);
    }),
  );
  const { client } = await mount();
  expect(await screen.findByText('Rendering video: 30%')).toBeInTheDocument();
  expired = true;
  await client.invalidateQueries({ queryKey: ['soundtrack-job'] });
  expect(
    await screen.findByRole('button', { name: 'Refresh video status' }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Export MP4' })).toBeEnabled(),
  );
});

it('shows retryable inline errors for /api/soundtrack and /api/soundtrack/jobs and keeps button labels while pending', async () => {
  const user = userEvent.setup();
  let failBounds = true;
  let failJobs = true;
  let resolvePreview: (() => void) | null = null;
  let resolveExport: (() => void) | null = null;
  let resolveCancel: (() => void) | null = null;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) {
      return failBounds
        ? json({ error: 'Could not read history bounds.' }, 503)
        : json(bounds);
    }
    if (url === '/api/soundtrack/jobs' && !init?.method) {
      return failJobs
        ? json({ error: 'Could not list previous jobs.' }, 503)
        : json({ jobs: [] });
    }
    if (url.endsWith('/previews')) {
      await new Promise<void>((resolve) => {
        resolvePreview = resolve;
      });
      return json({
        id: 'preview',
        expires_at: '2099-01-01',
        data: { options: JSON.parse(init!.body as string), revision: 2 },
      });
    }
    if (url === '/api/soundtrack/jobs' && init?.method === 'POST') {
      await new Promise<void>((resolve) => {
        resolveExport = resolve;
      });
    }
    if (init?.method === 'DELETE') {
      await new Promise<void>((resolve) => {
        resolveCancel = resolve;
      });
    }
    return json({
      id: 'job-1',
      preview_id: 'preview',
      status: init?.method === 'DELETE' ? 'cancelled' : 'rendering',
      progress: 0.1,
      error: null,
      expires_at: '2099-01-01',
      bytes: null,
    });
  });
  vi.stubGlobal('fetch', fetcher);
  await mount();

  // bounds.error shows role="alert" with Try again.
  const boundsAlert = await screen.findByRole('alert');
  expect(boundsAlert).toHaveTextContent('Could not read history bounds.');
  failBounds = false;
  await user.click(
    within(boundsAlert).getByRole('button', { name: 'Try again' }),
  );

  // previous.error shows role="alert" with Try again.
  const jobsAlert = await screen.findByRole('alert');
  expect(jobsAlert).toHaveTextContent('Could not list previous jobs.');
  failJobs = false;
  await user.click(
    within(jobsAlert).getByRole('button', { name: 'Try again' }),
  );
  await waitFor(() =>
    expect(
      screen.queryByText('Could not list previous jobs.'),
    ).not.toBeInTheDocument(),
  );

  // While a preview builds, the button keeps its label and no line is added.
  const previewClick = user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  await waitFor(() => expect(resolvePreview).not.toBeNull());
  expect(
    screen.getByRole('button', { name: 'Update video preview' }),
  ).toBeDisabled();
  expect(screen.queryByText(/Building/)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  resolvePreview!();
  await previewClick;

  // Same while an export starts.
  const exportBtn = await screen.findByRole('button', { name: 'Export MP4' });
  const exportClick = user.click(exportBtn);
  await waitFor(() => expect(resolveExport).not.toBeNull());
  expect(screen.getByRole('button', { name: 'Export MP4' })).toBeDisabled();
  expect(screen.queryByText(/Starting/)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  resolveExport!();
  await exportClick;
  expect(await screen.findByText('Rendering video: 10%')).toBeInTheDocument();

  // Same while a cancel is pending.
  const cancelClick = user.click(
    screen.getByRole('button', { name: 'Cancel video export' }),
  );
  await waitFor(() => expect(resolveCancel).not.toBeNull());
  expect(
    screen.getByRole('button', { name: 'Cancel video export' }),
  ).toBeDisabled();
  expect(screen.queryByText(/Cancelling/)).not.toBeInTheDocument();
  resolveCancel!();
  await cancelClick;
  expect(
    await screen.findByText('Video export cancelled.'),
  ).toBeInTheDocument();
});

it('keeps the studio without a banner when a background refresh of the listening period fails', async () => {
  let failBounds = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?'))
        return failBounds
          ? json({ error: 'Could not read history bounds.' }, 503)
          : json(bounds);
      return json({ jobs: [] });
    }),
  );
  const { client } = await mount();
  expect(
    await screen.findByRole('button', { name: 'Update video preview' }),
  ).toBeInTheDocument();
  failBounds = true;
  await client.refetchQueries({ queryKey: ['soundtrack-bounds'] });
  await waitFor(() =>
    expect(
      client.getQueryCache().findAll({ queryKey: ['soundtrack-bounds'] })[0]
        ?.state.status,
    ).toBe('error'),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Couldn't (load|refresh) your listening period/),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Update video preview' }),
  ).toBeInTheDocument();
});

it('keeps Refresh video status available alongside a job error or an action error', async () => {
  const user = userEvent.setup();
  let job = {
    id: 'old',
    preview_id: 'previous',
    status: 'failed',
    progress: 0.3,
    error: 'Renderer crashed.',
    expires_at: '2099-01-01',
    bytes: null,
  };
  let failStatus = true;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/jobs') return json({ jobs: [job] });
    if (init?.method === 'DELETE')
      return json({ error: 'Could not cancel the export.' }, 500);
    return failStatus
      ? json({ error: 'Video status unavailable.' }, 503)
      : json(job);
  });
  vi.stubGlobal('fetch', fetcher);
  const { client } = await mount();

  // A job error and a status error together: both, with the retry.
  expect(await screen.findByText('Renderer crashed.')).toBeInTheDocument();
  expect(
    await screen.findByRole('button', { name: 'Refresh video status' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Video status unavailable.')).toBeInTheDocument();

  // A rendering job whose status refresh then fails, and a failed cancel.
  job = { ...job, status: 'rendering', error: null };
  failStatus = false;
  await user.click(
    screen.getByRole('button', { name: 'Refresh video status' }),
  );
  expect(await screen.findByText('Rendering video: 30%')).toBeInTheDocument();
  failStatus = true;
  await client.refetchQueries({ queryKey: ['soundtrack-job'] });
  await user.click(
    await screen.findByRole('button', { name: 'Cancel video export' }),
  );
  expect(
    await screen.findByText('Could not cancel the export.'),
  ).toBeInTheDocument();
  const refresh = screen.getByRole('button', { name: 'Refresh video status' });
  failStatus = false;
  const before = fetcher.mock.calls.filter(([url]) =>
    String(url).endsWith('/jobs/old'),
  ).length;
  await user.click(refresh);
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([url]) => String(url).endsWith('/jobs/old'))
        .length,
    ).toBe(before + 1),
  );
});
