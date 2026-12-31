import type { Database } from 'bun:sqlite';
import { isRecord } from '../shared/guards';
import type { CatalogKind, CatalogItem } from '../shared/types';
import {
  getCatalog,
  displayCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
  safeImage,
  validId,
} from './catalog';
import { readRevisionState, readState, writeState } from './database';
import { createSpotify, SpotifyError } from './spotify';
import {
  archiveRevisionKey,
  coverageRevisionKey,
  createMetadataScanner,
  type BacklogCandidate,
  type BacklogCandidatesScanResult,
  type MetadataCoverage,
  type MetadataCoverageScanResult,
} from './metadata-scan';
import {
  createMetadataWorkerClient,
  MetadataWorkerError,
  MetadataWorkerFallbackError,
  type MetadataWorkerClientOptions,
} from './metadata-worker-client';

type Provider = 'spotify-api' | 'spotify-oembed';
interface Job {
  job_key: string;
  kind: CatalogKind;
  entity_id: string;
  provider: Provider;
  status: string;
  priority: number;
  attempts: number;
  next_attempt: number;
  lease_until: number;
  error: string | null;
  updated_at: string;
}
interface MetadataResult {
  job: Job;
  catalog: CatalogItem | null;
}
interface CoverageFlight {
  promise: Promise<MetadataCoverage>;
  waiters: number;
  controller: AbortController;
}
const day = 86400000;

function pickNextTickJob(queued: Job | null, running: Job | null): Job | null {
  if (!queued) return running;
  if (!running) return queued;
  if (queued.priority !== running.priority) {
    return queued.priority > running.priority ? queued : running;
  }
  return queued.updated_at <= running.updated_at ? queued : running;
}

export function createMetadata(
  db: Database,
  spotify: ReturnType<typeof createSpotify>,
  options: {
    fetch?: typeof fetch;
    now?: () => number;
    worker?: MetadataWorkerClientOptions & { disabled?: boolean };
  } = {},
) {
  const fetcher = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const active = new Map<string, Promise<MetadataResult>>();
  let ticking = false;
  let worker: Promise<unknown> = Promise.resolve();
  const scanner = createMetadataScanner(db);
  const scanWorker =
    !options.worker?.disabled && db.filename && db.filename !== ':memory:'
      ? createMetadataWorkerClient(db.filename, options.worker)
      : undefined;
  let coverageCache: { key: string; value: MetadataCoverage } | null = null;
  const coverageFlights = new Map<string, CoverageFlight>();
  const getJob = (key: string) =>
    db
      .query<Job, [string]>('SELECT * FROM metadata_jobs WHERE job_key=?')
      .get(key);
  function budget(provider: Provider) {
    const date = new Date(now()).toISOString().slice(0, 10);
    const key = `metadata_budget:${provider}:${date}`;
    return {
      key,
      used: Number(readState(db, key) || 0),
      limit:
        provider === 'spotify-api'
          ? Number(readState(db, 'metadata_daily_limit') || 50)
          : 100,
    };
  }
  function countAttempt(provider: Provider, key: string) {
    db.transaction(() => {
      const b = budget(provider);
      if (b.used >= b.limit)
        throw new SpotifyError(
          'Metadata daily request budget reached.',
          429,
          'LOCAL_BUDGET',
        );
      writeState(db, b.key, String(b.used + 1));
      db.query(
        'UPDATE metadata_jobs SET attempts=attempts+1,lease_until=? WHERE job_key=?',
      ).run(now() + 60000, key);
    })();
  }
  function enqueue(
    kind: CatalogKind,
    id: string,
    provider: Provider,
    priority = 0,
    force = false,
  ) {
    if (
      !['track', 'album', 'artist'].includes(kind) ||
      !validId(id) ||
      !['spotify-api', 'spotify-oembed'].includes(provider)
    )
      throw new Error('Invalid metadata entity or provider.');
    const key = `${provider}:${kind}:${id}`;
    const existing = getJob(key);
    if (
      existing &&
      !(force && existing.lease_until <= now()) &&
      (existing.next_attempt > now() ||
        existing.status === 'queued' ||
        existing.status === 'running' ||
        existing.status === 'blocked')
    )
      return key;
    db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,updated_at) VALUES (?,?,?,?,'queued',?,?)
      ON CONFLICT(job_key) DO UPDATE SET status='queued',priority=MAX(priority,excluded.priority),attempts=0,next_attempt=0,lease_until=0,error=NULL,updated_at=excluded.updated_at`,
    ).run(key, kind, id, provider, priority, new Date(now()).toISOString());
    return key;
  }
  function pauseReason(provider: Provider): string | null {
    if (provider === 'spotify-api') {
      if (!spotify.status().connected)
        return 'Connect Spotify to fetch catalog details.';
      if (spotify.status().quota_paused)
        return 'Spotify quota exhausted. Resume after its cooldown.';
      return readState(db, 'metadata_access_blocked');
    }
    return null;
  }
  function finish(key: string, status: string, error: string | null, next = 0) {
    db.query(
      'UPDATE metadata_jobs SET status=?,error=?,next_attempt=?,lease_until=0,updated_at=? WHERE job_key=?',
    ).run(status, error, next, new Date(now()).toISOString(), key);
  }
  async function processJob(key: string) {
    const job = getJob(key);
    if (!job) throw new Error('Unknown metadata job.');
    if (
      job.next_attempt > now() ||
      (job.status === 'running' && job.lease_until > now())
    )
      return;
    const reason = pauseReason(job.provider);
    if (reason) {
      finish(key, 'blocked', reason);
      return;
    }
    const cooldown =
      job.provider === 'spotify-api'
        ? spotify.status().cooldown_until
        : Number(readState(db, 'oembed_cooldown') || 0);
    if (cooldown > now()) {
      finish(key, 'queued', 'Provider cooldown is active.', cooldown);
      return;
    }
    const claim = db
      .query(
        "UPDATE metadata_jobs SET status='running',lease_until=? WHERE job_key=? AND lease_until<=?",
      )
      .run(now() + 60000, key, now());
    if (!claim.changes) return;
    try {
      if (job.provider === 'spotify-oembed') {
        countAttempt(job.provider, key);
        const canonical = `https://open.spotify.com/${job.kind}/${job.entity_id}`;
        const response = await fetcher(
          'https://open.spotify.com/oembed?' +
            new URLSearchParams({ url: canonical }),
          { signal: AbortSignal.timeout(10000), redirect: 'error' },
        );
        if (response.status === 429) {
          const retry = Number(response.headers.get('Retry-After'));
          writeState(
            db,
            'oembed_cooldown',
            String(
              now() + (Number.isFinite(retry) && retry > 0 ? retry : 60) * 1000,
            ),
          );
        }
        if (!response.ok)
          throw new SpotifyError(
            `Spotify artwork request failed (${response.status}).`,
            response.status,
          );
        const body: unknown = await response.json();
        if (
          !isRecord(body) ||
          body.provider_name !== 'Spotify' ||
          body.type !== 'rich' ||
          typeof body.title !== 'string'
        )
          throw new Error('Invalid Spotify embedding response.');
        const existing = getCatalog(db, job.kind, job.entity_id);
        if (body.thumbnail_url && !safeImage(body.thumbnail_url))
          throw new Error(
            'Spotify returned an unsupported artwork URL; the previous artwork was retained.',
          );
        const sourceName =
          job.kind === 'track'
            ? db
                .query<
                  { title: string; artist: string; album: string | null },
                  [string]
                >(
                  'SELECT title,artist,album FROM observations WHERE uri=? LIMIT 1',
                )
                .get('spotify:track:' + job.entity_id)
            : null;
        mergeCatalog(
          db,
          job.kind,
          job.entity_id,
          {
            name:
              existing?.fields?.name?.source === 'owner-selection'
                ? body.title
                : existing?.name || sourceName?.title || body.title,
            ...(!existing && sourceName
              ? { artist: sourceName.artist, album: sourceName.album }
              : {}),
            image: safeImage(body.thumbnail_url),
          },
          'spotify-oembed',
          new Date(now()).toISOString(),
        );
        finish(key, 'done', null, now() + (body.thumbnail_url ? 90 : 30) * day);
      } else {
        const data = await spotify.catalogGet(job.kind, job.entity_id, () =>
          countAttempt(job.provider, key),
        );
        if (!isRecord(data) || data.id !== job.entity_id) {
          const returned =
            isRecord(data) && typeof data.id === 'string' ? data.id : 'unknown';
          finish(
            key,
            'review',
            `Requested ${job.entity_id}; Spotify returned ${returned}. History identity was retained.`,
          );
          return;
        }
        if (typeof data.name !== 'string' || !data.name.trim())
          throw new Error('Spotify returned incomplete catalog identity.');
        ingestSpotifyCatalog(db, job.kind, data);
        const item = getCatalog(db, job.kind, job.entity_id);
        for (const artist of item?.artists ?? []) {
          const saved = getCatalog(db, 'artist', artist.id);
          if (!saved || (!saved.image && !saved.fields?.image))
            enqueue(
              'artist',
              artist.id,
              'spotify-api',
              Math.max(0, job.priority - 1),
            );
        }
        finish(key, 'done', null, now() + 90 * day);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Metadata request failed.';
      const status = error instanceof SpotifyError ? error.status : 503;
      const reason = error instanceof SpotifyError ? error.reason : undefined;
      if (reason === 'LOCAL_BUDGET')
        finish(
          key,
          'queued',
          message,
          Date.parse(
            new Date(now() + day).toISOString().slice(0, 10) + 'T00:00:00Z',
          ),
        );
      else if (
        reason === 'QUOTA_EXCEEDED' ||
        status === 401 ||
        status === 403 ||
        status === 409
      ) {
        if (
          job.provider === 'spotify-api' &&
          (status === 401 || status === 403)
        )
          writeState(db, 'metadata_access_blocked', message);
        finish(key, 'blocked', message);
      } else if (status === 404)
        finish(key, 'unavailable', message, now() + 30 * day);
      else if (status === 429)
        finish(
          key,
          'queued',
          message,
          Math.max(
            now() + 60000,
            job.provider === 'spotify-api'
              ? spotify.status().cooldown_until
              : Number(readState(db, 'oembed_cooldown')),
          ),
        );
      else {
        const attempts = getJob(key)?.attempts ?? 1;
        finish(
          key,
          attempts >= 3 ? 'failed' : 'queued',
          message,
          now() + (attempts >= 3 ? day : 60000 * 2 ** attempts),
        );
      }
    }
  }
  function run(key: string): Promise<MetadataResult> {
    const existing = active.get(key);
    if (existing) return existing;
    const task = worker
      .then(() => processJob(key))
      .then(() => {
        const job = getJob(key)!;
        const item = getCatalog(db, job.kind, job.entity_id);
        return {
          job,
          catalog: item ? displayCatalog(item) : null,
        };
      });
    worker = task.catch(() => {});
    active.set(key, task);
    void task.finally(() => active.delete(key)).catch(() => {});
    return task;
  }
  function coverage(): MetadataCoverage {
    const key = coverageRevisionKey(readRevisionState(db));
    if (coverageCache && coverageCache.key === key)
      return { ...coverageCache.value };
    const scanned = scanner.coverage();
    coverageCache = { key: scanned.key, value: scanned.coverage };
    return { ...scanned.coverage };
  }
  function awaitFlight(
    flight: CoverageFlight,
    signal?: AbortSignal,
  ): Promise<MetadataCoverage> {
    if (signal?.aborted) {
      return Promise.reject(
        new MetadataWorkerError('Metadata request cancelled.'),
      );
    }
    flight.waiters++;
    let settled = false;
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        flight.waiters--;
      };
      const onAbort = () => {
        cleanup();
        if (flight.waiters <= 0) {
          flight.controller.abort();
        }
        reject(new MetadataWorkerError('Metadata request cancelled.'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      flight.promise.then(
        (result) => {
          if (settled) return;
          cleanup();
          resolve({ ...result });
        },
        (error) => {
          if (settled) return;
          cleanup();
          reject(error);
        },
      );
    });
  }
  async function coverageAsync(
    signal?: AbortSignal,
  ): Promise<MetadataCoverage> {
    if (signal?.aborted) {
      throw new MetadataWorkerError('Metadata request cancelled.');
    }
    const key = coverageRevisionKey(readRevisionState(db));
    if (coverageCache && coverageCache.key === key) {
      return { ...coverageCache.value };
    }
    if (!scanWorker) {
      return coverage();
    }
    let flight = coverageFlights.get(key);
    if (!flight) {
      const controller = new AbortController();
      const promise = (async (): Promise<MetadataCoverage> => {
        for (let attempt = 0; attempt < 2; attempt++) {
          if (controller.signal.aborted) {
            throw new MetadataWorkerError('Metadata request cancelled.');
          }
          const currentKey = coverageRevisionKey(readRevisionState(db));
          if (coverageCache && coverageCache.key === currentKey) {
            return { ...coverageCache.value };
          }
          let scanned: MetadataCoverageScanResult;
          try {
            scanned = await scanWorker.coverage(controller.signal);
          } catch (error) {
            if (
              !controller.signal.aborted &&
              error instanceof MetadataWorkerFallbackError
            ) {
              return coverage();
            }
            throw error;
          }
          if (controller.signal.aborted) {
            throw new MetadataWorkerError('Metadata request cancelled.');
          }
          const afterKey = coverageRevisionKey(readRevisionState(db));
          if (scanned.key === afterKey) {
            coverageCache = { key: afterKey, value: scanned.coverage };
            return { ...scanned.coverage };
          }
        }
        return coverage();
      })().finally(() => {
        if (coverageFlights.get(key) === flight) {
          coverageFlights.delete(key);
        }
      });
      flight = { promise, waiters: 0, controller };
      coverageFlights.set(key, flight);
    }
    return awaitFlight(flight, signal);
  }
  function formatEntityLabel(
    kind: CatalogKind,
    name: string | null | undefined,
    artist?: string | null,
  ): string | null {
    const cleanName = name?.trim();
    if (!cleanName) return null;
    if (kind === 'artist') return cleanName;
    const cleanArtist = artist?.trim();
    return cleanArtist ? `${cleanName} by ${cleanArtist}` : cleanName;
  }
  function resolveJobDisplayName(
    job: Pick<Job, 'kind' | 'entity_id'>,
  ): string | null {
    let cached: CatalogItem | null = null;
    try {
      cached = getCatalog(db, job.kind, job.entity_id);
    } catch {
      cached = null;
    }
    if (cached) {
      const shown = displayCatalog(cached);
      const label = formatEntityLabel(job.kind, shown.name, shown.artist);
      if (label) return label;
    }
    if (job.kind === 'track') {
      const obs = db
        .query<{ title: string; artist: string }, [string]>(
          'SELECT title, artist FROM observations WHERE uri=? AND uri IS NOT NULL LIMIT 1',
        )
        .get(`spotify:track:${job.entity_id}`);
      if (obs) return formatEntityLabel('track', obs.title, obs.artist);
    }
    return null;
  }
  function buildStatus(cov: MetadataCoverage) {
    const recent = db
      .query<Job, []>(
        'SELECT * FROM metadata_jobs ORDER BY updated_at DESC,job_key LIMIT 20',
      )
      .all()
      .map((job) => ({
        ...job,
        display_name: resolveJobDisplayName(job),
      }));
    return {
      enabled: readState(db, 'metadata_enabled') === 'true',
      running: active.size > 0,
      connected: spotify.status().connected,
      pause_reason: pauseReason('spotify-api'),
      cooldown_until: spotify.status().cooldown_until,
      budget: budget('spotify-api'),
      jobs: db
        .query(
          'SELECT status,COUNT(*) AS count FROM metadata_jobs GROUP BY status',
        )
        .all(),
      recent,
      coverage: { ...cov },
    };
  }
  function status() {
    return buildStatus(coverage());
  }
  async function statusAsync(signal?: AbortSignal) {
    const cov = await coverageAsync(signal);
    if (signal?.aborted) {
      throw new MetadataWorkerError('Metadata request cancelled.');
    }
    return buildStatus(cov);
  }
  function validateBacklogRequest(limit: number) {
    if (!spotify.status().connected)
      throw new Error('Connect Spotify before starting catalog completion.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
      throw new Error('Choose between 1 and 1000 tracks.');
  }
  function enqueueBacklog(rows: BacklogCandidate[]) {
    db.transaction(() => {
      for (const row of rows) enqueue('track', row.id, 'spotify-api', row.n);
      writeState(db, 'metadata_enabled', 'true');
    })();
    return { selected: rows.length };
  }
  function startBacklog(limit = 100) {
    validateBacklogRequest(limit);
    const { candidates } = scanner.selectBacklogCandidates(now(), limit);
    return enqueueBacklog(candidates);
  }
  async function startBacklogAsync(limit = 100, signal?: AbortSignal) {
    validateBacklogRequest(limit);
    if (signal?.aborted) {
      throw new MetadataWorkerError('Metadata request cancelled.');
    }
    if (!scanWorker) {
      return startBacklog(limit);
    }
    let candidates: BacklogCandidate[] | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) {
        throw new MetadataWorkerError('Metadata request cancelled.');
      }
      const currentNow = now();
      let scanned: BacklogCandidatesScanResult;
      try {
        scanned = await scanWorker.backlogCandidates(currentNow, limit, signal);
      } catch (error) {
        if (!signal?.aborted && error instanceof MetadataWorkerFallbackError) {
          return startBacklog(limit);
        }
        throw error;
      }
      if (signal?.aborted) {
        throw new MetadataWorkerError('Metadata request cancelled.');
      }
      if (!spotify.status().connected) {
        throw new Error('Connect Spotify before starting catalog completion.');
      }
      const afterArchiveKey = archiveRevisionKey(readRevisionState(db));
      if (scanned.archiveKey === afterArchiveKey) {
        candidates = scanned.candidates;
        break;
      }
    }
    if (!candidates) {
      return startBacklog(limit);
    }
    return enqueueBacklog(candidates);
  }
  return {
    status,
    statusAsync,
    isBusy: () => ticking || active.size > 0,
    close() {
      for (const flight of coverageFlights.values()) {
        flight.controller.abort();
      }
      coverageFlights.clear();
      scanWorker?.close();
    },
    async resolve(
      kind: CatalogKind,
      id: string,
      provider: Provider,
      force = false,
    ) {
      return run(enqueue(kind, id, provider, 100, force));
    },
    startBacklog,
    startBacklogAsync,
    configure(enabled: boolean, limit?: number) {
      if (limit !== undefined) {
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
          throw new Error('Daily limit must be between 1 and 500.');
        writeState(db, 'metadata_daily_limit', String(limit));
      }
      if (enabled) {
        if (!spotify.status().connected)
          throw new Error('Connect Spotify first.');
        spotify.resumeQuota();
        db.query("DELETE FROM state WHERE key='metadata_access_blocked'").run();
        db.query(
          "UPDATE metadata_jobs SET status='queued',next_attempt=0,error=NULL WHERE status='blocked'",
        ).run();
      }
      writeState(db, 'metadata_enabled', String(enabled));
    },
    async tick() {
      if (
        ticking ||
        active.size ||
        readState(db, 'metadata_enabled') !== 'true' ||
        pauseReason('spotify-api') ||
        spotify.status().syncing
      )
        return;
      ticking = true;
      try {
        const current = now();
        const queued = db
          .query<Job, [number]>(
            `SELECT * FROM metadata_jobs WHERE provider='spotify-api' AND status='queued' AND next_attempt<=? ORDER BY priority DESC, updated_at LIMIT 1`,
          )
          .get(current);
        const running = db
          .query<Job, [number, number]>(
            `SELECT * FROM metadata_jobs WHERE provider='spotify-api' AND status='running' AND lease_until<=? AND next_attempt<=? ORDER BY priority DESC, updated_at LIMIT 1`,
          )
          .get(current, current);
        const job = pickNextTickJob(queued, running);
        if (job) await run(job.job_key);
      } finally {
        ticking = false;
      }
    },
  };
}
