import type { Database } from 'bun:sqlite';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

export class ArchiveExportError extends Error {
  readonly status: number;
  readonly retryAfter?: string;
  constructor(message: string, status = 503, retryAfter?: string) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface ArchiveExportOptions {
  /**
   * Longest the server waits on the worker for its next chunk before killing
   * it. Time spent waiting on a slow client does not count.
   */
  timeoutMs?: number;
  /** Maximum number of concurrent full-export worker processes. */
  maxConcurrent?: number;
  /** Optional custom worker script path (primarily for tests). */
  workerPath?: string;
}

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_MAX_CONCURRENT = 1;
const HEADERS = {
  'Content-Type': 'application/json',
  'Content-Disposition': 'attachment; filename="spoty-stats-archive.json"',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

interface ActiveExport {
  kill: () => void;
  exited: Promise<number>;
}

/**
 * Streams full archive backups from a read-only child process so snapshot queries
 * and JSON serialization never stall the HTTP event loop.
 */
export function createArchiveExport(
  db: Database,
  options: ArchiveExportOptions = {},
) {
  if (!db.filename || db.filename === ':memory:')
    throw new Error('Streaming archive export requires a file-backed archive.');
  const databasePath = realpathSync(db.filename);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxConcurrent = Math.max(
    1,
    Math.floor(options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT),
  );
  const workerPath =
    options.workerPath ?? join(import.meta.dir, 'archive-export-worker.ts');

  const active = new Set<ActiveExport>();
  let closed = false;

  async function stream(signal?: AbortSignal): Promise<Response> {
    if (closed) throw new ArchiveExportError('The server is stopping.', 503);
    if (signal?.aborted)
      throw new ArchiveExportError('Archive export aborted.', 499);
    if (active.size >= maxConcurrent)
      throw new ArchiveExportError(
        'An archive export is already in progress. Retry shortly.',
        503,
        '1',
      );

    const child = Bun.spawn({
      cmd: [process.execPath, '--no-env-file', workerPath, databasePath],
      cwd: dirname(databasePath),
      env: { TZ: 'UTC' },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });

    let finished = false;
    let aborted = false;
    let timedOut = false;
    const stderrPromise = new Response(child.stderr).text().catch(() => '');
    const reader = child.stdout.getReader();

    const terminate = () => {
      if (!finished) child.kill();
      void reader.cancel().catch(() => {});
    };
    const onAbort = () => {
      aborted = true;
      terminate();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    // Armed only while waiting on the worker, so a slow download never
    // trips it; a worker that stalls (or never starts writing) still does.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const readWorker = async () => {
      timer = setTimeout(() => {
        timedOut = true;
        terminate();
      }, timeoutMs);
      timer.unref?.();
      try {
        return await reader.read();
      } finally {
        clearTimeout(timer);
        timer = undefined;
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const entry: ActiveExport = {
      kill: () => {
        if (!finished) child.kill();
      },
      exited: child.exited.finally(() => {
        finished = true;
        cleanup();
        active.delete(entry);
      }),
    };
    active.add(entry);

    let first: Awaited<ReturnType<typeof reader.read>>;
    try {
      first = await readWorker();
    } catch (error) {
      terminate();
      await entry.exited;
      if (closed) throw new ArchiveExportError('The server is stopping.', 503);
      if (aborted) throw new ArchiveExportError('Archive export aborted.', 499);
      if (timedOut)
        throw new ArchiveExportError('Archive export timed out.', 504);
      throw new ArchiveExportError(
        error instanceof Error ? error.message : 'Archive export failed.',
        500,
      );
    }

    if (first.done) {
      const [code, stderr] = await Promise.all([entry.exited, stderrPromise]);
      if (closed) throw new ArchiveExportError('The server is stopping.', 503);
      if (aborted) throw new ArchiveExportError('Archive export aborted.', 499);
      if (timedOut)
        throw new ArchiveExportError('Archive export timed out.', 504);
      if (code !== 0)
        throw new ArchiveExportError(
          stderr.trim().slice(0, 300) || `Archive export failed (${code}).`,
          500,
        );
      throw new ArchiveExportError('Archive export produced no data.', 500);
    }

    let firstChunk: Uint8Array | undefined = first.value;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (firstChunk) {
          const chunk = firstChunk;
          firstChunk = undefined;
          controller.enqueue(chunk);
          return;
        }
        try {
          const { done, value } = await readWorker();
          if (!done) {
            controller.enqueue(value);
            return;
          }
        } catch (error) {
          terminate();
          await entry.exited;
          controller.error(
            error instanceof Error
              ? error
              : new Error('Archive export failed.'),
          );
          return;
        }
        const [code, stderr] = await Promise.all([entry.exited, stderrPromise]);
        if (closed) {
          controller.error(
            new ArchiveExportError('The server is stopping.', 503),
          );
          return;
        }
        if (aborted) {
          controller.error(
            new ArchiveExportError('Archive export aborted.', 499),
          );
          return;
        }
        if (timedOut) {
          controller.error(
            new ArchiveExportError('Archive export timed out.', 504),
          );
          return;
        }
        if (code !== 0) {
          controller.error(
            new ArchiveExportError(
              stderr.trim().slice(0, 300) || `Archive export failed (${code}).`,
              500,
            ),
          );
          return;
        }
        controller.close();
      },
      cancel() {
        aborted = true;
        terminate();
      },
    });

    return new Response(body, { status: 200, headers: HEADERS });
  }

  return {
    stream,
    activeCount: () => active.size,
    close(): Promise<void> {
      closed = true;
      const pending = [...active];
      for (const entry of pending) entry.kill();
      return Promise.allSettled(pending.map((entry) => entry.exited)).then(
        () => undefined,
      );
    },
  };
}

export type ArchiveExport = ReturnType<typeof createArchiveExport>;
