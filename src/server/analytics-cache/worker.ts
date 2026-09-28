import type { CalculatedResult, Executor } from './calculator';
import type { Calculation } from './request';

export class AnalyticsError extends Error {
  status = 503;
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
/** One worker, at most eight queued requests. The caller's signal includes the deadline. */
export function createWorkerExecutor(
  path: string,
  makeWorker = () =>
    new Worker(new URL('../analytics-worker.ts', import.meta.url).href),
) {
  let worker: Worker | undefined;
  let active: Job | undefined;
  const queue: Job[] = [];
  let nextId = 0;
  let closed = false;
  function reset() {
    const previous = worker;
    worker = undefined;
    void previous?.terminate();
  }
  function finish(error?: Error, result?: CalculatedResult) {
    const job = active;
    active = undefined;
    if (job) {
      job.detach();
      if (error) job.reject(error);
      else job.resolve(result!);
    }
    start();
  }
  function start() {
    if (active || closed || !queue.length) return;
    active = queue.shift()!;
    try {
      if (!worker) {
        worker = makeWorker();
        const current = worker;
        worker.onmessage = (
          event: MessageEvent<{
            id: number;
            result?: CalculatedResult;
            error?: string;
          }>,
        ) => {
          if (worker !== current || active?.id !== event.data.id) return;
          if (event.data.error) {
            reset();
            finish(new AnalyticsError(event.data.error));
          } else finish(undefined, event.data.result);
        };
        worker.addEventListener('close', () => {
          if (worker !== current) return;
          reset();
          finish(
            new AnalyticsError('Analytics worker stopped. Retry shortly.'),
          );
        });
        worker.onerror = (event) => {
          event.preventDefault();
          if (worker !== current) return;
          reset();
          finish(
            new AnalyticsError('Analytics worker stopped. Retry shortly.'),
          );
        };
      }
      worker.postMessage({
        id: active.id,
        path,
        request: active.request,
        now: active.now,
      });
    } catch {
      reset();
      finish(
        new AnalyticsError('Analytics worker could not start. Retry shortly.'),
      );
    }
  }
  const execute: Executor = (request, now, signal) =>
    new Promise((resolve, reject) => {
      if (closed || signal.aborted) {
        reject(new AnalyticsError('Analytics request cancelled.'));
        return;
      }
      if (active && queue.length >= 8) {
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
        if (active === job) {
          reset();
          finish(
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
    execute,
    close() {
      closed = true;
      reset();
      const jobs = [...queue.splice(0), ...(active ? [active] : [])];
      active = undefined;
      for (const job of jobs) {
        job.detach();
        job.reject(new AnalyticsError('Analytics stopped.'));
      }
    },
  };
}
