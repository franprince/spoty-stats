import type { PublicPageState } from '../../shared/public-page';
import { PublicPageConflictError } from '../public-page';
import { json } from './response';

export interface PublicPageControl {
  state(): PublicPageState;
  setEnabled(enabled: boolean): Promise<PublicPageState>;
  replaceLink(): Promise<PublicPageState>;
  rebuild(): Promise<PublicPageState>;
}

/** Behind the session, origin and import-busy checks, like every owner route. */
export async function routePublicPage(
  req: Request,
  url: URL,
  publicPage: PublicPageControl | undefined,
): Promise<Response | null> {
  const path = url.pathname;
  const link = path === '/api/public-page/link' && req.method === 'POST';
  const refresh = path === '/api/public-page/refresh' && req.method === 'POST';
  const read = path === '/api/public-page' && req.method === 'GET';
  const write = path === '/api/public-page' && req.method === 'PUT';
  if (!link && !refresh && !read && !write) return null;
  if (read)
    return json(
      publicPage?.state() ?? {
        available: false,
        enabled: false,
        path: null,
        built_at: null,
        empty: false,
      },
    );
  if (!publicPage || !publicPage.state().available)
    return json({ error: 'The public page needs a production build.' }, 503);
  if (link) return json(await publicPage.replaceLink());
  if (refresh) {
    if (!publicPage.state().enabled)
      return json(
        { error: 'Turn on the public page before refreshing it.' },
        409,
      );
    try {
      return json(await publicPage.rebuild());
    } catch (error) {
      if (error instanceof PublicPageConflictError)
        return json({ error: error.message }, error.status);
      throw error;
    }
  }
  const body: unknown = await req.json().catch(() => null);
  const keys =
    body && typeof body === 'object' && !Array.isArray(body)
      ? Object.keys(body)
      : [];
  if (
    keys.length !== 1 ||
    keys[0] !== 'enabled' ||
    typeof (body as { enabled: unknown }).enabled !== 'boolean'
  )
    return json({ error: 'Send { "enabled": true or false }.' }, 400);
  return json(
    await publicPage.setEnabled((body as { enabled: boolean }).enabled),
  );
}
