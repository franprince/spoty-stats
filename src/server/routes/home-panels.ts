import { parseFilters } from '../analytics';
import type { createHomePanels } from '../home-panels';
import { parseDay } from '../on-this-day';
import { json } from './response';

export function routeHomePanels(
  req: Request,
  url: URL,
  panels: ReturnType<typeof createHomePanels>,
): Response | null {
  if (url.pathname === '/api/on-this-day' && req.method === 'GET')
    return json(
      panels.onThisDay(
        parseFilters(url.searchParams),
        parseDay(url.searchParams.get('day')),
      ),
    );
  if (url.pathname === '/api/milestones' && req.method === 'GET')
    return json(panels.milestones(parseFilters(url.searchParams)));
  return null;
}
