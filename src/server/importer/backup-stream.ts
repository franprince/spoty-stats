import type { Database } from 'bun:sqlite';
import { exportArtistSettings } from '../artists';
import { exportAssociations, exportCatalog } from '../catalog';
import { listChapters } from '../chapters';
import { exportExclusions } from '../exclusions';
import { listEraNames } from '../listening-stories-eras';
import { listArtistOrigins } from '../listening-stories-origins';
import { exportTrackGroups } from '../track-groups';

export const DEFAULT_CHUNK_CHARS = 256 * 1024;

export type ChunkSink = (chunk: string) => Promise<void> | void;

export interface JsonChunkWriter {
  write(text: string): Promise<void> | void;
  flush(): Promise<void>;
}

/**
 * Buffers serialized JSON fragments up to chunkChars before flushing to an
 * async sink with backpressure, without splitting UTF-16 surrogate pairs.
 */
export function createJsonChunkWriter(
  onChunk: ChunkSink,
  chunkChars = DEFAULT_CHUNK_CHARS,
): JsonChunkWriter {
  const limit = Math.max(1, Math.floor(chunkChars));
  const parts: string[] = [];
  let buffered = 0;

  async function flush(): Promise<void> {
    if (buffered === 0) return;
    const text = parts.length === 1 ? parts[0] : parts.join('');
    parts.length = 0;
    buffered = 0;
    if (text.length <= limit) {
      await onChunk(text);
      return;
    }
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + limit);
      if (end < text.length) {
        const last = text.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end++;
      }
      await onChunk(text.slice(start, end));
      start = end;
    }
  }

  function write(text: string): Promise<void> | void {
    if (!text) return;
    parts.push(text);
    buffered += text.length;
    if (buffered >= limit) return flush();
  }

  return { write, flush };
}

/**
 * Streams rows from a SQLite query as a JSON array using a cursor iterator,
 * finalizing the prepared statement even on early exit or sink errors.
 */
export async function writeJsonArrayFromQuery(
  writer: JsonChunkWriter,
  db: Database,
  sql: string,
  params: (string | number)[] = [],
): Promise<number> {
  const open = writer.write('[');
  if (open) await open;
  const stmt = db.prepare(sql);
  let count = 0;
  try {
    for (const row of stmt.iterate(...params)) {
      const pending = writer.write(
        count > 0 ? ',' + JSON.stringify(row) : JSON.stringify(row),
      );
      if (pending) await pending;
      count++;
    }
  } finally {
    stmt.finalize();
  }
  const close = writer.write(']');
  if (close) await close;
  return count;
}

export const BACKUP_SOURCE_RECORDS_SQL = `SELECT s.import_id,s.row_number,s.observation_id,
      CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
      FROM source_records s LEFT JOIN observations o ON s.observation_id=o.id
      ORDER BY s.import_id,s.row_number`;

export interface StreamBackupOptions {
  chunkChars?: number;
}

export interface StreamBackupResult {
  exported_at: string;
  observations: number;
}

/**
 * Streams a v9 full archive backup JSON matching exportBackup() schema, key
 * order, row ordering, and source_records raw_json deduplication without
 * materializing full tables in memory.
 */
export async function streamBackup(
  db: Database,
  onChunk: ChunkSink,
  options: StreamBackupOptions = {},
): Promise<StreamBackupResult> {
  const manageTx = !db.inTransaction;
  if (manageTx) db.run('BEGIN');
  try {
    const writer = createJsonChunkWriter(onChunk, options.chunkChars);
    const exported_at = new Date().toISOString();
    const header = {
      format: 'spoty-stats-archive',
      version: 9,
      exclusions: exportExclusions(db),
      ...exportArtistSettings(db),
      chapters: listChapters(db),
      artist_origins: listArtistOrigins(db),
      era_names: listEraNames(db),
      track_groups: exportTrackGroups(db),
      exported_at,
      catalog: exportCatalog(db),
      associations: exportAssociations(db),
    };
    const prefix = JSON.stringify(header).slice(0, -1);
    const pendingHeader = writer.write(prefix);
    if (pendingHeader) await pendingHeader;
    // Flush metadata immediately so streaming HTTP responses emit their first byte without waiting for table scans.
    await writer.flush();

    const wImports = writer.write(',"imports":');
    if (wImports) await wImports;
    await writeJsonArrayFromQuery(
      writer,
      db,
      'SELECT * FROM imports ORDER BY id',
    );

    const wObs = writer.write(',"observations":');
    if (wObs) await wObs;
    const observations = await writeJsonArrayFromQuery(
      writer,
      db,
      'SELECT * FROM observations ORDER BY id',
    );

    const wLinks = writer.write(',"import_observations":');
    if (wLinks) await wLinks;
    await writeJsonArrayFromQuery(
      writer,
      db,
      'SELECT * FROM import_observations ORDER BY import_id,observation_id',
    );

    const wRejected = writer.write(',"rejected_records":');
    if (wRejected) await wRejected;
    await writeJsonArrayFromQuery(
      writer,
      db,
      'SELECT * FROM rejected_records ORDER BY import_id,row_number',
    );

    const wSources = writer.write(',"source_records":');
    if (wSources) await wSources;
    await writeJsonArrayFromQuery(writer, db, BACKUP_SOURCE_RECORDS_SQL);

    const wEnd = writer.write('}');
    if (wEnd) await wEnd;
    await writer.flush();

    if (manageTx) db.run('COMMIT');
    return { exported_at, observations };
  } catch (error) {
    if (manageTx && db.inTransaction) db.run('ROLLBACK');
    throw error;
  }
}
