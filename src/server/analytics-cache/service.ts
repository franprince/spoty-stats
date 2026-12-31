import { createWarmup } from './warmup';
import { acceptsGzip, createGzipCache } from '../compression';
import { createHash, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { join, relative } from 'node:path';
import type { Database } from 'bun:sqlite';
import type { ArtistEntry } from '../../shared/artists';
import type { Coverage, TrackGroupSet } from '../../shared/types';
import type { ArtistEntriesSnapshot } from '../artists';
import type { TrackGroupReviewSnapshot } from '../track-groups';
import { ANALYTICS_VERSION } from '../../shared/analytics-cache';
import { sharedCalendar } from '../analytics';
import { recordedSpan } from '../analytics/span';
import {
  calculationFor,
  analyticalPaths,
  type CalculationKind,
  readStamp,
  sameStamp,
  type Calculation,
  type Stamp,
} from './request';
import {
  createCalculator,
  type CalculatedResult,
  type Executor,
} from './calculator';
import { decodeEntry, encodeEntry, type Entry } from './entry';
import { MemoryCache } from './memory';
import { createResultStore, type ResultStore } from './store';
import {
  AnalyticsError,
  createWorkerExecutor,
  MAX_WORKER_QUEUE,
  normalizeConcurrency,
} from './worker';

const sourceRoot = join(import.meta.dir, '../..');
let fingerprint: string | undefined;
/**
 * Redis keys survive restarts and releases only while every server-side source
 * file is unchanged, so a release cannot serve results from older algorithms.
 */
export function codeFingerprint() {
  if (fingerprint) return fingerprint;
  const hash = createHash('sha256').update(ANALYTICS_VERSION);
  for (const dir of ['server', 'shared']) {
    const files = readdirSync(join(sourceRoot, dir), { recursive: true })
      .map(String)
      .filter((file) => /\.tsx?$/.test(file))
      .sort();
    for (const file of files) {
      const path = join(sourceRoot, dir, file);
      hash.update(relative(sourceRoot, path)).update('\0');
      hash.update(readFileSync(path)).update('\0');
    }
  }
  return (fingerprint = hash.digest('hex').slice(0, 16));
}

const decompress = promisify(gunzip);

type Answer = Omit<CalculatedResult, 'bytes'> &
  Entry & {
    day: string;
    catalog: boolean;
    stories: boolean;
    cache: string;
    retained: boolean;
  };
type Flight = {
  promise: Promise<Answer>;
  waiters: number;
  controller: AbortController;
};
export function createAnalyticsService(
  db: Database,
  options: {
    databasePath?: string;
    redisUrl?: string;
    warmTimezone?: string;
    homeOnly?: boolean;
    store?: ResultStore;
    execute?: Executor;
    concurrency?: number;
    deadlineMs?: number;
    now?: () => number;
  } = {},
) {
  const instance = randomUUID();
  const namespace = `spoty-stats:analytics:${codeFingerprint()}:`;
  const compressed = createGzipCache();
  const now = options.now ?? Date.now;
  const store = options.store ?? createResultStore({ url: options.redisUrl });
  const worker =
    options.databasePath && options.databasePath !== ':memory:'
      ? createWorkerExecutor(options.databasePath, {
          concurrency: options.concurrency,
        })
      : undefined;
  const maxFlights = worker
    ? worker.capacity
    : (options.concurrency !== undefined
        ? normalizeConcurrency(options.concurrency)
        : 1) + MAX_WORKER_QUEUE;
  const execute = options.execute ?? worker?.execute ?? createCalculator(db);
  const flights = new Map<string, Flight>();
  const clockModes = new MemoryCache<boolean>(128, 128);
  let closed = false;
  const byKind = Object.fromEntries(
    analyticalPaths.map((kind) => [
      kind,
      {
        requests: 0,
        hits: 0,
        misses: 0,
        computations: 0,
        revision_discards: 0,
        lookup_ms: 0,
        queue_and_calculation_ms: 0,
        last_response_bytes: 0,
        max_response_bytes: 0,
      },
    ]),
  ) as Record<
    CalculationKind,
    {
      requests: number;
      hits: number;
      misses: number;
      computations: number;
      revision_discards: number;
      lookup_ms: number;
      queue_and_calculation_ms: number;
      last_response_bytes: number;
      max_response_bytes: number;
    }
  >;

  const stats = {
    hits: 0,
    misses: 0,
    joined: 0,
    discarded: 0,
    computations: 0,
    rejected: 0,
  };
  function localDay(timezone: string, timestamp: number) {
    return sharedCalendar(timezone)(timestamp).day;
  }
  function key(request: Calculation, stamp: Stamp, day: string) {
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          request.kind,
          stamp.revision,
          stamp.revision_lineage ?? null,
          request.catalog ? stamp.catalog_revision : null,
          request.catalog ? (stamp.catalog_lineage ?? null) : null,
          request.stories ? (stamp.stories_revision ?? 0) : null,
          request.stories ? (stamp.stories_lineage ?? null) : null,
          request.query,
          day,
        ]),
      )
      .digest('hex');
    return namespace + digest;
  }
  async function calculate(
    request: Calculation,
    signal: AbortSignal,
  ): Promise<Answer> {
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const timestamp = now();
      const stamp = readStamp(db);
      const clockKey = key(
        request,
        {
          ...stamp,
          catalog_revision: 0,
          catalog_lineage: undefined,
          stories_revision: 0,
          stories_lineage: undefined,
        },
        'clock',
      );
      const day =
        request.clock && clockModes.get(clockKey) !== false
          ? localDay(request.timezone, timestamp)
          : '';
      const cacheKey = key(request, stamp, day);
      const lookupStart = performance.now();
      const stored = await store.get(cacheKey);
      const entry = stored && decodeEntry(stored);
      byKind[request.kind].lookup_ms += performance.now() - lookupStart;
      signal.throwIfAborted();
      if (!sameStamp(stamp, readStamp(db), request.catalog, request.stories)) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      if (entry) {
        stats.hits++;
        byKind[request.kind].hits++;
        return {
          ...entry,
          stamp,
          status: 200,
          day,
          clock: !!day,
          catalog: request.catalog,
          stories: request.stories,
          cache: 'hit',
          retained: true,
        };
      }
      stats.misses++;
      byKind[request.kind].misses++;
      byKind[request.kind].computations++;
      stats.computations++;
      const calculationStart = performance.now();
      const result = await execute(request, timestamp, signal);
      byKind[request.kind].queue_and_calculation_ms +=
        performance.now() - calculationStart;
      signal.throwIfAborted();
      if (
        !sameStamp(
          result.stamp,
          readStamp(db),
          request.catalog,
          request.stories,
        ) ||
        !sameStamp(stamp, result.stamp, request.catalog, request.stories)
      ) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      clockModes.set(clockKey, result.clock, 1);
      const resultDay = result.clock
        ? localDay(request.timezone, timestamp)
        : '';
      const resultKey = key(request, result.stamp, resultDay);
      const gzip =
        result.status === 200
          ? await compressed.get(resultKey, result.bytes)
          : undefined;
      const retained =
        result.status === 200
          ? await store.set(resultKey, encodeEntry(result.bytes, gzip))
          : false;
      signal.throwIfAborted();
      // A write can also race the awaited Redis SET.
      if (
        !sameStamp(
          result.stamp,
          readStamp(db),
          request.catalog,
          request.stories,
        )
      ) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      return {
        ...result,
        gzip,
        size: result.bytes.byteLength,
        day: resultDay,
        catalog: request.catalog,
        stories: request.stories,
        cache: 'miss',
        retained,
      };
    }
    throw new AnalyticsError(
      'Your archive changed during calculation. Retry shortly.',
    );
  }
  function join(request: Calculation, signal: AbortSignal): Promise<Answer> {
    if (closed || signal.aborted)
      return Promise.reject(new AnalyticsError('Analytics request cancelled.'));
    const id = key(
      request,
      { revision: 0, catalog_revision: 0, stories_revision: 0 },
      request.clock ? localDay(request.timezone, now()) : '',
    );
    let flight = flights.get(id);
    if (flight) stats.joined++;
    else {
      if (flights.size >= maxFlights) {
        stats.rejected++;
        return Promise.reject(
          new AnalyticsError('Analytics is busy. Retry shortly.'),
        );
      }
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        options.deadlineMs ?? 120000,
      );
      const work = calculate(request, controller.signal);
      const promise = new Promise<Answer>((resolve, reject) => {
        const abort = () =>
          reject(
            new AnalyticsError('Analytics deadline exceeded. Retry shortly.'),
          );
        controller.signal.addEventListener('abort', abort, { once: true });
        work
          .then(resolve, reject)
          .finally(() => controller.signal.removeEventListener('abort', abort));
      }).finally(() => {
        clearTimeout(timer);
        flights.delete(id);
      });
      flight = { promise, controller, waiters: 0 };
      flights.set(id, flight);
    }
    if (flight.waiters >= 32) {
      stats.rejected++;
      return Promise.reject(
        new AnalyticsError('Too many requests for this view. Retry shortly.'),
      );
    }
    const current = flight;
    current.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      function finish(error?: unknown, result?: Answer) {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', abort);
        current.waiters--;
        // The HTTP proxy may disconnect before a cold archive calculation ends.
        // Keep the bounded single-flight alive so its result can populate Redis
        // for the retry (or next visit), even after the last waiter is gone.
        if (error) reject(error);
        else resolve(result!);
      }
      const abort = () =>
        finish(new AnalyticsError('Analytics request cancelled.'));
      signal.addEventListener('abort', abort, { once: true });
      current.promise.then(
        (result) => finish(undefined, result),
        (error) => finish(error),
      );
    });
  }
  let warmedHome: { stamp: Stamp; timezone: string } | undefined;
  let refreshTimer: ReturnType<typeof setInterval> | undefined;
  const warmup = createWarmup({
    timezone: options.warmTimezone,
    homeOnly: options.homeOnly,
    async run(request, signal) {
      const result = await join(request, signal);
      if (!result.retained) return false;
      signal.throwIfAborted();
      if (
        !sameStamp(
          result.stamp,
          readStamp(db),
          request.catalog,
          request.stories,
        )
      )
        return false;
      if (request.kind === '/api/home-timeline')
        warmedHome = { stamp: result.stamp, timezone: request.timezone };
      return true;
    },
  });
  async function loadSnapshot<T>(
    kind: Calculation['kind'],
    signal: AbortSignal,
  ) {
    const request: Calculation = {
      kind,
      query: 'all=1',
      timezone: 'UTC',
      catalog: false,
      stories: false,
      clock: false,
    };
    const result = await join(request, signal);
    const bytes =
      result.bytes ?? new Uint8Array(await decompress(result.gzip!));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as T;
    return {
      revision: result.stamp.revision,
      revision_lineage: result.stamp.revision_lineage,
      payload,
    };
  }
  return {
    stats,
    startWarmup(isBusy: () => boolean = () => false) {
      return warmup.start(() => flights.size > 0 || isBusy());
    },
    // Poll the durable stamp so imports and syncs in other processes count too.
    // A burst of writes only queues work once the worker and writers are idle.
    watchHome(timezone: () => string, busy: () => boolean, intervalMs = 5000) {
      if (closed || refreshTimer) return;
      const signal = new AbortController().signal;
      let pending = false;
      let retryAt = 0;
      refreshTimer = setInterval(async () => {
        if (pending || flights.size || busy() || now() < retryAt) return;
        pending = true;
        try {
          const url = new URL('http://analytics.local/api/home-timeline');
          url.searchParams.set('timezone', timezone());
          url.searchParams.set('view', 'overview');
          const request = calculationFor(url)!;
          if (
            warmedHome?.timezone === request.timezone &&
            sameStamp(warmedHome.stamp, readStamp(db), true)
          )
            return;
          const result = await join(request, signal);
          if (result.retained)
            warmedHome = { stamp: result.stamp, timezone: request.timezone };
          else retryAt = now() + 60000;
        } catch {
          retryAt = now() + 60000;
        } finally {
          pending = false;
        }
      }, intervalMs);
    },
    diagnostics() {
      const storage = store.diagnostics?.();
      return {
        backend: options.redisUrl ? 'redis' : 'memory',
        counters: { ...stats },
        storage,
        warmup: warmup.status(),
        calculations: byKind,
        in_flight: flights.size,
      };
    },
    revision(timezone: string) {
      const { revision, catalog_revision, stories_revision } = readStamp(db);
      const span = recordedSpan(db);
      const { review, rejected } = db
        .query<{ review: number; rejected: number }, []>(
          `SELECT
            (SELECT COUNT(*) FROM reconciliation WHERE status = 'review') AS review,
            (SELECT COUNT(*) FROM rejected_records) AS rejected`,
        )
        .get()!;
      return {
        revision,
        catalog_revision,
        stories_revision: stories_revision ?? 0,
        instance,
        version: ANALYTICS_VERSION,
        day: localDay(timezone, now()),
        first_day: span.first === null ? null : localDay(timezone, span.first),
        last_day: span.last === null ? null : localDay(timezone, span.last),
        first: span.first === null ? null : new Date(span.first).toISOString(),
        last: span.last === null ? null : new Date(span.last).toISOString(),
        review,
        rejected,
      };
    },
    async artistEntries(
      signal: AbortSignal = new AbortController().signal,
    ): Promise<ArtistEntriesSnapshot> {
      const { revision, revision_lineage, payload } = await loadSnapshot<{
        revision: number;
        entries: ArtistEntry[];
      }>('/api/artists', signal);
      return {
        revision,
        revision_lineage,
        entries: payload.entries,
      };
    },
    async trackGroupReview(
      signal: AbortSignal = new AbortController().signal,
    ): Promise<TrackGroupReviewSnapshot> {
      const { revision, revision_lineage, payload } = await loadSnapshot<{
        revision: number;
        suggestions: TrackGroupSet[];
      }>('/api/track-groups', signal);
      return {
        revision,
        revision_lineage,
        suggestions: payload.suggestions,
      };
    },
    async coverage(
      signal: AbortSignal = new AbortController().signal,
    ): Promise<Coverage> {
      const { revision, revision_lineage, payload } =
        await loadSnapshot<Coverage>('/api/archive/coverage', signal);
      if (
        !sameStamp(
          { revision, revision_lineage, catalog_revision: 0 },
          readStamp(db),
          false,
        )
      )
        throw new AnalyticsError(
          'Your archive changed before delivery. Retry shortly.',
        );
      return payload;
    },
    async handle(req: Request, url: URL): Promise<Response | null> {
      if (req.method !== 'GET') return null;
      const request = calculationFor(url);
      if (!request) return null;
      const metrics = byKind[request.kind];
      metrics.requests++;
      const result = await join(request, req.signal);
      const gzip = acceptsGzip(req.headers.get('Accept-Encoding'))
        ? result.gzip
        : undefined;
      const body =
        gzip ?? result.bytes ?? new Uint8Array(await decompress(result.gzip!));
      // Decompression can also overlap a mutation; check after every awaited step.
      // Each waiter has its own final linearization point, including late joiners.
      if (
        !sameStamp(
          result.stamp,
          readStamp(db),
          request.catalog,
          request.stories,
        )
      )
        throw new AnalyticsError(
          'Your archive changed before delivery. Retry shortly.',
        );
      metrics.last_response_bytes = result.size;
      metrics.max_response_bytes = Math.max(
        metrics.max_response_bytes,
        result.size,
      );
      return new Response(body as Uint8Array<ArrayBuffer>, {
        status: result.status,
        headers: {
          'Content-Type': 'application/json',
          Vary: 'Accept-Encoding',
          ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'X-Analytics-Revision': String(result.stamp.revision),
          ...(result.catalog
            ? {
                'X-Analytics-Catalog-Revision': String(
                  result.stamp.catalog_revision,
                ),
              }
            : {}),
          ...(result.stories
            ? {
                'X-Analytics-Stories-Revision': String(
                  result.stamp.stories_revision ?? 0,
                ),
              }
            : {}),
          'X-Analytics-Version': ANALYTICS_VERSION,
          'X-Analytics-Instance': instance,
          'X-Analytics-Day': result.day,
          'X-Analytics-Bytes': String(result.size),
          'X-Analytics-Cache': result.cache,
        },
      });
    },
    close() {
      closed = true;
      warmup.close();
      clearInterval(refreshTimer);
      compressed.close();
      for (const flight of flights.values()) flight.controller.abort();
      worker?.close();
      store.close();
    },
  };
}
