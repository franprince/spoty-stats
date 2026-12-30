export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export type SessionEndReason =
  | { kind: 'expired' }
  | { kind: 'signed-out' }
  | { kind: 'passkey-removed'; passkeyName?: string };

export type ApiEvent =
  | {
      type: 'response';
      path: string;
      headers: Headers;
      body: unknown;
      requestId: number;
    }
  | { type: 'mutation' }
  | { type: 'catalog-mutation' }
  | { type: 'stories-mutation'; requestId: number }
  | { type: 'session-lost'; session?: object; reason?: SessionEndReason };

const ARCHIVE_MUTATION_PATHS = new Set([
  '/api/import',
  '/api/import-jobs',
  '/api/exclusions',
  '/api/track-groups',
  '/api/artists/profile',
  '/api/artist-groups',
  '/api/spotify/sync',
]);

const CATALOG_MUTATION_PATHS = new Set([
  '/api/metadata/resolve',
  '/api/metadata/artwork',
  '/api/metadata/association',
]);

const STORIES_MUTATION_PATHS = new Set([
  '/api/listening-era-names',
  '/api/artist-origins',
]);

function mutationScope(
  path: string,
  method: string | undefined,
): 'archive' | 'catalog' | 'stories' | null {
  const verb = (method || 'GET').toUpperCase();
  if (verb === 'GET' || verb === 'HEAD') return null;
  const pathname = new URL(path, 'http://local').pathname;
  if (
    ARCHIVE_MUTATION_PATHS.has(pathname) ||
    /^\/api\/import-jobs\/[^/]+\/retry$/.test(pathname)
  )
    return 'archive';
  if (CATALOG_MUTATION_PATHS.has(pathname)) return 'catalog';
  if (STORIES_MUTATION_PATHS.has(pathname)) return 'stories';
  return null;
}
const listeners = new Set<(event: ApiEvent) => void>();
const requests = new Set<AbortController>();
let generation = 0;
let analyticsGeneration = 0;
let requestSequence = 0;
export function listenToApi(listener: (event: ApiEvent) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function emit(event: ApiEvent) {
  for (const listener of listeners) listener(event);
}
function sessionLost(session?: object, reason?: SessionEndReason) {
  generation++;
  for (const request of requests) request.abort();
  emit({ type: 'session-lost', session, reason });
}
export function notifySessionLost(reason: SessionEndReason, session?: object) {
  sessionLost(session, reason);
}
function isCredentialFailure(
  path: string,
  method: string | undefined,
  body: unknown,
) {
  const verb = (method || 'GET').toUpperCase();
  const pathname = new URL(path, 'http://local').pathname;
  if (
    verb === 'POST' &&
    (pathname === '/api/session' ||
      pathname === '/api/passkeys/authenticate/verify')
  )
    return true;
  if (
    (pathname === '/api/passkeys' && verb === 'DELETE') ||
    (pathname === '/api/passkeys/register/options' && verb === 'POST')
  ) {
    const record =
      body && typeof body === 'object'
        ? (body as { code?: unknown; error?: unknown })
        : null;
    return (
      record?.code === 'invalid_password' ||
      record?.error === 'Incorrect password.'
    );
  }
  return false;
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const started = generation;
  const analyticsStarted = analyticsGeneration;
  const requestId = ++requestSequence;
  const controller = new AbortController();
  requests.add(controller);
  try {
    const res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      signal: init?.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
    let parseFailed = false;
    const body = await res.json().catch(() => {
      parseFailed = true;
      return {
        error:
          res.status === 413
            ? 'Files must be smaller than 512 MiB.'
            : `Request failed (${res.status}).`,
      };
    });
    if (res.status === 401 && !isCredentialFailure(path, init?.method, body))
      sessionLost(undefined, { kind: 'expired' });
    if (!res.ok || parseFailed)
      throw new ApiError(
        body.error || `Request failed (${res.status}).`,
        res.status,
      );
    if (started !== generation)
      throw new Error('Your session changed. Sign in again.');
    if (path === '/api/session' && init?.method === 'DELETE')
      sessionLost(undefined, { kind: 'signed-out' });
    else if (
      path === '/api/session' &&
      (!init?.method || init.method === 'GET') &&
      body.authenticated === false
    )
      sessionLost(body);
    else {
      const scope = mutationScope(path, init?.method);
      if (scope === 'archive') {
        analyticsGeneration++;
        emit({ type: 'mutation' });
      } else if (scope === 'catalog') {
        emit({ type: 'catalog-mutation' });
      } else if (scope === 'stories') {
        emit({ type: 'stories-mutation', requestId: ++requestSequence });
      } else {
        if (
          res.headers.has('X-Analytics-Instance') &&
          analyticsStarted !== analyticsGeneration
        )
          throw new Error('Your archive changed. Retrying this view.');
        emit({ type: 'response', path, headers: res.headers, body, requestId });
      }
    }
    return body as T;
  } finally {
    requests.delete(controller);
  }
}
const wholeNumberFormat = new Intl.NumberFormat();
export const oneDecimalFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
export const number = (value: number) => wholeNumberFormat.format(value);
export const decimal = (value: number) => oneDecimalFormat.format(value);
export const hours = (ms: number) => oneDecimalFormat.format(ms / 3600000);
export const listens = (count: number) =>
  `${number(count)} ${count === 1 ? 'listen' : 'listens'}`;
/** Measured listening time; never a span on the clock. */
export function formatMeasuredDuration(ms: number | null) {
  if (ms === null) return 'Unknown';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'Under 1 min';
  const wholeHours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return wholeHours
    ? `${number(wholeHours)} h${rest ? ` ${rest} min` : ''}`
    : `${rest} min`;
}
