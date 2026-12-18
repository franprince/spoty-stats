import { afterEach, expect, spyOn, test } from 'bun:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  acceptsBrotli,
  acceptsGzip,
  createGzipCache,
} from '../../src/server/compression';
import { createStaticHandler } from '../../src/server/static';

const cleanups: (() => void)[] = [];
afterEach(() =>
  cleanups
    .splice(0)
    .reverse()
    .forEach((close) => close()),
);

test('gzip negotiation honors explicit refusals, wildcard and weights', () => {
  for (const header of [
    'gzip',
    'br, gzip',
    '*',
    'GZip; q=0.5',
    'gzip ; q=0.5',
    'gzip;q=1, *;q=0',
  ])
    expect(acceptsGzip(header)).toBe(true);
  for (const header of [
    null,
    '',
    'br',
    'gzip;q=0',
    'gzip;q=0, *;q=1',
    'gzip;q=wat',
    'gzip;q=2',
  ])
    expect(acceptsGzip(header)).toBe(false);
});

test('same-key compression is shared and cached; source revisions stay separate', async () => {
  const cache = createGzipCache();
  cleanups.push(() => cache.close());
  const bytes = new TextEncoder().encode(
    JSON.stringify({ events: 'archive '.repeat(10000) }),
  );
  const [a, b] = await Promise.all([
    cache.get('revision-1', bytes),
    cache.get('revision-1', bytes),
  ]);
  expect(a).toBe(b);
  expect(await cache.get('revision-1', bytes)).toBe(a);
  expect(a!.byteLength).toBeLessThan(bytes.byteLength / 10);
  expect(gunzipSync(a!).toString()).toBe(new TextDecoder().decode(bytes));
  const changed = new TextEncoder().encode('new events '.repeat(1000));
  expect(gunzipSync((await cache.get('revision-2', changed))!).toString()).toBe(
    new TextDecoder().decode(changed),
  );
  expect(await cache.get('tiny', new Uint8Array(10))).toBeUndefined();
  expect(
    await cache.get('oversized', new Uint8Array(33 * 1024 * 1024)),
  ).toBeUndefined();
  cache.close();
  expect(await cache.get('revision-1', bytes)).toBeUndefined();
});

test('static assets compress, hashed assets remain cacheable and HTML revalidates', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-static-'));
  const handler = createStaticHandler(dir);
  cleanups.push(() => {
    handler.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const source = 'export const example = "music";\n'.repeat(1000);
  const html = '<!doctype html><title>Archive</title>';
  await Bun.write(join(dir, 'assets/index-abcdefgh.js'), source);
  await Bun.write(join(dir, 'index.html'), html);
  const request = (path: string, method = 'GET', encoding = 'gzip') =>
    handler.handle(
      new Request('http://local' + path, {
        method,
        headers: { 'Accept-Encoding': encoding },
      }),
    );
  const gzip = await request('/assets/index-abcdefgh.js');
  expect(gzip.headers.get('Content-Encoding')).toBe('gzip');
  expect(gzip.headers.get('Cache-Control')).toBe(
    'public, max-age=31536000, immutable',
  );
  expect(gzip.headers.get('Vary')).toBe('Accept-Encoding');
  expect(gunzipSync(await gzip.bytes()).toString()).toBe(source);
  const identity = await request(
    '/assets/index-abcdefgh.js',
    'GET',
    'gzip;q=0',
  );
  expect(identity.headers.get('Content-Encoding')).toBeNull();
  expect(await identity.text()).toBe(source);
  const head = await request('/assets/index-abcdefgh.js', 'HEAD');
  expect(head.headers.get('Content-Length')).toBe(
    gzip.headers.get('Content-Length'),
  );
  expect(await head.text()).toBe('');
  // Brotli wherever the client takes it, with the same caching and Vary.
  for (const accepted of ['gzip, deflate, br, zstd', 'br', '*', 'br;q=0.1']) {
    const br = await request('/assets/index-abcdefgh.js', 'GET', accepted);
    expect(br.headers.get('Content-Encoding')).toBe('br');
    expect(br.headers.get('Vary')).toBe('Accept-Encoding');
    expect(br.headers.get('Cache-Control')).toBe(
      gzip.headers.get('Cache-Control'),
    );
    const body = await br.bytes();
    expect(br.headers.get('Content-Length')).toBe(String(body.byteLength));
    expect(brotliDecompressSync(body).toString()).toBe(source);
    expect(
      (
        await request('/assets/index-abcdefgh.js', 'HEAD', accepted)
      ).headers.get('Content-Length'),
    ).toBe(String(body.byteLength));
  }
  for (const accepted of ['gzip, br;q=0', 'gzip;q=1, *;q=0'])
    expect(
      (await request('/assets/index-abcdefgh.js', 'GET', accepted)).headers.get(
        'Content-Encoding',
      ),
    ).toBe('gzip');
  expect(acceptsBrotli('gzip')).toBe(false);
  expect(acceptsBrotli(null)).toBe(false);
  // Already-compressed types are sent as they are, whatever the client accepts.
  await Bun.write(join(dir, 'assets/cover-abcdefgh.png'), new Uint8Array(4096));
  const image = await request('/assets/cover-abcdefgh.png', 'GET', 'br, gzip');
  expect(image.headers.get('Content-Encoding')).toBeNull();
  expect(image.headers.get('Content-Length')).toBe('4096');
  const index = await request('/');
  expect(index.headers.get('Cache-Control')).toBe('no-cache');
  expect(await index.text()).toBe(html);
  expect((await request('/nested/view')).headers.get('Cache-Control')).toBe(
    'no-cache',
  );
  expect((await request('/%2e%2e%2fprivate')).status).toBe(404);
  expect((await request('/%XX')).status).toBe(400);
  expect((await request('/', 'POST')).status).toBe(405);
});

test('compression work is bounded and excess requests can use identity', async () => {
  const cache = createGzipCache();
  cleanups.push(() => cache.close());
  const bytes = new Uint8Array(2 * 1024 * 1024);
  const first = cache.get('one', bytes);
  const second = cache.get('two', bytes);
  expect(await cache.get('three', bytes)).toBeUndefined();
  expect(await first).toBeDefined();
  expect(await second).toBeDefined();
  expect(await cache.get('three', bytes)).toBeDefined();
});

test('lazy compression source skips loading on hits, small inputs, saturated queues, and closed cache', async () => {
  const cache = createGzipCache();
  cleanups.push(() => cache.close());
  const payload = new TextEncoder().encode('archive '.repeat(1000));
  let loads = 0;
  const makeSource = (bytes = payload, size = bytes.byteLength) => ({
    size,
    load: async () => {
      loads++;
      return bytes;
    },
  });

  // Small inputs skip load.
  expect(
    await cache.get('tiny', makeSource(new Uint8Array(512), 512)),
  ).toBeUndefined();
  expect(loads).toBe(0);

  // Oversized inputs skip load.
  expect(
    await cache.get('oversized', makeSource(payload, 33 * 1024 * 1024)),
  ).toBeUndefined();
  expect(loads).toBe(0);

  // Concurrent same-key requests share work and load once.
  const [a, b] = await Promise.all([
    cache.get('shared', makeSource()),
    cache.get('shared', makeSource()),
  ]);
  expect(a).toBeDefined();
  expect(a).toBe(b);
  expect(loads).toBe(1);

  // Warm cache hit does not load.
  expect(await cache.get('shared', makeSource())).toBe(a);
  expect(loads).toBe(1);

  // Saturated concurrency queue skips load for excess keys.
  let releaseOne!: () => void;
  let releaseTwo!: () => void;
  const gateOne = new Promise<void>((resolve) => {
    releaseOne = resolve;
  });
  const gateTwo = new Promise<void>((resolve) => {
    releaseTwo = resolve;
  });
  const first = cache.get('busy-1', {
    size: payload.byteLength,
    load: async () => {
      loads++;
      await gateOne;
      return payload;
    },
  });
  const second = cache.get('busy-2', {
    size: payload.byteLength,
    load: async () => {
      loads++;
      await gateTwo;
      return payload;
    },
  });
  expect(await cache.get('busy-3', makeSource())).toBeUndefined();
  expect(loads).toBe(3);
  releaseOne();
  releaseTwo();
  expect(await first).toBeDefined();
  expect(await second).toBeDefined();

  // Loader failures return undefined and release reserved pendingBytes.
  const hugeSize = 20 * 1024 * 1024;
  expect(
    await cache.get('fail-async', {
      size: hugeSize,
      load: async () => {
        loads++;
        throw new Error('ENOENT');
      },
    }),
  ).toBeUndefined();
  expect(
    await cache.get('fail-sync', {
      size: hugeSize,
      load: () => {
        loads++;
        throw new Error('sync boom');
      },
    }),
  ).toBeUndefined();
  expect(loads).toBe(5);
  // If pendingBytes had leaked, a 20 MiB reservation would exceed the 32 MiB cap.
  expect(
    await cache.get('after-fail', makeSource(payload, hugeSize)),
  ).toBeDefined();
  expect(loads).toBe(6);

  // If the file shrinks below 1024 bytes before load finishes, return undefined.
  expect(
    await cache.get('shrunk', makeSource(new Uint8Array(512), 4096)),
  ).toBeUndefined();
  expect(loads).toBe(7);

  // Closed cache skips load.
  cache.close();
  expect(await cache.get('after-close', makeSource())).toBeUndefined();
  expect(loads).toBe(7);
});

test('static handler defers disk reads on warm hits, small files, and reads once on brotli-to-gzip fallback', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-static-lazy-'));
  const handler = createStaticHandler(dir);
  const originalBunFile = Bun.file.bind(Bun);
  let arrayBufferCalls = 0;
  const fileSpy = spyOn(Bun, 'file').mockImplementation(((
    ...args: Parameters<typeof Bun.file>
  ) => {
    const file = originalBunFile(...args);
    const originalArrayBuffer = file.arrayBuffer.bind(file);
    file.arrayBuffer = () => {
      arrayBufferCalls++;
      return originalArrayBuffer();
    };
    return file;
  }) as typeof Bun.file);
  cleanups.push(() => {
    fileSpy.mockRestore();
    handler.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const source = 'export const example = "music";\n'.repeat(1000);
  const tiny = 'console.log("hi");';
  const incompressible = new Uint8Array(4096);
  crypto.getRandomValues(incompressible);

  await Bun.write(join(dir, 'assets/app-abcdefgh.js'), source);
  await Bun.write(join(dir, 'assets/tiny-abcdefgh.js'), tiny);
  await Bun.write(join(dir, 'assets/random-abcdefgh.js'), incompressible);

  const request = (path: string, method = 'GET', encoding = 'br, gzip') =>
    handler.handle(
      new Request('http://local' + path, {
        method,
        headers: { 'Accept-Encoding': encoding },
      }),
    );

  // Cold GET reads from disk once.
  const cold = await request('/assets/app-abcdefgh.js', 'GET', 'br');
  expect(cold.headers.get('Content-Encoding')).toBe('br');
  expect(arrayBufferCalls).toBe(1);
  const coldBody = await cold.bytes();
  expect(brotliDecompressSync(coldBody).toString()).toBe(source);

  // Warm GET and warm HEAD do not read from disk.
  const warmGet = await request('/assets/app-abcdefgh.js', 'GET', 'br');
  expect(warmGet.headers.get('Content-Encoding')).toBe('br');
  expect(warmGet.headers.get('Content-Length')).toBe(
    cold.headers.get('Content-Length'),
  );
  expect(await warmGet.bytes()).toEqual(coldBody);
  expect(arrayBufferCalls).toBe(1);

  const warmHead = await request('/assets/app-abcdefgh.js', 'HEAD', 'br');
  expect(warmHead.headers.get('Content-Encoding')).toBe('br');
  expect(warmHead.headers.get('Content-Length')).toBe(
    cold.headers.get('Content-Length'),
  );
  expect(await warmHead.text()).toBe('');
  expect(arrayBufferCalls).toBe(1);

  // Files under 1024 bytes do not call file.arrayBuffer() for GET or HEAD.
  const tinyGet = await request('/assets/tiny-abcdefgh.js', 'GET', 'br, gzip');
  expect(tinyGet.headers.get('Content-Encoding')).toBeNull();
  expect(tinyGet.headers.get('Content-Length')).toBe(String(tiny.length));
  expect(await tinyGet.text()).toBe(tiny);
  const tinyHead = await request(
    '/assets/tiny-abcdefgh.js',
    'HEAD',
    'br, gzip',
  );
  expect(tinyHead.headers.get('Content-Encoding')).toBeNull();
  expect(tinyHead.headers.get('Content-Length')).toBe(String(tiny.length));
  expect(arrayBufferCalls).toBe(1);

  // Brotli-to-gzip fallback on incompressible content reads file bytes at most once per request.
  const fallback = await request(
    '/assets/random-abcdefgh.js',
    'GET',
    'br, gzip',
  );
  expect(fallback.headers.get('Content-Encoding')).toBeNull();
  expect(fallback.headers.get('Content-Length')).toBe(
    String(incompressible.byteLength),
  );
  expect(arrayBufferCalls).toBe(2);
  expect(new Uint8Array(await fallback.arrayBuffer())).toEqual(incompressible);
});
