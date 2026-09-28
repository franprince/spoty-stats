import type { Database } from 'bun:sqlite';
import { addExclusion, listExclusions, removeExclusion } from '../exclusions';
import { json } from './response';

export async function routeExclusions(req: Request, url: URL, db: Database) {
  if (url.pathname !== '/api/exclusions') return null;
  if (req.method === 'GET') return json({ exclusions: listExclusions(db) });
  if (req.method === 'POST') return json(addExclusion(db, await req.json()));
  if (req.method === 'DELETE')
    return json(removeExclusion(db, await req.json()));
  return json({ error: 'Method not allowed.' }, 405);
}
