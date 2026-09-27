import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import type { createExplore } from '../explore';
import { deleteChapter, listChapters, saveChapter } from '../chapters';
import { json } from './response';

export async function routeExplore(
  req: Request,
  url: URL,
  db: Database,
  explore: ReturnType<typeof createExplore>,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/explore/compare' && req.method === 'GET')
    return json(
      explore.compare(
        parseFilters(url.searchParams),
        url.searchParams.get('earlier_from') || '',
        url.searchParams.get('earlier_to') || '',
        url.searchParams.get('later_from') || '',
        url.searchParams.get('later_to') || '',
      ),
    );
  if (path === '/api/explore/rediscovery' && req.method === 'GET')
    return json(explore.rediscovery(parseFilters(url.searchParams)));
  if (path === '/api/explore/coverage' && req.method === 'GET') {
    const filters = parseFilters(url.searchParams);
    return json(
      explore.coverage(filters.timezone, Number(url.searchParams.get('year'))),
    );
  }
  if (path === '/api/explore/journeys' && req.method === 'GET')
    return json(
      explore.journeys(
        parseFilters(url.searchParams),
        url.searchParams.get('key') || undefined,
        url.searchParams.get('search') || '',
      ),
    );
  if (path === '/api/explore/context' && req.method === 'GET')
    return json(explore.context(parseFilters(url.searchParams)));
  if (path === '/api/chapters' && req.method === 'GET')
    return json({ chapters: listChapters(db) });
  if (path === '/api/chapters' && req.method === 'POST')
    return json(saveChapter(db, await req.json()));
  if (path === '/api/chapters' && req.method === 'DELETE')
    return json({ deleted: deleteChapter(db, (await req.json()).id) });
  return null;
}
