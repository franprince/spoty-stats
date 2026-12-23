import { dirname } from 'node:path';

export interface SpawnDatabaseWorkerOptions {
  workerPath: string;
  databasePath: string;
  args?: readonly string[];
}

/**
 * Spawns an isolated database worker subprocess with UTC timezone, no env file
 * loading, cwd set to the database directory, ignored stdin, and piped stdio.
 */
export function spawnDatabaseWorker({
  workerPath,
  databasePath,
  args = [],
}: SpawnDatabaseWorkerOptions) {
  return Bun.spawn({
    cmd: [process.execPath, '--no-env-file', workerPath, databasePath, ...args],
    cwd: dirname(databasePath),
    env: { TZ: 'UTC' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

export type DatabaseWorkerProcess = ReturnType<typeof spawnDatabaseWorker>;

export interface RunJsonDatabaseWorkerOptions {
  workerPath: string;
  databasePath: string;
  args?: readonly string[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onSpawn?: (child: DatabaseWorkerProcess) => void;
  validate?: (result: { code: number; stdout: string; stderr: string }) => void;
  onTimeout?: (timeoutMs: number) => Error;
  onExitError?: (code: number, stderr: string) => Error;
}

/**
 * Runs a database worker to completion, buffers stdout/stderr alongside exit,
 * enforces optional abort/timeout/validation hooks, and parses stdout as JSON.
 */
export async function runJsonDatabaseWorker<T>({
  workerPath,
  databasePath,
  args,
  signal,
  timeoutMs,
  onSpawn,
  validate,
  onTimeout,
  onExitError,
}: RunJsonDatabaseWorkerOptions): Promise<T> {
  signal?.throwIfAborted();
  const child = spawnDatabaseWorker({ workerPath, databasePath, args });
  let timedOut = false;
  const kill = () => child.kill();
  signal?.addEventListener('abort', kill, { once: true });
  const timer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          timedOut = true;
          child.kill();
        }, timeoutMs)
      : undefined;
  try {
    onSpawn?.(child);
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    signal?.throwIfAborted();
    if (timedOut) {
      throw onTimeout
        ? onTimeout(timeoutMs!)
        : new Error(`Database worker timed out after ${timeoutMs}ms.`);
    }
    validate?.({ code, stdout, stderr });
    if (code !== 0) {
      throw onExitError
        ? onExitError(code, stderr)
        : new Error(
            stderr.trim().slice(0, 300) ||
              `Database worker exited with code ${code}.`,
          );
    }
    return JSON.parse(stdout) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', kill);
  }
}
