import { exportExclusionsForKeys } from './exclusions';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';
import { artistResolver, exportArtistSettings } from './artists';
import { Database } from 'bun:sqlite';
import { closeSync, openSync, unlinkSync, writeSync } from 'node:fs';
import {
  partialExportNotice,
  type ArchiveExportFilters,
} from '../shared/archive-export';
import type { CatalogItem, CatalogKind, Observation } from '../shared/types';
import { exportAssociations } from './catalog';
import { validate } from './catalog/validation';
import { normalize } from './importer';
import { exportTrackGroups } from './track-groups';

const DEFAULT_CHUNK_CHARS = 256 * 1024;

interface JsonChunkWriter {
  write(text: string): Promise<void> | void;
  flush(): Promise<void>;
}

/**
 * Buffers serialized JSON fragments up to chunkChars before flushing to a
 * sink without splitting UTF-16 surrogate pairs.
 */
function createJsonChunkWriter(
  onChunk: (chunk: string) => Promise<void> | void,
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
async function writeJsonArrayFromQuery(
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

const namesKey = (name: string, artist: string) =>
  JSON.stringify([normalize(name), normalize(artist)]);
// Match the broader owner-reviewed edition candidates in createCatalog.
// Association keys and observation identities continue to use NFC.
export const candidatesKey = (name: string, artist: string) =>
  JSON.stringify(
    [name, artist].map((value) => value.normalize('NFKC').trim().toLowerCase()),
  );

const TRACK_URI_PREFIX = 'spotify:track:';

type CatalogRow = { kind: CatalogKind; id: string; data_json: string };

function queryCatalogByIds(
  db: Database,
  kind: CatalogKind,
  ids: Iterable<string>,
): CatalogRow[] {
  const list = Array.isArray(ids) ? ids : [...ids];
  if (list.length === 0) return [];
  return db
    .query<CatalogRow, [CatalogKind, string]>(
      'SELECT kind, id, data_json FROM catalog WHERE kind = ? AND id IN (SELECT value FROM json_each(?))',
    )
    .all(kind, JSON.stringify(list));
}

function queryArtistIdsByNames(
  db: Database,
  names: Set<string>,
  retained: Map<string, CatalogItem>,
): string[] {
  if (names.size === 0) return [];
  const matched: string[] = [];
  const stmt = db.query<{ id: string; name: unknown }, []>(
    "SELECT id, CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.name') END AS name FROM catalog WHERE kind = 'artist'",
  );
  try {
    for (const row of stmt.iterate()) {
      if (retained.has(`artist:${row.id}`)) continue;
      if (typeof row.name === 'string' && names.has(normalize(row.name))) {
        matched.push(row.id);
      }
    }
  } finally {
    stmt.finalize();
  }
  return matched;
}

function queryTrackIdsByCandidates(
  db: Database,
  candidates: Set<string>,
  retained: Map<string, CatalogItem>,
): string[] {
  if (candidates.size === 0) return [];
  const matched: string[] = [];
  const stmt = db.query<{ id: string; name: unknown; artist: unknown }, []>(
    "SELECT id, CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.name') END AS name, CASE WHEN json_valid(data_json) THEN json_extract(data_json, '$.artist') END AS artist FROM catalog WHERE kind = 'track'",
  );
  try {
    for (const row of stmt.iterate()) {
      if (retained.has(`track:${row.id}`)) continue;
      if (
        typeof row.name === 'string' &&
        candidates.has(
          candidatesKey(
            row.name,
            typeof row.artist === 'string' ? row.artist : '',
          ),
        )
      ) {
        matched.push(row.id);
      }
    }
  } finally {
    stmt.finalize();
  }
  return matched;
}

type MetadataRow = Pick<
  Observation,
  'content_type' | 'uri' | 'title' | 'artist' | 'occurred_at'
>;

export interface CatalogSelectionKeys {
  names: Set<string>;
  candidates: Set<string>;
  uris: Set<string>;
  artistNames: Set<string>;
}

export function selectCatalog(db: Database, keys: CatalogSelectionKeys) {
  const { names, candidates, uris } = keys;
  const artistNames = new Set(keys.artistNames);
  const artistSettings = exportArtistSettings(db, artistNames);
  const artistTargets = new Set(
    artistSettings.artist_profiles.map((p) => p.artist_id),
  );
  for (const group of artistSettings.artist_groups)
    for (const name of group.members) artistNames.add(name);
  const associations = exportAssociations(db) as {
    name: string;
    artist: string;
    track_id: string;
    selected_at: string;
  }[];
  const selectedAssociations = associations.filter((row) =>
    names.has(namesKey(row.name, row.artist)),
  );
  const targets = new Set(selectedAssociations.map((row) => row.track_id));
  const trackIds = new Set<string>(targets);
  for (const uri of uris) {
    if (uri.startsWith(TRACK_URI_PREFIX)) {
      trackIds.add(uri.slice(TRACK_URI_PREFIX.length));
    }
  }
  const trackGroups = exportTrackGroups(db).filter((group) =>
    group.members.every((uri) => uris.has(uri)),
  );
  if (
    artistNames.size === 0 &&
    artistTargets.size === 0 &&
    trackIds.size === 0 &&
    candidates.size === 0 &&
    targets.size === 0
  ) {
    return {
      ...artistSettings,
      catalog: [] as CatalogItem[],
      associations: selectedAssociations,
      track_groups: trackGroups,
    };
  }
  const retained = new Map<string, CatalogItem>();
  const pending: CatalogItem[] = [];
  function retainRow(row: CatalogRow) {
    const key = `${row.kind}:${row.id}`;
    if (retained.has(key)) return;
    const item = validate(JSON.parse(row.data_json));
    retained.set(`${item.kind}:${item.id}`, item);
    pending.push(item);
  }
  for (const row of queryCatalogByIds(db, 'artist', artistTargets))
    retainRow(row);
  for (const row of queryCatalogByIds(db, 'track', trackIds)) retainRow(row);
  for (const row of queryCatalogByIds(
    db,
    'artist',
    queryArtistIdsByNames(db, artistNames, retained),
  ))
    retainRow(row);
  for (const row of queryCatalogByIds(
    db,
    'track',
    queryTrackIdsByCandidates(db, candidates, retained),
  ))
    retainRow(row);
  for (const id of targets)
    if (!retained.has(`track:${id}`))
      throw new Error('A selected display association has no catalog track.');
  const queriedAlbums = new Set<string>();
  const queriedArtists = new Set<string>(artistTargets);
  while (pending.length > 0) {
    const albumIds: string[] = [];
    const artistIds: string[] = [];
    while (pending.length > 0) {
      const item = pending.pop()!;
      if (
        item.album_id &&
        !retained.has(`album:${item.album_id}`) &&
        !queriedAlbums.has(item.album_id)
      ) {
        queriedAlbums.add(item.album_id);
        albumIds.push(item.album_id);
      }
      for (const artist of item.artists ?? []) {
        if (
          !retained.has(`artist:${artist.id}`) &&
          !queriedArtists.has(artist.id)
        ) {
          queriedArtists.add(artist.id);
          artistIds.push(artist.id);
        }
      }
    }
    for (const row of queryCatalogByIds(db, 'album', albumIds)) retainRow(row);
    for (const row of queryCatalogByIds(db, 'artist', artistIds))
      retainRow(row);
  }
  const catalog = [...retained.values()].sort((a, b) =>
    a.kind < b.kind
      ? -1
      : a.kind > b.kind
        ? 1
        : a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0,
  );
  return {
    ...artistSettings,
    catalog,
    associations: selectedAssociations,
    track_groups: trackGroups,
  };
}

export const SELECTED_OBSERVATIONS_DDL =
  'CREATE TEMP TABLE selected_observations (obs_rowid INTEGER PRIMARY KEY, id TEXT NOT NULL)';

export function openExportDatabase(databasePath: string): Database {
  const db = new Database(databasePath, { readonly: true, strict: true });
  db.run('PRAGMA busy_timeout=5000; BEGIN');
  return db;
}

export interface PartialExportQueries {
  fromClause: string;
  parameters: (number | string)[];
  materialize: string | null;
  metadata: string;
  observations: string;
  imports: string;
  importObservations: string;
  sourceRecords: string;
}

export function buildPartialExportQueries(
  filters: ArchiveExportFilters,
  checkpoint: number,
  watermark: number,
): PartialExportQueries {
  const useArrivals = filters.incremental && checkpoint > 0;
  const fromClause = useArrivals
    ? 'observation_arrivals a CROSS JOIN observations o ON o.id=a.observation_id'
    : 'observations o';
  const clauses: string[] = [];
  const parameters: (number | string)[] = [];
  if (useArrivals) {
    clauses.push('a.seq>?', 'a.seq<=?');
    parameters.push(checkpoint, watermark);
  }
  if (filters.source !== 'all') {
    clauses.push('o.source=?');
    parameters.push(filters.source);
  }
  if (filters.from) {
    clauses.push('o.occurred_at>=?');
    parameters.push(Date.parse(filters.from + 'T00:00:00Z'));
  }
  if (filters.to) {
    clauses.push('o.occurred_at<?');
    parameters.push(Date.parse(filters.to + 'T00:00:00Z') + 86400000);
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  if (clauses.length === 0) {
    return {
      fromClause,
      parameters,
      materialize: null,
      metadata: `SELECT o.content_type,o.uri,o.title,o.artist,o.occurred_at
        FROM ${fromClause}`,
      observations: 'SELECT o.* FROM observations o ORDER BY o.id',
      imports: `SELECT * FROM imports WHERE id IN (
        SELECT import_id FROM import_observations
        UNION SELECT import_id FROM source_records WHERE observation_id IS NOT NULL
      ) ORDER BY id`,
      importObservations: `SELECT io.* FROM import_observations io
        ORDER BY io.import_id,io.observation_id`,
      sourceRecords: `SELECT s.import_id,s.row_number,s.observation_id,
          CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
        FROM source_records s JOIN observations o ON o.id=s.observation_id
        ORDER BY s.import_id,s.row_number`,
    };
  }

  return {
    fromClause,
    parameters,
    materialize: `INSERT INTO temp.selected_observations (obs_rowid,id)
      SELECT o.rowid,o.id FROM ${fromClause} ${whereSql}`,
    metadata: `SELECT o.content_type,o.uri,o.title,o.artist,o.occurred_at
      FROM temp.selected_observations s
      CROSS JOIN observations o ON o.rowid=s.obs_rowid`,
    observations: `SELECT o.*
      FROM temp.selected_observations s
      CROSS JOIN observations o ON o.rowid=s.obs_rowid
      ORDER BY o.id`,
    imports: `SELECT * FROM imports WHERE id IN (
      SELECT io.import_id FROM temp.selected_observations s
      CROSS JOIN import_observations io ON io.observation_id=s.id
      UNION SELECT sr.import_id FROM temp.selected_observations s
      CROSS JOIN source_records sr ON sr.observation_id=s.id
    ) ORDER BY id`,
    importObservations: `SELECT io.*
      FROM temp.selected_observations s
      CROSS JOIN import_observations io ON io.observation_id=s.id
      ORDER BY io.import_id,io.observation_id`,
    sourceRecords: `SELECT sr.import_id,sr.row_number,sr.observation_id,
        CASE WHEN sr.raw_json=o.raw_json THEN NULL ELSE sr.raw_json END AS raw_json
      FROM temp.selected_observations s
      CROSS JOIN observations o ON o.rowid=s.obs_rowid
      CROSS JOIN source_records sr ON sr.observation_id=s.id
      ORDER BY sr.import_id,sr.row_number`,
  };
}

function collectMetadataKeys(
  db: Database,
  metadataSql: string,
  parameters: (number | string)[],
) {
  const resolveOriginArtist = artistResolver(db);
  const originArtistKeys = new Set<string>();
  const observedMonths = new Set<string>();
  const seenDays = new Set<number>();
  const tracks = new Set<string>();
  const artistNames = new Set<string>();
  const uris = new Set<string>();
  const names = new Set<string>();
  const candidates = new Set<string>();
  const stmt = db.prepare<MetadataRow, (number | string)[]>(metadataSql);
  try {
    for (const row of stmt.iterate(...parameters)) {
      originArtistKeys.add(resolveOriginArtist(row).key);
      const day = Math.floor(row.occurred_at / 86_400_000);
      if (!seenDays.has(day)) {
        seenDays.add(day);
        observedMonths.add(new Date(row.occurred_at).toISOString().slice(0, 7));
      }
      if (row.content_type === 'music') {
        const normalizedArtist = normalize(row.artist);
        artistNames.add(normalizedArtist);
        if (row.uri) uris.add(row.uri);
        tracks.add(
          row.uri || `local:music:${normalizedArtist}:${normalize(row.title)}`,
        );
        names.add(namesKey(row.title, row.artist));
        candidates.add(candidatesKey(row.title, row.artist));
      }
    }
  } finally {
    stmt.finalize();
  }
  return {
    originArtistKeys,
    observedMonths,
    tracks,
    artistNames,
    uris,
    names,
    candidates,
  };
}

async function streamPartialExport(
  db: Database,
  filters: ArchiveExportFilters,
  checkpointKey: string,
  writeChunk: (chunk: string) => void,
) {
  // The first read pins the WAL snapshot used by every subsequent selection.
  const watermark = db
    .query<{ seq: number }, []>(
      'SELECT COALESCE(MAX(seq),0) AS seq FROM observation_arrivals',
    )
    .get()!.seq;
  const checkpoint = filters.incremental
    ? Number(
        db
          .query<{ value: string }, [string]>(
            'SELECT value FROM state WHERE key=?',
          )
          .get(checkpointKey)?.value ?? 0,
      )
    : 0;
  if (!Number.isSafeInteger(checkpoint) || checkpoint < 0)
    throw new Error('Invalid export checkpoint.');
  const queries = buildPartialExportQueries(filters, checkpoint, watermark);
  if (queries.materialize) {
    db.run('DROP TABLE IF EXISTS temp.selected_observations');
    db.run(SELECTED_OBSERVATIONS_DDL);
    db.query(queries.materialize).run(...queries.parameters);
  }
  const queryParams = queries.materialize ? [] : queries.parameters;
  try {
    const keys = collectMetadataKeys(db, queries.metadata, queryParams);

    const header = {
      format: 'spoty-stats-archive',
      version: 9,
      exclusions: exportExclusionsForKeys(db, {
        tracks: keys.tracks,
        artists: keys.artistNames,
      }),
      chapters: [],
      era_names: listEraNames(db).filter((era) =>
        keys.observedMonths.has(era.month),
      ),
      artist_origins: listArtistOrigins(db).filter((origin) =>
        keys.originArtistKeys.has(origin.artist_key),
      ),
      partial: true,
      notice: partialExportNotice,
      exported_at: new Date().toISOString(),
      ...selectCatalog(db, keys),
    };

    const writer = createJsonChunkWriter(writeChunk);
    const wHeader = writer.write(JSON.stringify(header).slice(0, -1));
    if (wHeader) await wHeader;

    const wObs = writer.write(',"observations":');
    if (wObs) await wObs;
    const observations = await writeJsonArrayFromQuery(
      writer,
      db,
      queries.observations,
      queryParams,
    );

    const wImports = writer.write(',"imports":');
    if (wImports) await wImports;
    await writeJsonArrayFromQuery(writer, db, queries.imports, queryParams);

    const wLinks = writer.write(',"import_observations":');
    if (wLinks) await wLinks;
    await writeJsonArrayFromQuery(
      writer,
      db,
      queries.importObservations,
      queryParams,
    );

    const wSources = writer.write(',"source_records":');
    if (wSources) await wSources;
    await writeJsonArrayFromQuery(
      writer,
      db,
      queries.sourceRecords,
      queryParams,
    );

    const wEnd = writer.write(',"rejected_records":[]}');
    if (wEnd) await wEnd;
    await writer.flush();

    return { observations, watermark };
  } finally {
    if (queries.materialize)
      db.run('DROP TABLE IF EXISTS temp.selected_observations');
  }
}

if (import.meta.main) {
  let db: Database | undefined;
  let fd: number | undefined;
  let outputPath: string | undefined;
  let fileCreated = false;
  try {
    // Only the controller supplies these positional arguments; no shell or user path.
    const [databasePath, targetPath, encodedFilters, checkpointKey, limit] =
      process.argv.slice(2);
    outputPath = targetPath;
    const maxBytes = Number(limit);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
      throw new Error('The export storage limit has been reached.');
    db = openExportDatabase(databasePath);
    let bytes = 0;
    const writeFileChunk = (chunk: string) => {
      const buf = Buffer.from(chunk, 'utf8');
      bytes += buf.byteLength;
      if (bytes > maxBytes)
        throw new Error(
          'The export would exceed the 1 GiB total storage limit.',
        );
      if (fd === undefined) {
        fd = openSync(outputPath!, 'wx', 0o600);
        fileCreated = true;
      }
      let offset = 0;
      while (offset < buf.byteLength)
        offset += writeSync(fd, buf, offset, buf.byteLength - offset);
    };
    const { observations, watermark } = await streamPartialExport(
      db,
      JSON.parse(encodedFilters) as ArchiveExportFilters,
      checkpointKey,
      writeFileChunk,
    );
    db.run('COMMIT');
    if (fd !== undefined) {
      closeSync(fd);
      fd = undefined;
    }
    process.stdout.write(
      JSON.stringify({
        observations,
        watermark,
        bytes,
      }),
    );
  } catch (error) {
    if (fd !== undefined) {
      closeSync(fd);
      fd = undefined;
    }
    if (fileCreated && outputPath) {
      try {
        unlinkSync(outputPath);
      } catch {
        // Ignore cleanup errors so the original failure message is preserved.
      }
    }
    process.stderr.write(
      error instanceof Error ? error.message : 'Export failed.',
    );
    process.exitCode = 1;
  } finally {
    if (fd !== undefined) closeSync(fd);
    db?.close();
  }
}
