import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArchiveExport } from '../../src/server/archive-export';
import { openDatabase, writeState } from '../../src/server/database';
import { createFetch } from '../../src/server/fetch';
import { createApp } from '../../src/server/http';
import { exportBackup, importHistory } from '../../src/server/importer';
import { restoreBackup } from '../../src/server/importer/backup';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const base = 'http://127.0.0.1:3005';

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

async function waitForFile(path: string, timeoutMs = 5000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const content = (await readFile(path, 'utf8')).trim();
      if (content) return content;
    } catch {
      // Wait for worker to create the file.
    }
    await Bun.sleep(20);
  }
  throw new Error(`Timed out waiting for ${path}`);
}

async function waitForExit(pid: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return;
    await Bun.sleep(20);
  }
  throw new Error(`Process ${pid} did not exit within ${timeoutMs}ms`);
}

describe('streaming full archive export', () => {
  test('file-backed GET /api/export streams valid v9 archive JSON matching exportBackup and restores cleanly', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-archive-export-'));
    const dbPath = join(root, 'archive.db');
    const db = openDatabase(dbPath);
    const app = createApp(db, { publicUrl: base });
    cleanups.push(async () => {
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    importHistory(db, 'history.json', [
      {
        ts: '2026-01-01T12:00:00Z',
        ms_played: 185000,
        master_metadata_track_name: 'Track One 🎵',
        master_metadata_album_artist_name: 'Artist One',
        master_metadata_album_album_name: 'Album One',
        spotify_track_uri: 'spotify:track:1111111111111111111111',
      },
      {
        ts: '2026-01-02T12:00:00Z',
        ms_played: 210000,
        master_metadata_track_name: 'Track Two',
        master_metadata_album_artist_name: 'Artist Two',
        master_metadata_album_album_name: 'Album Two',
        spotify_track_uri: 'spotify:track:2222222222222222222222',
      },
    ]);
    writeState(db, 'spotify_tokens', 'secret-token-must-never-export');

    const filesBefore = (await readdir(root)).sort();
    const response = await app.handle(new Request(`${base}/api/export`));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="spoty-stats-archive.json"',
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');

    const text = await response.text();
    expect(text).not.toContain('secret-token-must-never-export');

    const streamed = JSON.parse(text);
    const direct = exportBackup(db);
    expect(Object.keys(streamed)).toEqual(Object.keys(direct));
    expect(streamed.format).toBe('spoty-stats-archive');
    expect(streamed.version).toBe(9);
    expect({ ...streamed, exported_at: '' }).toEqual({
      ...direct,
      exported_at: '',
    });

    // No temporary uncompressed export files left in the archive folder.
    const filesAfter = (await readdir(root))
      .filter((name) => !name.endsWith('-wal') && !name.endsWith('-shm'))
      .sort();
    expect(filesAfter).toEqual(
      filesBefore.filter(
        (name) => !name.endsWith('-wal') && !name.endsWith('-shm'),
      ),
    );

    // Round-trip restore into a fresh archive database.
    const restoredDb = openDatabase(':memory:');
    cleanups.push(async () => restoredDb.close());
    const result = restoreBackup(
      restoredDb,
      'spoty-stats-archive.json',
      streamed,
    );
    expect(result.inserted).toBe(2);
    expect(exportBackup(restoredDb).observations).toHaveLength(2);
  });

  test('aborting GET /api/export kills the child worker and leaves no orphan process', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-abort-'));
    const dbPath = join(root, 'archive.db');
    const pidFile = join(root, 'worker.pid');
    const slowWorker = join(root, 'slow-worker.ts');
    await writeFile(
      slowWorker,
      `
      import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      await Bun.sleep(60000);
      `,
    );

    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db, { workerPath: slowWorker });
    const app = createApp(db, { publicUrl: base, archiveExport });
    cleanups.push(async () => {
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    const controller = new AbortController();
    const pending = app.handle(
      new Request(`${base}/api/export`, { signal: controller.signal }),
    );
    const pid = Number(await waitForFile(pidFile));
    expect(isProcessAlive(pid)).toBe(true);
    expect(archiveExport.activeCount()).toBe(1);

    controller.abort();
    const response = await pending;
    expect(response.status).toBe(499);
    await waitForExit(pid);
    expect(archiveExport.activeCount()).toBe(0);
  });

  test('canceling the streamed response body kills the child worker', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-cancel-'));
    const dbPath = join(root, 'archive.db');
    const pidFile = join(root, 'worker.pid');
    const streamingWorker = join(root, 'streaming-worker.ts');
    await writeFile(
      streamingWorker,
      `
      import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      process.stdout.write('{"partial":true');
      await Bun.sleep(60000);
      `,
    );

    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db, {
      workerPath: streamingWorker,
    });
    const app = createApp(db, { publicUrl: base, archiveExport });
    cleanups.push(async () => {
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    const response = await app.handle(new Request(`${base}/api/export`));
    expect(response.status).toBe(200);
    const pid = Number(await waitForFile(pidFile));
    expect(isProcessAlive(pid)).toBe(true);

    await response.body!.cancel();
    await waitForExit(pid);
    expect(archiveExport.activeCount()).toBe(0);
  });

  test('enforces bounded concurrency cap and worker timeout', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-cap-'));
    const dbPath = join(root, 'archive.db');
    const pidFile = join(root, 'worker.pid');
    const slowWorker = join(root, 'slow-worker.ts');
    await writeFile(
      slowWorker,
      `
      import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      await Bun.sleep(60000);
      `,
    );

    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db, {
      workerPath: slowWorker,
      timeoutMs: 300,
    });
    const app = createApp(db, { publicUrl: base, archiveExport });
    cleanups.push(async () => {
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    const first = app.handle(new Request(`${base}/api/export`));
    const pid = Number(await waitForFile(pidFile));
    expect(isProcessAlive(pid)).toBe(true);

    // Concurrent second request is rejected immediately with 503 + Retry-After.
    const second = await app.handle(new Request(`${base}/api/export`));
    expect(second.status).toBe(503);
    expect(second.headers.get('Retry-After')).toBe('1');

    // First request times out and kills its child worker.
    const firstResponse = await first;
    expect(firstResponse.status).toBe(504);
    await waitForExit(pid);
    expect(archiveExport.activeCount()).toBe(0);
  });

  test('a slow download is not cut off by the worker timeout', async () => {
    const root = await mkdtemp(
      join(tmpdir(), 'spotystats-export-slow-client-'),
    );
    const dbPath = join(root, 'archive.db');
    const bigWorker = join(root, 'big-worker.ts');
    // 8 MiB is far more than a pipe buffers, so the worker blocks on the
    // reader while the client takes its time.
    await writeFile(
      bigWorker,
      `
      const chunk = new Uint8Array(64 * 1024).fill(120);
      for (let i = 0; i < 128; i++) await Bun.write(Bun.stdout, chunk);
      `,
    );
    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db, {
      workerPath: bigWorker,
      timeoutMs: 300,
    });
    cleanups.push(async () => {
      await archiveExport.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    const response = await archiveExport.stream();
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    let total = (await reader.read()).value!.length;
    await Bun.sleep(900);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
    }
    expect(total).toBe(8 * 1024 * 1024);
  });

  test('the export route turns off the idle timeout; other routes keep it', async () => {
    const calls: [string, number][] = [];
    const server = {
      requestIP: () => null,
      timeout: (req: Request, seconds: number) => {
        calls.push([new URL(req.url).pathname, seconds]);
      },
    };
    const fetch = createFetch({
      app: { handle: async () => new Response('ok') },
      staticFiles: { handle: async () => new Response('static') },
    });
    await fetch(new Request(`${base}/api/export`), server);
    await fetch(new Request(`${base}/api/health`), server);
    await fetch(new Request(`${base}/`), server);
    expect(calls).toEqual([['/api/export', 0]]);
  });

  test('app.close() terminates an in-flight archive export worker', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-close-'));
    const dbPath = join(root, 'archive.db');
    const pidFile = join(root, 'worker.pid');
    const slowWorker = join(root, 'slow-worker.ts');
    await writeFile(
      slowWorker,
      `
      import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
      await Bun.sleep(60000);
      `,
    );

    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db, { workerPath: slowWorker });
    const app = createApp(db, { publicUrl: base, archiveExport });
    cleanups.push(async () => {
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    const pending = app.handle(new Request(`${base}/api/export`));
    const pid = Number(await waitForFile(pidFile));
    expect(isProcessAlive(pid)).toBe(true);

    await app.close();
    const response = await pending;
    expect(response.status).toBe(503);
    await waitForExit(pid);
    expect(archiveExport.activeCount()).toBe(0);
  });

  test('concurrent GET /api/health stays responsive during file-backed GET /api/export', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-health-'));
    const dbPath = join(root, 'archive.db');
    const db = openDatabase(dbPath);

    // Seed enough rows so export takes noticeable time in the child worker.
    const rows = Array.from({ length: 4000 }, (_, i) => ({
      ts: new Date(
        Date.parse('2025-01-01T00:00:00Z') + i * 240_000,
      ).toISOString(),
      ms_played: 180_000,
      master_metadata_track_name: `Track ${i % 500}`,
      master_metadata_album_artist_name: `Artist ${i % 100}`,
      master_metadata_album_album_name: `Album ${i % 200}`,
      spotify_track_uri: `spotify:track:health${String(i % 500).padStart(16, '0')}`,
    }));
    importHistory(db, 'bulk.json', rows);

    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (req, srv) => app.handle(req, srv),
    });
    const url = `http://127.0.0.1:${server.port}`;
    const app = createApp(db, { publicUrl: url });
    cleanups.push(async () => {
      server.stop(true);
      await app.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    // Warm up server
    expect((await fetch(`${url}/api/health`)).status).toBe(200);

    let exportFinished = false;
    const exportPromise = fetch(`${url}/api/export`).then(async (res) => {
      const payload = await res.json();
      exportFinished = true;
      return { status: res.status, count: payload.observations.length };
    });

    // Poll /api/health while the export worker is running.
    const healthLatencies: number[] = [];
    let completedBeforeExport = 0;
    while (!exportFinished && healthLatencies.length < 40) {
      const t0 = performance.now();
      const res = await fetch(`${url}/api/health`);
      const body = (await res.json()) as { ok: boolean };
      const elapsed = performance.now() - t0;
      expect(res.status).toBe(200);
      expect(body.ok).toBe(true);
      healthLatencies.push(elapsed);
      if (!exportFinished) completedBeforeExport++;
      await Bun.sleep(10);
    }

    const exported = await exportPromise;
    expect(exported.status).toBe(200);
    expect(exported.count).toBe(4000);
    expect(completedBeforeExport).toBeGreaterThan(0);
    const sorted = [...healthLatencies].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    expect(median).toBeLessThan(50);
  });

  test('WAL checkpoint completes while a large archive download reader is paused', async () => {
    const root = await mkdtemp(join(tmpdir(), 'spotystats-export-wal-'));
    const dbPath = join(root, 'archive.db');
    const db = openDatabase(dbPath);
    const archiveExport = createArchiveExport(db);
    cleanups.push(async () => {
      await archiveExport.close();
      db.close();
      await rm(root, { recursive: true, force: true });
    });

    // Seed a large enough archive (>4 MiB JSON) that stdout cannot fit in the
    // OS pipe buffer, so pausing the reader keeps the worker process alive.
    const padding = 'x'.repeat(1024);
    const rows = Array.from({ length: 2500 }, (_, i) => ({
      ts: new Date(
        Date.parse('2025-01-01T00:00:00Z') + i * 60_000,
      ).toISOString(),
      ms_played: 180_000,
      master_metadata_track_name: `Track ${i % 200}`,
      master_metadata_album_artist_name: `Artist ${i % 50}`,
      master_metadata_album_album_name: `Album ${i % 100}`,
      spotify_track_uri: `spotify:track:walchk${String(i % 200).padStart(16, '0')}`,
      padding,
    }));
    importHistory(db, 'large.json', rows);

    const response = await archiveExport.stream();
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(first.value!.byteLength).toBeGreaterThan(0);
    // Worker must still be alive waiting for the paused reader.
    expect(archiveExport.activeCount()).toBe(1);

    // Write new data while the download reader is paused and checkpoint the WAL.
    importHistory(db, 'concurrent.json', [
      {
        ts: '2026-06-01T12:00:00Z',
        ms_played: 200_000,
        master_metadata_track_name: 'Concurrent Track',
        master_metadata_album_artist_name: 'Concurrent Artist',
        master_metadata_album_album_name: 'Concurrent Album',
        spotify_track_uri: 'spotify:track:9999999999999999999999',
      },
    ]);
    const checkpoint = db
      .query<{ busy: number; log: number; checkpointed: number }, []>(
        'PRAGMA wal_checkpoint(TRUNCATE)',
      )
      .get()!;
    expect(checkpoint.busy).toBe(0);
    expect(checkpoint.log).toBe(0);
    expect(checkpoint.checkpointed).toBe(0);

    // Resume reading the paused download and verify it finishes cleanly.
    const decoder = new TextDecoder();
    let text = decoder.decode(first.value, { stream: true });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const exported = JSON.parse(text);
    expect(exported.observations).toHaveLength(2500);
    expect(archiveExport.activeCount()).toBe(0);
  }, 30000);

  test('in-memory database falls back to synchronous exportBackup with identical headers', async () => {
    const db = openDatabase(':memory:');
    const app = createApp(db, { publicUrl: base });
    cleanups.push(async () => {
      await app.close();
      db.close();
    });

    importHistory(db, 'mem.json', [
      {
        ts: '2026-01-01T12:00:00Z',
        ms_played: 1000,
        master_metadata_track_name: 'Memory Track',
        master_metadata_album_artist_name: 'Memory Artist',
        spotify_track_uri: 'spotify:track:mem123',
      },
    ]);

    const response = await app.handle(new Request(`${base}/api/export`));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="spoty-stats-archive.json"',
    );
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const body = await response.json();
    expect(body.format).toBe('spoty-stats-archive');
    expect(body.version).toBe(9);
    expect(body.observations).toHaveLength(1);
  });
});
