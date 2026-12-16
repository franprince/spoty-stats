import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImportControls } from '../../src/components/ImportControls';
import {
  deckReading,
  holdBatch,
  noteJobs,
  settleBatch,
  watchJobs,
  type FinishedBatch,
} from '../../src/components/archive/import-tape';
import type { ImportJob } from '../../src/shared/import-jobs';
import type { Coverage } from '../../src/shared/types';

const clients: QueryClient[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});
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

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function mockApi(handler: (url: string, init: RequestInit) => unknown) {
  const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
    const response = await handler(url, init);
    return response instanceof Response ? response : json(response);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

async function tick(ms = 10) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const coverage: Coverage = {
  first: '2017-01-01T10:00:00Z',
  last: '2026-09-01T10:00:00Z',
  observations: 1200,
  effective: 1000,
  sources: [],
  reconciled: 0,
  review: 0,
  rejected: 0,
  revision: 7,
};

async function mount(onFinished = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  clients.push(client);
  const view = render(
    <QueryClientProvider client={client}>
      <ImportControls coverage={coverage} onFinished={onFinished} />
    </QueryClientProvider>,
  );
  await tick();
  return { ...view, onFinished };
}

async function select(names: string[]) {
  const user = userEvent.setup({ delay: null });
  await user.upload(
    screen.getByLabelText('History JSON files'),
    names.map((name) => new File(['[]'], name, { type: 'application/json' })),
  );
  await tick();
}

const deck = () => document.querySelector<HTMLElement>('.kit-deck')!;
const BATCH = 'spotystats-import-batch';

describe('deckReading', () => {
  it('reads the stages honestly: a number only when the server gives one', () => {
    expect(deckReading(undefined, null)).toMatchObject({
      plate: 'Import deck',
      title: 'Ready',
      counter: '--',
      reels: 'still',
      progress: 0,
      blank: true,
    });
    expect(deckReading(undefined, { name: 'a.json' })).toMatchObject({
      plate: 'a.json',
      title: 'Sending',
      subtitle: 'On its way to the server',
      counter: '--',
      reels: 'play',
      blank: false,
    });
    expect(deckReading(job({ stage: 'parsing' }), null)).toMatchObject({
      plate: 'history.json',
      title: 'Reading',
      subtitle: 'Opening the file',
      counter: '--',
      reels: 'play',
    });
    expect(
      deckReading(job({ stage: 'validating', total: 4 }), null),
    ).toMatchObject({
      title: 'Checking',
      subtitle: '4 rows to check',
      counter: '--',
    });
    expect(
      deckReading(job({ stage: 'importing', processed: 2, total: 4 }), null),
    ).toMatchObject({
      title: 'Recording',
      subtitle: '2 of 4 rows',
      counter: '50%',
      reels: 'wind',
      progress: 0.5,
    });
    expect(
      deckReading(job({ stage: 'importing', processed: 2, total: 3 }), null)
        .counter,
    ).toBe('66%');
    expect(
      deckReading(job({ stage: 'reconciling', processed: 1234 }), null),
    ).toMatchObject({
      title: 'Lining up',
      subtitle: '1,234 rows, matching overlaps',
      counter: '1,234',
      reels: 'wind',
      progress: 1,
    });
  });
});

describe('the import deck', () => {
  it('waits blank and ready, and fast-forwards while a file records', async () => {
    let current = job({ stage: 'importing', processed: 1, total: 4 });
    mockApi(() => ({ jobs: [current] }));
    await mount();
    expect(deck()).toHaveAttribute('data-reels', 'wind');
    expect(deck().style.getPropertyValue('--deck-right')).toBe('0.25');
    expect(deck()).toHaveTextContent('history.json');
    expect(deck()).toHaveTextContent('25%');
    current = complete(current);
    await tick(31000);
    expect(deck()).toHaveAttribute('data-blank');
    expect(deck()).toHaveTextContent('Ready');
    expect(
      screen.getByRole('button', { name: 'Import JSON files' }),
    ).toBeEnabled();
  });

  it('puts each job on a tape in the rack', async () => {
    mockApi(() => ({
      jobs: [
        complete(job()),
        job({
          id: 'job-2',
          name: 'broken.json',
          stage: 'failed',
          error: 'Invalid JSON.',
          retryable: true,
        }),
      ],
    }));
    await mount();
    const tapes = [
      ...document.querySelectorAll<HTMLElement>('.import-rack .kit-spine'),
    ];
    expect(
      tapes.map((tape) => tape.querySelector('.kit-spine-title')?.textContent),
    ).toEqual(['+3', 'Failed']);
    expect(tapes[1]).toHaveAttribute('data-blank');
    expect(
      screen.getByText(
        'history.json: 3 imported entries added · 1 skipped rows kept for review',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Retry broken.json' }),
    ).toBeInTheDocument();
  });
});

describe('the finished batch', () => {
  /** A server that accepts uploads and finishes each one on the next poll. */
  function server(results: Partial<ImportJob['result']>[]) {
    const jobs: ImportJob[] = [];
    let posted = 0;
    return mockApi((url, init) => {
      if (url === '/api/import-jobs') return { jobs };
      if (init.method === 'POST') {
        const accepted = job({
          id: `job-${++posted}`,
          name: new URL(url, 'http://x').searchParams.get('name')!,
        });
        jobs.push(accepted);
        return json(accepted, 202);
      }
      const at = jobs.findIndex((item) => url.endsWith('/' + item.id));
      jobs[at] = complete(jobs[at], results[at]);
      return jobs[at];
    });
  }

  it('hands up one summary for a selection of several files', async () => {
    server([
      { inserted: 3, records: 4 },
      { inserted: 5, records: 6, catalog_inserted: 2 },
    ]);
    const { onFinished } = await mount();
    await select([
      'Streaming_History_Audio_0.json',
      'Streaming_History_Audio_1.json',
    ]);
    await tick(1010);
    expect(onFinished).not.toHaveBeenCalled();
    await tick(1010);
    await tick(10);
    expect(onFinished).toHaveBeenCalledTimes(1);
    const batch: FinishedBatch = onFinished.mock.calls[0][0];
    expect(batch).toMatchObject({
      files: 2,
      name: '',
      inserted: 8,
      records: 10,
      rejected: 2,
      catalog: 2,
      before: {
        first: coverage.first,
        last: coverage.last,
        effective: 1000,
      },
    });
    expect(batch.key).toContain('job-2');
  });

  it('names the one file of a single import', async () => {
    server([{ inserted: 3 }]);
    const { onFinished } = await mount();
    await select(['history.json']);
    await tick(1010);
    await tick(10);
    expect(onFinished).toHaveBeenCalledWith(
      expect.objectContaining({ files: 1, name: 'history.json', inserted: 3 }),
    );
  });

  it.each([
    ['already imported', { already_imported: true, inserted: 0 }],
    ['nothing new', { inserted: 0 }],
  ])('has nothing to certify when %s', async (_, result) => {
    server([result]);
    const { onFinished } = await mount();
    await select(['history.json']);
    await tick(1010);
    await tick(10);
    expect(onFinished).not.toHaveBeenCalled();
  });

  it('has nothing to certify when the import fails', async () => {
    let current = job({ stage: 'importing', processed: 1, total: 4 });
    mockApi(() => ({ jobs: [current] }));
    const { onFinished } = await mount();
    expect(localStorage.getItem(BATCH)).toContain('job-1');
    current = {
      ...current,
      stage: 'failed',
      error: 'Broken.',
      updated_at: '2026-09-12T12:09:00.000Z',
    };
    await tick(31000);
    expect(onFinished).not.toHaveBeenCalled();
    expect(localStorage.getItem(BATCH)).toBeNull();
  });

  it('never certifies jobs that were finished before the page saw them', async () => {
    mockApi(() => ({ jobs: [complete(job())] }));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { onFinished } = await mount();
    expect(setItem.mock.calls.some(([key]) => key === BATCH)).toBe(false);
    await tick(31000);
    expect(onFinished).not.toHaveBeenCalled();
  });

  it('certifies a watched import that finished while the page was closed, once', async () => {
    let current = job({ stage: 'importing', processed: 1, total: 4 });
    mockApi(() => ({ jobs: [current] }));
    const first = await mount();
    first.unmount();
    current = complete(current, { inserted: 7 });
    const second = await mount();
    expect(second.onFinished).toHaveBeenCalledTimes(1);
    expect(second.onFinished).toHaveBeenCalledWith(
      expect.objectContaining({ inserted: 7, files: 1 }),
    );
    second.unmount();
    const third = await mount();
    expect(third.onFinished).not.toHaveBeenCalled();
  });

  it('keeps a finished job that the server stops listing', async () => {
    let jobs = [
      job({ stage: 'importing', processed: 1, total: 4 }),
      job({ id: 'job-2', name: 'b.json', stage: 'queued' }),
    ];
    mockApi(() => ({ jobs }));
    const { onFinished } = await mount();
    jobs = [
      complete(jobs[0], { inserted: 3 }),
      {
        ...jobs[1],
        stage: 'importing',
        updated_at: '2026-09-12T12:11:00.000Z',
      },
    ];
    await tick(1010);
    // The server keeps a few jobs and evicts the oldest complete ones.
    jobs = [jobs[1]];
    await tick(1010);
    jobs = [
      {
        ...complete(jobs[0], { inserted: 5 }),
        updated_at: '2026-09-12T12:12:00.000Z',
      },
    ];
    await tick(1010);
    await tick(31000);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledWith(
      expect.objectContaining({ files: 2, inserted: 8 }),
    );
  });
});

describe('settling a batch', () => {
  const ended = complete(job());

  it('never calls a job gone on a list older than its watch', () => {
    watchJobs(['job-1'], undefined, 10_000);
    expect(settleBatch([], new Date(12_000), 9_000)).toBe('pending');
    expect(settleBatch([], new Date(12_000), 12_000)).toBe('pending');
    // A list clearly newer than the watch proves it gone, without a result.
    expect(settleBatch([], new Date(20_000), 16_000)).toBeNull();
    expect(localStorage.getItem(BATCH)).toBeNull();
  });

  it('keeps how a watched job ended once seen', () => {
    watchJobs(['job-1'], undefined, 10_000);
    noteJobs([ended]);
    expect(settleBatch([], new Date(12_000), 9_000)).toMatchObject({
      files: 1,
      inserted: 3,
    });
  });

  it('stays open while a selection is between files, in any tab', () => {
    holdBatch(true, undefined, 10_000);
    watchJobs(['job-1'], undefined, 10_000);
    expect(settleBatch([ended], new Date(11_000), 11_000)).toBe('pending');
    holdBatch(false);
    expect(settleBatch([ended], new Date(11_000), 11_000)).toMatchObject({
      files: 1,
    });
  });

  it('lets a hold lapse on its own', () => {
    holdBatch(true, undefined, 10_000);
    watchJobs(['job-1'], undefined, 10_000);
    expect(
      settleBatch([ended], new Date(10_000 + 11 * 60_000), 11_000),
    ).toMatchObject({ files: 1 });
  });

  it('runs a retried job again', () => {
    watchJobs(['job-1'], undefined, 10_000);
    noteJobs([job({ stage: 'failed', retryable: true })]);
    const again = job({
      stage: 'queued',
      updated_at: '2026-09-12T12:20:00.000Z',
    });
    expect(settleBatch([again], new Date(30_000), 30_000)).toBe('pending');
  });
});
