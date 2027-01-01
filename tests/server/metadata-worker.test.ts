import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'bun:sqlite';
import {
  bumpRevision,
  openDatabase,
  writeState,
} from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { mergeCatalog } from '../../src/server/catalog';
import { createSpotify } from '../../src/server/spotify';
import { createMetadata } from '../../src/server/metadata';
import { createMetadataScanner } from '../../src/server/metadata-scan';
import { MetadataWorkerError } from '../../src/server/metadata-worker-client';
import { createApp } from '../../src/server/http';
import type {
  MetadataWorkerRequest,
  MetadataWorkerResponse,
} from '../../src/server/metadata-worker';
import { closeDatabases, memory } from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';

const tempDirs: string[] = [];
const openDbs: Database[] = [];
const closables: Array<{ close: () => unknown }> = [];

afterEach(async () => {
  while (closables.length) {
    await closables.pop()?.close();
  }
  while (openDbs.length) {
    openDbs.pop()?.close();
  }
  closeDatabases();
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function fileDatabase(name = 'metadata-worker.db') {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-metadata-worker-'));
  tempDirs.push(dir);
  const path = join(dir, name);
  const db = openDatabase(path);
  openDbs.push(db);
  return { db, path };
}

function trackId(index: number): string {
  return `trk${String(index).padStart(19, '0')}`;
}

function makePlay(index: number, offsetSeconds: number) {
  const id = trackId(index);
  return {
    ts: new Date(Date.UTC(2026, 0, 1, 0, 0, offsetSeconds)).toISOString(),
    ms_played: 180000,
    master_metadata_track_name: `Track ${index}`,
    master_metadata_album_artist_name: `Artist ${index}`,
    master_metadata_album_album_name: `Album ${index}`,
    spotify_track_uri: `spotify:track:${id}`,
  };
}

function connectSpotify(db: Database) {
  writeState(db, 'spotify_tokens', 'connected');
  return createSpotify(db, {
    redirectUri: 'http://127.0.0.1:3005/api/spotify/callback',
  });
}

const IMAGE_URL = 'https://i.scdn.co/image/syntheticArtwork01';

class MockWorker {
  onmessage: ((event: MessageEvent<MetadataWorkerResponse>) => void) | null =
    null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  private listeners = new Map<string, Set<() => void>>();
  public readonly posted: MetadataWorkerRequest[] = [];
  public terminated = false;
  private readonly onPost: (
    payload: MetadataWorkerRequest,
    worker: MockWorker,
  ) => void;

  constructor(
    onPost: (payload: MetadataWorkerRequest, worker: MockWorker) => void,
  ) {
    this.onPost = onPost;
  }

  addEventListener(type: string, listener: () => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  postMessage(payload: MetadataWorkerRequest) {
    this.posted.push(payload);
    this.onPost(payload, this);
  }

  emitMessage(data: MetadataWorkerResponse) {
    this.onmessage?.({ data } as MessageEvent<MetadataWorkerResponse>);
  }

  emitError() {
    this.onerror?.({
      preventDefault() {},
    } as ErrorEvent);
  }

  terminate() {
    this.terminated = true;
  }
}

describe('dedicated metadata coverage worker', () => {
  test('file-backed archive serves GET /api/metadata and POST /api/metadata/settings off-thread while keeping POST /api/metadata/backlog synchronous', async () => {
    const { db } = fileDatabase();
    importHistory(db, 'seed.json', [
      makePlay(1, 0),
      makePlay(1, 10),
      makePlay(2, 20),
      makePlay(3, 30),
    ]);
    mergeCatalog(
      db,
      'track',
      trackId(1),
      {
        name: 'Track 1',
        artist: 'Artist 1',
        album_id: 'a'.repeat(22),
        release_date: '2024-01-01',
        image: IMAGE_URL,
      },
      'spotify-api',
    );
    connectSpotify(db);

    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    closables.push(app);
    const queries = instrumentQueries(db, {
      predicates: {
        effectiveEvents: (sql) => sql.includes('effective_events'),
      },
    });

    try {
      queries.reset();
      const statusRes = await app.handle(
        new Request('http://127.0.0.1:3005/api/metadata'),
      );
      expect(statusRes.status).toBe(200);
      expect(queries.counts.effectiveEvents).toBe(0);
      const statusBody = (await statusRes.json()) as {
        coverage: {
          tracks: number;
          events: number;
          tracks_with_artwork: number;
          events_with_artwork: number;
        };
      };
      expect(statusBody.coverage).toEqual({
        tracks: 3,
        events: 4,
        tracks_with_artwork: 1,
        events_with_artwork: 2,
      });

      // Simultaneous backlog requests run synchronously without double-selecting tracks.
      const backlogReq = () =>
        new Request('http://127.0.0.1:3005/api/metadata/backlog', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limit: 5 }),
        });
      const [b1, b2] = await Promise.all([
        app.handle(backlogReq()),
        app.handle(backlogReq()),
      ]);
      expect(b1.status).toBe(200);
      expect(b2.status).toBe(200);
      const selections = [
        ((await b1.json()) as { selected: number }).selected,
        ((await b2.json()) as { selected: number }).selected,
      ].sort((a, b) => b - a);
      expect(selections).toEqual([2, 0]);

      // Invalidate coverage cache so POST /api/metadata/settings also runs cold in the real worker.
      bumpRevision(db);
      queries.reset();
      const settingsRes = await app.handle(
        new Request('http://127.0.0.1:3005/api/metadata/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false, daily_limit: 75 }),
        }),
      );
      expect(settingsRes.status).toBe(200);
      expect(queries.counts.effectiveEvents).toBe(0);
      const settingsBody = (await settingsRes.json()) as {
        enabled: boolean;
        budget: { limit: number };
        coverage: { tracks: number };
      };
      expect(settingsBody.enabled).toBe(false);
      expect(settingsBody.budget.limit).toBe(75);
      expect(settingsBody.coverage.tracks).toBe(3);
    } finally {
      queries.restore();
    }
  });

  test('concurrent /api/health resolves immediately while GET /api/metadata holds the worker in flight', async () => {
    const { db } = fileDatabase();
    importHistory(db, 'health-interleave.json', [
      makePlay(1, 0),
      makePlay(2, 10),
    ]);
    const scanner = createMetadataScanner(db);

    let releaseScan: (() => void) | undefined;
    const scanStarted = new Promise<void>((resolve) => {
      releaseScan = resolve;
    });
    let pendingWorkerReply: (() => void) | undefined;

    const fakeWorker = new MockWorker((payload, worker) => {
      releaseScan?.();
      pendingWorkerReply = () => {
        worker.emitMessage({
          id: payload.id,
          result: scanner.coverage(),
        });
      };
    });

    const app = createApp(db, {
      publicUrl: 'http://127.0.0.1:3005',
      metadataWorker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(app);

    let metadataSettled = false;
    const metadataPromise = app
      .handle(new Request('http://127.0.0.1:3005/api/metadata'))
      .then((res) => {
        metadataSettled = true;
        return res;
      });

    // If GET /api/metadata called synchronous status(), metadataPromise would settle before the worker is invoked.
    await Promise.race([scanStarted, metadataPromise]);
    expect(fakeWorker.posted).toHaveLength(1);
    expect(metadataSettled).toBe(false);

    const healthRes = await app.handle(
      new Request('http://127.0.0.1:3005/api/health'),
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });
    expect(metadataSettled).toBe(false);

    pendingWorkerReply?.();
    const statusRes = await metadataPromise;
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as {
      coverage: { tracks: number };
    };
    expect(status.coverage.tracks).toBe(2);
    expect(metadataSettled).toBe(true);
  });

  test('coalesces concurrent cold statusAsync calls and serves warm hits without waking the worker', async () => {
    const { db } = fileDatabase();
    importHistory(db, 'coalesce.json', [makePlay(1, 0), makePlay(2, 10)]);
    const scanner = createMetadataScanner(db);

    let workerCalls = 0;
    const replies: Array<() => void> = [];
    const fakeWorker = new MockWorker((payload, worker) => {
      workerCalls++;
      replies.push(() => {
        worker.emitMessage({
          id: payload.id,
          result: scanner.coverage(),
        });
      });
    });

    const metadata = createMetadata(db, connectSpotify(db), {
      worker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(metadata);

    const c1 = new AbortController();
    const p1 = metadata.statusAsync(c1.signal);
    const p2 = metadata.statusAsync();
    const p3 = metadata.statusAsync();

    expect(workerCalls).toBe(1);

    c1.abort();
    await expect(p1).rejects.toBeInstanceOf(MetadataWorkerError);
    expect(fakeWorker.terminated).toBe(false);

    replies.shift()?.();
    const [r2, r3] = await Promise.all([p2, p3]);
    expect(r2.coverage).toEqual({
      tracks: 2,
      events: 2,
      tracks_with_artwork: 0,
      events_with_artwork: 0,
    });
    expect(r3.coverage).toEqual(r2.coverage);

    const warm = await metadata.statusAsync();
    expect(warm.coverage).toEqual(r2.coverage);
    expect(workerCalls).toBe(1);
  });

  test('falls back cleanly on :memory:, worker start failure, and unexpected stop, while honoring AbortSignal', async () => {
    const memDb = memory();
    importHistory(memDb, 'mem.json', [makePlay(1, 0)]);
    let memSpawns = 0;
    const memMeta = createMetadata(memDb, connectSpotify(memDb), {
      worker: {
        makeWorker: () => {
          memSpawns++;
          throw new Error('should not spawn');
        },
      },
    });
    expect((await memMeta.statusAsync()).coverage.tracks).toBe(1);
    expect(memSpawns).toBe(0);

    const { db } = fileDatabase();
    importHistory(db, 'fallback.json', [makePlay(1, 0), makePlay(2, 10)]);
    const failStartMeta = createMetadata(db, connectSpotify(db), {
      worker: {
        makeWorker: () => {
          throw new Error('spawn boom');
        },
      },
    });
    closables.push(failStartMeta);
    expect((await failStartMeta.statusAsync()).coverage.tracks).toBe(2);

    const stopMeta = createMetadata(db, connectSpotify(db), {
      worker: {
        makeWorker: () =>
          new MockWorker((_payload, worker) => {
            queueMicrotask(() => worker.emitError());
          }) as unknown as Worker,
      },
    });
    closables.push(stopMeta);
    expect((await stopMeta.statusAsync()).coverage.tracks).toBe(2);

    let started: (() => void) | undefined;
    const waitStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const stalledWorker = new MockWorker(() => {
      started?.();
    });
    const abortMeta = createMetadata(db, connectSpotify(db), {
      worker: { makeWorker: () => stalledWorker as unknown as Worker },
    });
    closables.push(abortMeta);

    const controller = new AbortController();
    const pending = abortMeta.statusAsync(controller.signal);
    await waitStarted;
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(MetadataWorkerError);
    expect(stalledWorker.terminated).toBe(true);
  });

  test('refreshes stale worker results when catalog revision shifts mid-flight', async () => {
    const { db } = fileDatabase('revision-shift.db');
    importHistory(db, 'rev-1.json', [makePlay(1, 0)]);
    const scanner = createMetadataScanner(db);
    const spotify = connectSpotify(db);

    let coverageCalls = 0;
    let releaseFirstCoverage: (() => void) | undefined;
    let firstCoverageStarted: (() => void) | undefined;
    const waitFirstCoverage = new Promise<void>((resolve) => {
      firstCoverageStarted = resolve;
    });

    const fakeWorker = new MockWorker((payload, worker) => {
      coverageCalls++;
      const snapshot = scanner.coverage();
      if (coverageCalls === 1) {
        releaseFirstCoverage = () =>
          worker.emitMessage({ id: payload.id, result: snapshot });
        firstCoverageStarted?.();
      } else {
        queueMicrotask(() =>
          worker.emitMessage({ id: payload.id, result: snapshot }),
        );
      }
    });

    const metadata = createMetadata(db, spotify, {
      worker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(metadata);

    const statusPromise = metadata.statusAsync();
    await waitFirstCoverage;
    mergeCatalog(
      db,
      'track',
      trackId(1),
      { name: 'Track 1', artist: 'Artist 1', image: IMAGE_URL },
      'spotify-api',
    );
    releaseFirstCoverage?.();

    const freshStatus = await statusPromise;
    expect(coverageCalls).toBe(2);
    expect(freshStatus.coverage).toEqual({
      tracks: 1,
      events: 1,
      tracks_with_artwork: 1,
      events_with_artwork: 1,
    });
  });

  test('enforces bounded worker queue depth, request timeout, and clean shutdown on close()', async () => {
    const { db } = fileDatabase();
    importHistory(db, 'bounds.json', [makePlay(1, 0)]);
    const spotify = connectSpotify(db);

    const spawned: MockWorker[] = [];
    const metadata = createMetadata(db, spotify, {
      worker: {
        maxQueueSize: 1,
        timeoutMs: 40,
        makeWorker: () => {
          const w = new MockWorker(() => {
            // Never replies; exercises queue cap and timeout.
          });
          spawned.push(w);
          return w as unknown as Worker;
        },
      },
    });
    closables.push(metadata);

    const first = metadata.statusAsync();
    bumpRevision(db);
    const second = metadata.statusAsync();
    bumpRevision(db);
    // 1 active + 1 queued -> 3rd exceeds queue depth immediately.
    await expect(metadata.statusAsync()).rejects.toThrow(
      'Metadata worker is busy. Retry shortly.',
    );

    // Active job times out and terminates the hung worker; queued job also times out.
    await expect(first).rejects.toThrow('Metadata scan timed out.');
    expect(spawned[0]?.terminated).toBe(true);
    await expect(second).rejects.toThrow('Metadata scan timed out.');

    // Shutdown cleanly terminates an active worker.
    bumpRevision(db);
    const third = metadata.statusAsync();
    metadata.close();
    await expect(third).rejects.toBeInstanceOf(MetadataWorkerError);
    expect(spawned.at(-1)?.terminated).toBe(true);
  });
});
