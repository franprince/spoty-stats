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
});
