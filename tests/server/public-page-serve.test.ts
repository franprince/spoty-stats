import { describe, expect, test } from 'bun:test';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import {
  servePublicPage,
  type Served,
} from '../../src/server/public-page/serve';

const TOKEN = 'A'.repeat(22);
const HTML = new TextEncoder().encode('<html>public</html>');
const CARD = 'c'.repeat(32);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const ETAG = `"${'a'.repeat(32)}"`;

function served(overrides: Partial<Served> = {}): Served {
  return {
    setting: { enabled: true, token: TOKEN },
    copy: {
      day: '2026-12-15',
      build: 'b1',
      built_at: '2026-12-15T00:00:00.000Z',
      etag: ETAG,
      html: HTML,
      gzip: new Uint8Array(gzipSync(HTML)),
      br: new Uint8Array(brotliCompressSync(HTML)),
      card: { id: CARD, image: JPEG },
      oldCard: null,
    },
    build: 'b1',
    hosts: () => true,
    ...overrides,
  };
}

function call(path: string, init: RequestInit = {}, s: Served = served()) {
  const url = new URL(`http://example.test${path}`);
  return servePublicPage(new Request(url, init), url, s);
}

describe('servePublicPage', () => {
  test('the exact link answers 200 with the stored HTML and the listed headers', async () => {
    const res = call(`/share/${TOKEN}`)!;
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe(
      'public, max-age=300, s-maxage=3600',
    );
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Vary')).toBe('Accept-Encoding');
    expect(res.headers.get('ETag')).toBe(ETAG);
    expect(res.headers.get('Content-Encoding')).toBeNull();
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(HTML);
  });

  test('Brotli is preferred, then gzip, then identity', async () => {
    const copy = served().copy!;
    const br = call(`/share/${TOKEN}`, {
      headers: { 'Accept-Encoding': 'gzip, br' },
    })!;
    expect(br.headers.get('Content-Encoding')).toBe('br');
    expect(new Uint8Array(await br.arrayBuffer())).toEqual(copy.br);
    const gz = call(`/share/${TOKEN}`, {
      headers: { 'Accept-Encoding': 'gzip' },
    })!;
    expect(gz.headers.get('Content-Encoding')).toBe('gzip');
    expect(new Uint8Array(await gz.arrayBuffer())).toEqual(copy.gzip);
    const id = call(`/share/${TOKEN}`, {
      headers: { 'Accept-Encoding': 'identity' },
    })!;
    expect(id.headers.get('Content-Encoding')).toBeNull();
    expect(new Uint8Array(await id.arrayBuffer())).toEqual(HTML);
  });

  test('HEAD answers 200 with no body', async () => {
    for (const enc of ['br', 'gzip', 'identity']) {
      const init = { headers: { 'Accept-Encoding': enc } };
      const get = call(`/share/${TOKEN}`, init)!;
      const head = call(`/share/${TOKEN}`, { ...init, method: 'HEAD' })!;
      expect(head.status).toBe(200);
      for (const name of [
        'Content-Type',
        'Content-Encoding',
        'Content-Length',
        'ETag',
        'Cache-Control',
        'Vary',
      ]) {
        expect(head.headers.get(name)).toBe(get.headers.get(name));
      }
      expect((await head.arrayBuffer()).byteLength).toBe(0);
    }
  });

  test('a matching If-None-Match answers 304 with no body and the same Cache-Control', async () => {
    for (const value of [ETAG, `W/${ETAG}`, `"zzz", ${ETAG}`, '*']) {
      const res = call(`/share/${TOKEN}`, {
        headers: { 'If-None-Match': value, 'Accept-Encoding': 'br' },
      })!;
      expect(res.status).toBe(304);
      expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      expect(res.headers.get('Content-Encoding')).toBe('br');
      expect(res.headers.get('Content-Length')).toBeNull();
      expect(res.headers.get('Cache-Control')).toBe(
        'public, max-age=300, s-maxage=3600',
      );
      expect(res.headers.get('ETag')).toBe(ETAG);
      expect(res.headers.get('Vary')).toBe('Accept-Encoding');
      expect(res.headers.getSetCookie()).toEqual([]);
      expect((await res.arrayBuffer()).byteLength).toBe(0);
    }
    const miss = call(`/share/${TOKEN}`, {
      headers: { 'If-None-Match': '"other"' },
    })!;
    expect(miss.status).toBe(200);
  });

  test('POST, PUT, PATCH and DELETE answer 405 with Allow: GET, HEAD', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = call(`/share/${TOKEN}`, { method })!;
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET, HEAD');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  test('a query string is ignored', () => {
    expect(call(`/share/${TOKEN}?utm=1`)!.status).toBe(200);
  });

  test('look-alike paths answer 404 no-store', () => {
    const paths = [
      '/share/',
      `/share/${TOKEN}/`,
      `/share/${TOKEN}/x`,
      `/share/${'a'.repeat(22)}`,
      `/share/%41${'A'.repeat(21)}`,
      `/share/${'A'.repeat(21)}`,
      `/share/${'A'.repeat(23)}`,
    ];
    for (const path of paths) {
      const res = call(path)!;
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  test('off, no token, no copy, or a copy from another build answer 404 no-store', () => {
    const base = served();
    const cases = [
      served({ setting: { enabled: false, token: TOKEN } }),
      served({ setting: { enabled: true, token: null } }),
      served({ copy: null }),
      served({ build: 'b2' }),
    ];
    expect(base.copy).not.toBeNull();
    for (const s of cases) {
      const res = call(`/share/${TOKEN}`, {}, s)!;
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  test('an unexpected host answers 404', () => {
    const res = call(`/share/${TOKEN}`, {}, served({ hosts: () => false }))!;
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  test('paths outside /share/ return null', () => {
    for (const path of ['/', '/shared', '/api/session']) {
      expect(call(path)).toBeNull();
    }
  });

  test('the card picture answers 200 image/jpeg with the stored bytes and the listed headers', async () => {
    const res = call(`/share/card/${CARD}.jpg`)!;
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('Cache-Control')).toBe(
      'public, max-age=300, s-maxage=3600',
    );
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('ETag')).toBe(`"${CARD}"`);
    expect(res.headers.get('Content-Length')).toBe(String(JPEG.byteLength));
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    const head = call(`/share/card/${CARD}.jpg`, { method: 'HEAD' })!;
    expect(head.status).toBe(200);
    expect((await head.arrayBuffer()).byteLength).toBe(0);
  });

  test('a matching If-None-Match on the card answers 304 and POST answers 405', () => {
    const cached = call(`/share/card/${CARD}.jpg`, {
      headers: { 'If-None-Match': `"${CARD}"` },
    })!;
    expect(cached.status).toBe(304);
    const post = call(`/share/card/${CARD}.jpg`, { method: 'POST' })!;
    expect(post.status).toBe(405);
    expect(post.headers.get('Allow')).toBe('GET, HEAD');
  });

  test('the previous card stays answerable beside the current one', async () => {
    const old = { id: 'e'.repeat(32), image: new Uint8Array([0xff, 0xd8, 9]) };
    const s = served();
    s.copy = { ...s.copy!, oldCard: old };
    const res = call(`/share/card/${old.id}.jpg`, {}, s)!;
    expect(res.status).toBe(200);
    expect(res.headers.get('ETag')).toBe(`"${old.id}"`);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(old.image);
    expect(call(`/share/card/${CARD}.jpg`, {}, s)!.status).toBe(200);
    const off = { ...s, setting: { enabled: false, token: TOKEN } };
    expect(call(`/share/card/${old.id}.jpg`, {}, off)!.status).toBe(404);
  });

  test('another card name, no card, the page off or another build answer 404 no-store', () => {
    const base = served();
    const cases: [string, Served][] = [
      [`/share/card/${'d'.repeat(32)}.jpg`, base],
      [`/share/card/${CARD}.png`, base],
      [`/share/card/${CARD}.jpg/`, base],
      [`/share/card/${CARD.toUpperCase()}.jpg`, base],
      [
        `/share/card/${CARD}.jpg`,
        served({ copy: { ...base.copy!, card: null } }),
      ],
      [
        `/share/card/${CARD}.jpg`,
        served({ setting: { enabled: false, token: TOKEN } }),
      ],
      [`/share/card/${CARD}.jpg`, served({ build: 'b2' })],
      [`/share/card/${CARD}.jpg`, served({ hosts: () => false })],
    ];
    for (const [path, s] of cases) {
      const res = call(path, {}, s)!;
      expect([path, res.status]).toEqual([path, 404]);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });
});
