import { parseFilters } from '../analytics';
import { spokenEpisodeParams, type createSpoken } from '../spoken';
import { json } from './response';

/** Both routes ignore the Content filter: spoken content is forced server-side. */
export function routeSpoken(
  req: Request,
  url: URL,
  spoken: ReturnType<typeof createSpoken>,
): Response | null {
  if (req.method !== 'GET') return null;
  if (url.pathname === '/api/spoken')
    return json(spoken.overview(parseFilters(url.searchParams)));
  if (url.pathname === '/api/spoken/episodes') {
    const { kind, show, offset, limit } = spokenEpisodeParams(url.searchParams);
    return json(
      spoken.episodes(
        parseFilters(url.searchParams),
        kind,
        show,
        offset,
        limit,
      ),
    );
  }
  return null;
}
