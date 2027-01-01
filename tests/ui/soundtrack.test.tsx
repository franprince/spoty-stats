import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { focusManager } from '@tanstack/react-query';
import { SoundtrackStudio } from '../../src/components/SoundtrackStudio';
import { api } from '../../src/api';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { queryPolicy } from '../../src/shared/analytics-cache';
import type {
  SoundtrackData,
  SoundtrackOptions,
} from '../../src/shared/soundtrack';
import type { Filters } from '../../src/shared/types';
import type { RecordedSpan } from '../../src/components/filters/period-years';
import {
  createQueryClient,
  json,
  renderWithQuery,
} from './fixtures/query-harness';

vi.mock('../../src/components/SoundtrackPlayer', () => ({
  default: ({ data }: { data: SoundtrackData }) => (
    <div>
      Preview: {data.options.from} to {data.options.to}
    </div>
  ),
}));
afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const bounds = {
  revision: 2,
  timezone: 'UTC',
  from: '2015-09-06',
  to: '2026-09-12',
  first: '2015-09-06T12:00:00Z',
  last: '2026-09-12T12:00:00Z',
};
const choices = {
  genres: ['indie rock', 'jazz', 'rock', 'rock argentino', 'tango'],
  artists: [
    { key: 'vera molina', name: 'Vera Molina' },
    { key: 'group:1', name: 'Los Verdes' },
  ],
};
async function mount(props?: { filters?: Filters; archive?: RecordedSpan }) {
  return renderWithQuery(
    <SoundtrackStudio timezone="UTC" revision={2} {...props} />,
    {
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    },
  );
}
it('defaults to real history bounds and sends independent configurable custom dates into a frozen preview', async () => {
  const user = userEvent.setup();
  let payload: SoundtrackOptions | undefined;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/choices') return json(choices);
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
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  await user.clear(start);
  await user.type(start, '2020-01-01');
  await user.clear(end);
  await user.type(end, '2022-12-31');
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  await user.selectOptions(screen.getByLabelText('Rank artists by'), 'events');
  await user.click(screen.getByText('More video options'));
  await user.selectOptions(screen.getByLabelText('Artists shown'), '10');
  await user.clear(screen.getByLabelText('Video length (seconds)'));
  await user.type(screen.getByLabelText('Video length (seconds)'), '30');
  const theme = screen.getByLabelText('Video theme');
  expect(theme).toHaveValue('mixtape');
  await user.selectOptions(theme, 'Phase Shift');
  expect(theme).toHaveValue('phase-shift');
  await user.selectOptions(theme, 'Night Drive');
  await user.click(
    screen.getByRole('button', { name: 'Create video preview' }),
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
  ).toBeEnabled();
});
it('switches the video to Spanish and excludes genres suggested while typing', async () => {
  const user = userEvent.setup();
  let payload: SoundtrackOptions | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/choices') return json(choices);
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
  await user.click(await screen.findByText('More video options'));
  const title = screen.getByLabelText('Video title');
  await user.selectOptions(screen.getByLabelText('Video language'), 'Español');
  expect(title).toHaveValue('Mi banda sonora');
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  await waitFor(() => expect(genres).toBeEnabled());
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
    screen.getByRole('button', { name: 'Create video preview' }),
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
    await screen.findByRole('button', { name: 'Create video preview' }),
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
  job = { ...job, id: 'job-2', status: 'rendering', progress: 0.42 };
  await user.click(screen.getByRole('button', { name: 'Export MP4' }));
  expect(await screen.findByText('Rendering video: 42%')).toBeInTheDocument();
  job = { ...job, status: 'done', progress: 1 };
  await client.invalidateQueries({ queryKey: ['soundtrack-job'] });
  expect(
    await screen.findByRole('link', { name: 'Download MP4' }),
  ).toHaveAttribute('href', '/api/soundtrack/jobs/job-2/download');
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
    await screen.findByRole('button', { name: 'Create video preview' }),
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
  await client.invalidateQueries({ queryKey: ['soundtrack'] });
  await waitFor(() =>
    expect(screen.getByLabelText('Video ends')).toHaveValue('2026-10-01'),
  );
  await user.click(
    screen.getByRole('button', { name: 'Create video preview' }),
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
    screen.getByRole('button', { name: 'Create video preview' }),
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
    screen.getByRole('button', { name: 'Create video preview' }),
  );
  await waitFor(() => expect(resolvePreview).not.toBeNull());
  expect(
    screen.getByRole('button', { name: 'Create video preview' }),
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
    await screen.findByRole('button', { name: 'Create video preview' }),
  ).toBeInTheDocument();
  failBounds = true;
  await client.refetchQueries({ queryKey: ['soundtrack'] });
  await waitFor(() =>
    expect(
      client.getQueryCache().findAll({ queryKey: ['soundtrack'] })[0]?.state
        .status,
    ).toBe('error'),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Couldn't (load|refresh) your listening period/),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Create video preview' }),
  ).toBeInTheDocument();
});

it('keeps Refresh video status available alongside a job error or an action error', async () => {
  const user = userEvent.setup();
  let job: {
    id: string;
    preview_id: string;
    status: 'rendering' | 'done' | 'failed' | 'cancelled';
    progress: number;
    error: string | null;
    expires_at: string;
  } = {
    id: 'old',
    preview_id: 'previous',
    status: 'rendering',
    progress: 0.3,
    error: 'Renderer warning.',
    expires_at: '2099-01-01',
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

  // Trigger a live status check failure while rendering: both job error and status retry render.
  expect(await screen.findByText('Renderer warning.')).toBeInTheDocument();
  await client.refetchQueries({ queryKey: ['soundtrack-job'] });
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

it('collapses secondary options behind More video options, renders a single primary preview button, and keeps the empty placeholder non-interactive', async () => {
  const user = userEvent.setup();
  let resolvePreview: (() => void) | null = null;
  let payload: SoundtrackOptions | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      payload = JSON.parse(init!.body as string);
      await new Promise<void>((resolve) => {
        resolvePreview = resolve;
      });
      return json({
        id: 'preview-placeholder',
        expires_at: '2099-01-01',
        data: { options: payload, revision: 2 },
      });
    }),
  );
  const { container } = await mount();
  const formButton = await screen.findByRole('button', {
    name: 'Create video preview',
  });
  const placeholder = container.querySelector('.soundtrack-placeholder');
  expect(placeholder).not.toBeNull();
  expect(within(placeholder as HTMLElement).queryByRole('button')).toBeNull();
  expect(placeholder).toHaveTextContent(
    'Choose your period and click Create video preview to watch the race.',
  );
  const details = container.querySelector('details.soundtrack-more');
  expect(details).not.toBeNull();
  expect(details).not.toHaveAttribute('open');
  expect(
    screen.getAllByRole('button', { name: /Create (video )?preview/ }),
  ).toHaveLength(1);
  expect(formButton).toHaveClass('ui-button', 'is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);
  expect(
    screen.queryByRole('button', { name: 'Update video preview' }),
  ).not.toBeInTheDocument();

  const clickPromise = user.click(formButton);
  await waitFor(() => expect(resolvePreview).not.toBeNull());
  expect(formButton).toBeDisabled();
  resolvePreview!();
  await clickPromise;

  expect(
    await screen.findByText(`Preview: ${bounds.from} to ${bounds.to}`),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Create video preview' }),
  ).not.toBeInTheDocument();
  const updateButton = screen.getByRole('button', {
    name: 'Update video preview',
  });
  const exportButton = screen.getByRole('button', { name: 'Export MP4' });
  expect(updateButton).toBeEnabled();
  expect(updateButton).toHaveClass('ui-button');
  expect(updateButton).not.toHaveClass('is-primary');
  expect(exportButton).toHaveClass('ui-button', 'is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);
  expect(payload).toMatchObject({
    period: 'full',
    from: bounds.from,
    to: bounds.to,
  });
});

it('shows per-field inline validation errors, keeps preview button clickable, clears date errors on Full history, and keeps More video options open for collapsed errors', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      return json({ jobs: [] });
    }),
  );
  const { container } = await mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  const fullHistory = screen.getByRole('button', { name: 'Full history' });
  const customDates = screen.getByRole('button', { name: 'Custom dates' });
  const formButton = screen.getByRole('button', {
    name: 'Create video preview',
  });
  expect(start).toHaveClass('ui-input');
  expect(end).toHaveClass('ui-input');

  await user.click(customDates);
  await user.clear(start);
  await user.type(start, '2010-01-01');
  await user.tab();
  expect(start).toHaveAttribute('aria-invalid', 'true');
  expect(start).toHaveAccessibleDescription(
    'Choose a start date between Sep 6, 2015 and Sep 12, 2026.',
  );
  expect(formButton).toBeEnabled();
  expect(
    screen.queryByText(/Choose a title, a 15–90 second duration/),
  ).not.toBeInTheDocument();

  await user.clear(start);
  await user.type(start, '2024-01-01');
  await user.clear(end);
  await user.type(end, '2022-01-01');
  await user.tab();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(end).toHaveAccessibleDescription(
    'End date must be on or after the start date.',
  );

  // Re-checking Full history disables date fields and clears stale errors.
  await user.click(fullHistory);
  expect(start).toBeDisabled();
  expect(end).toBeDisabled();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).not.toHaveAttribute('aria-invalid');
  expect(formButton).toBeEnabled();

  // Collapsed fields validate inline and keep More video options open.
  const summary = screen.getByText('More video options');
  const details = container.querySelector(
    'details.soundtrack-more',
  ) as HTMLDetailsElement;
  await user.click(summary);
  expect(details.open).toBe(true);

  const lengthInput = screen.getByLabelText('Video length (seconds)');
  await user.clear(lengthInput);
  await user.type(lengthInput, '10');
  await user.tab();
  expect(lengthInput).toHaveAttribute('aria-invalid', 'true');
  expect(lengthInput).toHaveAccessibleDescription(
    'Choose a duration between 15 and 90 seconds.',
  );
  expect(formButton).toBeEnabled();

  // Attempting to collapse while a secondary field is invalid keeps it open.
  await user.click(summary);
  expect(details.open).toBe(true);

  await user.clear(lengthInput);
  await user.type(lengthInput, '30');
  expect(lengthInput).not.toHaveAttribute('aria-invalid');

  const titleInput = screen.getByLabelText('Video title');
  await user.clear(titleInput);
  await user.tab();
  expect(titleInput).toHaveAttribute('aria-invalid', 'true');
  expect(titleInput).toHaveAccessibleDescription('Enter a video title.');
  expect(formButton).toBeEnabled();

  await user.type(titleInput, 'My race');
  expect(titleInput).not.toHaveAttribute('aria-invalid');
  expect(formButton).toBeEnabled();
});

it('supports arrow, Home, End, Enter, Escape, blur, and outside-click dismissal in exclusion comboboxes', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/choices') return json(choices);
      return json({ jobs: [] });
    }),
  );
  await mount();
  await user.click(await screen.findByText('More video options'));
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  await waitFor(() => expect(genres).toBeEnabled());

  await user.type(genres, 'ro');
  expect(genres).toHaveAttribute('aria-expanded', 'true');
  const listbox = screen.getByRole('listbox', { name: 'Matching genres' });
  const options = within(listbox).getAllByRole('option');
  expect(options.map((option) => option.textContent)).toEqual([
    'rock',
    'rock argentino',
    'indie rock',
  ]);

  await user.keyboard('{ArrowDown}');
  expect(options[0]).toHaveAttribute('aria-selected', 'true');
  expect(options[1]).toHaveAttribute('aria-selected', 'false');
  expect(genres).toHaveAttribute('aria-activedescendant', options[0].id);

  await user.keyboard('{ArrowDown}');
  expect(options[1]).toHaveAttribute('aria-selected', 'true');
  expect(genres).toHaveAttribute('aria-activedescendant', options[1].id);

  await user.keyboard('{End}');
  expect(options[2]).toHaveAttribute('aria-selected', 'true');
  expect(genres).toHaveAttribute('aria-activedescendant', options[2].id);

  await user.keyboard('{Home}');
  expect(options[0]).toHaveAttribute('aria-selected', 'true');
  expect(genres).toHaveAttribute('aria-activedescendant', options[0].id);

  await user.keyboard('{ArrowUp}');
  expect(options[2]).toHaveAttribute('aria-selected', 'true');
  expect(genres).toHaveAttribute('aria-activedescendant', options[2].id);

  await user.keyboard('{Enter}');
  expect(
    screen.getByRole('button', { name: 'Stop excluding indie rock' }),
  ).toBeInTheDocument();
  expect(genres).toHaveValue('');
  expect(genres).toHaveAttribute('aria-expanded', 'false');
  expect(genres).not.toHaveAttribute('aria-activedescendant');

  // Escape closes the listbox while keeping the typed query; ArrowDown reopens.
  await user.type(genres, 'ro');
  expect(genres).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard('{Escape}');
  expect(genres).toHaveAttribute('aria-expanded', 'false');
  expect(genres).toHaveValue('ro');

  await user.keyboard('{ArrowDown}');
  expect(genres).toHaveAttribute('aria-expanded', 'true');

  // Outside click dismisses the listbox.
  await user.click(screen.getByRole('button', { name: 'Full history' }));
  expect(genres).toHaveAttribute('aria-expanded', 'false');

  // Typing a query with no matches keeps the listbox closed and status visible.
  await user.clear(genres);
  await user.type(genres, 'polka');
  expect(genres).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.queryByRole('listbox', { name: 'Matching genres' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText('No matching genre in your archive.'),
  ).toBeInTheDocument();
});

it('keeps field errors quiet while typing and shows them politely once the field is left', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      return json({ jobs: [] });
    }),
  );
  const { container } = await mount();
  const formButton = await screen.findByRole('button', {
    name: 'Create video preview',
  });
  await user.click(screen.getByText('More video options'));
  const lengthInput = screen.getByLabelText('Video length (seconds)');

  // Clearing the length to retype it leaves the field empty and neither shows nor announces an error.
  await user.clear(lengthInput);
  expect(lengthInput).toHaveDisplayValue('');
  await user.type(lengthInput, '3');
  expect(
    screen.queryByText('Choose a duration between 15 and 90 seconds.'),
  ).not.toBeInTheDocument();
  expect(lengthInput).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  // Preview button stays clickable so submit can surface validation errors.
  expect(formButton).toBeEnabled();

  // Leaving the field reveals the error through a polite live region.
  await user.tab();
  const message = screen.getByText(
    'Choose a duration between 15 and 90 seconds.',
  );
  expect(message).toHaveAttribute('aria-live', 'polite');
  expect(lengthInput).toHaveAttribute('aria-invalid', 'true');
  expect(lengthInput).toHaveAccessibleDescription(message.textContent!);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  const details = container.querySelector(
    'details.soundtrack-more',
  ) as HTMLDetailsElement;
  await user.click(screen.getByText('More video options'));
  expect(details.open).toBe(true);

  await user.type(lengthInput, '0');
  expect(message).not.toBeInTheDocument();
  expect(formButton).toBeEnabled();

  // The same holds for the custom dates.
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  const start = screen.getByLabelText('Video starts');
  await user.clear(start);
  expect(screen.queryByText('Choose a start date.')).not.toBeInTheDocument();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(formButton).toBeEnabled();
  await user.tab();
  expect(screen.getByText('Choose a start date.')).toHaveAttribute(
    'aria-live',
    'polite',
  );
  expect(start).toHaveAttribute('aria-invalid', 'true');
});

it('keeps exclusion options out of the tab order so Tab leaves the combobox and closes its list', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/choices') return json(choices);
      return json({ jobs: [] });
    }),
  );
  await mount();
  await user.click(await screen.findByText('More video options'));
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  const artists = screen.getByRole('combobox', { name: 'Exclude artists' });
  await waitFor(() => expect(genres).toBeEnabled());

  await user.type(genres, 'ro');
  await user.keyboard('{ArrowDown}');
  const listbox = screen.getByRole('listbox', { name: 'Matching genres' });
  expect(genres).toHaveAttribute('aria-expanded', 'true');

  await user.tab();
  expect(listbox).not.toContainElement(document.activeElement as HTMLElement);
  expect(artists).toHaveFocus();
  expect(genres).toHaveAttribute('aria-expanded', 'false');
  expect(genres).not.toHaveAttribute('aria-activedescendant');

  // Shift+Tab back, reopen, and Escape closes the list from the input.
  await user.tab({ shift: true });
  expect(genres).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(genres).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard('{Escape}');
  expect(genres).toHaveAttribute('aria-expanded', 'false');
  expect(genres).toHaveFocus();
  // Options are reachable only from the input's arrow keys.
  await user.keyboard('{ArrowDown}');
  for (const option of within(listbox).getAllByRole('button')) {
    expect(option).toHaveAttribute('tabindex', '-1');
  }
});

it('surfaces inline errors, focuses the first invalid field, and resets attempted on valid submit', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/choices') return json(choices);
    if (url === '/api/soundtrack/jobs' && !init?.method)
      return json({ jobs: [] });
    return json({
      id: 'preview-valid',
      expires_at: '2099-01-01',
      data: { options: JSON.parse(init!.body as string), revision: 2 },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  await mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  const formButton = screen.getByRole('button', {
    name: 'Create video preview',
  });

  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  await user.clear(start);
  await user.type(start, '2010-01-01');

  // Clicking the form button before blurring surfaces the error and focuses Video starts.
  await user.click(formButton);
  expect(start).toHaveAttribute('aria-invalid', 'true');
  expect(start).toHaveAccessibleDescription(
    'Choose a start date between Sep 6, 2015 and Sep 12, 2026.',
  );
  expect(start).toHaveFocus();
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/soundtrack/previews'),
  ).toHaveLength(0);

  // Fixing Video starts while inverting the range focuses Video ends on submit.
  await user.clear(start);
  await user.type(start, '2024-01-01');
  await user.clear(end);
  await user.type(end, '2022-01-01');
  await user.click(formButton);
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(end).toHaveAccessibleDescription(
    'End date must be on or after the start date.',
  );
  expect(end).toHaveFocus();
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/soundtrack/previews'),
  ).toHaveLength(0);

  // Starting a valid preview request resets attempted so untouched fields stay quiet while typing.
  await user.clear(end);
  await user.type(end, '2025-01-01');
  await user.click(formButton);
  expect(
    await screen.findByText('Preview: 2024-01-01 to 2025-01-01'),
  ).toBeInTheDocument();
  await user.click(screen.getByText('More video options'));
  const titleInput = screen.getByLabelText('Video title');
  await user.clear(titleInput);
  expect(titleInput).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByText('Enter a video title.')).not.toBeInTheDocument();
});

it('auto-expands More video options and focuses the first invalid collapsed field on submit', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    return json({ jobs: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  const { container } = await mount();
  const formButton = await screen.findByRole('button', {
    name: 'Create video preview',
  });
  const details = container.querySelector(
    'details.soundtrack-more',
  ) as HTMLDetailsElement;

  // Open options, enter an invalid duration, then collapse before blurring.
  await user.click(screen.getByText('More video options'));
  const lengthInput = screen.getByLabelText('Video length (seconds)');
  await user.clear(lengthInput);
  await user.type(lengthInput, '10');
  details.open = false;

  await user.click(formButton);
  expect(details.open).toBe(true);
  expect(lengthInput).toHaveAttribute('aria-invalid', 'true');
  expect(lengthInput).toHaveAccessibleDescription(
    'Choose a duration between 15 and 90 seconds.',
  );
  expect(lengthInput).toHaveFocus();

  // Fix duration, clear title, collapse, and submit to focus Video title.
  await user.clear(lengthInput);
  await user.type(lengthInput, '45');
  const titleInput = screen.getByLabelText('Video title');
  await user.clear(titleInput);
  details.open = false;

  await user.click(formButton);
  expect(details.open).toBe(true);
  expect(titleInput).toHaveAttribute('aria-invalid', 'true');
  expect(titleInput).toHaveAccessibleDescription('Enter a video title.');
  expect(titleInput).toHaveFocus();
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/soundtrack/previews'),
  ).toHaveLength(0);
});

it('rejects decimal durations inline, focuses the field, and disables Export MP4 until valid', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/soundtrack?')) return json(bounds);
    if (url === '/api/soundtrack/jobs' && !init?.method)
      return json({ jobs: [] });
    if (url === '/api/soundtrack/previews') {
      return json({
        id: 'preview-decimal',
        expires_at: '2099-01-01',
        data: { options: JSON.parse(init!.body as string), revision: 2 },
      });
    }
    return json({});
  });
  vi.stubGlobal('fetch', fetcher);
  await mount();

  await user.click(
    await screen.findByRole('button', { name: 'Create video preview' }),
  );
  expect(
    await screen.findByText(`Preview: ${bounds.from} to ${bounds.to}`),
  ).toBeInTheDocument();
  const exportButton = screen.getByRole('button', { name: 'Export MP4' });
  expect(exportButton).toBeEnabled();

  await user.click(screen.getByText('More video options'));
  const lengthInput = screen.getByLabelText('Video length (seconds)');
  expect(lengthInput).toHaveAttribute('inputmode', 'numeric');

  // Clearing the duration keeps the input empty and disables Export MP4.
  await user.clear(lengthInput);
  expect(lengthInput).toHaveDisplayValue('');
  expect(exportButton).toBeDisabled();

  // Typing a decimal duration stays quiet until submit and keeps Export MP4 disabled.
  await user.type(lengthInput, '30.5');
  expect(lengthInput).toHaveDisplayValue('30.5');
  expect(lengthInput).not.toHaveAttribute('aria-invalid');
  expect(exportButton).toBeDisabled();

  // Submitting blocks POST /api/soundtrack/previews, surfaces the whole-number error, and focuses the field.
  await user.click(
    screen.getByRole('button', { name: 'Update video preview' }),
  );
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/soundtrack/previews'),
  ).toHaveLength(1);
  expect(lengthInput).toHaveAttribute('aria-invalid', 'true');
  expect(lengthInput).toHaveAccessibleDescription(
    'Enter a whole number of seconds between 15 and 90.',
  );
  expect(lengthInput).toHaveFocus();
  expect(exportButton).toBeDisabled();

  // Entering the active preview's whole-number duration clears the error and re-enables export.
  await user.clear(lengthInput);
  await user.type(lengthInput, '45');
  expect(lengthInput).toHaveDisplayValue('45');
  expect(lengthInput).not.toHaveAttribute('aria-invalid');
  expect(exportButton).toBeEnabled();

  // Leading zeros parse cleanly without snapping the draft value mid-edit.
  fireEvent.change(lengthInput, { target: { value: '045' } });
  expect(lengthInput).toHaveDisplayValue('045');
  expect(lengthInput).not.toHaveAttribute('aria-invalid');
  expect(exportButton).toBeEnabled();
});

it('surfaces the inverted date range error on Video ends once Video starts was left', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      return json({ jobs: [] });
    }),
  );
  await mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');

  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  await user.clear(start);
  await user.type(start, '2024-01-01');
  // Leaving Video starts while the span is still valid shows nothing.
  await user.tab();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).toHaveFocus();
  expect(end).not.toHaveAttribute('aria-invalid');

  // An end before the start is flagged on Video ends while it is still being
  // edited, because Video starts was already left.
  await user.clear(end);
  await user.type(end, '2022-01-01');
  expect(end).toHaveFocus();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(end).toHaveAccessibleDescription(
    'End date must be on or after the start date.',
  );
});

it('registers /api/soundtrack as catalog-independent and /api/soundtrack/choices as catalog-dependent, stops idle polling, and refreshes on revision or catalog_revision changes', async () => {
  vi.useFakeTimers();
  expect(queryPolicy('soundtrack')).toEqual({
    paths: ['/api/soundtrack'],
    catalog: false,
    clock: 'ignore-period',
  });
  expect(queryPolicy('soundtrack-choices')).toEqual({
    paths: ['/api/soundtrack/choices'],
    catalog: true,
    clock: 'ignore-period',
  });
  expect(queryPolicy('soundtrack-bounds')).toBeUndefined();

  let currentBounds = { ...bounds };
  let currentChoices = { ...choices };
  let currentStamp = {
    revision: 2,
    catalog_revision: 1,
    version: 'redis-v1',
    instance: 'server-a',
    day: '2026-09-12',
  };
  let soundtrackCalls = 0;
  let choicesCalls = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/analytics/revision')) return json(currentStamp);
      if (url.startsWith('/api/soundtrack?')) {
        soundtrackCalls++;
        return new Response(JSON.stringify(currentBounds), {
          status: 200,
          headers: {
            'X-Analytics-Revision': String(currentStamp.revision),
            'X-Analytics-Instance': currentStamp.instance,
            'X-Analytics-Version': currentStamp.version,
            'X-Analytics-Bytes': String(JSON.stringify(currentBounds).length),
          },
        });
      }
      if (url === '/api/soundtrack/choices') {
        choicesCalls++;
        return new Response(JSON.stringify(currentChoices), {
          status: 200,
          headers: {
            'X-Analytics-Revision': String(currentStamp.revision),
            'X-Analytics-Catalog-Revision': String(
              currentStamp.catalog_revision,
            ),
            'X-Analytics-Instance': currentStamp.instance,
            'X-Analytics-Version': currentStamp.version,
            'X-Analytics-Bytes': String(JSON.stringify(currentChoices).length),
          },
        });
      }
      if (url === '/api/soundtrack/jobs') return json({ jobs: [] });
      return json({});
    }),
  );

  const client = createQueryClient();
  const stop = installAnalyticsFreshness(client);
  try {
    await api('/api/analytics/revision?timezone=UTC');
    renderWithQuery(
      <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
      client,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(0);
    expect(
      client.getQueryCache().findAll({ queryKey: ['soundtrack-bounds'] }),
    ).toHaveLength(0);
    expect(
      client.getQueryCache().findAll({ queryKey: ['soundtrack', 'UTC'] }),
    ).toHaveLength(1);
    expect(client.getQueryDefaults(['soundtrack'])).toMatchObject({
      staleTime: Infinity,
      gcTime: 300000,
    });
    expect(client.getQueryDefaults(['soundtrack-choices'])).toMatchObject({
      staleTime: Infinity,
      gcTime: 300000,
    });
    expect(screen.getByLabelText('Video ends')).toHaveValue('2026-09-12');

    // Advancing 10 minutes (and a full hour) while idle with an unchanged revision
    // triggers zero additional /api/soundtrack or /api/soundtrack/choices requests.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    });
    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50 * 60 * 1000);
    });
    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(0);

    // Incrementing catalog_revision while collapsed causes zero /api/soundtrack or /api/soundtrack/choices refetches.
    currentStamp = { ...currentStamp, catalog_revision: 2 };
    await act(async () => {
      await api('/api/analytics/revision?timezone=UTC');
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(0);

    // Expanding More video options fetches /api/soundtrack/choices once.
    fireEvent.click(screen.getByText('More video options'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(1);

    // Incrementing catalog_revision while open refreshes ONLY /api/soundtrack/choices.
    currentStamp = { ...currentStamp, catalog_revision: 3 };
    currentChoices = {
      genres: [...currentChoices.genres, 'synthwave'],
      artists: [
        ...currentChoices.artists,
        { key: 'new-artist', name: 'New Artist' },
      ],
    };
    await act(async () => {
      await api('/api/analytics/revision?timezone=UTC');
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(soundtrackCalls).toBe(1);
    expect(choicesCalls).toBe(2);
    expect(
      client.getQueryData<typeof choices>(['soundtrack-choices'])?.genres,
    ).toContain('synthwave');
    expect(
      client.getQueryData<typeof choices>(['soundtrack-choices'])?.artists,
    ).toContainEqual({ key: 'new-artist', name: 'New Artist' });

    // Incrementing archive revision invalidates both ['soundtrack', 'UTC'] and ['soundtrack-choices'].
    currentStamp = { ...currentStamp, revision: 3 };
    currentBounds = { ...currentBounds, revision: 3, to: '2026-10-05' };
    await act(async () => {
      await api('/api/analytics/revision?timezone=UTC');
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(soundtrackCalls).toBe(2);
    expect(choicesCalls).toBe(3);
    expect(screen.getByLabelText('Video ends')).toHaveValue('2026-10-05');
  } finally {
    stop();
  }
});

it('gates job and status queries while hidden on window focus and timers, and resumes when active again', async () => {
  vi.useFakeTimers();
  let jobStatus = {
    id: 'job-1',
    preview_id: 'preview-1',
    status: 'rendering',
    progress: 0.25,
    error: null,
    expires_at: '2099-01-01',
  };
  let jobsCalls = 0;
  let statusCalls = 0;
  let soundtrackCalls = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) {
        soundtrackCalls++;
        return json(bounds);
      }
      if (url === '/api/soundtrack/jobs') {
        jobsCalls++;
        return json({ jobs: [jobStatus] });
      }
      if (url === '/api/soundtrack/jobs/job-1') {
        statusCalls++;
        return json(jobStatus);
      }
      return json({});
    }),
  );

  const client = createQueryClient();
  const stop = installAnalyticsFreshness(client);
  try {
    const { rerender } = renderWithQuery(
      <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
      client,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(soundtrackCalls).toBe(1);
    expect(jobsCalls).toBe(1);
    expect(statusCalls).toBe(0);

    // While active and rendering, 1-second status polling waits 1s before the first check.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusCalls).toBe(1);

    // Hide the studio (active={false}) as Favorites does on tab switch.
    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={false} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    const jobsBeforeHidden = jobsCalls;
    const statusBeforeHidden = statusCalls;
    const soundtrackBeforeHidden = soundtrackCalls;

    // 10 window focus events and 10 seconds of timer ticks emit zero requests while hidden.
    for (let i = 0; i < 10; i++) {
      await act(async () => {
        focusManager.setFocused(false);
        window.dispatchEvent(new Event('focus'));
        focusManager.setFocused(true);
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    expect(jobsCalls).toBe(jobsBeforeHidden);
    expect(statusCalls).toBe(statusBeforeHidden);
    expect(soundtrackCalls).toBe(soundtrackBeforeHidden);

    // Returning to the Video tab (active={true}) immediately resumes status updates and polling.
    jobStatus = { ...jobStatus, progress: 0.75 };
    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={true} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(statusCalls).toBeGreaterThan(statusBeforeHidden);
    expect(screen.getByText('Rendering video: 75%')).toBeInTheDocument();

    const statusAfterReturn = statusCalls;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(statusCalls).toBeGreaterThan(statusAfterReturn);
  } finally {
    stop();
  }
});

it('emits zero /api/soundtrack/jobs requests on focus when hidden with no active job', async () => {
  vi.useFakeTimers();
  let jobsCalls = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs') {
        jobsCalls++;
        return json({ jobs: [] });
      }
      return json({});
    }),
  );

  const client = createQueryClient();
  const stop = installAnalyticsFreshness(client);
  try {
    const { rerender } = renderWithQuery(
      <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
      client,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(jobsCalls).toBe(1);

    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={false} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        focusManager.setFocused(false);
        window.dispatchEvent(new Event('focus'));
        focusManager.setFocused(true);
        await vi.advanceTimersByTimeAsync(100);
      });
    }
    expect(jobsCalls).toBe(1);

    // Flipping active back to true refreshes recent exports.
    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={true} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(jobsCalls).toBe(2);
  } finally {
    stop();
  }
});

it('gates collapsed exclusion pickers and avoids re-lowercasing or resorting during ArrowDown navigation', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/choices') return json(choices);
      return json({ jobs: [] });
    }),
  );
  const { container } = await mount();
  await screen.findByLabelText('Video starts');

  // While details.soundtrack-more is collapsed, zero exclusion comboboxes are mounted.
  expect(container.querySelectorAll('input[role="combobox"]')).toHaveLength(0);
  expect(
    screen.queryByRole('combobox', { name: 'Exclude genres' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('combobox', { name: 'Exclude artists' }),
  ).not.toBeInTheDocument();

  // Unrelated studio control updates keep exclusion comboboxes unmounted while collapsed.
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  await user.selectOptions(screen.getByLabelText('Rank artists by'), 'events');
  expect(container.querySelectorAll('input[role="combobox"]')).toHaveLength(0);

  // Expanding More video options mounts both exclusion pickers.
  await user.click(screen.getByText('More video options'));
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  expect(
    screen.getByRole('combobox', { name: 'Exclude artists' }),
  ).toBeInTheDocument();
  expect(container.querySelectorAll('input[role="combobox"]')).toHaveLength(2);
  await waitFor(() => expect(genres).toBeEnabled());

  await user.type(genres, 'ro');
  const listbox = screen.getByRole('listbox', { name: 'Matching genres' });
  const options = within(listbox).getAllByRole('option');
  expect(options.map((option) => option.textContent)).toEqual([
    'rock',
    'rock argentino',
    'indie rock',
  ]);

  // Navigating with ArrowDown / ArrowUp must not rerun toLocaleLowerCase or sort.
  const lowerSpy = vi.spyOn(String.prototype, 'toLocaleLowerCase');
  const sortSpy = vi.spyOn(Array.prototype, 'sort');
  try {
    fireEvent.keyDown(genres, { key: 'ArrowDown' });
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(genres).toHaveAttribute('aria-activedescendant', options[0].id);

    fireEvent.keyDown(genres, { key: 'ArrowDown' });
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(genres).toHaveAttribute('aria-activedescendant', options[1].id);

    fireEvent.keyDown(genres, { key: 'ArrowUp' });
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(genres).toHaveAttribute('aria-activedescendant', options[0].id);

    expect(lowerSpy).not.toHaveBeenCalled();
    expect(sortSpy).not.toHaveBeenCalled();
  } finally {
    lowerSpy.mockRestore();
    sortSpy.mockRestore();
  }

  // Selecting an exclusion, collapsing, and reopening unmounts while collapsed
  // and preserves the excluded chip on reopen.
  await user.keyboard('{Enter}');
  expect(
    screen.getByRole('button', { name: 'Stop excluding rock' }),
  ).toBeInTheDocument();

  await user.click(screen.getByText('More video options'));
  expect(container.querySelectorAll('input[role="combobox"]')).toHaveLength(0);

  await user.click(screen.getByText('More video options'));
  expect(container.querySelectorAll('input[role="combobox"]')).toHaveLength(2);
  expect(
    screen.getByRole('button', { name: 'Stop excluding rock' }),
  ).toBeInTheDocument();
});

it('shows inline override badge and summary text on More video options and resets secondary options to defaults', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/choices') return json(choices);
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      return json({
        id: 'preview',
        expires_at: '2099-01-01',
        data: { options: JSON.parse(init!.body as string), revision: 2 },
      });
    }),
  );
  const { container } = await mount();
  await screen.findByLabelText('Video starts');

  const summary = container.querySelector('summary.soundtrack-more-summary')!;
  expect(summary).toHaveTextContent('More video options');
  expect(summary).toHaveTextContent(
    'Artists, length, theme, language, title, exclusions',
  );
  expect(summary.querySelector('.ui-disclosure-badge')).toBeNull();
  expect(within(summary as HTMLElement).queryByRole('button')).toBeNull();

  // Change a primary form field outside the disclosure; it must not trigger the badge.
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  expect(summary.querySelector('.ui-disclosure-badge')).toBeNull();

  // Expand More video options; Reset to defaults is hidden when no overrides are active.
  await user.click(screen.getByText('More video options'));
  expect(
    screen.queryByRole('button', { name: 'Reset to defaults' }),
  ).not.toBeInTheDocument();

  // Apply overrides: Top 5, 30s, and 2 excluded genres.
  await user.selectOptions(screen.getByLabelText('Artists shown'), '5');
  const duration = screen.getByLabelText('Video length (seconds)');
  await user.clear(duration);
  await user.type(duration, '30');
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  await waitFor(() => expect(genres).toBeEnabled());
  await user.type(genres, 'jazz{Enter}');
  await user.type(genres, 'tango{Enter}');

  // Collapse and inspect badge + summary.
  await user.click(screen.getByText('More video options'));
  expect(summary.querySelector('.ui-disclosure-badge')).toHaveTextContent(
    '3 changed',
  );
  expect(summary).toHaveTextContent('Top 5 · 30s · 2 genres excluded');
  expect(summary).not.toHaveTextContent(
    'Artists, length, theme, language, title, exclusions',
  );

  // Re-open and test theme, language (auto-title should not double-count), custom title, and artist exclusion.
  await user.click(screen.getByText('More video options'));
  await user.selectOptions(screen.getByLabelText('Video theme'), 'Night Drive');
  await user.selectOptions(screen.getByLabelText('Video language'), 'Español');
  expect(summary.querySelector('.ui-disclosure-badge')).toHaveTextContent(
    '5 changed',
  );
  expect(summary).toHaveTextContent(
    'Top 5 · 30s · Night Drive · Español · 2 genres excluded',
  );

  const title = screen.getByLabelText('Video title');
  await user.clear(title);
  await user.type(title, 'Summer mix');
  const artists = screen.getByRole('combobox', { name: 'Exclude artists' });
  await user.type(artists, 'Vera');
  await user.click(screen.getByRole('button', { name: 'Vera Molina' }));
  expect(summary.querySelector('.ui-disclosure-badge')).toHaveTextContent(
    '7 changed',
  );
  expect(summary).toHaveTextContent(
    'Top 5 · 30s · Night Drive · Español · Custom title · 2 genres excluded · 1 artist excluded',
  );

  // Reset to defaults via keyboard restores all 7 secondary fields, clears badge,
  // moves focus to the summary, keeps the panel open, and preserves primary fields.
  const details = container.querySelector(
    'details.soundtrack-more',
  ) as HTMLDetailsElement;
  const resetButton = screen.getByRole('button', { name: 'Reset to defaults' });
  act(() => {
    resetButton.focus();
  });
  expect(resetButton).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(summary).toHaveFocus();
  expect(details.open).toBe(true);
  expect(summary.querySelector('.ui-disclosure-badge')).toBeNull();
  expect(summary).toHaveTextContent(
    'Artists, length, theme, language, title, exclusions',
  );
  expect(
    screen.queryByRole('button', { name: 'Reset to defaults' }),
  ).not.toBeInTheDocument();
  expect(screen.getByLabelText('Artists shown')).toHaveValue('7');
  expect(screen.getByLabelText('Video length (seconds)')).toHaveValue(45);
  expect(screen.getByLabelText('Video theme')).toHaveValue('mixtape');
  expect(screen.getByLabelText('Video language')).toHaveValue('en');
  expect(screen.getByLabelText('Video title')).toHaveValue(
    'My changing soundtrack',
  );
  expect(screen.getByLabelText('Ranking window')).toHaveValue('year');
});

it('maintains single primary emphasis across preview, edit, render, and download stages using shared form and button primitives', async () => {
  const user = userEvent.setup();
  let job = {
    id: 'job-emphasis',
    preview_id: 'preview-emphasis',
    status: 'rendering',
    progress: 0.5,
    error: null,
    expires_at: '2099-01-01',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      if (url.endsWith('/previews')) {
        return json({
          id: 'preview-emphasis',
          expires_at: '2099-01-01',
          data: { options: JSON.parse(init!.body as string), revision: 2 },
        });
      }
      if (init?.method === 'DELETE') job = { ...job, status: 'cancelled' };
      return json(job);
    }),
  );

  const { container, client } = await mount();

  // Stage 1: Initial empty state — shared form primitives and single primary CTA.
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  const fullHistory = screen.getByRole('button', { name: 'Full history' });
  expect(fullHistory).toHaveClass('ui-chip');
  expect(fullHistory).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveClass(
    'ui-chip',
  );
  expect(start).toBeDisabled();
  expect(start).toHaveClass('ui-input');
  expect(end).toBeDisabled();
  expect(end).toHaveClass('ui-input');
  expect(screen.getByLabelText('Ranking window')).toHaveClass('ui-input');
  expect(screen.getByLabelText('Rank artists by')).toHaveClass('ui-input');
  expect(container.querySelectorAll('.ui-field').length).toBeGreaterThanOrEqual(
    4,
  );
  const createBtn = screen.getByRole('button', {
    name: 'Create video preview',
  });
  expect(createBtn).toHaveClass('ui-button', 'is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Stage 2: Preview loaded and in sync — Export MP4 is sole primary, Update demotes to secondary.
  await user.click(createBtn);
  const exportBtn = await screen.findByRole('button', { name: 'Export MP4' });
  const updateBtn = screen.getByRole('button', {
    name: 'Update video preview',
  });
  expect(updateBtn).toHaveClass('ui-button');
  expect(updateBtn).not.toHaveClass('is-primary');
  expect(exportBtn).toBeEnabled();
  expect(exportBtn).toHaveClass('ui-button', 'is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Stage 3: Settings edited — Update video preview promotes back to sole primary, Export demotes to disabled secondary.
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  expect(updateBtn).toHaveClass('ui-button', 'is-primary');
  expect(exportBtn).toBeDisabled();
  expect(exportBtn).toHaveClass('ui-button');
  expect(exportBtn).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Re-sync preview so Export MP4 becomes sole primary again.
  await user.click(updateBtn);
  await waitFor(() => expect(exportBtn).toBeEnabled());
  expect(exportBtn).toHaveClass('ui-button', 'is-primary');
  expect(updateBtn).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Stage 4: Rendering — Cancel video export is destructive; Export and Update are secondary.
  await user.click(exportBtn);
  const cancelBtn = await screen.findByRole('button', {
    name: 'Cancel video export',
  });
  expect(cancelBtn).toHaveClass('ui-button', 'is-destructive');
  expect(exportBtn).toBeDisabled();
  expect(exportBtn).not.toHaveClass('is-primary');
  expect(updateBtn).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(0);

  // Stage 5: Done — Download MP4 ButtonLink is sole primary; Export MP4 demotes to secondary.
  job = { ...job, status: 'done', progress: 1 };
  await client.invalidateQueries({ queryKey: ['soundtrack-job'] });
  const downloadLink = await screen.findByRole('link', {
    name: 'Download MP4',
  });
  expect(downloadLink).toHaveClass('ui-button', 'is-primary');
  expect(exportBtn).not.toHaveClass('is-primary');
  expect(updateBtn).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Editing settings while a download is ready promotes Update video preview and demotes Download MP4.
  await user.selectOptions(screen.getByLabelText('Rank artists by'), 'events');
  expect(updateBtn).toHaveClass('ui-button', 'is-primary');
  expect(downloadLink).toHaveClass('ui-button');
  expect(downloadLink).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);
});

it('promotes Export MP4 as sole primary and keeps prior Download MP4 secondary when a new preview replaces an exported one', async () => {
  const user = userEvent.setup();
  let previewCount = 0;
  let job: {
    id: string;
    preview_id: string;
    status: string;
    progress: number;
    error: string | null;
    expires_at: string;
  } | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      if (url.endsWith('/previews')) {
        previewCount += 1;
        return json({
          id: `preview-${previewCount}`,
          expires_at: '2099-01-01',
          data: { options: JSON.parse(init!.body as string), revision: 2 },
        });
      }
      if (url === '/api/soundtrack/jobs' && init?.method === 'POST') {
        const { preview_id } = JSON.parse(init.body as string) as {
          preview_id: string;
        };
        job = {
          id: 'job-1',
          preview_id,
          status: 'done',
          progress: 1,
          error: null,
          expires_at: '2099-01-01',
        };
        return json(job);
      }
      return json(job);
    }),
  );

  const { container } = await mount();

  // Build preview-1 and finish exporting it.
  await user.click(
    await screen.findByRole('button', { name: 'Create video preview' }),
  );
  const exportBtn = await screen.findByRole('button', { name: 'Export MP4' });
  await user.click(exportBtn);

  const downloadLink = await screen.findByRole('link', {
    name: 'Download MP4',
  });
  expect(downloadLink).toHaveAttribute(
    'href',
    '/api/soundtrack/jobs/job-1/download',
  );
  expect(downloadLink).toHaveClass('ui-button', 'is-primary');
  expect(exportBtn).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);

  // Change settings and build preview-2 with a different id.
  await user.selectOptions(screen.getByLabelText('Rank artists by'), 'events');
  const updateBtn = screen.getByRole('button', {
    name: 'Update video preview',
  });
  await user.click(updateBtn);
  await waitFor(() => expect(exportBtn).toBeEnabled());

  // Export MP4 must be the sole primary action; Download MP4 for preview-1 stays visible as secondary.
  expect(exportBtn).toHaveClass('ui-button', 'is-primary');
  expect(updateBtn).not.toHaveClass('is-primary');
  expect(downloadLink).toBeInTheDocument();
  expect(downloadLink).toHaveAttribute(
    'href',
    '/api/soundtrack/jobs/job-1/download',
  );
  expect(downloadLink).toHaveClass('ui-button');
  expect(downloadLink).not.toHaveClass('is-primary');
  expect(container.querySelectorAll('.ui-button.is-primary')).toHaveLength(1);
});

it('shows an inline Swap button for in-bounds inverted dates and hides it when dates fall outside archive bounds', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      return json({ jobs: [] });
    }),
  );
  await mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');

  await user.click(screen.getByRole('button', { name: 'Custom dates' }));

  // Out-of-archive start date after bounds.to must not display Swap.
  await user.clear(start);
  await user.type(start, '2030-01-01');
  await user.clear(end);
  await user.type(end, '2024-01-01');
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();

  // Out-of-archive end date before bounds.from must not display Swap.
  await user.clear(start);
  await user.type(start, '2024-01-01');
  await user.clear(end);
  await user.type(end, '2010-01-01');
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();

  // Both dates within archive bounds and inverted -> Swap appears between fields.
  await user.clear(end);
  await user.type(end, '2022-01-01');
  await user.tab();
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(end).toHaveAccessibleDescription(
    'End date must be on or after the start date.',
  );

  const swapButton = screen.getByRole('button', { name: 'Swap' });
  expect(
    start.compareDocumentPosition(swapButton) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    swapButton.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  await user.click(swapButton);

  expect(start).toHaveValue('2022-01-01');
  expect(end).toHaveValue('2024-01-01');
  expect(start).toHaveFocus();
  expect(end).not.toHaveAttribute('aria-invalid');
  expect(
    screen.queryByText('End date must be on or after the start date.'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Swap' }),
  ).not.toBeInTheDocument();
});

it('selects calendar years and clamps partial boundary years within soundtrack bounds before submitting a preview', async () => {
  const user = userEvent.setup();
  let payload: SoundtrackOptions | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      if (url === '/api/soundtrack/jobs' && !init?.method)
        return json({ jobs: [] });
      payload = JSON.parse(init!.body as string);
      return json({
        id: 'preview-year',
        expires_at: '2099-01-01',
        data: { options: payload, revision: 2 },
      });
    }),
  );
  await mount({
    archive: {
      first_day: '2015-09-06',
      last_day: '2026-09-12',
      day: '2026-09-12',
    },
  });

  const yearSelect = await screen.findByLabelText('Calendar year');
  const start = screen.getByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  const fullChip = screen.getByRole('button', { name: 'Full history' });
  const customChip = screen.getByRole('button', { name: 'Custom dates' });

  // No saved chapters -> Life chapter select is omitted.
  expect(screen.queryByLabelText('Life chapter')).not.toBeInTheDocument();
  expect(yearSelect).toBeEnabled();
  expect(yearSelect).toHaveValue('');
  expect(fullChip).toHaveAttribute('aria-pressed', 'true');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');

  // Selecting a full recorded calendar year populates and enables both inputs.
  await user.selectOptions(yearSelect, '2024');
  expect(yearSelect).toHaveValue('2024');
  expect(yearSelect).toHaveClass('is-chosen');
  expect(fullChip).toHaveAttribute('aria-pressed', 'false');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
  expect(start).toBeEnabled();
  expect(end).toBeEnabled();
  expect(start).toHaveValue('2024-01-01');
  expect(end).toHaveValue('2024-12-31');

  // Partial first year clamps start date to bounds.from without validation errors.
  await user.selectOptions(yearSelect, '2015');
  expect(yearSelect).toHaveValue('2015');
  expect(start).toHaveValue('2015-09-06');
  expect(end).toHaveValue('2015-12-31');
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).not.toHaveAttribute('aria-invalid');

  // In-progress latest year clamps end date to bounds.to and submits cleanly.
  await user.selectOptions(yearSelect, '2026');
  expect(yearSelect).toHaveValue('2026');
  expect(start).toHaveValue('2026-01-01');
  expect(end).toHaveValue('2026-09-12');
  await user.click(
    screen.getByRole('button', { name: 'Create video preview' }),
  );
  expect(
    await screen.findByText('Preview: 2026-01-01 to 2026-09-12'),
  ).toBeInTheDocument();
  expect(payload).toMatchObject({
    period: 'custom',
    from: '2026-01-01',
    to: '2026-09-12',
  });

  // Clicking Full history restores full bounds, clears year highlight, and disables date fields.
  await user.click(fullChip);
  expect(fullChip).toHaveAttribute('aria-pressed', 'true');
  expect(yearSelect).toHaveValue('');
  expect(yearSelect).not.toHaveClass('is-chosen');
  expect(start).toBeDisabled();
  expect(end).toBeDisabled();
  expect(start).toHaveValue(bounds.from);
  expect(end).toHaveValue(bounds.to);
});

it('orders saved life chapters, clamps chapter dates, and auto-matches manual date edits against chapters and years', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') {
        return json({
          chapters: [
            {
              id: 'early',
              title: 'Early years',
              note: '',
              from_day: '2015-01-01',
              to_day: '2016-06-30',
            },
            {
              id: 'berlin',
              title: 'Berlin residency',
              note: '',
              from_day: '2023-03-01',
              to_day: '2023-11-15',
            },
          ],
        });
      }
      return json({ jobs: [] });
    }),
  );
  await mount();

  const chapterSelect = await screen.findByLabelText('Life chapter');
  const yearSelect = screen.getByLabelText('Calendar year');
  const customChip = screen.getByRole('button', { name: 'Custom dates' });
  const start = screen.getByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');

  // Chapters are ordered newest-first after the disabled placeholder.
  const chapterOptions = within(chapterSelect)
    .getAllByRole('option')
    .map((option) => option.textContent);
  expect(chapterOptions).toEqual([
    'Chapter',
    'Berlin residency',
    'Early years',
  ]);

  // Picking a chapter whose start precedes bounds.from clamps cleanly to bounds.from.
  await user.selectOptions(chapterSelect, 'early');
  expect(chapterSelect).toHaveValue('early');
  expect(chapterSelect).toHaveClass('is-chosen');
  expect(yearSelect).toHaveValue('');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
  expect(start).toHaveValue('2015-09-06');
  expect(end).toHaveValue('2016-06-30');

  // Manually editing dates to a non-preset range selects Custom dates and clears chapter highlight.
  await user.clear(end);
  await user.type(end, '2016-07-15');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');
  expect(yearSelect).toHaveValue('');
  expect(customChip).toHaveAttribute('aria-pressed', 'true');

  // Manually typing dates matching a saved chapter re-highlights that chapter.
  await user.clear(start);
  await user.type(start, '2023-03-01');
  await user.clear(end);
  await user.type(end, '2023-11-15');
  expect(chapterSelect).toHaveValue('berlin');
  expect(chapterSelect).toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');

  // Manually typing dates matching a calendar year re-highlights that year.
  await user.clear(start);
  await user.type(start, '2024-01-01');
  await user.clear(end);
  await user.type(end, '2024-12-31');
  expect(chapterSelect).toHaveValue('');
  expect(yearSelect).toHaveValue('2024');
  expect(yearSelect).toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
});

it('shows Use dashboard period only for narrowed filters, copies the range once, and ignores later dashboard filter changes', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      return json({ jobs: [] });
    }),
  );
  const archive: RecordedSpan = {
    first_day: '2015-09-06',
    last_day: '2026-09-12',
    day: '2026-09-12',
  };
  const allHistoryFilters: Filters = {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
  };
  const { rerender } = await mount({ filters: allHistoryFilters, archive });
  await screen.findByLabelText('Video starts');

  // Hidden when dashboard filter is All history.
  expect(
    screen.queryByRole('button', { name: /Use dashboard period/ }),
  ).not.toBeInTheDocument();

  // Shown when dashboard filter narrows to Last 12 months.
  const twelveMonthsFilters: Filters = {
    ...allHistoryFilters,
    range: '12m',
  };
  rerender(
    <SoundtrackStudio
      timezone="UTC"
      revision={2}
      filters={twelveMonthsFilters}
      archive={archive}
    />,
  );
  const shortcut = screen.getByRole('button', {
    name: 'Use dashboard period (Last 12 months)',
  });
  expect(shortcut).toHaveClass('ui-button', 'is-quiet', 'is-compact');
  expect(shortcut).toBeEnabled();
  expect(shortcut).toHaveAttribute('aria-disabled', 'false');

  shortcut.focus();
  expect(shortcut).toHaveFocus();
  await user.keyboard('{Enter}');
  const start = screen.getByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  expect(start).toBeEnabled();
  expect(end).toBeEnabled();
  expect(start).toHaveValue('2025-09-12');
  expect(end).toHaveValue('2026-09-12');
  const appliedShortcut = screen.getByRole('button', {
    name: 'Using dashboard period (Last 12 months)',
  });
  expect(appliedShortcut).toBeEnabled();
  expect(appliedShortcut).toHaveAttribute('aria-disabled', 'true');
  expect(appliedShortcut).toHaveFocus();

  // A second activation while applied is a no-op and keeps focus.
  await user.keyboard('{Enter}');
  expect(appliedShortcut).toHaveFocus();
  expect(appliedShortcut).toHaveAttribute('aria-disabled', 'true');
  expect(start).toHaveValue('2025-09-12');
  expect(end).toHaveValue('2026-09-12');

  // Editing a date input re-enables the shortcut.
  await user.clear(start);
  await user.type(start, '2025-10-01');
  const editedShortcut = screen.getByRole('button', {
    name: 'Use dashboard period (Last 12 months)',
  });
  expect(editedShortcut).toBeEnabled();
  expect(editedShortcut).toHaveAttribute('aria-disabled', 'false');

  // Typing matching dates marks the shortcut as applied again.
  await user.clear(start);
  await user.type(start, '2025-09-12');
  const reappliedByTyping = screen.getByRole('button', {
    name: 'Using dashboard period (Last 12 months)',
  });
  expect(reappliedByTyping).toBeEnabled();
  expect(reappliedByTyping).toHaveAttribute('aria-disabled', 'true');

  // Selecting Full history re-enables the shortcut.
  await user.click(screen.getByRole('button', { name: 'Full history' }));
  const reenabledShortcut = screen.getByRole('button', {
    name: 'Use dashboard period (Last 12 months)',
  });
  expect(reenabledShortcut).toBeEnabled();
  expect(reenabledShortcut).toHaveAttribute('aria-disabled', 'false');

  // Re-apply before changing dashboard filters.
  await user.click(reenabledShortcut);
  const reappliedShortcut = screen.getByRole('button', {
    name: 'Using dashboard period (Last 12 months)',
  });
  expect(reappliedShortcut).toBeEnabled();
  expect(reappliedShortcut).toHaveAttribute('aria-disabled', 'true');

  // Changing the dashboard filter later does NOT overwrite the studio's copied dates,
  // and re-enables the shortcut for the new dashboard period.
  const twentyEightDaysFilters: Filters = {
    ...allHistoryFilters,
    range: '28d',
  };
  rerender(
    <SoundtrackStudio
      timezone="UTC"
      revision={2}
      filters={twentyEightDaysFilters}
      archive={archive}
    />,
  );
  expect(start).toHaveValue('2025-09-12');
  expect(end).toHaveValue('2026-09-12');
  const nextShortcut = screen.getByRole('button', {
    name: 'Use dashboard period (Last 28 days)',
  });
  expect(nextShortcut).toBeEnabled();
  expect(nextShortcut).toHaveAttribute('aria-disabled', 'false');
});

it('keeps the selected life chapter marked when two chapters clamp to the same history dates', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') {
        return json({
          chapters: [
            {
              id: 'early-winter',
              title: 'Winter start',
              note: '',
              from_day: '2015-01-01',
              to_day: '2016-06-30',
            },
            {
              id: 'early-spring',
              title: 'Spring move',
              note: '',
              from_day: '2015-06-01',
              to_day: '2016-06-30',
            },
          ],
        });
      }
      return json({ jobs: [] });
    }),
  );
  await mount();

  const chapterSelect = await screen.findByLabelText('Life chapter');
  const customChip = screen.getByRole('button', { name: 'Custom dates' });
  const start = screen.getByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');

  // Both chapters clamp to 2015-09-06..2016-06-30; Spring move is ordered first, Winter start second.
  const chapterOptions = within(chapterSelect)
    .getAllByRole('option')
    .map((option) => option.textContent);
  expect(chapterOptions).toEqual(['Chapter', 'Spring move', 'Winter start']);

  // Selecting the second chapter must keep the second chapter marked.
  await user.selectOptions(chapterSelect, 'early-winter');
  expect(chapterSelect).toHaveValue('early-winter');
  expect(chapterSelect).toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
  expect(start).toHaveValue('2015-09-06');
  expect(end).toHaveValue('2016-06-30');

  // Changing an unrelated setting preserves the chosen chapter while dates match.
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  expect(chapterSelect).toHaveValue('early-winter');
  expect(chapterSelect).toHaveClass('is-chosen');

  // Switching to the first colliding chapter selects it cleanly.
  await user.selectOptions(chapterSelect, 'early-spring');
  expect(chapterSelect).toHaveValue('early-spring');
  expect(chapterSelect).toHaveClass('is-chosen');

  // Switching back to the second chapter keeps it marked until dates diverge.
  await user.selectOptions(chapterSelect, 'early-winter');
  expect(chapterSelect).toHaveValue('early-winter');

  await user.clear(end);
  await user.type(end, '2016-07-15');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'true');
});

it('keeps the chosen calendar year or life chapter marked when both share the same dates', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') {
        return json({
          chapters: [
            {
              id: 'year-2024',
              title: 'Gap year',
              note: '',
              from_day: '2024-01-01',
              to_day: '2024-12-31',
            },
          ],
        });
      }
      return json({ jobs: [] });
    }),
  );
  await mount();

  const yearSelect = await screen.findByLabelText('Calendar year');
  const chapterSelect = await screen.findByLabelText('Life chapter');
  const customChip = screen.getByRole('button', { name: 'Custom dates' });
  const start = screen.getByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');

  // Selecting the calendar year keeps the year marked instead of switching to the matching chapter.
  await user.selectOptions(yearSelect, '2024');
  expect(yearSelect).toHaveValue('2024');
  expect(yearSelect).toHaveClass('is-chosen');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
  expect(start).toHaveValue('2024-01-01');
  expect(end).toHaveValue('2024-12-31');

  // Changing an unrelated setting preserves the chosen year while the dates still match.
  await user.selectOptions(screen.getByLabelText('Ranking window'), 'year');
  expect(yearSelect).toHaveValue('2024');
  expect(yearSelect).toHaveClass('is-chosen');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');

  // Alternately selecting the chapter marks the chapter and clears the year selection.
  await user.selectOptions(chapterSelect, 'year-2024');
  expect(chapterSelect).toHaveValue('year-2024');
  expect(chapterSelect).toHaveClass('is-chosen');
  expect(yearSelect).toHaveValue('');
  expect(yearSelect).not.toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'false');
  expect(start).toHaveValue('2024-01-01');
  expect(end).toHaveValue('2024-12-31');

  // Switching back to the calendar year marks the year again and clears the chapter.
  await user.selectOptions(yearSelect, '2024');
  expect(yearSelect).toHaveValue('2024');
  expect(yearSelect).toHaveClass('is-chosen');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');

  // Editing dates away clears both presets and activates Custom dates.
  await user.clear(end);
  await user.type(end, '2024-12-15');
  expect(yearSelect).toHaveValue('');
  expect(yearSelect).not.toHaveClass('is-chosen');
  expect(chapterSelect).toHaveValue('');
  expect(chapterSelect).not.toHaveClass('is-chosen');
  expect(customChip).toHaveAttribute('aria-pressed', 'true');
});

it('ends a music dashboard period on the last music listen when other content was played later', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      return json({ jobs: [] });
    }),
  );
  // A podcast played on 2026-10-02 extends the archive past the last song.
  await mount({
    filters: {
      timezone: 'UTC',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    },
    archive: {
      first_day: '2015-09-06',
      last_day: '2026-10-02',
      day: '2026-10-02',
    },
  });

  await user.click(
    await screen.findByRole('button', {
      name: 'Use dashboard period (Last 28 days)',
    }),
  );
  expect(screen.getByLabelText('Video starts')).toHaveValue('2026-08-16');
  expect(screen.getByLabelText('Video ends')).toHaveValue('2026-09-12');
});

it('loads recent exports once and sends zero status requests for done, failed, or cancelled jobs', async () => {
  vi.useFakeTimers();
  const cases = [
    {
      status: 'done' as const,
      progress: 1,
      error: null,
      assertVisible: () =>
        expect(
          screen.getByRole('link', { name: 'Download MP4' }),
        ).toBeInTheDocument(),
    },
    {
      status: 'failed' as const,
      progress: 0.4,
      error: 'Renderer crashed.',
      assertVisible: () =>
        expect(screen.getByText('Renderer crashed.')).toBeInTheDocument(),
    },
    {
      status: 'cancelled' as const,
      progress: 0.2,
      error: null,
      assertVisible: () =>
        expect(screen.getByText('Video export cancelled.')).toBeInTheDocument(),
    },
  ];

  for (const item of cases) {
    let jobsCalls = 0;
    let statusCalls = 0;
    const recentJob = {
      id: `job-${item.status}`,
      preview_id: 'preview-1',
      status: item.status,
      progress: item.progress,
      error: item.error,
      expires_at: '2099-01-01T00:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('/api/soundtrack?')) return json(bounds);
        if (url === '/api/chapters') return json({ chapters: [] });
        if (url === '/api/soundtrack/jobs') {
          jobsCalls++;
          return json({ jobs: [recentJob] });
        }
        if (url.startsWith('/api/soundtrack/jobs/')) {
          statusCalls++;
          return json(recentJob);
        }
        return json({});
      }),
    );

    const client = createQueryClient();
    const { rerender, unmount } = renderWithQuery(
      <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
      client,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(jobsCalls).toBe(1);
    expect(statusCalls).toBe(0);
    item.assertVisible();

    // Advancing timers, refocusing, and toggling active never trigger status polling for terminal jobs.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={false} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    rerender(<SoundtrackStudio timezone="UTC" revision={2} active={true} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(statusCalls).toBe(0);
    unmount();
  }
});

it('seeds status cache on export start, waits 1s before first status poll, and syncs start, poll, and cancel updates to soundtrack-jobs', async () => {
  vi.useFakeTimers();
  let statusCalls = 0;
  let currentServerJob = {
    id: 'job-sync',
    preview_id: 'preview-sync',
    status: 'rendering' as 'rendering' | 'done' | 'failed' | 'cancelled',
    progress: 0.1,
    error: null as string | null,
    expires_at: '2099-01-01T00:00:00.000Z',
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      if (url === '/api/soundtrack/jobs' && !init?.method) {
        return json({ jobs: [] });
      }
      if (url === '/api/soundtrack/previews') {
        return json({
          id: 'preview-sync',
          expires_at: '2099-01-01T00:00:00.000Z',
          data: { options: JSON.parse(init!.body as string), revision: 2 },
        });
      }
      if (url === '/api/soundtrack/jobs' && init?.method === 'POST') {
        return json(currentServerJob);
      }
      if (
        url === '/api/soundtrack/jobs/job-sync' &&
        init?.method === 'DELETE'
      ) {
        currentServerJob = { ...currentServerJob, status: 'cancelled' };
        return json(currentServerJob);
      }
      if (url === '/api/soundtrack/jobs/job-sync') {
        statusCalls++;
        return json(currentServerJob);
      }
      return json({});
    }),
  );

  const client = createQueryClient();
  const { unmount } = renderWithQuery(
    <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
    client,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Create video preview' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Export MP4' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });

  // Immediately shows rendering status and syncs soundtrack-jobs without an immediate GET status request.
  expect(screen.getByText('Rendering video: 10%')).toBeInTheDocument();
  expect(statusCalls).toBe(0);
  expect(
    client.getQueryData<{ jobs: (typeof currentServerJob)[] }>([
      'soundtrack-jobs',
    ])?.jobs[0],
  ).toMatchObject({ id: 'job-sync', status: 'rendering', progress: 0.1 });

  // First live status poll occurs after 1 second and syncs progress back to soundtrack-jobs.
  currentServerJob = { ...currentServerJob, progress: 0.65 };
  await act(async () => {
    await vi.advanceTimersByTimeAsync(600);
  });
  expect(statusCalls).toBe(1);
  expect(screen.getByText('Rendering video: 65%')).toBeInTheDocument();
  expect(
    client.getQueryData<{ jobs: (typeof currentServerJob)[] }>([
      'soundtrack-jobs',
    ])?.jobs[0],
  ).toMatchObject({ id: 'job-sync', status: 'rendering', progress: 0.65 });

  // Cancelling syncs cancelled status to soundtrack-jobs and stops further polling.
  fireEvent.click(screen.getByRole('button', { name: 'Cancel video export' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByText('Video export cancelled.')).toBeInTheDocument();
  expect(
    client.getQueryData<{ jobs: (typeof currentServerJob)[] }>([
      'soundtrack-jobs',
    ])?.jobs[0],
  ).toMatchObject({ id: 'job-sync', status: 'cancelled' });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(statusCalls).toBe(1);
  unmount();
});

it('hides expired completed MP4 downloads locally after 1 hour and re-enables Export MP4 without sending status requests', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T12:00:00.000Z'));
  let statusCalls = 0;
  const oneHourLater = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const twoHoursLater = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const doneJob = {
    id: 'job-expiring',
    preview_id: 'preview-fresh',
    status: 'done' as const,
    progress: 1,
    error: null,
    expires_at: oneHourLater,
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      if (url === '/api/soundtrack/jobs' && !init?.method) {
        return json({ jobs: [doneJob] });
      }
      if (url === '/api/soundtrack/previews') {
        return json({
          id: 'preview-fresh',
          expires_at: twoHoursLater,
          data: { options: JSON.parse(init!.body as string), revision: 2 },
        });
      }
      if (url.startsWith('/api/soundtrack/jobs/')) {
        statusCalls++;
        return json({ error: 'Video expired.' }, 410);
      }
      return json({});
    }),
  );

  const client = createQueryClient();
  renderWithQuery(
    <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
    client,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });

  // Create matching preview; Download MP4 is visible and primary while Export MP4 is secondary.
  fireEvent.click(screen.getByRole('button', { name: 'Create video preview' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  const downloadLink = screen.getByRole('link', { name: 'Download MP4' });
  const exportBtn = screen.getByRole('button', { name: 'Export MP4' });
  expect(downloadLink).toBeInTheDocument();
  expect(downloadLink).toHaveClass('ui-button', 'is-primary');
  expect(exportBtn).toBeEnabled();
  expect(exportBtn).not.toHaveClass('is-primary');
  expect(statusCalls).toBe(0);

  // Advance past the 1-hour job expiration window: Download MP4 hides and Export MP4 becomes primary with zero status requests.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  });
  expect(
    screen.queryByRole('link', { name: 'Download MP4' }),
  ).not.toBeInTheDocument();
  expect(exportBtn).toBeEnabled();
  expect(exportBtn).toHaveClass('ui-button', 'is-primary');
  expect(statusCalls).toBe(0);
});

it('shows Refresh video status when a rendering status poll fails and recovers on manual retry', async () => {
  vi.useFakeTimers();
  let failStatus = true;
  let serverJob = {
    id: 'job-retry',
    preview_id: 'preview-retry',
    status: 'rendering' as 'rendering' | 'done',
    progress: 0.25,
    error: null as string | null,
    expires_at: '2099-01-01T00:00:00.000Z',
  };

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/soundtrack?')) return json(bounds);
      if (url === '/api/chapters') return json({ chapters: [] });
      if (url === '/api/soundtrack/jobs') return json({ jobs: [serverJob] });
      if (url === '/api/soundtrack/jobs/job-retry') {
        return failStatus
          ? json({ error: 'Temporary status outage.' }, 503)
          : json(serverJob);
      }
      return json({});
    }),
  );

  const client = createQueryClient();
  renderWithQuery(
    <SoundtrackStudio timezone="UTC" revision={2} active={true} />,
    client,
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByText('Rendering video: 25%')).toBeInTheDocument();

  // First live poll at 1s fails -> shows Refresh video status and hides Download MP4.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(
    screen.getByRole('button', { name: 'Refresh video status' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Temporary status outage.')).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Download MP4' }),
  ).not.toBeInTheDocument();

  // Manual retry recovers and syncs the completed export into soundtrack-jobs.
  failStatus = false;
  serverJob = { ...serverJob, status: 'done', progress: 1 };
  fireEvent.click(screen.getByRole('button', { name: 'Refresh video status' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(
    screen.queryByRole('button', { name: 'Refresh video status' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Download MP4' }),
  ).toBeInTheDocument();
  expect(
    client.getQueryData<{ jobs: (typeof serverJob)[] }>(['soundtrack-jobs'])
      ?.jobs[0],
  ).toMatchObject({ id: 'job-retry', status: 'done', progress: 1 });
});

it('lazy-loads /api/soundtrack/choices only when More video options opens, shows non-blocking loading and retry states, and filters locally afterward', async () => {
  const user = userEvent.setup();
  let resolveChoices: ((res: Response) => void) | undefined;
  let choicesCalls = 0;
  let shouldFail = true;

  const fetcher = vi.fn((url: string) => {
    if (url.startsWith('/api/soundtrack?'))
      return Promise.resolve(json(bounds));
    if (url === '/api/soundtrack/jobs')
      return Promise.resolve(json({ jobs: [] }));
    if (url === '/api/soundtrack/choices') {
      choicesCalls++;
      return new Promise<Response>((resolve) => {
        resolveChoices = resolve;
      });
    }
    return Promise.resolve(json({}));
  });
  vi.stubGlobal('fetch', fetcher);

  await mount();
  await screen.findByLabelText('Video starts');

  // Opening the Video tab fetches bounds only and zero requests to /api/soundtrack/choices.
  expect(choicesCalls).toBe(0);
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/soundtrack/choices'),
  ).toHaveLength(0);

  // Expanding More video options triggers one /api/soundtrack/choices request
  // and keeps other secondary fields interactive while choices load.
  await user.click(screen.getByText('More video options'));
  expect(choicesCalls).toBe(1);
  const genres = screen.getByRole('combobox', { name: 'Exclude genres' });
  const artists = screen.getByRole('combobox', { name: 'Exclude artists' });
  expect(genres).toBeDisabled();
  expect(artists).toBeDisabled();
  expect(genres).toHaveAttribute('placeholder', 'Loading genres…');
  expect(artists).toHaveAttribute('placeholder', 'Loading artists…');
  expect(screen.getByLabelText('Artists shown')).toBeEnabled();
  expect(screen.getByLabelText('Video theme')).toBeEnabled();

  // Fail the first load -> shows inline retry without blocking other fields.
  await act(async () => {
    resolveChoices!(json({ error: 'Choices temporarily unavailable.' }, 503));
  });
  expect(
    await screen.findByText("Couldn't load exclusion choices."),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Choices temporarily unavailable.'),
  ).toBeInTheDocument();
  expect(genres).toBeDisabled();
  expect(genres).toHaveAttribute('placeholder', "Couldn't load genres");
  expect(screen.getByLabelText('Video theme')).toBeEnabled();

  // Retry succeeds -> enables both comboboxes and filters locally with zero extra fetches.
  shouldFail = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(choicesCalls).toBe(2);
  await act(async () => {
    resolveChoices!(shouldFail ? json({}, 500) : json(choices));
  });
  await waitFor(() => expect(genres).toBeEnabled());
  expect(artists).toBeEnabled();
  expect(
    screen.queryByText("Couldn't load exclusion choices."),
  ).not.toBeInTheDocument();

  await user.type(genres, 'ro');
  expect(
    within(screen.getByRole('listbox', { name: 'Matching genres' }))
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['rock', 'rock argentino', 'indie rock']);
  expect(choicesCalls).toBe(2);
});
