import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  runJsonDatabaseWorker,
  spawnDatabaseWorker,
} from '../../src/server/db-worker';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

describe('db-worker', () => {
  test('spawnDatabaseWorker invokes Bun.spawn with isolated options and args', async () => {
    const dir = await createTempDir('spotystats-db-worker-iso-');
    const databasePath = join(dir, 'archive.db');
    const workerPath = join(dir, 'env-worker.ts');
    await writeFile(
      workerPath,
      `
      process.stdout.write(JSON.stringify({
        cwd: process.cwd(),
        tz: process.env.TZ ?? null,
        parentSecret: process.env.SPOTY_STATS_DB_WORKER_TEST_SECRET ?? null,
        argv: process.argv.slice(2),
      }));
      `,
    );

    const previousSecret = process.env.SPOTY_STATS_DB_WORKER_TEST_SECRET;
    process.env.SPOTY_STATS_DB_WORKER_TEST_SECRET = 'should-not-inherit';
    const spawn = spyOn(Bun, 'spawn');
    try {
      const child = spawnDatabaseWorker({
        workerPath,
        databasePath,
        args: ['extra-1', 'extra-2'],
      });
      expect(spawn).toHaveBeenCalledTimes(1);
      expect(spawn.mock.calls[0]?.[0]).toEqual({
        cmd: [
          process.execPath,
          '--no-env-file',
          workerPath,
          databasePath,
          'extra-1',
          'extra-2',
        ],
        cwd: dirname(databasePath),
        env: { TZ: 'UTC' },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      });

      const [code, stdout] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
      ]);
      expect(code).toBe(0);
      expect(JSON.parse(stdout)).toEqual({
        cwd: dirname(databasePath),
        tz: 'UTC',
        parentSecret: null,
        argv: [databasePath, 'extra-1', 'extra-2'],
      });
    } finally {
      spawn.mockRestore();
      if (previousSecret === undefined) {
        delete process.env.SPOTY_STATS_DB_WORKER_TEST_SECRET;
      } else {
        process.env.SPOTY_STATS_DB_WORKER_TEST_SECRET = previousSecret;
      }
    }
  });

  test('runJsonDatabaseWorker parses JSON output and invokes onSpawn and validate', async () => {
    const dir = await createTempDir('spotystats-db-worker-json-');
    const databasePath = join(dir, 'archive.db');
    const workerPath = join(dir, 'ok-worker.ts');
    await writeFile(
      workerPath,
      `
      process.stdout.write(JSON.stringify({ ok: true, count: Number(process.argv[3]) }));
      `,
    );

    const events: string[] = [];
    let spawnedPid = 0;
    const result = await runJsonDatabaseWorker<{ ok: boolean; count: number }>({
      workerPath,
      databasePath,
      args: ['42'],
      onSpawn: (child) => {
        spawnedPid = child.pid;
        events.push('spawn');
      },
      validate: ({ code }) => {
        events.push(`validate:${code}`);
      },
    });

    expect(result).toEqual({ ok: true, count: 42 });
    expect(spawnedPid).toBeGreaterThan(0);
    expect(events).toEqual(['spawn', 'validate:0']);
  });

  test('runJsonDatabaseWorker handles non-zero exit with custom and default errors and runs validate first', async () => {
    const dir = await createTempDir('spotystats-db-worker-exit-');
    const databasePath = join(dir, 'archive.db');
    const workerPath = join(dir, 'fail-worker.ts');
    await writeFile(
      workerPath,
      `
      process.stderr.write('x'.repeat(400) + '\\n');
      process.exit(7);
      `,
    );

    // Default error truncates stderr to 300 characters.
    try {
      await runJsonDatabaseWorker({ workerPath, databasePath });
      throw new Error('Expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('x'.repeat(300));
    }

    // Custom onExitError receives exit code and full stderr.
    await expect(
      runJsonDatabaseWorker({
        workerPath,
        databasePath,
        onExitError: (code, stderr) =>
          new Error(`exit=${code} len=${stderr.trim().length}`),
      }),
    ).rejects.toThrow('exit=7 len=400');

    // validate runs ahead of onExitError (matching exporter.ts close/expiry precedence).
    await expect(
      runJsonDatabaseWorker({
        workerPath,
        databasePath,
        validate: () => {
          throw new Error('Controller closed.');
        },
        onExitError: () => new Error('Should not be thrown'),
      }),
    ).rejects.toThrow('Controller closed.');

    // Fallback default error when stderr is empty.
    const silentFailWorkerPath = join(dir, 'silent-fail-worker.ts');
    await writeFile(silentFailWorkerPath, `process.exit(9);`);
    await expect(
      runJsonDatabaseWorker({
        workerPath: silentFailWorkerPath,
        databasePath,
      }),
    ).rejects.toThrow('Database worker exited with code 9.');
  });

  test('runJsonDatabaseWorker rejects when stdout is invalid JSON', async () => {
    const dir = await createTempDir('spotystats-db-worker-badjson-');
    const databasePath = join(dir, 'archive.db');
    const workerPath = join(dir, 'bad-json-worker.ts');
    await writeFile(workerPath, `process.stdout.write('{not valid json');`);

    await expect(
      runJsonDatabaseWorker({ workerPath, databasePath }),
    ).rejects.toBeInstanceOf(SyntaxError);
  });
});
