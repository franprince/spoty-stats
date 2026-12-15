import { timingSafeEqual } from 'node:crypto';
import { acceptsBrotli, acceptsGzip } from '../accept-encoding';
import type { Copy, Setting } from './store';

export interface Served {
  setting: Setting;
  copy: Copy | null;
  build: string;
  hosts: (url: URL) => boolean;
}

const PREFIX = '/share/';
const TOKEN_LENGTH = 22;
const CARD = /^\/share\/card\/([a-f0-9]{32})\.jpg$/;
const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600';

function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}

function tokenMatches(candidate: string, token: string | null): boolean {
  if (token === null || candidate.length !== TOKEN_LENGTH) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

function etagMatches(header: string | null, etag: string): boolean {
  if (header === null) return false;
  return header.split(',').some((entry) => {
    const value = entry.trim();
    return value === '*' || value.replace(/^W\//, '') === etag;
  });
}

export function servePublicPage(
  req: Request,
  url: URL,
  served: Served,
): Response | null {
  try {
    if (!url.pathname.startsWith(PREFIX)) return null;
    const { setting, copy } = served;
    if (!served.hosts(url)) return notFound();
    if (!setting.enabled || !copy || copy.build !== served.build)
      return notFound();
    const name = CARD.exec(url.pathname)?.[1];
    const card = name
      ? [copy.card, copy.oldCard].find((kept) => kept?.id === name)
      : undefined;
    if (
      name
        ? !card
        : !tokenMatches(url.pathname.slice(PREFIX.length), setting.token)
    )
      return notFound();

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    }

    if (card) {
      const etag = `"${card.id}"`;
      const headers = new Headers({
        'Cache-Control': CACHE_CONTROL,
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Content-Type': 'image/jpeg',
        ETag: etag,
      });
      if (etagMatches(req.headers.get('If-None-Match'), etag))
        return new Response(null, { status: 304, headers });
      const { image } = card;
      headers.set('Content-Length', String(image.byteLength));
      return new Response(req.method === 'HEAD' ? null : (image as BodyInit), {
        status: 200,
        headers,
      });
    }

    const headers = new Headers({
      'Cache-Control': CACHE_CONTROL,
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Accept-Encoding',
      ETag: copy.etag,
    });

    const accept = req.headers.get('Accept-Encoding');
    let body = copy.html;
    if (acceptsBrotli(accept)) {
      body = copy.br;
      headers.set('Content-Encoding', 'br');
    } else if (acceptsGzip(accept)) {
      body = copy.gzip;
      headers.set('Content-Encoding', 'gzip');
    }
    headers.set('Content-Type', 'text/html; charset=utf-8');
    if (etagMatches(req.headers.get('If-None-Match'), copy.etag)) {
      return new Response(null, { status: 304, headers });
    }
    headers.set('Content-Length', String(body.byteLength));
    return new Response(req.method === 'HEAD' ? null : (body as BodyInit), {
      status: 200,
      headers,
    });
  } catch {
    return notFound();
  }
}
