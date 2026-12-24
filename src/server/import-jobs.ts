import { randomUUID } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import {
  chmod,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import type { ImportResult } from '../shared/types';
import { terminalImport, type ImportJob } from '../shared/import-jobs';

export class ImportJobError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

interface SavedJob extends ImportJob {
  mode: 'raw' | 'envelope';
}
interface Options {
  beforeStart?: (signal: AbortSignal) => Promise<void>;
  maxBytes?: number;
  maxSpoolBytes?: number;
  maxQueue?: number;
  maxJobs?: number;
  retentionMs?: number;
  timeoutMs?: number;
  writeFile?: (
    path: string,
    data: string,
    options: { mode: number },
  ) => Promise<void>;
  rename?: (oldPath: string, newPath: string) => Promise<void>;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const publicJob = (job: SavedJob): ImportJob => {
  const { mode: _mode, ...value } = job;
  void _mode;
  return { ...value };
};

/** One coordinated writer; durable status is outside the archive's write transaction. */
export async function createImportJobs(
  databasePath: string,
  options: Options = {},
) {
  if (databasePath === ':memory:')
    throw new Error('Background imports require a file-backed archive.');
  const dbPath = resolve(databasePath);
  const root = join(dirname(dbPath), basename(dbPath) + '-imports');
  await mkdir(root, { recursive: true, mode: 0o700 });
  await chmod(root, 0o700);
  const maxBytes = options.maxBytes ?? 512 * 1024 * 1024;
  const maxSpool = options.maxSpoolBytes ?? 1024 * 1024 * 1024;
  const maxQueue = options.maxQueue ?? 4;
  const maxJobs = options.maxJobs ?? 20;
  const retention = options.retentionMs ?? 24 * 3600000;
  const writeSnapshot = options.writeFile ?? writeFile;
  const renameSnapshot = options.rename ?? rename;
  const jobs = new Map<string, SavedJob>();
  const writes = new Map<string, Promise<void>>();
  const pendingWrites = new Map<string, string>();
  // Reserve whole uploads before streaming; retain their actual size until deletion.
  const spoolReservations = new Map<string, number>();
  const retiring = new Set<string>();
  let active: string | null = null;
  let child: ReturnType<typeof Bun.spawn> | undefined;
  let stopped = false;
  const shutdown = new AbortController();
  let pumping: Promise<void> | undefined;
  const file = (id: string, suffix: string) => {
    if (!uuid.test(id)) throw new ImportJobError('Import job not found.', 404);
    return join(root, id + suffix);
  };
  async function remove(id: string, suffix: string) {
    await unlink(file(id, suffix)).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (suffix === '.upload') spoolReservations.delete(id);
  }
  function persist(job: SavedJob) {
    const id = job.id;
    pendingWrites.set(id, JSON.stringify(job));
    const activeWrite = writes.get(id);
    if (activeWrite) return activeWrite;
    const drain = Promise.resolve().then(async () => {
      try {
        while (true) {
          const encoded = pendingWrites.get(id);
          if (encoded === undefined) break;
          pendingWrites.delete(id);
          await writeSnapshot(file(id, '.tmp'), encoded, { mode: 0o600 });
          await renameSnapshot(file(id, '.tmp'), file(id, '.json'));
        }
      } finally {
        if (writes.get(id) === drain) {
          writes.delete(id);
          pendingWrites.delete(id);
        }
      }
    });
    writes.set(id, drain);
    return drain;
  }
  async function prune() {
    for (const job of jobs.values()) {
      if (
        terminalImport(job) &&
        Date.now() - Date.parse(job.updated_at) >= retention
      ) {
        retiring.add(job.id);
        await writes.get(job.id);
        await remove(job.id, '.upload');
        await remove(job.id, '.json');
        await remove(job.id, '.tmp');
        jobs.delete(job.id);
        writes.delete(job.id);
        pendingWrites.delete(job.id);
        retiring.delete(job.id);
      }
    }
  }
  // Only filenames in our private, generated namespace can be inspected/cleaned.
  const entries = await readdir(root);
  for (const entry of entries) {
    if (!entry.endsWith('.json') || !uuid.test(entry.slice(0, -5))) continue;
    const id = entry.slice(0, -5);
    const saved = JSON.parse(
      await readFile(file(id, '.json'), 'utf8'),
    ) as SavedJob;
    if (
      saved.id !== id ||
      !['raw', 'envelope'].includes(saved.mode) ||
      typeof saved.name !== 'string' ||
      !Number.isFinite(Date.parse(saved.updated_at))
    )
      throw new Error(
        'Invalid saved import job; preserve the spool and inspect it.',
      );
    if (!terminalImport(saved)) {
      const incomplete = saved.stage === 'uploading';
      saved.stage = 'interrupted';
      saved.error = incomplete
        ? 'Upload was interrupted. Select the file again.'
        : 'Server restarted before completion was confirmed. Retry safely; existing records are deduplicated.';
      saved.updated_at = new Date().toISOString();
      saved.retryable =
        !incomplete && (await Bun.file(file(id, '.upload')).exists());
      if (incomplete) await remove(id, '.upload');
      await persist(saved);
    }
    jobs.set(id, saved);
    if (saved.stage === 'complete') await remove(id, '.upload');
  }
  for (const entry of entries) {
    const match = entry.match(/^([a-f0-9-]{36})\.(upload|tmp)$/);
    if (match && uuid.test(match[1]) && !jobs.has(match[1]))
      await remove(match[1], '.' + match[2]);
  }
  for (const job of jobs.values()) {
    const savedUpload = await stat(file(job.id, '.upload')).catch(() => null);
    if (savedUpload) spoolReservations.set(job.id, savedUpload.size);
  }
  await prune();

  const getSaved = (id: string) => {
    if (!uuid.test(id) || !jobs.has(id))
      throw new ImportJobError('Import job not found.', 404);
    return jobs.get(id)!;
  };
  const queuedCount = () =>
    [...jobs.values()].filter((job) => !terminalImport(job)).length;
  async function run(job: SavedJob) {
    active = job.id;
    let result: ImportResult | undefined;
    let workerError: string | undefined;
    let writeError: unknown;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await options.beforeStart?.(shutdown.signal);
      if (stopped) throw new Error('Server stopped before import started.');
      job.stage = 'parsing';
      job.updated_at = new Date().toISOString();
      await persist(job);
      child = Bun.spawn(
        [
          process.execPath,
          '--no-env-file',
          join(import.meta.dir, 'import-worker.ts'),
          dbPath,
          file(job.id, '.upload'),
          job.name,
          job.mode,
        ],
        {
          env: {
            PATH: process.env.PATH,
            NODE_ENV: process.env.NODE_ENV || 'production',
            TZ: 'UTC',
          },
          stdout: 'ignore',
          stderr: 'ignore',
          ipc(message: unknown) {
            if (!message || typeof message !== 'object') return;
            const value = message as Record<string, unknown>;
            if (value.result) result = value.result as ImportResult;
            if (typeof value.error === 'string')
              workerError = value.error.slice(0, 500);
            if (
              ['parsing', 'validating', 'importing', 'reconciling'].includes(
                String(value.stage),
              )
            ) {
              job.stage = value.stage as SavedJob['stage'];
              job.updated_at = new Date().toISOString();
              job.processed =
                typeof value.processed === 'number'
                  ? value.processed
                  : undefined;
              job.total =
                typeof value.total === 'number' ? value.total : undefined;
              void persist(job).catch((error) => {
                writeError = error;
                child?.kill();
              });
            }
          },
        },
      );
      timeout = setTimeout(
        () => {
          workerError =
            'Import exceeded its time limit. Retry the file or split it into smaller files.';
          child?.kill();
        },
        options.timeoutMs ?? 30 * 60000,
      );
      const exitCode = await child.exited;
      await writes.get(job.id);
      if (writeError) throw writeError;
      if (stopped)
        throw new Error(
          'Server stopped before completion was confirmed. Retry safely.',
        );
      if (exitCode !== 0 || !result)
        throw new Error(
          workerError || `Import process stopped (${exitCode}); retry safely.`,
        );
      job.result = result;
      job.name = result.name;
      job.stage = 'complete';
      job.retryable = false;
      job.error = undefined;
      job.updated_at = new Date().toISOString();
      await persist(job);
      await remove(job.id, '.upload');
    } catch (error) {
      job.stage = stopped ? 'interrupted' : 'failed';
      job.error =
        error instanceof Error ? error.message.slice(0, 500) : 'Import failed.';
      job.updated_at = new Date().toISOString();
      job.retryable = await Bun.file(file(job.id, '.upload')).exists();
      // A persistence failure remains visible in memory; do not claim success.
      await persist(job).catch(() => {});
    } finally {
      if (timeout) clearTimeout(timeout);
      child = undefined;
      active = null;
    }
  }
  function pump() {
    if (pumping || stopped) return;
    pumping = (async () => {
      while (!stopped) {
        const next = [...jobs.values()].find((job) => job.stage === 'queued');
        if (!next) break;
        await run(next);
      }
    })().finally(() => {
      pumping = undefined;
      if (!stopped && [...jobs.values()].some((job) => job.stage === 'queued'))
        pump();
    });
  }

  async function enqueue(
    request: Request,
    name: string,
    mode: SavedJob['mode'] = 'raw',
  ) {
    if (stopped) throw new ImportJobError('Server is stopping.', 503);
    if (
      !name.trim() ||
      name.length > 255 ||
      [...name].some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new ImportJobError(
        'A valid filename is required (maximum 255 characters).',
      );
    if (!request.body) throw new ImportJobError('An upload body is required.');
    await prune();
    if (jobs.size >= maxJobs) {
      const oldest = [...jobs.values()]
        .filter((job) => job.stage === 'complete')
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at))[0];
      if (oldest) {
        await writes.get(oldest.id);
        await remove(oldest.id, '.upload');
        await remove(oldest.id, '.json');
        jobs.delete(oldest.id);
        writes.delete(oldest.id);
        pendingWrites.delete(oldest.id);
      }
    }
    if (queuedCount() >= maxQueue || jobs.size >= maxJobs)
      throw new ImportJobError(
        'Import queue is full. Wait for pending jobs or retained jobs to expire.',
        429,
      );
    const header = request.headers.get('Content-Length');
    const declared = header === null ? undefined : Number(header);
    if (
      declared !== undefined &&
      (!Number.isSafeInteger(declared) || declared <= 0)
    )
      throw new ImportJobError('Invalid upload length.');
    if (declared !== undefined && declared > maxBytes)
      throw new ImportJobError('Files must be no larger than 512 MiB.', 413);
    const reserved = [...spoolReservations.values()].reduce((a, b) => a + b, 0);
    const reservation = declared ?? maxBytes;
    if (reserved + reservation > maxSpool)
      throw new ImportJobError(
        'Import upload storage is full. Retry after retained jobs expire.',
        429,
      );
    // No await between the final reservation check and its registration.
    if (queuedCount() >= maxQueue || jobs.size >= maxJobs)
      throw new ImportJobError('Import queue is full.', 429);
    const id = randomUUID();
    const now = new Date().toISOString();
    const job: SavedJob = {
      id,
      name: basename(name.replaceAll('\\', '/')),
      mode,
      stage: 'uploading',
      bytes: 0,
      created_at: now,
      updated_at: now,
      retryable: false,
    };
    jobs.set(id, job);
    spoolReservations.set(id, reservation);
    await persist(job);
    const reader = request.body.getReader();
    const cancelReader = async () => {
      try {
        await reader.cancel();
      } catch {
        /* The request may already be closed. */
      }
    };
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    let uploadTimedOut = false;
    const uploadTimeout = setTimeout(() => {
      uploadTimedOut = true;
      void cancelReader();
    }, 10 * 60000);
    try {
      handle = await open(file(id, '.upload'), 'wx', 0o600);
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (stopped || request.signal.aborted)
          throw new Error('Upload was interrupted.');
        job.bytes += value.byteLength;
        if (job.bytes > maxBytes || job.bytes > reservation)
          throw new ImportJobError('Upload exceeded its allowed size.', 413);
        let offset = 0;
        while (offset < value.byteLength) {
          const written = await handle.write(
            value,
            offset,
            value.byteLength - offset,
          );
          offset += written.bytesWritten;
        }
      }
      if (
        stopped ||
        uploadTimedOut ||
        request.signal.aborted ||
        !job.bytes ||
        (declared !== undefined && job.bytes !== declared)
      )
        throw new ImportJobError(
          'Upload was empty or interrupted. Select the file again.',
        );
      await handle.sync();
      await handle.close();
      handle = undefined;
      job.stage = 'queued';
      job.updated_at = new Date().toISOString();
      await persist(job);
      pump();
      return publicJob(job);
    } catch (error) {
      await cancelReader();
      await handle?.close();
      await remove(id, '.upload');
      job.stage = 'failed';
      job.error = error instanceof Error ? error.message : 'Upload failed.';
      job.updated_at = new Date().toISOString();
      await persist(job);
      throw error;
    } finally {
      clearTimeout(uploadTimeout);
      // Bun 1.3.5 can throw inside releaseLock on fully consumed HTTP request
      // streams (unlike constructed Request fixtures). Cleanup must not turn an
      // accepted import into an HTTP error; this request has no second reader.
      try {
        reader.releaseLock();
      } catch {
        /* Already consumed or cancelled. */
      }
      if (spoolReservations.has(id)) spoolReservations.set(id, job.bytes);
    }
  }
  return {
    enqueue,
    busy: () => active !== null,
    list: () =>
      [...jobs.values()]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(publicJob),
    get: (id: string) => publicJob(getSaved(id)),
    async retry(id: string) {
      const job = getSaved(id);
      if (stopped) throw new ImportJobError('Server is stopping.', 503);
      if (
        retiring.has(id) ||
        Date.now() - Date.parse(job.updated_at) >= retention
      )
        throw new ImportJobError(
          'This retained upload expired. Select the file again.',
          409,
        );
      if (
        !['failed', 'interrupted'].includes(job.stage) ||
        !job.retryable ||
        !(await Bun.file(file(id, '.upload')).exists())
      )
        throw new ImportJobError(
          'This job cannot be retried. Select the file again.',
          409,
        );
      // Another retry can win while file existence is checked asynchronously.
      if (!['failed', 'interrupted'].includes(job.stage))
        throw new ImportJobError('This import has already been queued.', 409);
      if (queuedCount() >= maxQueue)
        throw new ImportJobError('Import queue is full.', 429);
      job.stage = 'queued';
      job.error = undefined;
      job.result = undefined;
      job.processed = undefined;
      job.total = undefined;
      job.updated_at = new Date().toISOString();
      await persist(job);
      pump();
      return publicJob(job);
    },
    async wait(id: string) {
      while (!terminalImport(getSaved(id))) await Bun.sleep(100);
      const job = getSaved(id);
      if (job.stage !== 'complete' || !job.result)
        throw new ImportJobError(job.error || 'Import failed.');
      return job.result;
    },
    async close() {
      stopped = true;
      shutdown.abort(new Error('Server is stopping.'));
      child?.kill();
      await pumping;
      await Promise.allSettled(writes.values());
    },
  };
}

export type ImportJobs = Awaited<ReturnType<typeof createImportJobs>>;
