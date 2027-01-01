import { StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ImportControls } from '../../src/components/ImportControls';
import type { ImportJob } from '../../src/shared/import-jobs';
import { json, renderWithQuery } from './fixtures/query-harness';
import {
  complete,
  job,
  mockApi,
  teardownImportJobHarness,
} from './fixtures/import-job-harness';

beforeEach(() => vi.useFakeTimers());
afterEach(teardownImportJobHarness);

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
  const view = renderWithQuery(element, {
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  await tick();
  return view;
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
          screen.getByText('history.json: 1 observation added'),
        ).toBeInTheDocument();
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['archive'] });
        expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['report'] });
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
        'history.json: 3 observations added · 2 catalog records added · 1 rejected record retained',
      ),
    ).toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['archive'] });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['report'] });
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
        'history.json: already imported · 1 rejected record retained',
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
    expect(posts()).toHaveLength(4);
    expect(posts()[2][0]).toBe('/api/import-jobs/job-2/retry');
    expect(posts()[2][1].body).toBeUndefined();
    expect(posts()[3][1].body).toBe(remaining.value);
    jobs[2] = complete(jobs[2], { rejected: 0 });
    await tick(1010);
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

  it('shows each selected file and its live status in the queue panel above the job rack, and omits it for single files', async () => {
    const upload = deferred<Response>();
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const jobs: ImportJob[] = [];
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        if (jobs.length === 0) return upload.promise;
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
    await select([first.value, second.value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    expect(
      within(queue).getByText('Import queue (2 files)'),
    ).toBeInTheDocument();
    expect(
      within(queue).getByText('Streaming_History_Audio_0.json'),
    ).toBeInTheDocument();
    expect(within(queue).getByText('Uploading')).toBeInTheDocument();
    expect(
      within(queue).getByText('Streaming_History_Audio_1.json'),
    ).toBeInTheDocument();
    expect(within(queue).getByText('Waiting')).toBeInTheDocument();

    const job1 = job({ id: 'job-1', name: first.value.name });
    jobs.push(job1);
    upload.resolve(json(job1, 202));
    await tick();

    expect(within(queue).getByText('Processing')).toBeInTheDocument();
    const queueStatus = within(queue).getByRole('status');
    expect(queueStatus).toHaveTextContent('Processing · 1 waiting');
    const rack = screen.getByRole('list', { name: 'Import jobs' });
    expect(
      queue.compareDocumentPosition(rack) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);
    expect(within(queue).getByText('Done')).toBeInTheDocument();

    jobs[1] = complete(jobs[1], { rejected: 0 });
    await tick(1010);
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();

    // Single-file imports start immediately without showing the multi-file queue panel.
    await select([file('single.json').value]);
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
  });

  it('aborts an active HTTP upload when Stop queue is clicked and keeps remaining files paused', async () => {
    const user = userEvent.setup({ delay: null });
    let uploadSignal: AbortSignal | undefined;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs: [] };
      if (init.method === 'POST') {
        uploadSignal = init.signal!;
        return new Promise((_resolve, reject) => {
          uploadSignal!.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await mount();
    await select([file('one.json').value, file('two.json').value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    expect(uploadSignal?.aborted).toBe(false);
    await user.click(within(queue).getByRole('button', { name: 'Stop queue' }));
    await tick();

    expect(uploadSignal?.aborted).toBe(true);
    expect(
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
    ).toHaveLength(1);
    expect(within(queue).getByText(/Stopped · 2 waiting/)).toBeInTheDocument();
    expect(
      within(queue).getByRole('button', { name: 'Continue remaining' }),
    ).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
  });

  it('lets the active server job settle cleanly and skips remaining uploads when Stop queue is clicked during processing', async () => {
    const user = userEvent.setup({ delay: null });
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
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
    await select([
      file('Streaming_History_Audio_0.json').value,
      file('Streaming_History_Audio_1.json').value,
    ]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    const queueStatus = within(queue).getByRole('status');
    expect(queueStatus).toHaveTextContent('Processing · 1 waiting');
    const stopButton = within(queue).getByRole('button', {
      name: 'Stop queue',
    });
    await user.click(stopButton);
    expect(stopButton).toBeDisabled();
    expect(queueStatus).toHaveTextContent(
      'Stopping after current file finishes · 1 waiting',
    );

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    expect(
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
    ).toHaveLength(1);
    expect(
      screen.getByText('Streaming_History_Audio_0.json: 3 observations added'),
    ).toBeInTheDocument();
    expect(within(queue).getByText('Done')).toBeInTheDocument();
    expect(within(queue).getByText('Waiting')).toBeInTheDocument();
    expect(
      within(queue).getByRole('button', { name: 'Continue remaining' }),
    ).toBeEnabled();
    expect(uploadButton()).toBeEnabled();
  });

  it('removes a waiting file from the queue while an earlier file is running', async () => {
    const user = userEvent.setup({ delay: null });
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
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
    await select([
      file('Streaming_History_Audio_0.json').value,
      file('Playlist1.json').value,
      file('Streaming_History_Audio_1.json').value,
    ]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await user.click(
      within(queue).getByRole('button', { name: 'Remove Playlist1.json' }),
    );
    expect(within(queue).queryByText('Playlist1.json')).not.toBeInTheDocument();

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);
    jobs[1] = complete(jobs[1], { rejected: 0 });
    await tick(1010);

    const postedNames = fetcher.mock.calls
      .filter(([, init]) => init.method === 'POST')
      .map(([, init]) => (init.body as File).name);
    expect(postedNames).toEqual([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
    ]);
  });

  it('keeps waiting files after an error and uploads them via Continue remaining, or retries/clears from the queue', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const broken = file('Streaming_History_Audio_1.json');
    const third = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    let failBroken = true;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        const uploaded = init.body as File;
        if (uploaded.name === broken.value.name && failBroken) {
          return json({ error: 'Files must be no larger than 512 MiB.' }, 413);
        }
        const accepted = job({
          id: `job-${jobs.length + 1}`,
          name: uploaded.name,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      return jobs.find((item) => url.endsWith('/' + item.id));
    });
    await mount();
    await select([first.value, broken.value, third.value]);

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    expect(
      within(queue).getByText('Paused on 1 failed file · 1 waiting'),
    ).toBeInTheDocument();
    expect(
      within(queue).getByText('Files must be no larger than 512 MiB.'),
    ).toBeInTheDocument();
    expect(
      within(queue).getByText('Streaming_History_Audio_2.json'),
    ).toBeInTheDocument();

    // Retry the failed file directly from the queue card (still fails once, then skip via Continue remaining).
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();
    expect(within(queue).getByText('Failed')).toBeInTheDocument();

    failBroken = false;
    await user.click(
      within(queue).getByRole('button', { name: 'Continue remaining' }),
    );
    await tick();
    expect(within(queue).getByText('Skipped')).toBeInTheDocument();

    jobs[1] = complete(jobs[1], { rejected: 0 });
    await tick(1010);

    expect(
      screen.getByText('Streaming_History_Audio_2.json: 3 observations added'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
    const postedNames = fetcher.mock.calls
      .filter(([, init]) => init.method === 'POST')
      .map(([, init]) => (init.body as File).name);
    expect(postedNames).toEqual([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_2.json',
    ]);
  });

  it('dismisses a paused queue when Clear queue is clicked', async () => {
    const user = userEvent.setup({ delay: null });
    mockApi((url) =>
      url === '/api/import-jobs'
        ? { jobs: [] }
        : json({ error: 'Import queue is full.' }, 429),
    );
    await mount();
    await select([file('a.json').value, file('b.json').value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await user.click(
      within(queue).getByRole('button', { name: 'Clear queue' }),
    );
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('appends newly selected files to a paused queue and preserves original waiting files', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const added = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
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
    await select([first.value, second.value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await user.click(within(queue).getByRole('button', { name: 'Stop queue' }));
    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    expect(within(queue).getByText(/Stopped · 1 waiting/)).toBeInTheDocument();
    expect(
      within(queue).getByText('Streaming_History_Audio_1.json'),
    ).toBeInTheDocument();

    // Selecting another file while paused must keep original pending files available.
    await select([added.value]);

    const updatedQueue = screen.getByRole('region', { name: 'Import queue' });
    expect(
      within(updatedQueue).getByText('Import queue (3 files)'),
    ).toBeInTheDocument();
    expect(
      within(updatedQueue).getByText(/Stopped · 2 waiting/),
    ).toBeInTheDocument();
    expect(
      within(updatedQueue).getByText('Streaming_History_Audio_1.json'),
    ).toBeInTheDocument();
    expect(
      within(updatedQueue).getByText('Streaming_History_Audio_2.json'),
    ).toBeInTheDocument();
    expect(
      within(updatedQueue).getByText(
        'Added 1 file to the paused queue. Click Continue remaining to upload.',
      ),
    ).toHaveAttribute('role', 'status');
    expect(
      fetcher.mock.calls.filter(([, init]) => init.method === 'POST'),
    ).toHaveLength(1);

    await user.click(
      within(updatedQueue).getByRole('button', { name: 'Continue remaining' }),
    );
    await tick();
    expect(
      within(updatedQueue).queryByText(/Added 1 file to the paused queue/),
    ).not.toBeInTheDocument();
    jobs[1] = complete(jobs[1], { rejected: 0 });
    await tick(1010);
    jobs[2] = complete(jobs[2], { rejected: 0 });
    await tick(1010);

    const postedNames = fetcher.mock.calls
      .filter(([, init]) => init.method === 'POST')
      .map(([, init]) => (init.body as File).name);
    expect(postedNames).toEqual([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_2.json',
    ]);
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
  });

  it('resumes remaining waiting files after a successful upload retry from the queue', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const third = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    let failSecond = true;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        const uploaded = init.body as File;
        if (uploaded.name === second.value.name && failSecond) {
          return json({ error: 'Temporary upload error.' }, 503);
        }
        const accepted = job({
          id: `job-${jobs.length + 1}`,
          name: uploaded.name,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      return jobs.find((item) => url.endsWith('/' + item.id));
    });
    await mount();
    await select([first.value, second.value, third.value]);

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    expect(
      within(queue).getByText('Paused on 1 failed file · 1 waiting'),
    ).toBeInTheDocument();

    failSecond = false;
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();

    jobs[1] = complete(jobs[1], { rejected: 0 });
    await tick(1010);
    jobs[2] = complete(jobs[2], { rejected: 0 });
    await tick(1010);

    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
    const postedNames = fetcher.mock.calls
      .filter(([, init]) => init.method === 'POST')
      .map(([, init]) => (init.body as File).name);
    expect(postedNames).toEqual([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_2.json',
    ]);
  });

  it('resumes remaining waiting files after a successful server job retry and pauses again if retry fails', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const third = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST' && url.endsWith('/retry')) {
        const retried = job({
          id: 'job-2',
          name: second.value.name,
          stage: 'queued',
          retryable: false,
          updated_at: '2026-09-12T12:05:00.000Z',
        });
        jobs[1] = retried;
        return json(retried, 202);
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
    await select([first.value, second.value, third.value]);

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    jobs[1] = {
      ...jobs[1],
      stage: 'failed',
      error: 'Database busy.',
      retryable: true,
      updated_at: '2026-09-12T12:02:00.000Z',
    };
    await tick(1010);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    expect(
      within(queue).getByText('Paused on 1 failed file · 1 waiting'),
    ).toBeInTheDocument();

    // First retry fails again: queue must stay paused without uploading file 3.
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();
    jobs[1] = {
      ...jobs[1],
      stage: 'failed',
      error: 'Still busy.',
      retryable: true,
      updated_at: '2026-09-12T12:06:00.000Z',
    };
    await tick(1010);
    expect(
      within(queue).getByText('Paused on 1 failed file · 1 waiting'),
    ).toBeInTheDocument();
    expect(
      fetcher.mock.calls.filter(
        ([url, init]) =>
          init.method === 'POST' && !String(url).endsWith('/retry'),
      ),
    ).toHaveLength(2);

    // Second retry succeeds: remaining waiting file uploads automatically.
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();
    jobs[1] = complete(
      { ...jobs[1], updated_at: '2026-09-12T12:07:00.000Z' },
      { rejected: 0 },
    );
    await tick(1010);

    jobs[2] = complete(jobs[2], { rejected: 0 });
    await tick(1010);

    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
    const uploadNames = fetcher.mock.calls
      .filter(
        ([url, init]) =>
          init.method === 'POST' && !String(url).endsWith('/retry'),
      )
      .map(([, init]) => (init.body as File).name);
    expect(uploadNames).toEqual([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
      'Streaming_History_Audio_2.json',
    ]);
  });

  it('pauses remaining waiting files when Stop queue is clicked during a server job retry', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const third = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST' && url.endsWith('/retry')) {
        const retried = job({
          id: 'job-2',
          name: second.value.name,
          stage: 'queued',
          retryable: false,
          updated_at: '2026-09-12T12:05:00.000Z',
        });
        jobs[1] = retried;
        return json(retried, 202);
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
    await select([first.value, second.value, third.value]);

    jobs[0] = complete(jobs[0], { rejected: 0 });
    await tick(1010);

    jobs[1] = {
      ...jobs[1],
      stage: 'failed',
      error: 'Database busy.',
      retryable: true,
      updated_at: '2026-09-12T12:02:00.000Z',
    };
    await tick(1010);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();

    await user.click(within(queue).getByRole('button', { name: 'Stop queue' }));
    expect(within(queue).getByRole('status')).toHaveTextContent(
      'Stopping after current file finishes · 1 waiting',
    );

    jobs[1] = complete(
      { ...jobs[1], updated_at: '2026-09-12T12:07:00.000Z' },
      { rejected: 0 },
    );
    await tick(1010);

    expect(within(queue).getByRole('status')).toHaveTextContent(
      'Stopped · 1 waiting',
    );
    expect(
      within(queue).getByRole('button', { name: 'Continue remaining' }),
    ).toBeEnabled();
    expect(
      fetcher.mock.calls.filter(
        ([url, init]) =>
          init.method === 'POST' && !String(url).endsWith('/retry'),
      ),
    ).toHaveLength(2);
  });

  it('announces appended files on a failed-paused queue and clears the notice on retry or clear', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const added = file('Streaming_History_Audio_2.json');
    const extra = file('Streaming_History_Audio_3.json');
    const jobs: ImportJob[] = [];
    let failFirst = true;
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        const uploaded = init.body as File;
        if (uploaded.name === first.value.name && failFirst) {
          return json({ error: 'Upload failed.' }, 503);
        }
        const accepted = job({
          id: `job-${jobs.length + 1}`,
          name: uploaded.name,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      return jobs.find((item) => url.endsWith('/' + item.id));
    });
    await mount();
    await select([first.value, second.value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await select([added.value, extra.value]);

    const notice = within(queue).getByText(
      'Added 2 files to the paused queue. Retry failed files or click Continue remaining to upload.',
    );
    expect(notice).toHaveAttribute('role', 'status');

    // Retrying clears the paused-append notice.
    await user.click(within(queue).getByRole('button', { name: 'Retry' }));
    await tick();
    expect(
      within(queue).queryByText(/Added 2 files to the paused queue/),
    ).not.toBeInTheDocument();

    // Appending again and clearing queue also removes the notice and queue.
    failFirst = false;
    await select([file('Streaming_History_Audio_4.json').value]);
    expect(
      within(queue).getByText(
        'Added 1 file to the paused queue. Retry failed files or click Continue remaining to upload.',
      ),
    ).toHaveAttribute('role', 'status');
    await user.click(
      within(queue).getByRole('button', { name: 'Clear queue' }),
    );
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
  });

  it('clears the paused-append notice when removing the last waiting file from a failed queue', async () => {
    const user = userEvent.setup({ delay: null });
    const first = file('Streaming_History_Audio_0.json');
    const second = file('Streaming_History_Audio_1.json');
    const added = file('Streaming_History_Audio_2.json');
    const jobs: ImportJob[] = [];
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        const uploaded = init.body as File;
        if (uploaded.name === first.value.name) {
          return json({ error: 'Upload failed.' }, 503);
        }
        const accepted = job({
          id: `job-${jobs.length + 1}`,
          name: uploaded.name,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      return jobs.find((item) => url.endsWith('/' + item.id));
    });
    await mount();
    await select([first.value, second.value]);

    const queue = screen.getByRole('region', { name: 'Import queue' });
    await select([added.value]);

    expect(
      within(queue).getByText(
        'Added 1 file to the paused queue. Retry failed files or click Continue remaining to upload.',
      ),
    ).toHaveAttribute('role', 'status');

    await user.click(
      within(queue).getByRole('button', {
        name: `Remove ${second.value.name}`,
      }),
    );
    await user.click(
      within(queue).getByRole('button', { name: `Remove ${added.value.name}` }),
    );

    expect(
      within(queue).getByText('Paused on 1 failed file · 0 waiting'),
    ).toBeInTheDocument();
    expect(
      within(queue).queryByRole('button', { name: 'Continue remaining' }),
    ).not.toBeInTheDocument();
    expect(
      within(queue).queryByText(/Continue remaining/i),
    ).not.toBeInTheDocument();
    expect(
      within(queue).queryByText(/Added 1 file to the paused queue/),
    ).not.toBeInTheDocument();
    expect(
      within(queue).getByRole('button', { name: 'Retry' }),
    ).toBeInTheDocument();
  });

  it('finishes a standalone server job retry without opening the import queue card', async () => {
    const user = userEvent.setup({ delay: null });
    const jobs: ImportJob[] = [
      job({
        id: 'job-solo',
        name: 'solo.json',
        stage: 'failed',
        error: 'Interrupted.',
        retryable: true,
      }),
    ];
    mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST' && url === '/api/import-jobs/job-solo/retry') {
        jobs[0] = job({
          id: 'job-solo',
          name: 'solo.json',
          stage: 'queued',
          retryable: false,
          updated_at: '2026-09-12T12:05:00.000Z',
        });
        return json(jobs[0], 202);
      }
      return jobs[0];
    });
    await mount();

    await user.click(screen.getByRole('button', { name: 'Retry solo.json' }));
    await tick();
    jobs[0] = complete(
      { ...jobs[0], updated_at: '2026-09-12T12:06:00.000Z' },
      { rejected: 0 },
    );
    await tick(1010);

    expect(
      screen.getByText('solo.json: 3 observations added'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Import queue' }),
    ).not.toBeInTheDocument();
  });

  it('pauses list polling during a multi-second upload and refreshes once after completion', async () => {
    let current = job();
    let accepted = false;
    let abortedListPolls = 0;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') {
        init.signal?.addEventListener(
          'abort',
          () => {
            abortedListPolls += 1;
          },
          { once: true },
        );
        return { jobs: accepted ? [current] : [] };
      }
      if (init.method === 'POST') {
        accepted = true;
        return json(current, 202);
      }
      return current;
    });
    const listPolls = () =>
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs').length;
    const detailPolls = () =>
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs/job-1')
        .length;

    await mount();
    expect(listPolls()).toBe(1);

    await select([file().value]);
    expect(listPolls()).toBe(1);

    for (let step = 1; step <= 4; step += 1) {
      current = {
        ...current,
        stage: 'importing',
        processed: step,
        total: 5,
        updated_at: new Date(
          Date.parse(current.updated_at) + 1000,
        ).toISOString(),
      };
      await tick(1000);
      expect(listPolls()).toBe(1);
      expect(detailPolls()).toBe(step);
    }

    current = complete(current);
    await tick(1000);
    expect(detailPolls()).toBe(5);
    expect(listPolls()).toBe(2);
    expect(abortedListPolls).toBe(0);
    expect(uploadButton()).toBeEnabled();
  });

  it('pauses list polling during a multi-second retry and refreshes once after completion', async () => {
    const user = userEvent.setup({ delay: null });
    let current = job({
      stage: 'failed',
      retryable: true,
      error: 'Worker stopped before completion.',
    });
    let abortedListPolls = 0;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs') {
        init.signal?.addEventListener(
          'abort',
          () => {
            abortedListPolls += 1;
          },
          { once: true },
        );
        return { jobs: [current] };
      }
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
    const listPolls = () =>
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs').length;
    const detailPolls = () =>
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs/job-1')
        .length;

    await mount();
    expect(listPolls()).toBe(1);

    await user.click(
      screen.getByRole('button', { name: 'Retry history.json' }),
    );
    await tick();
    expect(listPolls()).toBe(1);

    for (let step = 1; step <= 4; step += 1) {
      current = {
        ...current,
        stage: 'importing',
        processed: step,
        total: 5,
        updated_at: new Date(
          Date.parse(current.updated_at) + 1000,
        ).toISOString(),
      };
      await tick(1000);
      expect(listPolls()).toBe(1);
      expect(detailPolls()).toBe(step);
    }

    current = complete(current);
    await tick(1000);
    expect(detailPolls()).toBe(5);
    expect(listPolls()).toBe(2);
    expect(abortedListPolls).toBe(0);
    expect(uploadButton()).toBeEnabled();
  });

  it('resumes 1,000 ms list polling after a detail poll failure until the server job completes', async () => {
    let current = job();
    let accepted = false;
    const fetcher = mockApi((url, init) => {
      if (url === '/api/import-jobs')
        return { jobs: accepted ? [current] : [] };
      if (init.method === 'POST') {
        accepted = true;
        return json(current, 202);
      }
      throw new TypeError('Network unavailable.');
    });
    const listPolls = () =>
      fetcher.mock.calls.filter(([url]) => url === '/api/import-jobs').length;

    await mount();
    expect(listPolls()).toBe(1);

    await select([file().value]);
    expect(listPolls()).toBe(1);

    // First detail poll fails -> finish() resets phase to idle and invalidates jobsKey.
    await tick(1010);
    expect(alerts()).toContain('Network unavailable.');
    expect(listPolls()).toBe(2);
    expect(uploadButton()).toBeDisabled();

    // Now idle with an active job, jobsQuery polls GET /api/import-jobs every 1,000 ms.
    current = {
      ...current,
      stage: 'importing',
      processed: 2,
      total: 4,
      updated_at: '2026-09-12T12:00:03.000Z',
    };
    await tick(1010);
    expect(listPolls()).toBe(3);
    expect(
      screen.getByText(
        'history.json: Importing records · 2 / 4 rows processed',
      ),
    ).toBeInTheDocument();

    current = complete(current);
    await tick(1010);
    expect(listPolls()).toBe(4);
    expect(
      screen.getByText(/history.json: 3 observations added/),
    ).toBeInTheDocument();
    expect(uploadButton()).toBeEnabled();
  });
});

type JobsResponse = { jobs: ImportJob[] };
