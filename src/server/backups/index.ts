import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import {
  access,
  chmod,
  constants,
  lstat,
  mkdir,
  realpath,
  rename,
  stat,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  backupsDisabledMessage,
  disabledBackupStatus,
  type BackupStatus,
} from '../../shared/backups';
import { readState, writeState } from '../database';
import { removeFileIfExists } from '../fs';
import type { BackupConfig } from './config';
import {
  backupFileName,
  listBackups,
  pruneBackups,
  removeTemporaryBackups,
  syncDirectory,
  temporaryBackupName,
} from './files';
import { readBackupMarker } from './marker';

export { backupConfig, type BackupConfig } from './config';

export class BackupError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export interface BackupWorkerResult {
  revision: number;
  marker: string;
  exported_at: string;
  observations: number;
  bytes: number;
}
/** Writes one complete gzip backup to `outputPath`, created exclusively. */
export type BackupWorker = (
  databasePath: string,
  outputPath: string,
  signal: AbortSignal,
) => Promise<BackupWorkerResult>;

interface Options {
  /** Archive writers in flight: imports, Spotify polling, metadata, owner changes. */
  busy?: () => boolean;
  worker?: BackupWorker;
  now?: () => number;
  /** First scheduled check after start(); never immediately on a restart. */
  startupDelayMs?: number;
  tickMs?: number;
  /** How long Back up now waits for archive writers before giving up. */
  busyWaitMs?: number;
  timeoutMs?: number;
}

/** Operational state: lives in `state`, which portable backups never export. */
const stateKey = 'scheduled_backup';
interface Saved {
  last_success:
    (NonNullable<BackupStatus['last_success']> & { marker: string }) | null;
  last_error: BackupStatus['last_error'];
  /** Consecutive failed attempts; spaces out retries. */
  failures: number;
}

function loadSaved(db: Database): Saved {
  const empty: Saved = { last_success: null, last_error: null, failures: 0 };
  try {
    const value = JSON.parse(readState(db, stateKey) ?? 'null') as Saved | null;
    if (!value || typeof value !== 'object') return empty;
    const success = value.last_success;
    const error = value.last_error;
    return {
      last_success:
        success &&
        Number.isFinite(Date.parse(success.at)) &&
        Number.isSafeInteger(success.revision) &&
        Number.isSafeInteger(success.observations) &&
        Number.isSafeInteger(success.bytes) &&
        typeof success.file === 'string' &&
        typeof success.marker === 'string'
          ? success
          : null,
      last_error:
        error &&
        Number.isFinite(Date.parse(error.at)) &&
        typeof error.message === 'string'
          ? error
          : null,
      failures:
        Number.isSafeInteger(value.failures) && value.failures > 0
          ? value.failures
          : 0,
    };
  } catch {
    return empty;
  }
}

const spawnWorker =
  (timeoutMs: number): BackupWorker =>
  async (databasePath, outputPath, signal) => {
    signal.throwIfAborted();
    const child = Bun.spawn({
      cmd: [
        process.execPath,
        '--no-env-file',
        join(import.meta.dir, '../backup-worker.ts'),
        databasePath,
        outputPath,
      ],
      cwd: dirname(databasePath),
      env: { TZ: 'UTC' },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    let timedOut = false;
    const kill = () => child.kill();
    signal.addEventListener('abort', kill, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    try {
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      signal.throwIfAborted();
      if (timedOut)
        throw new Error(
          `The backup exceeded its time limit of ${Math.round(timeoutMs / 60000)} minutes.`,
        );
      if (code !== 0)
        throw new Error(
          stderr.trim().slice(0, 300) ||
            `The backup process stopped (${code}).`,
        );
      return JSON.parse(stdout) as BackupWorkerResult;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', kill);
    }
  };

/**
 * Optional scheduled backups: one writer at a time, each file complete or absent.
 * With no configuration every call reports that the feature is off.
 */
export async function createBackups(
  db: Database,
  databasePath: string,
  config: BackupConfig | null,
  options: Options = {},
) {
  if (!config)
    return {
      status: async (): Promise<BackupStatus> => ({ ...disabledBackupStatus }),
      runNow: async (): Promise<BackupStatus> => {
        throw new BackupError(backupsDisabledMessage);
      },
      running: () => false,
      idle: async () => {},
      tick: async () => {},
      start: () => () => {},
      close: async () => {},
    };
  if (databasePath === ':memory:' || db.filename === ':memory:')
    throw new Error('Scheduled backups require a file-backed archive.');
  const path = await realpath(databasePath);
  if (path !== (await realpath(db.filename)))
    throw new Error('Backup database path does not match the open archive.');
  const settings: BackupConfig = config;
  const directory = settings.directory;
  const now = options.now ?? Date.now;
  const intervalMs = settings.intervalHours * 3600000;
  const startupDelayMs = options.startupDelayMs ?? 60000;
  const tickMs = options.tickMs ?? 60000;
  const busyWaitMs = options.busyWaitMs ?? 60000;
  const worker = options.worker ?? spawnWorker(options.timeoutMs ?? 30 * 60000);
  const busy = () => options.busy?.() ?? false;
  const iso = (time: number) => new Date(time).toISOString();
  /** Never show server paths other than the folder the owner configured. */
  const describe = (error: unknown) =>
    (error instanceof Error ? error.message : 'Backup failed.')
      .replaceAll(directory, '\0')
      .replaceAll(dirname(path), 'the archive folder')
      .replaceAll('\0', settings.configured)
      .slice(0, 300);

  async function prepareDirectory() {
    try {
      // Only a folder this feature creates is made private; an existing one is the owner's.
      await mkdir(directory, { recursive: true, mode: 0o700 });
      if (!(await stat(directory)).isDirectory())
        throw new Error('it is not a folder');
      await access(directory, constants.R_OK | constants.W_OK | constants.X_OK);
    } catch (error) {
      throw new Error(
        `BACKUP_DIR (${settings.configured}) cannot be used for backups: ${describe(error)}`,
      );
    }
  }
  await prepareDirectory();
  await removeTemporaryBackups(directory);

  const created = now();
  let saved = loadSaved(db);
  let unsaved = false;
  let closed = false;
  let current: Promise<void> | undefined;
  let abort: AbortController | undefined;
  let stopTimer: (() => void) | undefined;

  function persist() {
    try {
      writeState(db, stateKey, JSON.stringify(saved));
      unsaved = false;
    } catch {
      // The archive is locked by a writer; memory stays authoritative until a later tick.
      unsaved = true;
    }
  }

  function dueAt() {
    const base = saved.last_success
      ? Date.parse(saved.last_success.at) + intervalMs
      : created;
    // Bounded effort: a failure is retried on the next tick; repeated failures
    // wait 5, 10, 20… minutes, at most one interval.
    const retry =
      saved.failures && saved.last_error
        ? Date.parse(saved.last_error.at) +
          (saved.failures === 1
            ? 0
            : Math.min(
                intervalMs,
                300000 * 2 ** Math.min(saved.failures - 2, 12),
              ))
        : 0;
    return Math.max(base, retry);
  }

  /** Unchanged archive whose last backup file is still in the folder. */
  async function upToDate() {
    const last = saved.last_success;
    if (!last || readBackupMarker(db).marker !== last.marker) return false;
    const file = await lstat(join(directory, last.file)).catch(() => null);
    return !!file?.isFile() && file.size === last.bytes;
  }

  async function execute(manual: boolean, signal: AbortSignal) {
    const temporary = join(directory, temporaryBackupName(randomUUID()));
    try {
      if (manual) {
        // Mirrors imports waiting for background activity before they start.
        const deadline = Date.now() + busyWaitMs;
        while (busy()) {
          signal.throwIfAborted();
          if (Date.now() >= deadline)
            throw new Error(
              'The archive is being changed by other activity. Try the backup again shortly.',
            );
          await Bun.sleep(100);
        }
      }
      await prepareDirectory();
      await removeTemporaryBackups(directory);
      signal.throwIfAborted();
      const info = await worker(path, temporary, signal);
      signal.throwIfAborted();
      const exported = Date.parse(info?.exported_at);
      if (
        !info ||
        ![info.revision, info.observations, info.bytes].every(
          (value) => Number.isSafeInteger(value) && value >= 0,
        ) ||
        typeof info.marker !== 'string' ||
        !Number.isFinite(exported)
      )
        throw new Error('The backup worker returned invalid details.');
      const file = await lstat(temporary);
      if (!file.isFile() || !info.bytes || file.size !== info.bytes)
        throw new Error('The backup file is incomplete.');
      await chmod(temporary, 0o600);
      let at = exported;
      let name = backupFileName(new Date(at), info.revision);
      // Two backups of one revision within the same second keep distinct names.
      for (
        let attempt = 0;
        await lstat(join(directory, name)).catch(() => null);
        attempt++
      ) {
        if (attempt >= 60)
          throw new Error('A backup with this name already exists.');
        at += 1000;
        name = backupFileName(new Date(at), info.revision);
      }
      // Atomic within the folder: the final name only ever refers to a complete file.
      await rename(temporary, join(directory, name));
      await syncDirectory(directory);
      saved = {
        last_success: {
          at: iso(exported),
          revision: info.revision,
          observations: info.observations,
          bytes: info.bytes,
          file: name,
          marker: info.marker,
        },
        last_error: null,
        failures: 0,
      };
      persist();
      try {
        await pruneBackups(directory, settings.keep);
      } catch (error) {
        saved.last_error = {
          at: iso(now()),
          message: `The backup was written, but older backups could not be removed: ${describe(error)}`,
        };
        persist();
      }
    } catch (error) {
      await removeFileIfExists(temporary).catch(() => {});
      // A shutdown is not a failure of the backup; the next start retries if due.
      if (closed) return;
      saved = {
        ...saved,
        last_error: { at: iso(now()), message: describe(error) },
        failures: saved.failures + 1,
      };
      persist();
      console.error(`[backup] Backup failed: ${saved.last_error!.message}`);
    }
  }

  /** Single flight: a second request joins the run already in progress. */
  function begin(manual: boolean) {
    if (!current) {
      abort = new AbortController();
      current = execute(manual, abort.signal).finally(() => {
        current = undefined;
        abort = undefined;
      });
    }
    return current;
  }

  async function tick() {
    if (closed || current) return;
    if (unsaved) persist();
    if (now() < dueAt() || busy()) return;
    try {
      if (await upToDate()) return;
    } catch {
      // An unreadable marker is reported by the attempt itself.
    }
    // Do not snapshot while an import or another writer is at work; try next tick.
    if (closed || current || busy()) return;
    await begin(false);
  }

  async function status(): Promise<BackupStatus> {
    let files: BackupStatus['files'] = null;
    try {
      const list = await listBackups(directory);
      files = {
        count: list.length,
        bytes: list.reduce((total, file) => total + file.bytes, 0),
      };
    } catch {
      // Reported as unknown rather than as an empty folder.
    }
    let changed: boolean | null = null;
    if (saved.last_success)
      try {
        changed = readBackupMarker(db).marker !== saved.last_success.marker;
      } catch {
        changed = null;
      }
    const success = saved.last_success;
    return {
      enabled: true,
      directory: settings.configured,
      interval_hours: settings.intervalHours,
      keep: settings.keep,
      running: !!current,
      last_success: success && {
        at: success.at,
        revision: success.revision,
        observations: success.observations,
        bytes: success.bytes,
        file: success.file,
      },
      last_error: saved.last_error && { ...saved.last_error },
      files,
      next_due_at: iso(Math.max(dueAt(), created + startupDelayMs)),
      changed_since_last: changed,
    };
  }

  return {
    status,
    /** Starts a backup unless one is running; either way reports the status. */
    async runNow() {
      if (closed) throw new BackupError('The server is stopping.', 503);
      void begin(true);
      return status();
    },
    running: () => !!current,
    /** Resolves when no backup is in progress. */
    idle: async () => {
      while (current) await current;
    },
    tick,
    start() {
      let timer = setTimeout(function check() {
        void tick().catch(() => {});
        timer = setTimeout(check, tickMs);
      }, startupDelayMs);
      stopTimer = () => clearTimeout(timer);
      return stopTimer;
    },
    async close() {
      closed = true;
      stopTimer?.();
      abort?.abort(new Error('The server is stopping.'));
      while (current) await current;
      await removeTemporaryBackups(directory).catch(() => {});
      if (unsaved) persist();
    },
  };
}

export type Backups = Awaited<ReturnType<typeof createBackups>>;
