import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'bun:sqlite';
import {
  bumpRevision,
  openDatabase,
  readState,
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

  emitClose() {
    for (const listener of this.listeners.get('close') ?? []) {
      listener();
    }
  }

  terminate() {
    this.terminated = true;
  }
}

describe('dedicated metadata scan worker', () => {
  test('file-backed archive runs GET /api/metadata, POST /api/metadata/backlog, and POST /api/metadata/settings off-thread and matches SQL ordering', async () => {
    const { db } = fileDatabase();
    const nowMs = Date.UTC(2026, 0, 2, 0, 0, 0);

    // Seed plays exercising artwork priority, play counts, URI tie-breaks,
    // complete catalog exclusion, reconciled exclusion, and job retry states.
    importHistory(db, 'seed.json', [
      // Track 1: 3 plays, no catalog row -> group 1 (missing artwork), n=3
      makePlay(1, 0),
      makePlay(1, 10),
      makePlay(1, 20),
      // Track 2: 5 plays, has image & album_id, missing release_date -> group 2, n=5
      makePlay(2, 30),
      makePlay(2, 40),
      makePlay(2, 50),
      makePlay(2, 60),
      makePlay(2, 70),
      // Track 3: 4 plays, complete catalog row -> excluded
      makePlay(3, 80),
      makePlay(3, 90),
      makePlay(3, 100),
      makePlay(3, 110),
      // Track 4: 2 plays, no catalog row, due failed job -> group 1, n=2
      makePlay(4, 120),
      makePlay(4, 130),
      // Track 5: 2 plays, has catalog row with has_image=0 -> group 1, n=2 (tie-break after Track 4)
      makePlay(5, 140),
      makePlay(5, 150),
      // Track 6: 3 plays, has image & release_date, missing album_id -> group 2, n=3
      makePlay(6, 160),
      makePlay(6, 170),
      makePlay(6, 180),
      // Track 7: 2 plays, queued job -> excluded
      makePlay(7, 190),
      makePlay(7, 200),
      // Track 8: 2 plays, future done job -> excluded
      makePlay(8, 210),
      makePlay(8, 220),
      // Track 9: 1 play, due unavailable job -> group 1, n=1
      makePlay(9, 230),
    ]);

    mergeCatalog(
      db,
      'track',
      trackId(2),
      {
        name: 'Track 2',
        artist: 'Artist 2',
        album_id: 'a'.repeat(22),
        image: IMAGE_URL,
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      trackId(3),
      {
        name: 'Track 3',
        artist: 'Artist 3',
        album_id: 'b'.repeat(22),
        release_date: '2024-01-01',
        image: IMAGE_URL,
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      trackId(5),
      { name: 'Track 5', artist: 'Artist 5' },
      'legacy-cache',
    );
    mergeCatalog(
      db,
      'track',
      trackId(6),
      {
        name: 'Track 6',
        artist: 'Artist 6',
        release_date: '2023-05-01',
        image: IMAGE_URL,
      },
      'spotify-api',
    );

    const insertJob = db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,attempts,next_attempt,lease_until,error,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
    insertJob.run(
      `spotify-api:track:${trackId(4)}`,
      'track',
      trackId(4),
      'spotify-api',
      'failed',
      1,
      3,
      nowMs - 1000,
      0,
      'old error',
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(7)}`,
      'track',
      trackId(7),
      'spotify-api',
      'queued',
      5,
      0,
      0,
      0,
      null,
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(8)}`,
      'track',
      trackId(8),
      'spotify-api',
      'done',
      1,
      1,
      nowMs + 86400000,
      0,
      null,
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(9)}`,
      'track',
      trackId(9),
      'spotify-api',
      'unavailable',
      1,
      1,
      nowMs,
      0,
      '404',
      '2026-01-01T00:00:00.000Z',
    );

    // Reference SQL CTE query for exact ordering equivalence.
    const expectedCandidates = db
      .query<{ id: string; n: number }, [number, number]>(
        `WITH h AS (
          SELECT uri,substr(uri,15) AS id,COUNT(*) AS n FROM effective_events
          WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;'
          GROUP BY uri
        )
        SELECT h.id,h.n FROM h
        LEFT JOIN catalog c ON c.kind='track' AND c.id=h.id
        LEFT JOIN metadata_jobs j ON j.job_key='spotify-api:track:'||h.id
        WHERE (j.job_key IS NULL OR (j.status IN ('done','failed','unavailable') AND j.next_attempt<=?)) AND
        (c.id IS NULL OR c.has_image=0 OR c.has_album_id=0 OR c.has_release_date=0)
        ORDER BY (c.id IS NULL OR c.has_image=0) DESC, h.n DESC, h.uri LIMIT ?`,
      )
      .all(nowMs, 5);

    expect(expectedCandidates).toEqual([
      { id: trackId(1), n: 3 },
      { id: trackId(4), n: 2 },
      { id: trackId(5), n: 2 },
      { id: trackId(9), n: 1 },
      { id: trackId(2), n: 5 },
    ]);

    connectSpotify(db);
    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    closables.push(app);

    // Verify GET /api/metadata through real worker on file-backed DB.
    const statusRes = await app.handle(
      new Request('http://127.0.0.1:3005/api/metadata'),
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      coverage: {
        tracks: number;
        events: number;
        tracks_with_artwork: number;
        events_with_artwork: number;
      };
    };
    expect(statusBody.coverage).toEqual({
      tracks: 9,
      events: 24,
      tracks_with_artwork: 3,
      events_with_artwork: 12,
    });

    // Verify POST /api/metadata/backlog selects the exact top 5 candidates in SQL order.
    // Use createMetadata with fixed clock to verify exact next_attempt boundary.
    const meta = createMetadata(db, connectSpotify(db), { now: () => nowMs });
    closables.push(meta);
    const backlogResult = await meta.startBacklogAsync(5);
    expect(backlogResult).toEqual({ selected: 5 });

    const enqueued = db
      .query<{ entity_id: string; priority: number }, []>(
        "SELECT entity_id, priority FROM metadata_jobs WHERE status='queued' AND entity_id!=? ORDER BY entity_id",
      )
      .all(trackId(7));
    expect(enqueued).toEqual(
      [...expectedCandidates]
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map(({ id, n }) => ({ entity_id: id, priority: n })),
    );

    // Verify POST /api/metadata/backlog via HTTP route queues remaining candidates off-thread
    // (Track 6 plus Track 8, whose Jan 2026 done job is due under Date.now()).
    const backlogRes = await app.handle(
      new Request('http://127.0.0.1:3005/api/metadata/backlog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 5 }),
      }),
    );
    expect(backlogRes.status).toBe(200);
    expect(await backlogRes.json()).toEqual({ selected: 2 });

    // Verify POST /api/metadata/settings persists settings and returns status asynchronously.
    const settingsRes = await app.handle(
      new Request('http://127.0.0.1:3005/api/metadata/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false, daily_limit: 75 }),
      }),
    );
    expect(settingsRes.status).toBe(200);
    const settingsBody = (await settingsRes.json()) as {
      enabled: boolean;
      budget: { limit: number };
      coverage: { tracks: number };
    };
    expect(settingsBody.enabled).toBe(false);
    expect(settingsBody.budget.limit).toBe(75);
    expect(settingsBody.coverage.tracks).toBe(9);
  });

  test('concurrent /api/health resolves immediately while a metadata worker scan is in flight', async () => {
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
        if (payload.kind === 'coverage') {
          worker.emitMessage({
            id: payload.id,
            kind: 'coverage',
            result: scanner.coverage(),
          });
        }
      };
    });

    const spotify = connectSpotify(db);
    const metadata = createMetadata(db, spotify, {
      worker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(metadata);

    const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
    closables.push(app);

    let metadataSettled = false;
    const metadataPromise = metadata.statusAsync().then((result) => {
      metadataSettled = true;
      return result;
    });

    await scanStarted;

    // While the metadata scan is blocked off-thread, /api/health must complete immediately.
    const healthRes = await app.handle(
      new Request('http://127.0.0.1:3005/api/health'),
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });
    expect(metadataSettled).toBe(false);

    pendingWorkerReply?.();
    const status = await metadataPromise;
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
        if (payload.kind === 'coverage') {
          worker.emitMessage({
            id: payload.id,
            kind: 'coverage',
            result: scanner.coverage(),
          });
        }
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

    // Only one worker request should be dispatched for all 3 concurrent callers.
    expect(workerCalls).toBe(1);

    // Aborting one waiter must reject only that caller without cancelling the shared scan.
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

    // Warm follow-up call hits main-thread coverageCache without waking the worker.
    const warm = await metadata.statusAsync();
    expect(warm.coverage).toEqual(r2.coverage);
    expect(workerCalls).toBe(1);
  });

  test('scanner reuses revision-keyed track counts between coverage and backlog selection', () => {
    const db = memory();
    importHistory(db, 'reuse.json', [makePlay(1, 0), makePlay(2, 10)]);

    const rawQuery = db.query.bind(db);
    let effectiveScans = 0;
    db.query = ((sql: string) => {
      if (sql.includes('FROM effective_events')) effectiveScans++;
      return rawQuery(sql);
    }) as typeof db.query;

    const scanner = createMetadataScanner(db);
    const cov = scanner.coverage();
    expect(cov.coverage.tracks).toBe(2);
    expect(effectiveScans).toBe(1);

    // Warm backlog selection reuses cached archiveTrackCounts with zero additional scans.
    const backlog = scanner.selectBacklogCandidates(Date.now(), 10);
    expect(backlog.candidates).toHaveLength(2);
    expect(effectiveScans).toBe(1);

    // After revision bump, scanner refreshes track counts once.
    bumpRevision(db);
    scanner.selectBacklogCandidates(Date.now(), 10);
    expect(effectiveScans).toBe(2);
    scanner.coverage();
    expect(effectiveScans).toBe(2);
  });

  test('falls back cleanly to local execution on :memory:, worker start failure, and unexpected stop, but honors AbortSignal', async () => {
    // 1. In-memory DB never spawns a worker.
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
    expect(await memMeta.startBacklogAsync(10)).toEqual({ selected: 1 });
    expect(memSpawns).toBe(0);

    // 2. File-backed DB falls back on worker start-failed.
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
    expect(await failStartMeta.startBacklogAsync(1)).toEqual({ selected: 1 });

    // 3. File-backed DB falls back on unexpected worker stop.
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
    expect(await stopMeta.startBacklogAsync(1)).toEqual({ selected: 1 });

    // 4. Aborted request rejects without falling back or enqueuing jobs.
    const { db: abortDb } = fileDatabase('abort.db');
    importHistory(abortDb, 'abort.json', [makePlay(1, 0)]);
    let started: (() => void) | undefined;
    const waitStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const stalledWorker = new MockWorker(() => {
      started?.();
    });
    const abortMeta = createMetadata(abortDb, connectSpotify(abortDb), {
      worker: { makeWorker: () => stalledWorker as unknown as Worker },
    });
    closables.push(abortMeta);

    const controller = new AbortController();
    const pending = abortMeta.startBacklogAsync(10, controller.signal);
    await waitStarted;
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(MetadataWorkerError);
    expect(stalledWorker.terminated).toBe(true);
    expect(
      abortDb
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM metadata_jobs')
        .get(),
    ).toEqual({ n: 0 });
  });

  test('re-checks Spotify connection and revision state after awaiting worker results', async () => {
    const { db } = fileDatabase();
    importHistory(db, 'recheck.json', [makePlay(1, 0)]);
    const scanner = createMetadataScanner(db);
    const spotify = connectSpotify(db);

    let onBacklogPosted: (() => void) | undefined;
    let replyBacklog: (() => void) | undefined;
    const backlogPosted = new Promise<void>((resolve) => {
      onBacklogPosted = resolve;
    });
    const fakeWorker = new MockWorker((payload, worker) => {
      if (payload.kind === 'backlog') {
        const result = scanner.selectBacklogCandidates(
          payload.now,
          payload.limit,
        );
        replyBacklog = () =>
          worker.emitMessage({ id: payload.id, kind: 'backlog', result });
        onBacklogPosted?.();
      }
    });

    const metadata = createMetadata(db, spotify, {
      worker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(metadata);

    const backlogPromise = metadata.startBacklogAsync(10);
    await backlogPosted;

    // Disconnect Spotify while the worker is computing candidates.
    spotify.disconnect();
    replyBacklog?.();

    await expect(backlogPromise).rejects.toThrow(
      'Connect Spotify before starting catalog completion.',
    );
    expect(
      db
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM metadata_jobs')
        .get(),
    ).toEqual({ n: 0 });
    expect(readState(db, 'metadata_enabled')).toBeNull();
  });

  test('refreshes stale worker results when archive or catalog revision shifts mid-flight', async () => {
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

    let backlogCalls = 0;
    let releaseFirstBacklog: (() => void) | undefined;
    let firstBacklogStarted: (() => void) | undefined;
    const waitFirstBacklog = new Promise<void>((resolve) => {
      firstBacklogStarted = resolve;
    });

    const fakeWorker = new MockWorker((payload, worker) => {
      if (payload.kind === 'coverage') {
        coverageCalls++;
        const snapshot = scanner.coverage();
        if (coverageCalls === 1) {
          releaseFirstCoverage = () =>
            worker.emitMessage({
              id: payload.id,
              kind: 'coverage',
              result: snapshot,
            });
          firstCoverageStarted?.();
        } else {
          queueMicrotask(() =>
            worker.emitMessage({
              id: payload.id,
              kind: 'coverage',
              result: snapshot,
            }),
          );
        }
        return;
      }

      backlogCalls++;
      const snapshot = scanner.selectBacklogCandidates(
        payload.now,
        payload.limit,
      );
      if (backlogCalls === 1) {
        releaseFirstBacklog = () =>
          worker.emitMessage({
            id: payload.id,
            kind: 'backlog',
            result: snapshot,
          });
        firstBacklogStarted?.();
      } else {
        queueMicrotask(() =>
          worker.emitMessage({
            id: payload.id,
            kind: 'backlog',
            result: snapshot,
          }),
        );
      }
    });

    const metadata = createMetadata(db, spotify, {
      worker: { makeWorker: () => fakeWorker as unknown as Worker },
    });
    closables.push(metadata);

    // 1. Catalog artwork arrives while coverage scan is in flight -> retries and caches fresh coverage.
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

    // 2. Archive revision bumps while backlog scan is in flight -> retries and enqueues new track too.
    const backlogPromise = metadata.startBacklogAsync(10);
    await waitFirstBacklog;
    importHistory(db, 'rev-2.json', [makePlay(2, 10)]);
    releaseFirstBacklog?.();

    const backlogResult = await backlogPromise;
    expect(backlogCalls).toBe(2);
    expect(backlogResult).toEqual({ selected: 2 });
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

    const first = metadata.startBacklogAsync(10);
    const second = metadata.startBacklogAsync(10);
    // 1 active + 1 queued -> 3rd exceeds queue depth immediately.
    await expect(metadata.startBacklogAsync(10)).rejects.toThrow(
      'Metadata worker is busy. Retry shortly.',
    );

    // Active job times out and terminates the hung worker; queued job also times out.
    await expect(first).rejects.toThrow('Metadata scan timed out.');
    expect(spawned[0]?.terminated).toBe(true);
    await expect(second).rejects.toThrow('Metadata scan timed out.');

    // Shutdown cleanly terminates an active worker.
    const third = metadata.startBacklogAsync(10);
    metadata.close();
    await expect(third).rejects.toThrow('Metadata worker stopped.');
    expect(spawned.at(-1)?.terminated).toBe(true);
  });
});
