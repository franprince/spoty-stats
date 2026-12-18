import { resolve, sep } from 'node:path';
import {
  acceptsBrotli,
  acceptsGzip,
  createBrotliCache,
  createGzipCache,
} from './compression';

export function createStaticHandler(root: string) {
  const staticRoot = resolve(root);
  const compressed = createGzipCache();
  const brotli = createBrotliCache();
  return {
    async handle(req: Request) {
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return new Response('Method not allowed', { status: 405 });
      let path: string;
      try {
        path = resolve(
          staticRoot,
          '.' + decodeURIComponent(new URL(req.url).pathname),
        );
      } catch {
        return new Response('Bad path', { status: 400 });
      }
      if (path !== staticRoot && !path.startsWith(staticRoot + sep))
        return new Response('Not found', { status: 404 });
      let file = Bun.file(path);
      if (path === staticRoot || !(await file.exists())) {
        path = resolve(staticRoot, 'index.html');
        file = Bun.file(path);
      }
      if (!(await file.exists()))
        return new Response(
          'Start Vite on port 5173 for development, or run bun run build.',
          { status: 503 },
        );
      const versioned =
        path.startsWith(resolve(staticRoot, 'assets') + sep) &&
        /-[\w-]{8,}\.[\w]+$/.test(path);
      // Installable-app browsers expect this type; do not rely on the runtime's MIME table.
      const type = path.endsWith('.webmanifest')
        ? 'application/manifest+json'
        : file.type;
      const headers = new Headers({
        'Content-Type': type,
        'Cache-Control': versioned
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        Vary: 'Accept-Encoding',
      });
      // Brotli where the client takes it, then gzip, then the file as it is.
      const accepted = req.headers.get('Accept-Encoding');
      const wantsBrotli = acceptsBrotli(accepted);
      const wantsGzip = acceptsGzip(accepted);
      const size = file.size;
      const compressible =
        (wantsBrotli || wantsGzip) &&
        /^(text\/|application\/(javascript|json|manifest\+json)|image\/svg\+xml)/.test(
          type,
        );
      let loaded: Promise<Uint8Array> | undefined;
      const source = compressible
        ? {
            size,
            load: () =>
              (loaded ??= file
                .arrayBuffer()
                .then((buf) => new Uint8Array(buf))),
          }
        : undefined;
      const key = `${path}:${file.lastModified}:${size}`;
      const br =
        source && wantsBrotli ? await brotli.get(key, source) : undefined;
      const encoded =
        br ??
        (source && wantsGzip ? await compressed.get(key, source) : undefined);
      if (encoded) headers.set('Content-Encoding', br ? 'br' : 'gzip');
      headers.set('Content-Length', String(encoded?.byteLength ?? size));
      return new Response(
        req.method === 'HEAD'
          ? null
          : ((encoded as Uint8Array<ArrayBuffer> | undefined) ?? file),
        { headers },
      );
    },
    close() {
      compressed.close();
      brotli.close();
    },
  };
}
