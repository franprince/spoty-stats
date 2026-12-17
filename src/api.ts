export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export type ApiEvent =
  | {
      type: 'response';
      path: string;
      headers: Headers;
      body: unknown;
      requestId: number;
    }
  | { type: 'mutation' }
  | { type: 'session-lost'; session?: object };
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
function sessionLost(session?: object) {
  generation++;
  for (const request of requests) request.abort();
  emit({ type: 'session-lost', session });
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
    if (res.status === 401) sessionLost();
    if (!res.ok || parseFailed)
      throw new ApiError(
        body.error || `Request failed (${res.status}).`,
        res.status,
      );
    if (started !== generation)
      throw new Error('Your session changed. Sign in again.');
    if (path === '/api/session' && init?.method === 'DELETE') sessionLost();
    else if (
      path === '/api/session' &&
      (!init?.method || init.method === 'GET') &&
      body.authenticated === false
    )
      sessionLost(body);
    else if (
      // Display and sharing changes don't change the archive or its analytics revision.
      path !== '/api/preferences' &&
      path !== '/api/public-page' &&
      path !== '/api/public-page/link' &&
      path !== '/api/public-page/refresh' &&
      init?.method &&
      !['GET', 'HEAD'].includes(init.method.toUpperCase())
    ) {
      analyticsGeneration++;
      emit({ type: 'mutation' });
    } else {
      if (
        res.headers.has('X-Analytics-Instance') &&
        analyticsStarted !== analyticsGeneration
      )
        throw new Error('Your archive changed. Retrying this view.');
      emit({ type: 'response', path, headers: res.headers, body, requestId });
    }
    return body as T;
  } finally {
    requests.delete(controller);
  }
}
export const number = (value: number) => new Intl.NumberFormat().format(value);
export const hours = (ms: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(
    ms / 3600000,
  );
