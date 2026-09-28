import { createWarmup } from './warmup';
import { acceptsGzip, createGzipCache } from '../compression';
import { createHash, randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { ANALYTICS_VERSION } from '../../shared/analytics-cache';
import { calendar } from '../analytics';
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
import { MemoryCache } from './memory';
import { createResultStore, type ResultStore } from './store';
import { AnalyticsError, createWorkerExecutor } from './worker';

type Answer = CalculatedResult & {
  day: string;
  catalog: boolean;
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
    store?: ResultStore;
    execute?: Executor;
    deadlineMs?: number;
    now?: () => number;
  } = {},
) {
  const instance = randomUUID();
  const compressed = createGzipCache();
  const now = options.now ?? Date.now;
  const store = options.store ?? createResultStore({ url: options.redisUrl });
  const worker =
    options.databasePath && options.databasePath !== ':memory:'
      ? createWorkerExecutor(options.databasePath)
      : undefined;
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
    return calendar(timezone)(timestamp).day;
  }
  function key(request: Calculation, stamp: Stamp, day: string) {
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          ANALYTICS_VERSION,
          request.kind,
          stamp.revision,
          request.catalog ? stamp.catalog_revision : null,
          request.query,
          day,
        ]),
      )
      .digest('hex');
    return `spoty-stats:analytics:${instance}:${digest}`;
  }
  async function calculate(
    request: Calculation,
    signal: AbortSignal,
  ): Promise<Answer> {
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const timestamp = now();
      const stamp = readStamp(db);
      const clockKey = key(request, { ...stamp, catalog_revision: 0 }, 'clock');
      const day =
        request.clock && clockModes.get(clockKey) !== false
          ? localDay(request.timezone, timestamp)
          : '';
      const cacheKey = key(request, stamp, day);
      const lookupStart = performance.now();
      const bytes = await store.get(cacheKey);
      byKind[request.kind].lookup_ms += performance.now() - lookupStart;
      signal.throwIfAborted();
      if (!sameStamp(stamp, readStamp(db), request.catalog)) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      if (bytes) {
        stats.hits++;
        byKind[request.kind].hits++;
        return {
          bytes,
          stamp,
          status: 200,
          day,
          clock: !!day,
          catalog: request.catalog,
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
        !sameStamp(result.stamp, readStamp(db), request.catalog) ||
        !sameStamp(stamp, result.stamp, request.catalog)
      ) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      clockModes.set(clockKey, result.clock, 1);
      const resultDay = result.clock
        ? localDay(request.timezone, timestamp)
        : '';
      const retained =
        result.status === 200
          ? await store.set(key(request, result.stamp, resultDay), result.bytes)
          : false;
      signal.throwIfAborted();
      // A write can also race the awaited Redis SET.
      if (!sameStamp(result.stamp, readStamp(db), request.catalog)) {
        stats.discarded++;
        byKind[request.kind].revision_discards++;
        continue;
      }
      return {
        ...result,
        day: resultDay,
        catalog: request.catalog,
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
      { revision: 0, catalog_revision: 0 },
      request.clock ? localDay(request.timezone, now()) : '',
    );
    let flight = flights.get(id);
    if (flight) stats.joined++;
    else {
      if (flights.size >= 9) {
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
  const warmup = createWarmup({
    timezone: options.warmTimezone,
    async run(request, signal) {
      const result = await join(request, signal);
      if (!result.retained) return false;
      await compressed.get(
        key(request, result.stamp, result.day),
        result.bytes,
      );
      signal.throwIfAborted();
      return sameStamp(result.stamp, readStamp(db), request.catalog);
    },
  });
  return {
    stats,
    startWarmup(isBusy: () => boolean = () => false) {
      return warmup.start(() => flights.size > 0 || isBusy());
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
      return {
        ...readStamp(db),
        instance,
        version: ANALYTICS_VERSION,
        day: localDay(timezone, now()),
      };
    },
    async handle(req: Request, url: URL): Promise<Response | null> {
      if (req.method !== 'GET') return null;
      const request = calculationFor(url);
      if (!request) return null;
      const metrics = byKind[request.kind];
      metrics.requests++;
      const result = await join(request, req.signal);
      const gzip =
        result.status === 200 && acceptsGzip(req.headers.get('Accept-Encoding'))
          ? await compressed.get(
              key(request, result.stamp, result.day),
              result.bytes,
            )
          : undefined;
      // Compression can also overlap a mutation; check after every awaited step.
      // Each waiter has its own final linearization point, including late joiners.
      if (!sameStamp(result.stamp, readStamp(db), request.catalog))
        throw new AnalyticsError(
          'Your archive changed before delivery. Retry shortly.',
        );
      metrics.last_response_bytes = result.bytes.byteLength;
      metrics.max_response_bytes = Math.max(
        metrics.max_response_bytes,
        result.bytes.byteLength,
      );
      return new Response((gzip ?? result.bytes) as Uint8Array<ArrayBuffer>, {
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
          'X-Analytics-Version': ANALYTICS_VERSION,
          'X-Analytics-Instance': instance,
          'X-Analytics-Day': result.day,
          'X-Analytics-Bytes': String(result.bytes.byteLength),
          'X-Analytics-Cache': result.cache,
        },
      });
    },
    close() {
      closed = true;
      warmup.close();
      compressed.close();
      for (const flight of flights.values()) flight.controller.abort();
      worker?.close();
      store.close();
    },
  };
}
