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
  onSpawn?: (child: DatabaseWorkerProcess) => void;
  validate?: (result: { code: number; stdout: string; stderr: string }) => void;
  onExitError?: (code: number, stderr: string) => Error;
}

/**
 * Runs a database worker to completion, buffers stdout/stderr alongside exit,
 * enforces optional spawn/validation hooks, and parses stdout as JSON.
 */
export async function runJsonDatabaseWorker<T>({
  workerPath,
  databasePath,
  args,
  onSpawn,
  validate,
  onExitError,
}: RunJsonDatabaseWorkerOptions): Promise<T> {
  const child = spawnDatabaseWorker({ workerPath, databasePath, args });
  onSpawn?.(child);
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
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
}
