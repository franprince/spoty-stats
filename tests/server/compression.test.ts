import { afterEach, expect, test } from 'bun:test';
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
