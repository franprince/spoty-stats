import { expect, test } from 'bun:test';
import { createArtistOriginLookup } from '../../src/server/artist-origin-lookup';

const id = '5b11f4ce-a62d-471e-81fc-a69a8278c7da';
const artist = {
  id,
  name: 'Example group',
  country: 'US',
  disambiguation: 'Example disambiguation',
};

test('origin lookup escapes literal names, pins the endpoint, and returns sourced candidates', async () => {
  let called: URL | null = null;
  let settings: RequestInit | undefined;
  const lookup = createArtistOriginLookup({
    fetch: (async (url, init) => {
      called = new URL(String(url));
      settings = init;
      return Response.json({ artists: [artist] });
    }) as typeof fetch,
  });
  const result = await lookup('AC/DC "live"');
  expect(called!.origin + called!.pathname).toBe(
    'https://musicbrainz.org/ws/2/artist/',
  );
  expect(called!.searchParams.get('query')).toBe('artist:"AC\\/DC \\"live\\""');
  expect(called!.searchParams.get('limit')).toBe('10');
  expect(new Headers(settings?.headers).get('User-Agent')).toContain(
    'https://github.com/franprince/spoty-stats',
  );
  expect(settings?.redirect).toBe('error');
  expect(settings?.signal).toBeDefined();
  expect(result).toEqual([
    {
      id,
      name: artist.name,
      countries: ['US'],
      meaning: 'associated country',
      source_url: `https://musicbrainz.org/artist/${id}`,
      description: artist.disambiguation,
    },
  ]);
});

test('origin lookup keeps unknown geography unknown and drops invalid identities', async () => {
  const lookup = createArtistOriginLookup({
    fetch: (async () =>
      Response.json({
        artists: [
          { ...artist, country: 'ZZ' },
          { ...artist, id: '../unsafe' },
          {
            ...artist,
            id: '11111111-1111-4111-8111-111111111111',
            country: null,
            area: { 'iso-3166-1-codes': ['IS'] },
          },
          { ...artist },
        ],
      })) as typeof fetch,
  });
  const result = await lookup('Example');
  expect(result).toHaveLength(2);
  expect(result[0].countries).toEqual([]);
  expect(result[1].countries).toEqual(['IS']);
});

test('origin lookup serializes distinct searches, caches safely, and refreshes stale results', async () => {
  let now = 0;
  const starts: number[] = [];
  const waits: number[] = [];
  const lookup = createArtistOriginLookup({
    now: () => now,
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
      now += milliseconds;
    },
    fetch: (async () => {
      starts.push(now);
      return Response.json({ artists: [artist] });
    }) as typeof fetch,
  });
  const [first] = await Promise.all([lookup('Alpha'), lookup('Beta')]);
  expect(starts).toEqual([0, 1100]);
  expect(waits).toEqual([1100]);
  first[0].countries.push('AR');
  expect((await lookup(' alpha '))[0].countries).toEqual(['US']);
  expect(starts).toHaveLength(2);
  now += 600001;
  await lookup('Alpha');
  expect(starts).toHaveLength(3);
});

test('origin lookup coalesces concurrent identical names and rejects excess pending searches', async () => {
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const lookup = createArtistOriginLookup({
    sleep: async () => {},
    fetch: (async () => {
      calls++;
      await barrier;
      return Response.json({ artists: [artist] });
    }) as typeof fetch,
  });
  const first = lookup('Alpha');
  const duplicate = lookup('ALPHA');
  const others = ['Beta', 'Gamma', 'Delta'].map(lookup);
  await expect(lookup('Epsilon')).rejects.toThrow('busy');
  release();
  const result = await Promise.all([first, duplicate, ...others]);
  expect(calls).toBe(4);
  expect(result[0]).toEqual(result[1]);
  expect(result[0]).not.toBe(result[1]);
});

test('origin lookup validates input and fails cleanly for provider or response errors', async () => {
  let calls = 0;
  const lookup = createArtistOriginLookup({
    fetch: (async () => {
      calls++;
      return new Response('Do not expose the provider body', { status: 503 });
    }) as typeof fetch,
  });
  for (const name of ['', 'x', 'a'.repeat(121), 'two\nlines'])
    await expect(lookup(name)).rejects.toThrow('2–120');
  expect(calls).toBe(0);
  await expect(lookup('Example')).rejects.toThrow('MusicBrainz is busy');
  const malformed = createArtistOriginLookup({
    fetch: (async () => new Response('not JSON')) as typeof fetch,
  });
  await expect(malformed('Example')).rejects.toThrow('invalid response');
  const oversized = createArtistOriginLookup({
    fetch: (async () =>
      new Response('x'.repeat(256 * 1024 + 1))) as typeof fetch,
  });
  await expect(oversized('Example')).rejects.toThrow('too large');
});
