import type { createApp } from './http';
import type { createStaticHandler } from './static';

export interface RequestIPSource {
  requestIP(req: Request): { address: string } | null;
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
    if (url.pathname.startsWith('/api/'))
      return parts.app.handle(req, parts.clientKey?.(req, server));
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
