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
import type { CatalogItem, Observation } from '../shared/types';
import { exportAssociations, exportCatalog } from './catalog';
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
const candidatesKey = (name: string, artist: string) =>
  JSON.stringify(
    [name, artist].map((value) => value.normalize('NFKC').trim().toLowerCase()),
  );

type MetadataRow = Pick<
  Observation,
  'content_type' | 'uri' | 'title' | 'artist' | 'occurred_at'
>;

interface CatalogSelectionKeys {
  names: Set<string>;
  candidates: Set<string>;
  uris: Set<string>;
  artistNames: Set<string>;
}

function selectCatalog(db: Database, keys: CatalogSelectionKeys) {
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
  const catalog = exportCatalog(db);
  const byId = new Map(
    catalog.map((item) => [`${item.kind}:${item.id}`, item]),
  );
  const retained = new Set<string>();
  const pending: CatalogItem[] = [];
  function retain(item: CatalogItem | undefined) {
    if (!item) return; // Album and artist identities can be saved without full metadata.
    const key = `${item.kind}:${item.id}`;
    if (retained.has(key)) return;
    retained.add(key);
    pending.push(item);
  }
  for (const item of catalog) {
    if (
      item.kind === 'artist' &&
      (artistNames.has(normalize(item.name)) || artistTargets.has(item.id))
    )
      retain(item);
    if (
      item.kind === 'track' &&
      (uris.has(`spotify:track:${item.id}`) ||
        candidates.has(candidatesKey(item.name, item.artist)) ||
        targets.has(item.id))
    )
      retain(item);
  }
  for (const id of targets)
    if (!retained.has(`track:${id}`))
      throw new Error('A selected display association has no catalog track.');
  while (pending.length) {
    const item = pending.pop()!;
    if (item.album_id) retain(byId.get(`album:${item.album_id}`));
    for (const artist of item.artists ?? [])
      retain(byId.get(`artist:${artist.id}`));
  }
  return {
    ...artistSettings,
    catalog: catalog.filter((item) => retained.has(`${item.kind}:${item.id}`)),
    associations: selectedAssociations,
    track_groups: exportTrackGroups(db).filter((group) =>
      group.members.every((uri) => uris.has(uri)),
    ),
  };
}

function collectMetadataKeys(
  db: Database,
  whereClause: string,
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
  const stmt = db.prepare<MetadataRow, (number | string)[]>(
    `SELECT o.content_type,o.uri,o.title,o.artist,o.occurred_at
     FROM observations o
     JOIN observation_arrivals a ON a.observation_id=o.id
     WHERE ${whereClause}`,
  );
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
  const clauses = ['a.seq>?', 'a.seq<=?'];
  const parameters: (number | string)[] = [checkpoint, watermark];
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
  const whereClause = clauses.join(' AND ');
  const keys = collectMetadataKeys(db, whereClause, parameters);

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
    `SELECT o.* FROM observations o
     JOIN observation_arrivals a ON a.observation_id=o.id
     WHERE ${whereClause}
     ORDER BY o.id`,
    parameters,
  );

  const selectedIds = `SELECT o.id FROM observations o
    JOIN observation_arrivals a ON a.observation_id=o.id
    WHERE ${whereClause}`;

  const wImports = writer.write(',"imports":');
  if (wImports) await wImports;
  await writeJsonArrayFromQuery(
    writer,
    db,
    `WITH selected AS (${selectedIds})
     SELECT * FROM imports WHERE id IN (
       SELECT io.import_id FROM import_observations io JOIN selected o ON o.id=io.observation_id
       UNION SELECT s.import_id FROM source_records s JOIN selected o ON o.id=s.observation_id
     ) ORDER BY id`,
    parameters,
  );

  const wLinks = writer.write(',"import_observations":');
  if (wLinks) await wLinks;
  await writeJsonArrayFromQuery(
    writer,
    db,
    `WITH selected AS (${selectedIds})
     SELECT io.* FROM import_observations io
     JOIN selected o ON o.id=io.observation_id
     ORDER BY io.import_id,io.observation_id`,
    parameters,
  );

  const selectedWithRaw = `SELECT o.id,o.raw_json FROM observations o
    JOIN observation_arrivals a ON a.observation_id=o.id
    WHERE ${whereClause}`;

  const wSources = writer.write(',"source_records":');
  if (wSources) await wSources;
  await writeJsonArrayFromQuery(
    writer,
    db,
    `WITH selected AS (${selectedWithRaw})
     SELECT s.import_id,s.row_number,s.observation_id,
       CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
     FROM source_records s JOIN selected o ON o.id=s.observation_id
     ORDER BY s.import_id,s.row_number`,
    parameters,
  );

  const wEnd = writer.write(',"rejected_records":[]}');
  if (wEnd) await wEnd;
  await writer.flush();

  return { observations, watermark };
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
    db = new Database(databasePath, { readonly: true, strict: true });
    db.run('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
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
