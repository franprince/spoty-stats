import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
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
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
function mount() {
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
  fireEvent.click(screen.getByText('Create a shareable video'));
  return { ...view, client };
}
it('defaults to real history bounds and sends independent configurable custom dates into a frozen preview', async () => {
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
  mount();
  const start = await screen.findByLabelText('Video starts');
  const end = screen.getByLabelText('Video ends');
  expect(start).toHaveValue(bounds.from);
  expect(start).toBeDisabled();
  expect(end).toHaveValue(bounds.to);
  expect(end).toHaveAttribute('max', bounds.to);
  fireEvent.click(screen.getByLabelText(/Full history/));
  fireEvent.change(start, { target: { value: '2020-01-01' } });
  fireEvent.change(end, { target: { value: '2022-12-31' } });
  fireEvent.change(screen.getByLabelText('Ranking window'), {
    target: { value: 'year' },
  });
  fireEvent.change(screen.getByLabelText('Rank artists by'), {
    target: { value: 'events' },
  });
  fireEvent.change(screen.getByLabelText('Artists shown'), {
    target: { value: '10' },
  });
  fireEvent.change(screen.getByLabelText('Video length (seconds)'), {
    target: { value: '30' },
  });
  fireEvent.change(screen.getByLabelText('Video theme'), {
    target: { value: 'light' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Update video preview' }));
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
    theme: 'light',
  });
  expect(screen.getByRole('button', { name: 'Export MP4' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Video title'), {
    target: { value: 'New title' },
  });
  expect(screen.getByRole('button', { name: 'Export MP4' })).toBeDisabled();
  fireEvent.change(start, { target: { value: '2010-01-01' } });
  expect(
    screen.getByRole('button', { name: 'Update video preview' }),
  ).toBeDisabled();
});
it('tracks progress, supports cancellation, and makes only completed MP4s downloadable', async () => {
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
  const { client } = mount();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Update video preview' }),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Export MP4' }));
  expect(await screen.findByText('Rendering video: 42%')).toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Download MP4' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel video export' }));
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
it('refreshes full-history dates when the archive changes and surfaces empty archives and preview errors', async () => {
  let current = { ...bounds };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/soundtrack?')
        ? json(current)
        : json({ error: 'No music records in this period.' }, 400),
    ),
  );
  const { client } = mount();
  expect(await screen.findByLabelText('Video ends')).toHaveValue('2026-09-12');
  current = { ...bounds, revision: 3, to: '2026-10-01' };
  await client.invalidateQueries({ queryKey: ['soundtrack-bounds'] });
  await waitFor(() =>
    expect(screen.getByLabelText('Video ends')).toHaveValue('2026-10-01'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Update video preview' }));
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
  mount();
  expect(
    await screen.findByText('Import music history to create your video.'),
  ).toBeInTheDocument();
});

it('recovers a rendering job after remount and permits a fresh export after the server loses an expired job', async () => {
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
  const { client } = mount();
  expect(await screen.findByText('Rendering video: 30%')).toBeInTheDocument();
  expired = true;
  await client.invalidateQueries({ queryKey: ['soundtrack-job'] });
  expect(
    await screen.findByRole('button', { name: 'Refresh video status' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Update video preview' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Export MP4' })).toBeEnabled(),
  );
});
