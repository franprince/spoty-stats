// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  jobFailed,
  resolveMetadataJob,
} from '../../src/components/metadata-job';

const id = '1M9TBUjYiUhtjJWAZtlddn';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('jobFailed', () => {
  it('flags failed and blocked statuses as errors and treats others as plain status', () => {
    expect(jobFailed('failed')).toBe(true);
    expect(jobFailed('blocked')).toBe(true);
    expect(jobFailed('done')).toBe(false);
    expect(jobFailed('queued')).toBe(false);
    expect(jobFailed('unavailable')).toBe(false);
  });
});

describe('resolveMetadataJob', () => {
  it('omits force when undefined and includes force when a boolean is passed', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ job: { status: 'done', error: null } })),
    );
    vi.stubGlobal('fetch', fetcher);
    const queryClient = { invalidateQueries: vi.fn(async () => {}) };

    const omitted = await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
    });

    expect(omitted).toEqual({ kind: 'done', message: 'Artwork updated.' });
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      '/api/metadata/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ kind: 'track', id, provider: 'spotify-oembed' }),
      }),
    );

    await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-api',
      force: false,
      queryClient,
      doneMessage: 'Available catalog fields saved.',
      statusPrefix: 'Metadata',
      fallbackError: 'Metadata lookup failed.',
    });
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      '/api/metadata/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          kind: 'track',
          id,
          provider: 'spotify-api',
          force: false,
        }),
      }),
    );

    await resolveMetadataJob({
      kind: 'artist',
      id,
      provider: 'spotify-api',
      force: true,
      queryClient,
      doneMessage: 'Available catalog fields saved.',
      statusPrefix: 'Metadata',
      fallbackError: 'Metadata lookup failed.',
    });
    expect(fetcher).toHaveBeenNthCalledWith(
      3,
      '/api/metadata/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          kind: 'artist',
          id,
          provider: 'spotify-api',
          force: true,
        }),
      }),
    );
    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['failed', 'Provider error.', 'error', 'Provider error.'],
    ['failed', null, 'error', 'Metadata failed.'],
    ['blocked', 'Connect Spotify.', 'error', 'Connect Spotify.'],
    ['blocked', null, 'error', 'Metadata blocked.'],
    ['queued', 'Cooldown active.', 'status', 'Cooldown active.'],
    ['queued', null, 'status', 'Metadata queued.'],
    ['unavailable', null, 'status', 'Metadata unavailable.'],
  ] as const)(
    'classifies %s status (error=%s) as %s and invalidates queries',
    async (status, jobError, expectedKind, expectedMessage) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ job: { status, error: jobError } })),
        ),
      );
      const queryClient = { invalidateQueries: vi.fn(async () => {}) };

      const outcome = await resolveMetadataJob({
        kind: 'track',
        id,
        provider: 'spotify-api',
        force: false,
        queryClient,
        doneMessage: 'Done.',
        statusPrefix: 'Metadata',
        fallbackError: 'Metadata lookup failed.',
      });

      expect(outcome).toEqual({ kind: expectedKind, message: expectedMessage });
      expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(1);
    },
  );

  it('returns the thrown error message and skips query invalidation on HTTP failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'Network timeout.' }), {
            status: 504,
          }),
      ),
    );
    const queryClient = { invalidateQueries: vi.fn(async () => {}) };

    const outcome = await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
    });

    expect(outcome).toEqual({ kind: 'error', message: 'Network timeout.' });
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it('returns fallbackError and skips query invalidation when a non-Error value is thrown', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw 'unexpected failure';
      }),
    );
    const queryClient = { invalidateQueries: vi.fn(async () => {}) };

    const outcome = await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
    });

    expect(outcome).toEqual({
      kind: 'error',
      message: 'Artwork lookup failed.',
    });
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });

  it('delivers the outcome via onOutcome before awaiting query invalidation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ job: { status: 'done', error: null } }),
          ),
      ),
    );
    let resolveInvalidation!: () => void;
    const events: string[] = [];
    const queryClient = {
      invalidateQueries: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            events.push('invalidate:start');
            resolveInvalidation = () => {
              events.push('invalidate:end');
              resolve();
            };
          }),
      ),
    };
    const onOutcome = vi.fn((outcome) => {
      events.push(`outcome:${outcome.kind}:${outcome.message}`);
    });

    let settled = false;
    const pending = resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
      onOutcome,
    }).then((result) => {
      settled = true;
      return result;
    });

    await vi.waitFor(() => expect(onOutcome).toHaveBeenCalledTimes(1));
    expect(onOutcome).toHaveBeenCalledWith({
      kind: 'done',
      message: 'Artwork updated.',
    });
    expect(events).toEqual([
      'outcome:done:Artwork updated.',
      'invalidate:start',
    ]);
    expect(settled).toBe(false);

    resolveInvalidation();
    await expect(pending).resolves.toEqual({
      kind: 'done',
      message: 'Artwork updated.',
    });
    expect(settled).toBe(true);
    expect(events).toEqual([
      'outcome:done:Artwork updated.',
      'invalidate:start',
      'invalidate:end',
    ]);
  });

  it('delivers error outcomes to onOutcome when fetch or query invalidation fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ job: { status: 'done', error: null } }),
          ),
      ),
    );
    const onOutcome = vi.fn();
    const queryClient = {
      invalidateQueries: vi.fn(async () => {
        throw new Error('Cache refresh failed.');
      }),
    };

    const outcome = await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-api',
      force: false,
      queryClient,
      doneMessage: 'Available catalog fields saved.',
      statusPrefix: 'Metadata',
      fallbackError: 'Metadata lookup failed.',
      onOutcome,
    });

    expect(outcome).toEqual({
      kind: 'error',
      message: 'Cache refresh failed.',
    });
    expect(onOutcome).toHaveBeenNthCalledWith(1, {
      kind: 'done',
      message: 'Available catalog fields saved.',
    });
    expect(onOutcome).toHaveBeenNthCalledWith(2, {
      kind: 'error',
      message: 'Cache refresh failed.',
    });
  });

  it('forwards signal and skips onOutcome and query invalidation when aborted', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ job: { status: 'done', error: null } })),
    );
    vi.stubGlobal('fetch', fetcher);
    const onOutcome = vi.fn();
    const queryClient = { invalidateQueries: vi.fn(async () => {}) };

    const skipped = await resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      signal: preAborted.signal,
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
      onOutcome,
    });
    expect(skipped).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(onOutcome).not.toHaveBeenCalled();
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();

    let capturedSignal: AbortSignal | undefined;
    let resolveFetch!: (res: Response) => void;
    const pendingFetcher = vi.fn(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          capturedSignal = init?.signal ?? undefined;
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', pendingFetcher);

    const controller = new AbortController();
    const pending = resolveMetadataJob({
      kind: 'track',
      id,
      provider: 'spotify-oembed',
      signal: controller.signal,
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
      onOutcome,
    });

    await vi.waitFor(() => expect(pendingFetcher).toHaveBeenCalledTimes(1));
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    controller.abort();
    expect(capturedSignal?.aborted).toBe(true);

    resolveFetch(
      new Response(JSON.stringify({ job: { status: 'done', error: null } })),
    );
    await expect(pending).resolves.toBeNull();
    expect(onOutcome).not.toHaveBeenCalled();
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();

    const abortRejectFetcher = vi.fn(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    vi.stubGlobal('fetch', abortRejectFetcher);

    const rejectController = new AbortController();
    const rejected = resolveMetadataJob({
      kind: 'artist',
      id,
      provider: 'spotify-oembed',
      signal: rejectController.signal,
      queryClient,
      doneMessage: 'Artwork updated.',
      statusPrefix: 'Artwork',
      fallbackError: 'Artwork lookup failed.',
      onOutcome,
    });
    await vi.waitFor(() => expect(abortRejectFetcher).toHaveBeenCalledTimes(1));
    rejectController.abort();

    await expect(rejected).resolves.toBeNull();
    expect(onOutcome).not.toHaveBeenCalled();
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });
});
