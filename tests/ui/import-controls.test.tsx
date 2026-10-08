import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImportControls } from '../../src/components/ImportControls';
import type { ImportJob } from '../../src/shared/import-jobs';

const clients: QueryClient[] = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function job(overrides: Partial<ImportJob> = {}): ImportJob {
  return {
    id: 'job-1',
    name: 'history.json',
    stage: 'queued',
    bytes: 2,
    created_at: '2026-09-12T12:00:00.000Z',
    updated_at: '2026-09-12T12:00:01.000Z',
    retryable: false,
    ...overrides,
  };
}

function complete(
  initial: ImportJob,
  overrides: Partial<ImportJob['result']> = {},
): ImportJob {
  return {
    ...initial,
    stage: 'complete',
    updated_at: '2026-09-12T12:10:00.000Z',
    retryable: false,
    result: {
      name: initial.name,
      source: 'standard',
      records: 4,
      inserted: 3,
      rejected: 1,
      already_imported: false,
      ...overrides,
    },
  };
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockApi(handler: (url: string, init: RequestInit) => unknown) {
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const response = await handler(url, init);
    return response instanceof Response ? response : json(response);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function tick(ms = 10) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(element: ReactNode = <ImportControls />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  const view = render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
  await tick();
  return { ...view, client };
}

function file(name = 'history.json', content = '[]') {
  const value = new File([content], name, { type: 'application/json' });
  const text = vi.fn(() => {
    throw new Error('The UI must not read file contents.');
  });
  const arrayBuffer = vi.fn(() => {
    throw new Error('The UI must not buffer file contents.');
  });
  Object.defineProperties(value, {
    text: { value: text },
    arrayBuffer: { value: arrayBuffer },
  });
  return { value, text, arrayBuffer };
}

async function select(files: File[]) {
  const user = userEvent.setup({ delay: null });
  await user.upload(screen.getByLabelText('History JSON files'), files);
  await tick();
}

const uploadButton = () =>
  screen.getByRole('button', { name: 'Import JSON files' });
const alerts = () =>
  screen
    .getAllByRole('alert')
    .map((element) => element.textContent)
    .join('\n');

describe('background import controls', () => {
  it('waits for the initial job list before accepting a file selection', async () => {
    const initialList = deferred<JobsResponse>();
    const fetcher = mockApi(() => initialList.promise);
    await mount();
    expect(uploadButton()).toBeDisabled();
    await select([file().value]);
    expect(
      fetcher.mock.calls.every(([url]) => url === '/api/import-jobs'),
    ).toBe(true);
    initialList.resolve({ jobs: [] });
    await tick();
    expect(uploadButton()).toBeEnabled();
    // Loading a fresh status does not automatically replay the ignored event.
    expect(
      fetcher.mock.calls.every(([url]) => url === '/api/import-jobs'),
    ).toBe(true);
  });

  it.each(['complete', 'failed'] as const)(
    'preserves an immediately %s POST response through the following list refresh',
    async (stage) => {
      const terminal =
        stage === 'complete'
          ? complete(job(), { inserted: 1, rejected: 0 })
          : job({
              stage,
              error: 'The uploaded file is not valid JSON.',
              retryable: true,
            });
      let accepted = false;
      const fetcher = mockApi((url, init) => {
        if (url === '/api/import-jobs')
          return { jobs: accepted ? [terminal] : [] };
        if (init.method === 'POST') {
          accepted = true;
          return json(terminal, 202);
        }
        throw new Error(`Unexpected request: ${url}`);
      });
      const { client } = await mount();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await select([file().value]);
      await tick();
      expect(client.getQueryData(['import-jobs'])).toEqual({
        jobs: [terminal],
      });
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs'),
      ).toHaveLength(2);
      expect(uploadButton()).toBeEnabled();
      if (stage === 'complete') {
        expect(
          screen.getByText('history.json: 1 observations added'),
        ).toBeInTheDocument();
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['archive'] });
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['report'] });
        for (const key of [
          'listening-stories',
          'explore-context',
          'explore-coverage',
          'chapter-report',
        ])
          expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] });
      } else {
        expect(alerts()).toContain('The uploaded file is not valid JSON.');
        expect(
          screen.getByRole('button', { name: 'Retry history.json' }),
        ).toBeEnabled();
      }
    },
  );

  it('allows a fresh authoritative list to remove expired jobs', async () => {
    let jobs = [complete(job())];
    mockApi(() => ({ jobs }));
    const { client } = await mount();
    expect(
      screen.getByText(/history.json: 3 observations added/),
    ).toBeInTheDocument();
    jobs = [];
    await act(async () => {
      await client.refetchQueries({ queryKey: ['import-jobs'] });
    });
    await tick();
    expect(
      screen.queryByText(/history.json: 3 observations added/),
    ).not.toBeInTheDocument();
    expect(client.getQueryData(['import-jobs'])).toEqual({ jobs: [] });
  });

  it('opens an accessible multiple-JSON input and sends the untouched File body with an encoded filename', async () => {
    const user = userEvent.setup({ delay: null });
    const selected = file('history & café #1.json');
    const accepted = job({ name: selected.value.name });
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: [] };
      if (init.method === 'POST') return json(accepted, 202);
      return accepted;
    });
    await mount();
    const input = screen.getByLabelText('History JSON files');
    expect(input).toHaveAttribute('hidden');
    expect(input).toHaveAttribute('multiple');
    expect(input).toHaveAttribute('accept', '.json,application/json');
    const click = vi.spyOn(input, 'click');
    await user.click(uploadButton());
    expect(click).toHaveBeenCalledOnce();
    await select([selected.value]);
    const posts = fetcher.mock.calls.filter(
      ([, init]) => init?.method === 'POST',
    );
    expect(posts).toHaveLength(1);
    expect(posts[0][0]).toBe(
      '/api/import-jobs?name=history%20%26%20caf%C3%A9%20%231.json',
    );
    expect(posts[0][1]).toMatchObject({
      body: selected.value,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(posts[0][1].body).toBe(selected.value);
    expect(selected.text).not.toHaveBeenCalled();
    expect(selected.arrayBuffer).not.toHaveBeenCalled();
    expect(uploadButton()).toBeDisabled();
    expect(screen.getByText(/Queued on the server/)).toBeInTheDocument();
  });

  it('shows honest server stages and optional row counts, then results and refreshed reports', async () => {
    let current = job();
    let accepted = false;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs')
        return { jobs: accepted ? [current] : [] };
      if (init.method === 'POST') {
        accepted = true;
        return json(current, 202);
      }
      return current;
    });
    const { client } = await mount();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await select([file().value]);
    const steps: Array<[Partial<ImportJob>, string]> = [
      [{ stage: 'parsing' }, 'history.json: Parsing JSON on the server'],
      [
        { stage: 'validating', total: 4 },
        'history.json: Validating records · 4 rows total',
      ],
      [
        { stage: 'importing', processed: 0, total: 4 },
        'history.json: Importing records · 0 / 4 rows processed',
      ],
      [
        { stage: 'importing', processed: 2, total: 4 },
        'history.json: Importing records · 2 / 4 rows processed',
      ],
      [
        { stage: 'reconciling', processed: 4, total: undefined },
        'history.json: Reconciling observations · 4 rows processed',
      ],
    ];
    for (const [progress, message] of steps) {
      current = {
        ...current,
        ...progress,
        updated_at: new Date(
          Date.parse(current.updated_at) + 1000,
        ).toISOString(),
      };
      await tick(1010);
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(uploadButton()).toBeDisabled();
    }
    current = complete(current, { catalog_inserted: 2 });
    await tick(1010);
    expect(
      screen.getByText(
        'history.json: 3 observations added · 2 catalog records added · 1 rejected records retained',
      ),
    ).toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['archive'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['report'] });
    expect(
      fetcher.mock.calls.some(([url]) => url === '/api/import-jobs/job-1'),
    ).toBe(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('recovers a server job after a component refresh without uploading again', async () => {
    let current = job({ stage: 'importing', processed: 2, total: 4 });
    const fetcher = mockApi(() => ({ jobs: [current] }));
    const first = await mount();
    expect(screen.getByText(/2 \/ 4 rows processed/)).toBeInTheDocument();
    first.unmount();
    const second = await mount();
    expect(second.client.getQueryData(['import-jobs'])).toEqual({
      jobs: [current],
    });
    expect(uploadButton()).toBeDisabled();
    expect(
      screen.getByText(/An import is ongoing on the server/),
    ).toBeInTheDocument();
    current = complete(current, { already_imported: true, inserted: 0 });
    await tick(1010);
    expect(
      screen.getByText(
        'history.json: already imported · 1 rejected records retained',
      ),
    ).toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
    expect(
      fetcher.mock.calls.every(
        ([url, init]) => url === '/api/import-jobs' && !init.method,
      ),
    ).toBe(true);
  });

  it.each(['failed', 'interrupted'] as const)(
    'shows a %s job and explicitly retries its retained upload on the same id',
    async (stage) => {
      const user = userEvent.setup({ delay: null });
      let current = job({
        stage,
        retryable: true,
        error: 'Worker stopped before completion.',
      });
      const fetcher = mockApi((url, init) => {
        if (url === '/api/import-jobs') return { jobs: [current] };
        if (init.method === 'POST') {
          current = {
            ...current,
            stage: 'queued',
            error: undefined,
            retryable: false,
            updated_at: '2026-09-12T12:02:00.000Z',
          };
          return json(current, 202);
        }
        return current;
      });
      await mount();
      expect(alerts()).toContain('Worker stopped before completion.');
      await user.click(
        screen.getByRole('button', { name: 'Retry history.json' }),
      );
      await tick();
      expect(uploadButton()).toBeDisabled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      current = complete(current);
      await tick(1010);
      expect(
        screen.getByText(/history.json: 3 observations added/),
      ).toBeInTheDocument();
      const posts = fetcher.mock.calls.filter(
        ([, init]) => init.method === 'POST',
      );
      expect(posts).toHaveLength(1);
      expect(posts[0][0]).toBe('/api/import-jobs/job-1/retry');
      expect(posts[0][1].body).toBeUndefined();
      expect(
        fetcher.mock.calls.some(([url]) => url === '/api/import-jobs/job-1'),
      ).toBe(true);
    },
  );

  it('does not offer retry when the upload is not retained', async () => {
    mockApi(() => ({
      jobs: [
        job({
          stage: 'interrupted',
          error: 'Select the file again.',
          retryable: false,
        }),
      ],
    }));
    await mount();
    expect(alerts()).toContain('Select the file again.');
    expect(
      screen.queryByRole('button', { name: /Retry/ }),
    ).not.toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
  });

  it('uploads extended files first, waits for each commit, and stops the remaining selection on server parse failure', async () => {
    const user = userEvent.setup({ delay: null });
    const standard = file('StreamingHistory_music_0.json');
    const extended = file('Streaming_History_Audio_0.json');
    const remaining = file('backup.json');
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (url.endsWith('/retry')) {
        jobs[1] = {
          ...jobs[1],
          stage: 'queued',
          error: undefined,
          retryable: false,
          updated_at: '2026-09-12T12:06:00.000Z',
        };
        return json(jobs[1], 202);
      }
      if (init.method === 'POST') {
        const accepted = job({
          id: `job-${jobs.length + 1}`,
          name: (init.body as File).name,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      return jobs.find((item) => url.endsWith('/' + item.id));
    });
    await mount();
    await select([standard.value, extended.value, remaining.value]);
    const posts = () =>
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST');
    expect(posts()).toHaveLength(1);
    expect(posts()[0][1].body).toBe(extended.value);
    // A second input event cannot start a competing batch.
    await select([remaining.value]);
    await tick(1010);
    expect(posts()).toHaveLength(1);
    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);
    expect(posts()).toHaveLength(2);
    expect(posts()[1][1].body).toBe(standard.value);
    expect(
      screen.getByText('Streaming_History_Audio_0.json: 3 observations added'),
    ).toBeInTheDocument();
    jobs[1] = {
      ...jobs[1],
      stage: 'failed',
      error: 'Invalid JSON in upload.',
      retryable: true,
      updated_at: '2026-09-12T12:05:00.000Z',
    };
    await tick(1010);
    expect(alerts()).toContain('Invalid JSON in upload.');
    expect(alerts()).toContain('Remaining selected files were not uploaded.');
    expect(alerts()).toContain('Earlier completed imports are kept.');
    expect(posts()).toHaveLength(2);
    expect(uploadButton()).toBeEnabled();
    await user.click(
      screen.getByRole('button', {
        name: 'Retry StreamingHistory_music_0.json',
      }),
    );
    await tick();
    jobs[1] = complete(jobs[1]);
    await tick(1010);
    expect(posts()).toHaveLength(3);
    expect(posts()[2][0]).toBe('/api/import-jobs/job-2/retry');
    expect(posts()[2][1].body).toBeUndefined();
    expect(
      screen.getByText(/StreamingHistory_music_0.json: 3 observations added/),
    ).toBeInTheDocument();
    for (const selected of [standard, extended, remaining]) {
      expect(selected.text).not.toHaveBeenCalled();
      expect(selected.arrayBuffer).not.toHaveBeenCalled();
    }
  });

  it.each([
    [401, 'Sign in to import files.'],
    [403, 'Origin not allowed.'],
    [413, 'Files must be no larger than 512 MiB.'],
    [429, 'Import queue is full.'],
  ])(
    'reports HTTP %s upload errors without a client parse or subsequent upload',
    async (status, message) => {
      const selected = file('broken.json', 'not JSON');
      const fetcher = mockApi((url) =>
        url === '/api/import-jobs'
          ? { jobs: [] }
          : json({ error: message }, status),
      );
      await mount();
      await select([selected.value, file('later.json').value]);
      expect(alerts()).toContain(message);
      expect(alerts()).toContain('Remaining selected files were not uploaded.');
      expect(
        fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
      ).toHaveLength(1);
      expect(selected.text).not.toHaveBeenCalled();
      expect(uploadButton()).toBeEnabled();
    },
  );

  it('reports an HTML proxy size rejection through the API helper', async () => {
    mockApi((url) =>
      url === '/api/import-jobs'
        ? { jobs: [] }
        : new Response('<h1>Too large</h1>', { status: 413 }),
    );
    await mount();
    await select([file().value]);
    expect(alerts()).toContain('Files must be smaller than 512 MiB.');
    expect(screen.queryByText(/observations added/)).not.toBeInTheDocument();
  });

  it('shows status authentication errors and can explicitly refresh before accepting uploads', async () => {
    const user = userEvent.setup({ delay: null });
    let authenticated = false;
    const fetcher = mockApi(() =>
      authenticated
        ? { jobs: [] }
        : json({ error: 'Authentication required.' }, 401),
    );
    await mount();
    expect(alerts()).toContain(
      'Could not load import status: Authentication required.',
    );
    expect(uploadButton()).toBeDisabled();
    authenticated = true;
    await user.click(
      screen.getByRole('button', { name: 'Refresh import status' }),
    );
    await tick();
    expect(uploadButton()).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      fetcher.mock.calls.every(([url]) => url === '/api/import-jobs'),
    ).toBe(true);
  });

  it('reports network and detail request errors and never proceeds to another file', async () => {
    let accepted = false;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: accepted ? [job()] : [] };
      if (init.method === 'POST') {
        accepted = true;
        return json(job(), 202);
      }
      throw new TypeError('Network unavailable.');
    });
    await mount();
    await select([file().value, file('later.json').value]);
    await tick(1010);
    expect(alerts()).toContain('Network unavailable.');
    expect(alerts()).toContain('Remaining selected files were not uploaded.');
    expect(uploadButton()).toBeDisabled();
    expect(
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
    ).toHaveLength(1);
    expect(screen.queryByText(/observations added/)).not.toBeInTheDocument();
  });

  it('shows a rejected retry request and preserves the failed job', async () => {
    const user = userEvent.setup({ delay: null });
    const failed = job({
      stage: 'failed',
      error: 'Worker stopped.',
      retryable: true,
    });
    mockApi((url) =>
      url === '/api/import-jobs'
        ? { jobs: [failed] }
        : json({ error: 'Retained upload has expired.' }, 410),
    );
    await mount();
    await user.click(
      screen.getByRole('button', { name: 'Retry history.json' }),
    );
    await tick();
    expect(alerts()).toContain('Retained upload has expired.');
    expect(alerts()).toContain('Worker stopped.');
    expect(uploadButton()).toBeEnabled();
  });

  it('does not let a stale list response erase a newly accepted job', async () => {
    const staleList = deferred<JobsResponse>();
    let listCalls = 0;
    const accepted = job();
    mockApi((url, init) => {
      if (url === '/api/import-jobs')
        return ++listCalls === 2 ? staleList.promise : { jobs: [] };
      if (init.method === 'POST') return json(accepted, 202);
      return accepted;
    });
    const { client } = await mount();
    void client.refetchQueries({ queryKey: ['import-jobs'] });
    await tick();
    await select([file().value]);
    staleList.resolve({ jobs: [] });
    await tick();
    expect(
      screen.getByText(/history.json: Queued on the server/),
    ).toBeInTheDocument();
    expect(client.getQueryData(['import-jobs'])).toEqual({ jobs: [accepted] });
    expect(uploadButton()).toBeDisabled();
  });

  it('keeps a newer complete status when an overlapping detail response is stale', async () => {
    const detail = deferred<ImportJob>();
    const accepted = job();
    let current: ImportJob | undefined;
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: current ? [current] : [] };
      if (init.method === 'POST') {
        current = accepted;
        return json(accepted, 202);
      }
      return detail.promise;
    });
    const { client } = await mount();
    await select([file().value]);
    await tick(1010);
    current = complete(accepted);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['import-jobs'] });
    });
    await tick();
    detail.resolve(accepted);
    await tick();
    expect(
      screen.getByText(/history.json: 3 observations added/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Queued on the server/)).not.toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
  });

  it('keeps progress moving forward when overlapping responses share a timestamp', async () => {
    const detail = deferred<ImportJob>();
    const accepted = job({ stage: 'parsing' });
    let current: ImportJob | undefined;
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: current ? [current] : [] };
      if (init.method === 'POST') {
        current = accepted;
        return json(accepted, 202);
      }
      return detail.promise;
    });
    const { client } = await mount();
    await select([file().value]);
    await tick(1010);
    current = { ...accepted, stage: 'importing', processed: 2, total: 4 };
    await act(async () => {
      await client.refetchQueries({ queryKey: ['import-jobs'] });
    });
    await tick();
    detail.resolve(accepted);
    await tick();
    expect(
      screen.getByText(
        'history.json: Importing records · 2 / 4 rows processed',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Parsing JSON on the server/),
    ).not.toBeInTheDocument();
    expect(uploadButton()).toBeDisabled();
  });

  it('bounds a hung detail request to 30 minutes without cancelling the server or uploading the next file', async () => {
    let accepted = false;
    let detailSignal: AbortSignal | undefined;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: accepted ? [job()] : [] };
      if (init.method === 'POST') {
        accepted = true;
        return json(job(), 202);
      }
      detailSignal = init.signal!;
      return new Promise((_resolve, reject) => {
        detailSignal!.addEventListener(
          'abort',
          () => reject(detailSignal!.reason),
          { once: true },
        );
      });
    });
    await mount();
    await select([file().value, file('later.json').value]);
    await tick(1010);
    await tick(30 * 60 * 1000);
    expect(detailSignal?.aborted).toBe(true);
    expect(alerts()).toContain('Stopped waiting after 30 minutes.');
    expect(alerts()).toContain('server job may still be running');
    expect(alerts()).toContain('Remaining selected files were not uploaded.');
    expect(uploadButton()).toBeDisabled();
    expect(
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
    ).toHaveLength(1);
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs/job-1'),
    ).toHaveLength(1);
  });

  it.each(['upload', 'poll'] as const)(
    'aborts an in-flight %s on unmount and never resumes the local file queue',
    async (phase) => {
      let requestSignal: AbortSignal | undefined;
      const request = deferred<Response>();
      let accepted = false;
      const fetcher = mockApi((url, init) => {
        if (url === '/api/import-jobs')
          return { jobs: accepted ? [job()] : [] };
        if (init.method === 'POST' && phase === 'poll') {
          accepted = true;
          return json(job(), 202);
        }
        requestSignal = init.signal!;
        return request.promise;
      });
      const view = await mount(
        <StrictMode>
          <ImportControls />
        </StrictMode>,
      );
      await select([file().value, file('later.json').value]);
      if (phase === 'poll') await tick(1010);
      expect(requestSignal?.aborted).toBe(false);
      view.unmount();
      expect(requestSignal?.aborted).toBe(true);
      request.resolve(json(complete(job()), phase === 'upload' ? 202 : 200));
      await tick(60000);
      expect(
        fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
      ).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('clears a pending poll delay on unmount', async () => {
    let accepted = false;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: accepted ? [job()] : [] };
      if (init.method === 'POST') {
        accepted = true;
        return json(job(), 202);
      }
      return job();
    });
    const view = await mount();
    await select([file().value]);
    view.unmount();
    const callCount = fetcher.mock.calls.length;
    await tick(60000);
    expect(fetcher).toHaveBeenCalledTimes(callCount);
    expect(vi.getTimerCount()).toBe(0);
  });
});

type JobsResponse = { jobs: ImportJob[] };
