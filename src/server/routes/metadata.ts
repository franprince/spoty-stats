import type { Database } from 'bun:sqlite';
import { setImageOverride, type createCatalog } from '../catalog';
import type { createMetadata } from '../metadata';
import { json } from './response';

export async function routeMetadata(
  req: Request,
  url: URL,
  db: Database,
  metadata: ReturnType<typeof createMetadata>,
  catalog: ReturnType<typeof createCatalog>,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/metadata' && req.method === 'GET')
    return json(await metadata.statusAsync(req.signal));
  if (path === '/api/metadata/resolve' && req.method === 'POST') {
    const body = await req.json();
    return json(
      await metadata.resolve(
        body.kind,
        body.id,
        body.provider,
        body.force === true,
      ),
    );
  }
  if (path === '/api/metadata/backlog' && req.method === 'POST') {
    const body = await req.json();
    return json(
      await metadata.startBacklogAsync(body.limit ?? 100, req.signal),
    );
  }
  if (path === '/api/metadata/settings' && req.method === 'POST') {
    const body = await req.json();
    if (typeof body.enabled !== 'boolean')
      throw new Error('An enabled flag is required.');
    metadata.configure(body.enabled, body.daily_limit);
    return json(await metadata.statusAsync(req.signal));
  }
  if (
    path === '/api/metadata/artwork' &&
    ['POST', 'DELETE'].includes(req.method)
  ) {
    const body = await req.json();
    setImageOverride(
      db,
      body.kind,
      body.id,
      body.image,
      req.method === 'DELETE',
      catalog,
    );
    return json({ updated: true });
  }
  if (
    path === '/api/metadata/association' &&
    ['POST', 'DELETE'].includes(req.method)
  ) {
    const body = await req.json();
    catalog.select(body.name, body.artist, body.id, req.method === 'DELETE');
    return json({ updated: true });
  }
  return null;
}
