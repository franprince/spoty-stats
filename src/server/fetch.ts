import type { createApp } from './http';
import type { createStaticHandler } from './static';

export interface RequestIPSource {
  requestIP(req: Request): { address: string } | null;
  /** Bun's per-request idle timeout in seconds; 0 turns it off. */
  timeout?(req: Request, seconds: number): void;
}

export function createFetch(parts: {
  publicPage?: { handle(req: Request, url: URL): Response | null };
  app: Pick<ReturnType<typeof createApp>, 'handle'>;
  homePage?: (req: Request, url: URL) => Promise<Response | null | undefined>;
  staticFiles: Pick<ReturnType<typeof createStaticHandler>, 'handle'>;
  clientKey?: (req: Request, server?: RequestIPSource) => string | undefined;
}) {
  return async (req: Request, server?: RequestIPSource): Promise<Response> => {
    const url = new URL(req.url);
    const shared = parts.publicPage?.handle(req, url);
    if (shared) return shared;
    if (url.pathname.startsWith('/api/')) {
      // A full export sends nothing until the archive is serialized, which can
      // outlast Bun's 10s idle timeout on a large archive; the export bounds
      // its own wait for the worker instead. A public page refresh, and
      // switching the page on, answer only when the build finishes, which can
      // take as long under load.
      if (
        url.pathname === '/api/export' ||
        url.pathname === '/api/public-page/refresh' ||
        (url.pathname === '/api/public-page' && req.method === 'PUT')
      )
        server?.timeout?.(req, 0);
      return parts.app.handle(req, parts.clientKey?.(req, server));
    }
    if (parts.homePage) {
      try {
        const page = await parts.homePage(req, url);
        if (page) return page;
      } catch {
        console.warn('Home rendering failed. Serving the client application.');
      }
    }
    return parts.staticFiles.handle(req);
  };
}
