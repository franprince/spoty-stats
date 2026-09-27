import type { createSpotify } from '../spotify';
import { json } from './response';

export async function routeSpotify(
  req: Request,
  url: URL,
  spotify: ReturnType<typeof createSpotify>,
  publicUrl: string,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/spotify/connect' && req.method === 'POST')
    return json({ url: spotify.authorize() });
  if (path === '/api/spotify/callback' && req.method === 'GET') {
    if (url.searchParams.has('error'))
      throw new Error('Spotify connection was declined.');
    await spotify.callback(
      url.searchParams.get('code') || '',
      url.searchParams.get('state') || '',
    );
    return Response.redirect(publicUrl + '/?tab=data', 303);
  }
  if (path === '/api/spotify/sync' && req.method === 'POST')
    return json(await spotify.sync());
  if (path === '/api/spotify/disconnect' && req.method === 'POST') {
    spotify.disconnect();
    return json({ connected: false });
  }
  if (path === '/api/spotify/polling' && req.method === 'POST') {
    const body = await req.json();
    if (typeof body.enabled !== 'boolean')
      throw new Error('An enabled flag is required.');
    spotify.setPolling(body.enabled);
    return json(spotify.status());
  }
  return null;
}
