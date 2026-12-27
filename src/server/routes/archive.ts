import type { Database } from 'bun:sqlite';
import type { Coverage } from '../../shared/types';
import { getCoverage, parsePagination } from '../analytics';
import type { ArchiveExport } from '../archive-export';
import { catalogStats } from '../catalog';
import { exportBackup, importHistory } from '../importer';
import type { createSpotify } from '../spotify';
import { json } from './response';

export async function routeArchive(
  req: Request,
  url: URL,
  db: Database,
  spotify: ReturnType<typeof createSpotify>,
  archiveExport?: ArchiveExport,
  loadCoverage?: (signal: AbortSignal) => Promise<Coverage>,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/archive' && req.method === 'GET') {
    let coverage: Coverage;
    if (loadCoverage) {
      try {
        coverage = await loadCoverage(req.signal);
      } catch (error) {
        // A busy or failed worker must not fail /api/archive: fall back to
        // local getCoverage(db) unless the client cancelled the request.
        if (req.signal.aborted) throw error;
        coverage = getCoverage(db);
      }
    } else {
      coverage = getCoverage(db);
    }
    return json({
      coverage,
      spotify_attempts: db
        .query('SELECT * FROM spotify_sync_attempts ORDER BY id DESC LIMIT 20')
        .all(),
      spotify: spotify.status(),
      catalog: catalogStats(db),
    });
  }
  if (path === '/api/imports' && req.method === 'GET') {
    const { offset, limit } = parsePagination(url.searchParams, 20, 100);
    return json({
      total: (
        db.query('SELECT COUNT(*) AS n FROM imports').get() as { n: number }
      ).n,
      imports: db
        .query(
          'SELECT * FROM imports ORDER BY imported_at DESC,id DESC LIMIT ? OFFSET ?',
        )
        .all(limit, offset),
    });
  }
  if (path === '/api/import' && req.method === 'POST') {
    const body = (await req.json()) as { name?: unknown; data?: unknown };
    if (typeof body.name !== 'string')
      throw new Error('A filename is required.');
    return json(importHistory(db, body.name, body.data));
  }
  if (path === '/api/export' && req.method === 'GET') {
    if (archiveExport && db.filename && db.filename !== ':memory:')
      return await archiveExport.stream(req.signal);
    return json(exportBackup(db), 200, {
      'Content-Disposition': 'attachment; filename="spoty-stats-archive.json"',
    });
  }
  if (path === '/api/review' && req.method === 'GET')
    return json({
      ambiguous: db
        .query(
          `SELECT o.title,o.artist,o.occurred_at,o.ms_played,r.reason FROM reconciliation r JOIN observations o ON r.observation_id=o.id WHERE r.status='review' ORDER BY o.occurred_at DESC LIMIT 100`,
        )
        .all(),
      rejected: db
        .query(
          'SELECT i.name,r.row_number,r.reason FROM rejected_records r JOIN imports i ON i.id=r.import_id LIMIT 100',
        )
        .all(),
    });
  return null;
}
