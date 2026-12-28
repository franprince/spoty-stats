import { afterEach, describe, expect, test } from 'bun:test';
import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openDatabase } from '../../src/server/database';
import {
  createImportJobs,
  type ImportJobs,
} from '../../src/server/import-jobs';
import { createApp } from '../../src/server/http';
import { exportBackup } from '../../src/server/importer';
import { terminalImport, type ImportJob } from '../../src/shared/import-jobs';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

const resources: {
  root: string;
  db: ReturnType<typeof openDatabase>;
  jobs?: ImportJobs;
}[] = [];
const servers: ReturnType<typeof Bun.serve>[] = [];
async function setup(options: Parameters<typeof createImportJobs>[1] = {}) {
  const root = createTempDir('spotystats-import-test-');
  const path = join(root, 'archive.db');
  const db = openDatabase(path);
  const resource = { root, db, jobs: await createImportJobs(path, options) };
  resources.push(resource);
  return { ...resource, path };
}
afterEach(async () => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const { db, jobs } of resources.splice(0)) {
    await jobs?.close();
    db.close();
  }
});
afterEach(removeTempDirs);
const history = (n = 1) =>
  Array.from({ length: n }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString(),
    master_metadata_track_name: 'Synthetic fixture',
    master_metadata_album_artist_name: 'Synthetic artist',
    spotify_track_uri: 'spotify:track:AAAAAAAAAAAAAAAAAAAAAA',
    ms_played: index % 2 ? 12345 : 0,
  }));
const upload = (data: unknown) =>
  new Request('http://127.0.0.1/upload', {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
  });
async function finished(jobs: ImportJobs, id: string) {
  const deadline = Date.now() + 20000;
  while (!terminalImport(jobs.get(id))) {
    if (Date.now() > deadline) throw new Error('Job did not finish.');
    await Bun.sleep(10);
  }
  return jobs.get(id);
}
async function waitForJob(
  jobs: ImportJobs,
  id: string,
  ready: (job: ImportJob) => boolean,
) {
  const deadline = Date.now() + 20000;
  let current = jobs.get(id);
  while (!ready(current)) {
    if (Date.now() > deadline) {
      throw new Error(
        `Job did not reach expected state (last=${JSON.stringify(current)}).`,
      );
    }
    await Bun.sleep(10);
    current = jobs.get(id);
  }
  return current;
}
async function persistedJob(path: string, ready: (job: ImportJob) => boolean) {
  const deadline = Date.now() + 20000;
  let last: ImportJob | undefined;
  while (true) {
    try {
      const parsed = JSON.parse(await readFile(path, 'utf8')) as ImportJob;
      last = parsed;
      if (ready(parsed)) return parsed;
    } catch {
      /* Snapshot file may not exist or be mid-write before the first rename completes. */
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Persisted job did not reach expected state (last=${JSON.stringify(last)}).`,
      );
    }
    await Bun.sleep(10);
  }
}

describe('durable offline import jobs', () => {
  test('imports in a child, preserves raw records, deduplicates retries and removes completed uploads', async () => {
    const { jobs, db, root } = await setup();
    const first = await jobs.enqueue(upload(history(2)), 'history.json');
    const complete = await finished(jobs, first.id);
    expect(complete.stage).toBe('complete');
    expect(complete.result?.inserted).toBe(2);
    expect(
      db.query('SELECT ms_played FROM observations ORDER BY occurred_at').all(),
    ).toEqual([{ ms_played: 0 }, { ms_played: 12345 }]);
    expect((await stat(join(root, 'archive.db-imports'))).mode & 0o777).toBe(
      0o700,
    );
    expect(
      (await stat(join(root, 'archive.db-imports', first.id + '.json'))).mode &
        0o777,
    ).toBe(0o600);
    // The job reports complete just before its upload is removed, so wait for the removal.
    const removal = Date.now() + 2000;
    while (
      (await readdir(join(root, 'archive.db-imports'))).includes(
        first.id + '.upload',
      ) &&
      Date.now() < removal
    )
      await Bun.sleep(10);
    expect(await readdir(join(root, 'archive.db-imports'))).not.toContain(
      first.id + '.upload',
    );
    const repeat = await jobs.enqueue(upload(history(2)), 'renamed.json');
    expect((await finished(jobs, repeat.id)).result?.already_imported).toBe(
      true,
    );
    expect(
      db.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: 2 });
  });

  test('invalid JSON and invalid backup rollback are visible and retained for safe retry', async () => {
    const { jobs, db } = await setup();
    const bad = await jobs.enqueue(
      new Request('http://localhost/upload', {
        method: 'POST',
        body: 'not-json',
      }),
      'bad.json',
    );
    const failed = await finished(jobs, bad.id);
    expect(failed.stage).toBe('failed');
    expect(failed.error).toBe('The uploaded file is not valid JSON.');
    expect(failed.retryable).toBe(true);
    await jobs.retry(bad.id);
    expect((await finished(jobs, bad.id)).stage).toBe('failed');
    const seed = await jobs.enqueue(upload(history()), 'valid.json');
    await finished(jobs, seed.id);
    const before = exportBackup(db);
    const invalid = {
      ...before,
      observations: [
        ...before.observations,
        { id: 'invalid', raw_json: '{}', source: 'recent', occurrence: 0 },
      ],
    };
    const restore = await jobs.enqueue(upload(invalid), 'invalid-backup.json');
    expect((await finished(jobs, restore.id)).stage).toBe('failed');
    expect(exportBackup(db).observations).toEqual(before.observations);
    expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  test('bounds queued jobs, payload bytes and private identifiers', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { jobs } = await setup({
      maxQueue: 1,
      beforeStart: () => gate,
      maxBytes: 2000,
    });
    try {
      const pending = await jobs.enqueue(
        upload(history()),
        '../../history.json',
      );
      expect(pending.name).toBe('history.json');
      await expect(
        jobs.enqueue(upload(history()), 'second.json'),
      ).rejects.toThrow('queue is full');
      expect(() => jobs.get('../../archive.db')).toThrow('not found');
      release();
      await finished(jobs, pending.id);
      await expect(
        jobs.enqueue(
          new Request('http://localhost/upload', {
            method: 'POST',
            body: 'x'.repeat(2001),
            headers: { 'Content-Length': '2001' },
          }),
          'large.json',
        ),
      ).rejects.toThrow('512 MiB');
      await expect(
        jobs.enqueue(
          new Request('http://localhost/upload', {
            method: 'POST',
            body: 'x'.repeat(2001),
          }),
          'chunked.json',
        ),
      ).rejects.toThrow('allowed size');
      expect(
        jobs.list().find((job) => job.name === 'chunked.json')?.retryable,
      ).toBe(false);
    } finally {
      release();
    }
  });

  test('interrupted work stays visible across restarts and retries without loss', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { jobs, path, db } = await setup({ beforeStart: () => gate });
    const job = await jobs.enqueue(upload(history(3)), 'pending.json');
    const closing = jobs.close();
    release();
    await closing;
    expect(jobs.get(job.id).stage).toBe('interrupted');
    const restarted = await createImportJobs(path);
    try {
      expect(restarted.get(job.id).retryable).toBe(true);
      await restarted.retry(job.id);
      expect((await finished(restarted, job.id)).result?.inserted).toBe(3);
      expect(db.query('SELECT COUNT(*) AS n FROM observations').get()).toEqual({
        n: 3,
      });
    } finally {
      await restarted.close();
    }
  });

  test('reserves bounded storage atomically across concurrent streamed uploads', async () => {
    const { jobs } = await setup({ maxBytes: 1000, maxSpoolBytes: 1500 });
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value;
      },
    });
    const request = new Request('http://localhost/upload', {
      method: 'POST',
      body,
    });
    const first = jobs.enqueue(request, 'stream.json');
    try {
      while (jobs.list().length === 0) await Bun.sleep(5);
      await expect(
        jobs.enqueue(upload(history()), 'second.json'),
      ).rejects.toThrow('storage is full');
    } finally {
      controller.enqueue(new TextEncoder().encode(JSON.stringify(history())));
      controller.close();
    }
    const job = await first;
    expect((await finished(jobs, job.id)).stage).toBe('complete');
    const second = await jobs.enqueue(upload(history()), 'second.json');
    expect((await finished(jobs, second.id)).result?.already_imported).toBe(
      true,
    );
  });

  test('health remains responsive while a real child parses/imports a large fixture', async () => {
    const { jobs, db } = await setup();
    const app = createApp(db, {
      publicUrl: 'http://import.test',
      importJobs: jobs,
    });
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: app.handle,
    });
    servers.push(server);
    const queued = await jobs.enqueue(upload(history(15000)), 'large.json');
    let probesDuringWork = 0;
    const stages = new Set<string>();
    while (!terminalImport(jobs.get(queued.id))) {
      stages.add(jobs.get(queued.id).stage);
      const res = await fetch(`http://127.0.0.1:${server.port}/api/health`, {
        headers: { Host: 'import.test' },
        signal: AbortSignal.timeout(1000),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      if (jobs.busy()) probesDuringWork++;
      await Bun.sleep(10);
    }
    expect(jobs.get(queued.id).stage).toBe('complete');
    expect(probesDuringWork).toBeGreaterThan(2);
    expect(stages.has('importing') || stages.has('reconciling')).toBe(true);
  }, 30000);

  test('real Bun HTTP request streams return accepted jobs and legacy final results', async () => {
    const { jobs, db } = await setup();
    const app = createApp(db, {
      publicUrl: 'http://stream.test',
      importJobs: jobs,
    });
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: app.handle,
    });
    servers.push(server);
    const origin = `http://127.0.0.1:${server.port}`;
    const headers = { Host: 'stream.test', 'Content-Type': 'application/json' };
    const legacy = await fetch(origin + '/api/import', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'legacy.json', data: history() }),
    });
    expect(legacy.status).toBe(200);
    expect((await legacy.json()).inserted).toBe(1);
    const raw = await fetch(origin + '/api/import-jobs?name=raw.json', {
      method: 'POST',
      headers,
      body: new Blob([JSON.stringify(history(2))]),
    });
    expect(raw.status).toBe(202);
    const job = await raw.json();
    expect((await finished(jobs, job.id)).stage).toBe('complete');
    const invalid = await fetch(origin + '/api/import-jobs?name=invalid.json', {
      method: 'POST',
      headers,
      body: 'not-json',
    });
    expect(invalid.status).toBe(202);
    expect((await finished(jobs, (await invalid.json()).id)).stage).toBe(
      'failed',
    );
  });

  test('new endpoints enforce auth/origin and preserve the legacy result contract', async () => {
    const { jobs, db } = await setup();
    const base = 'https://imports.test';
    const app = createApp(db, {
      publicUrl: base,
      password: 'synthetic-only',
      importJobs: jobs,
    });
    for (const path of [
      '/api/import-jobs',
      '/api/import-jobs/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      '/api/exports',
    ]) {
      expect((await app.handle(new Request(base + path))).status).toBe(401);
    }
    const login = await app.handle(
      new Request(base + '/api/session', {
        method: 'POST',
        body: JSON.stringify({ password: 'synthetic-only' }),
      }),
    );
    const Cookie = login.headers.get('set-cookie')!.split(';')[0];
    expect(
      (
        await app.handle(
          new Request(base + '/api/import-jobs?name=x.json', {
            method: 'POST',
            headers: { Cookie, Origin: 'https://evil.test' },
            body: '[]',
          }),
        )
      ).status,
    ).toBe(403);
    const imported = await app.handle(
      new Request(base + '/api/import', {
        method: 'POST',
        headers: { Cookie, Origin: base },
        body: JSON.stringify({ name: 'history.json', data: history() }),
      }),
    );
    expect(imported.status).toBe(200);
    expect((await imported.json()).inserted).toBe(1);
    const listing = await app.handle(
      new Request(base + '/api/import-jobs', { headers: { Cookie } }),
    );
    expect((await listing.json()).jobs).toHaveLength(1);
  });

  test('raw upload returns a job while conflicting changes pause and session/health remain available', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { jobs, db } = await setup({ beforeStart: () => gate });
    const base = 'http://queued.test';
    const app = createApp(db, { publicUrl: base, importJobs: jobs });
    try {
      const response = await app.handle(
        new Request(base + '/api/import-jobs?name=raw.json', {
          method: 'POST',
          body: JSON.stringify(history()),
        }),
      );
      expect(response.status).toBe(202);
      const job = await response.json();
      expect(jobs.busy()).toBe(true);
      const change = await app.handle(
        new Request(base + '/api/spotify/polling', {
          method: 'POST',
          body: JSON.stringify({ enabled: true }),
        }),
      );
      expect(change.status).toBe(409);
      expect((await app.handle(new Request(base + '/api/health'))).status).toBe(
        200,
      );
      expect(
        (await app.handle(new Request(base + '/api/session'))).status,
      ).toBe(200);
      expect(
        (await app.handle(new Request(base + '/api/import-jobs/' + job.id)))
          .status,
      ).toBe(200);
      await expect(app.spotify.sync()).rejects.toThrow(
        'History import is running',
      );
      release();
      expect((await finished(jobs, job.id)).stage).toBe('complete');
    } finally {
      release();
    }
  });

  test('stopping a real active child rolls back or safely deduplicates its retry', async () => {
    const { jobs, db, path } = await setup();
    const queued = await jobs.enqueue(upload(history(20000)), 'interrupt.json');
    const deadline = Date.now() + 10000;
    while (!['importing', 'reconciling'].includes(jobs.get(queued.id).stage)) {
      if (terminalImport(jobs.get(queued.id)) || Date.now() > deadline)
        throw new Error('Did not observe active child import.');
      await Bun.sleep(5);
    }
    await jobs.close();
    expect(jobs.get(queued.id).stage).toBe('interrupted');
    const restarted = await createImportJobs(path);
    try {
      await restarted.retry(queued.id);
      expect((await finished(restarted, queued.id)).stage).toBe('complete');
      expect(db.query('SELECT COUNT(*) AS n FROM observations').get()).toEqual({
        n: 20000,
      });
      expect(db.query('PRAGMA integrity_check').get()).toEqual({
        integrity_check: 'ok',
      });
      expect(db.query('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      await restarted.close();
    }
  }, 30000);

  const isBurstAdvanced = (job: ImportJob) =>
    job.stage === 'reconciling' || terminalImport(job);

  function expectBurstAdvanced(job: ImportJob) {
    expect(['reconciling', 'complete']).toContain(job.stage);
    expect(job.processed).toBe(10000);
  }

  async function runBurstCoalescingCheck(
    filename: string,
    observeAfterCompletion: boolean,
  ) {
    let writeCalls = 0;
    let renameCalls = 0;
    let importingWrites = 0;
    let releaseFirstImporting!: () => void;
    const firstImportingGate = new Promise<void>((resolve) => {
      releaseFirstImporting = resolve;
    });
    let hitFirstImporting!: () => void;
    const firstImportingStarted = new Promise<void>((resolve) => {
      hitFirstImporting = resolve;
    });

    const { jobs, root } = await setup({
      async writeFile(path, data, options) {
        writeCalls++;
        const parsed = JSON.parse(data) as { stage?: string };
        if (parsed.stage === 'importing') {
          importingWrites++;
          if (importingWrites === 1) {
            hitFirstImporting();
            await firstImportingGate;
          }
        }
        await writeFile(path, data, options);
      },
      async rename(oldPath, newPath) {
        renameCalls++;
        await rename(oldPath, newPath);
      },
    });

    try {
      // 10,000 records emits 40 importing progress callbacks (every 250 records).
      const queued = await jobs.enqueue(upload(history(10000)), filename);
      await firstImportingStarted;

      let advanced: ImportJob;
      if (observeAfterCompletion) {
        await waitForJob(jobs, queued.id, isBurstAdvanced);
        releaseFirstImporting();
        await finished(jobs, queued.id);
        advanced = await waitForJob(jobs, queued.id, isBurstAdvanced);
        expect(advanced.stage).toBe('complete');
      } else {
        // In-memory progress updates must remain immediate while the first disk write is in flight.
        // Wait for the importing stage to finish before releasing the gate so no trailing importing
        // progress update can arrive after the first write completes.
        advanced = await waitForJob(jobs, queued.id, isBurstAdvanced);
      }
      expectBurstAdvanced(advanced);

      releaseFirstImporting();
      const complete = await finished(jobs, queued.id);
      expect(complete.stage).toBe('complete');
      expect(complete.result?.inserted).toBe(10000);

      const persistedPath = join(
        root,
        'archive.db-imports',
        queued.id + '.json',
      );
      const persisted = await persistedJob(
        persistedPath,
        (job) => job.stage === 'complete',
      );
      expect(persisted.stage).toBe('complete');
      expect(persisted.result?.inserted).toBe(10000);
      expect((await stat(persistedPath)).mode & 0o777).toBe(0o600);

      // Coalescing must collapse the 40 importing callbacks into far fewer disk writes.
      expect(importingWrites).toBeLessThanOrEqual(2);
      expect(writeCalls).toBeLessThan(15);
      expect(renameCalls).toBe(writeCalls);
    } finally {
      releaseFirstImporting();
    }
  }

  test('coalesces burst progress writes to latest snapshot and persists final state atomically', async () => {
    await runBurstCoalescingCheck('burst.json', false);
  }, 30000);

  test('accepts completed burst progress when polling skips the transient reconciling stage', async () => {
    await runBurstCoalescingCheck('burst-complete.json', true);
  }, 30000);

  test('propagates disk write failures, kills the worker, clears in-flight state, and allows retry', async () => {
    let sawInitialParsing = false;
    let failWorkerProgress = true;
    const { jobs, root } = await setup({
      async writeFile(path, data, options) {
        const parsed = JSON.parse(data) as { stage?: string };
        // run() awaits the initial 'parsing' snapshot before spawning the worker.
        // Fail the first subsequent worker IPC progress write regardless of stage
        // so write coalescing under fast imports cannot skip 'importing'.
        if (parsed.stage === 'parsing' && !sawInitialParsing) {
          sawInitialParsing = true;
        } else if (
          failWorkerProgress &&
          (parsed.stage === 'parsing' ||
            parsed.stage === 'validating' ||
            parsed.stage === 'importing' ||
            parsed.stage === 'reconciling')
        ) {
          failWorkerProgress = false;
          throw new Error('disk full');
        }
        await writeFile(path, data, options);
      },
    });

    const queued = await jobs.enqueue(upload(history(1000)), 'fail-write.json');
    const failed = await waitForJob(
      jobs,
      queued.id,
      (job) => job.stage === 'failed' && job.retryable,
    );
    expect(failed.stage).toBe('failed');
    expect(failed.error).toBe('disk full');
    expect(failed.retryable).toBe(true);

    const persistedPath = join(root, 'archive.db-imports', queued.id + '.json');
    const persistedFailed = await persistedJob(
      persistedPath,
      (job) => job.stage === 'failed' && job.retryable,
    );
    expect(persistedFailed.stage).toBe('failed');
    expect(persistedFailed.error).toBe('disk full');
    expect(persistedFailed.retryable).toBe(true);

    await jobs.retry(queued.id);
    const complete = await finished(jobs, queued.id);
    expect(complete.stage).toBe('complete');
    expect(complete.result?.inserted).toBe(1000);
    const persistedComplete = await persistedJob(
      persistedPath,
      (job) => job.stage === 'complete',
    );
    expect(persistedComplete.stage).toBe('complete');
    expect(persistedComplete.result?.inserted).toBe(1000);
  }, 30000);
});
