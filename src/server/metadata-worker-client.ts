import { createWorkerSlot } from './worker-slot';
import type {
  BacklogCandidatesScanResult,
  MetadataCoverageScanResult,
} from './metadata-scan';
import type {
  MetadataWorkerRequest,
  MetadataWorkerResponse,
} from './metadata-worker';

export const DEFAULT_METADATA_WORKER_QUEUE = 16;
export const DEFAULT_METADATA_WORKER_TIMEOUT_MS = 30_000;

export class MetadataWorkerError extends Error {
  readonly status = 503;
  readonly retryAfter = '1';
  constructor(message: string) {
    super(message);
    this.name = 'MetadataWorkerError';
  }
}

export class MetadataWorkerFallbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MetadataWorkerFallbackError';
  }
}

export interface MetadataWorkerClientOptions {
  makeWorker?: () => Worker;
  maxQueueSize?: number;
  timeoutMs?: number;
}

type MetadataWorkerSuccessResponse = Exclude<
  MetadataWorkerResponse,
  { error: string }
>;

type PendingJob = {
  id: number;
  payload: MetadataWorkerRequest;
  signal?: AbortSignal;
  resolve: (response: MetadataWorkerSuccessResponse) => void;
  reject: (error: Error) => void;
  detach: () => void;
  clearTimer: () => void;
  startTimer: () => void;
};

const defaultMakeWorker = () =>
  new Worker(new URL('./metadata-worker.ts', import.meta.url).href);

/**
 * Dedicated single-worker client for read-only metadata scans with bounded
 * queue depth, per-request timeout, AbortSignal cancellation, and clean
 * fallback classification on start failure or unexpected worker stop.
 */
export function createMetadataWorkerClient(
  path: string,
  options: MetadataWorkerClientOptions = {},
) {
  const makeWorker = options.makeWorker ?? defaultMakeWorker;
  const maxQueueSize = Math.max(
    0,
    Math.floor(options.maxQueueSize ?? DEFAULT_METADATA_WORKER_QUEUE),
  );
  const timeoutMs = Math.max(
    1,
    Math.floor(options.timeoutMs ?? DEFAULT_METADATA_WORKER_TIMEOUT_MS),
  );

  const slot = createWorkerSlot<MetadataWorkerRequest, MetadataWorkerResponse>(
    makeWorker,
  );
  const queue: PendingJob[] = [];
  let active: PendingJob | undefined;
  let nextId = 0;
  let closed = false;
  let draining = false;

  function finishActive(
    error?: Error,
    response?: MetadataWorkerSuccessResponse,
  ) {
    const job = active;
    active = undefined;
    if (job) {
      job.clearTimer();
      job.detach();
      if (error) job.reject(error);
      else job.resolve(response!);
    }
    if (!draining) start();
  }

  function start() {
    if (draining) return;
    draining = true;
    try {
      while (!closed && !active && queue.length > 0) {
        const job = queue.shift()!;
        if (job.signal?.aborted) {
          job.clearTimer();
          job.detach();
          job.reject(new MetadataWorkerError('Metadata request cancelled.'));
          continue;
        }
        active = job;
        job.startTimer();
        slot.run(job.payload, (event) => {
          if (active !== job) return;
          if (event.type === 'message') {
            if ('error' in event.data) {
              slot.reset();
              finishActive(new MetadataWorkerFallbackError(event.data.error));
            } else {
              finishActive(undefined, event.data);
            }
          } else if (event.type === 'start-failed') {
            finishActive(
              new MetadataWorkerFallbackError(
                'Metadata worker failed to start.',
              ),
            );
          } else {
            finishActive(
              new MetadataWorkerFallbackError(
                'Metadata worker stopped unexpectedly.',
              ),
            );
          }
        });
      }
    } finally {
      draining = false;
    }
  }

  function dispatch(
    makePayload: (id: number) => MetadataWorkerRequest,
    signal?: AbortSignal,
  ): Promise<MetadataWorkerSuccessResponse> {
    return new Promise((resolve, reject) => {
      if (closed) {
        reject(new MetadataWorkerError('Metadata worker is closed.'));
        return;
      }
      if (signal?.aborted) {
        reject(new MetadataWorkerError('Metadata request cancelled.'));
        return;
      }
      if (active !== undefined && queue.length >= maxQueueSize) {
        reject(
          new MetadataWorkerError('Metadata worker is busy. Retry shortly.'),
        );
        return;
      }

      const id = ++nextId;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const clearTimer = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
      };

      const job: PendingJob = {
        id,
        payload: makePayload(id),
        signal,
        resolve,
        reject,
        detach: () => signal?.removeEventListener('abort', onAbort),
        clearTimer,
        startTimer: () => {
          timer = setTimeout(() => {
            if (active === job) {
              slot.reset();
              finishActive(
                new MetadataWorkerError(
                  'Metadata scan timed out. Retry shortly.',
                ),
              );
            }
          }, timeoutMs);
          timer.unref?.();
        },
      };

      function onAbort() {
        if (active === job) {
          slot.reset();
          finishActive(new MetadataWorkerError('Metadata request cancelled.'));
        } else {
          const index = queue.indexOf(job);
          if (index >= 0) queue.splice(index, 1);
          job.clearTimer();
          job.detach();
          reject(new MetadataWorkerError('Metadata request cancelled.'));
        }
      }

      signal?.addEventListener('abort', onAbort, { once: true });
      queue.push(job);
      start();
    });
  }

  return {
    isWarm: () => slot.isWarm(),
    async coverage(signal?: AbortSignal): Promise<MetadataCoverageScanResult> {
      const response = await dispatch(
        (id) => ({ id, path, kind: 'coverage' }),
        signal,
      );
      if (response.kind !== 'coverage') {
        throw new MetadataWorkerFallbackError(
          'Unexpected metadata worker response kind.',
        );
      }
      return response.result;
    },
    async backlogCandidates(
      now: number,
      limit: number,
      signal?: AbortSignal,
    ): Promise<BacklogCandidatesScanResult> {
      const response = await dispatch(
        (id) => ({ id, path, kind: 'backlog', now, limit }),
        signal,
      );
      if (response.kind !== 'backlog') {
        throw new MetadataWorkerFallbackError(
          'Unexpected metadata worker response kind.',
        );
      }
      return response.result;
    },
    close() {
      closed = true;
      const pending = queue.splice(0);
      if (active) {
        pending.unshift(active);
        active = undefined;
      }
      slot.reset();
      for (const job of pending) {
        job.clearTimer();
        job.detach();
        job.reject(new MetadataWorkerError('Metadata worker stopped.'));
      }
    },
  };
}
