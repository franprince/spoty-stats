import type { CalculatedResult, Executor } from './calculator';
import type { Calculation } from './request';

export class AnalyticsError extends Error {
  status = 503;
}

export const MAX_WORKER_QUEUE = 8;
export const MAX_WORKER_CONCURRENCY = 8;
// One worker unless ANALYTICS_WORKERS asks for more: each worker holds its
// own full copy of the archive in memory, and small hosts can't afford two.
export const DEFAULT_WORKER_CONCURRENCY = 1;

export function normalizeConcurrency(value?: number): number {
  if (value === undefined || !Number.isFinite(value))
    return DEFAULT_WORKER_CONCURRENCY;
  return Math.min(Math.max(1, Math.floor(value)), MAX_WORKER_CONCURRENCY);
}

export function parseWorkerConcurrency(raw?: string): number | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed))
    throw new Error(
      `Invalid ANALYTICS_WORKERS: expected an integer between 1 and ${MAX_WORKER_CONCURRENCY}.`,
    );
  const parsed = Number(trimmed);
  if (
    !Number.isInteger(parsed) ||
    parsed < 1 ||
    parsed > MAX_WORKER_CONCURRENCY
  )
    throw new Error(
      `Invalid ANALYTICS_WORKERS: expected an integer between 1 and ${MAX_WORKER_CONCURRENCY}.`,
    );
  return parsed;
}

type Job = {
  id: number;
  request: Calculation;
  now: number;
  signal: AbortSignal;
  resolve: (result: CalculatedResult) => void;
  reject: (error: Error) => void;
  detach: () => void;
};

type Slot = {
  worker?: Worker;
  active?: Job;
};

export type WorkerExecutorOptions = {
  concurrency?: number;
  maxQueueSize?: number;
  makeWorker?: () => Worker;
};

const defaultMakeWorker = () =>
  new Worker(new URL('../analytics-worker.ts', import.meta.url).href);

/** Bounded pool of read-only workers sharing one FIFO queue. The caller's signal includes the deadline. */
export function createWorkerExecutor(
  path: string,
  makeWorkerOrOptions:
    (() => Worker) | WorkerExecutorOptions = defaultMakeWorker,
  extraOptions: { concurrency?: number; maxQueueSize?: number } = {},
) {
  const options =
    typeof makeWorkerOrOptions === 'function'
      ? { ...extraOptions, makeWorker: makeWorkerOrOptions }
      : { ...makeWorkerOrOptions, ...extraOptions };
  const makeWorker = options.makeWorker ?? defaultMakeWorker;
  const concurrency = normalizeConcurrency(options.concurrency);
  const maxQueueSize = Math.max(
    0,
    Math.floor(options.maxQueueSize ?? MAX_WORKER_QUEUE),
  );
  const slots: Slot[] = Array.from({ length: concurrency }, () => ({}));
  const queue: Job[] = [];
  let nextId = 0;
  let closed = false;

  function resetSlot(slot: Slot) {
    const previous = slot.worker;
    slot.worker = undefined;
    void previous?.terminate();
  }

  function finishSlot(slot: Slot, error?: Error, result?: CalculatedResult) {
    const job = slot.active;
    slot.active = undefined;
    if (job) {
      job.detach();
      if (error) job.reject(error);
      else job.resolve(result!);
    }
    start();
  }

  function pickIdleSlot(): Slot | undefined {
    return (
      slots.find((slot) => !slot.active && slot.worker) ??
      slots.find((slot) => !slot.active)
    );
  }

  function start() {
    while (!closed && queue.length > 0) {
      const slot = pickIdleSlot();
      if (!slot) return;
      const job = queue.shift()!;
      slot.active = job;
      try {
        if (!slot.worker) {
          const current = makeWorker();
          slot.worker = current;
          current.onmessage = (
            event: MessageEvent<{
              id: number;
              result?: CalculatedResult;
              error?: string;
            }>,
          ) => {
            if (slot.worker !== current || slot.active?.id !== event.data.id)
              return;
            if (event.data.error) {
              resetSlot(slot);
              finishSlot(slot, new AnalyticsError(event.data.error));
            } else finishSlot(slot, undefined, event.data.result);
          };
          current.addEventListener('close', () => {
            if (slot.worker !== current) return;
            resetSlot(slot);
            finishSlot(
              slot,
              new AnalyticsError('Analytics worker stopped. Retry shortly.'),
            );
          });
          current.onerror = (event) => {
            event.preventDefault();
            if (slot.worker !== current) return;
            resetSlot(slot);
            finishSlot(
              slot,
              new AnalyticsError('Analytics worker stopped. Retry shortly.'),
            );
          };
        }
        slot.worker.postMessage({
          id: job.id,
          path,
          request: job.request,
          now: job.now,
        });
      } catch {
        resetSlot(slot);
        slot.active = undefined;
        job.detach();
        job.reject(
          new AnalyticsError(
            'Analytics worker could not start. Retry shortly.',
          ),
        );
      }
    }
  }

  const execute: Executor = (request, now, signal) =>
    new Promise((resolve, reject) => {
      if (closed || signal.aborted) {
        reject(new AnalyticsError('Analytics request cancelled.'));
        return;
      }
      const allBusy = slots.every((slot) => slot.active !== undefined);
      if (allBusy && queue.length >= maxQueueSize) {
        reject(new AnalyticsError('Analytics is busy. Retry shortly.'));
        return;
      }
      const job: Job = {
        id: ++nextId,
        request,
        now,
        signal,
        resolve,
        reject,
        detach: () => signal.removeEventListener('abort', abort),
      };
      function abort() {
        const activeSlot = slots.find((slot) => slot.active === job);
        if (activeSlot) {
          resetSlot(activeSlot);
          finishSlot(
            activeSlot,
            new AnalyticsError('Analytics deadline exceeded. Retry shortly.'),
          );
        } else {
          const index = queue.indexOf(job);
          if (index >= 0) queue.splice(index, 1);
          job.detach();
          reject(new AnalyticsError('Analytics request cancelled.'));
        }
      }
      signal.addEventListener('abort', abort, { once: true });
      queue.push(job);
      start();
    });

  return {
    concurrency,
    capacity: concurrency + maxQueueSize,
    execute,
    close() {
      closed = true;
      const jobs: Job[] = queue.splice(0);
      for (const slot of slots) {
        if (slot.active) {
          jobs.push(slot.active);
          slot.active = undefined;
        }
        resetSlot(slot);
      }
      for (const job of jobs) {
        job.detach();
        job.reject(new AnalyticsError('Analytics stopped.'));
      }
    },
  };
}
