import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Database } from 'bun:sqlite';
import type { ImportProgress } from '../shared/import-jobs';
import type {
  ContentType,
  ImportResult,
  Observation,
  Source,
} from '../shared/types';
import { bumpRevision } from './database';
import { exportTrackGroups, restoreTrackGroups } from './track-groups';
import { exportArtistSettings, restoreArtistSettings } from './artists';
import {
  exportCatalog,
  restoreCatalog,
  ingestSpotifyCatalog,
  exportAssociations,
  restoreAssociations,
} from './catalog';

type Row = Record<string, unknown>;
const object = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;
export const normalize = (value: string) =>
  value.normalize('NFC').trim().toLocaleLowerCase('en-US');
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (object(value))
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(value[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
function duration(value: unknown, required = true): number | null {
  if (value == null && !required) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Listening duration must be a non-negative integer.');
  return value;
}
function parseTime(value: unknown, standard: boolean) {
  if (typeof value !== 'string') throw new Error('Missing timestamp.');
  const pattern = standard
    ? /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
  if (!pattern.test(value))
    throw new Error('Timestamp must be UTC in the source export format.');
  const iso = standard ? value.replace(' ', 'T') + ':00Z' : value;
  const ms = Date.parse(iso);
  if (
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 16) !== iso.slice(0, 16)
  )
    throw new Error('Invalid timestamp.');
  return ms;
}

/** Normalization adds fields without changing the raw source record. */
export function parseObservation(
  value: unknown,
  source: Source,
  occurrence = 0,
): Observation {
  if (!object(value)) throw new Error('Record must be an object.');
  const row = value;
  const standard = source === 'standard';
  const recent = source === 'recent';
  let content: ContentType = 'unknown';
  let title: string | null = null;
  let artist: string | null = null;
  let album: string | null = null;
  let uri: string | null = null;
  let trackDuration: number | null = null;
  if (recent) {
    const track = row.track;
    if (!object(track)) throw new Error('Missing recently played track.');
    title = str(track.name);
    const artists = Array.isArray(track.artists)
      ? track.artists.filter(object)
      : [];
    artist = str(artists[0]?.name);
    album = object(track.album) ? str(track.album.name) : null;
    uri = str(track.uri);
    trackDuration = duration(track.duration_ms, false);
    content = 'music';
  } else if (standard) {
    content = str(row.trackName)
      ? 'music'
      : str(row.episodeName)
        ? 'podcast'
        : 'unknown';
    title = str(row.trackName) || str(row.episodeName);
    artist = str(row.artistName) || str(row.podcastName);
  } else {
    content = str(row.master_metadata_track_name)
      ? 'music'
      : str(row.episode_name)
        ? 'podcast'
        : str(row.audiobook_title)
          ? 'audiobook'
          : 'unknown';
    title =
      str(row.master_metadata_track_name) ||
      str(row.episode_name) ||
      str(row.audiobook_chapter_title) ||
      str(row.audiobook_title);
    artist =
      str(row.master_metadata_album_artist_name) ||
      str(row.episode_show_name) ||
      str(row.audiobook_title);
    album = str(row.master_metadata_album_album_name);
    uri =
      str(row.spotify_track_uri) ||
      str(row.spotify_episode_uri) ||
      str(row.audiobook_chapter_uri);
  }
  title ??= 'Unidentified item';
  artist ??= 'Unidentified artist';
  const occurred = parseTime(
    recent ? row.played_at : standard ? row.endTime : row.ts,
    standard,
  );
  const played = recent
    ? null
    : duration(standard ? row.msPlayed : row.ms_played);
  const identityKey = hash(
    JSON.stringify([
      content,
      normalize(artist),
      normalize(title),
      Math.floor(occurred / 60000),
    ]),
  );
  const matchKey = hash(JSON.stringify([identityKey, played]));
  const skipped =
    !standard && !recent && typeof row.skipped === 'boolean'
      ? Number(row.skipped)
      : null;
  const reason = !standard && !recent ? str(row.reason_end) : null;
  const core = [
    source,
    occurred,
    content,
    title,
    artist,
    album,
    uri,
    played,
    skipped,
    reason,
    occurrence,
  ];
  return {
    id: hash(JSON.stringify(core)),
    source,
    content_type: content,
    occurred_at: occurred,
    timestamp_kind: recent ? 'reported' : 'end',
    precision: standard ? 'minute' : recent ? 'millisecond' : 'second',
    title,
    artist,
    album,
    uri,
    ms_played: played,
    track_duration_ms: trackDuration,
    skipped,
    reason_end: reason,
    match_key: matchKey,
    identity_key: identityKey,
    occurrence,
    raw_json: JSON.stringify(row),
  };
}

/** Only cross-source matches suppress observations. Repeated listens within a source survive. */
export function reconcile(db: Database) {
  db.exec(`
    DELETE FROM reconciliation;
    INSERT INTO reconciliation
    WITH extended AS (
      SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
      FROM observations WHERE source='extended'
    ), standard AS (
      SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
      FROM observations WHERE source='standard'
    )
    SELECT s.id,'matched',e.id,'Same credited names, UTC end minute and measured duration; matched one-to-one.'
    FROM standard s JOIN extended e ON s.match_key=e.match_key AND s.n=e.n;
    INSERT OR IGNORE INTO reconciliation
    SELECT s.id,'review',NULL,'An extended observation has the same names and end minute; duration or multiplicity differs.'
    FROM observations s WHERE s.source='standard' AND EXISTS (
      SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
    );
    INSERT OR IGNORE INTO reconciliation
    SELECT r.id,'covered',NULL,'Provisional API observation falls within an imported export interval for this content type.'
    FROM observations r WHERE r.source='recent' AND EXISTS (
      SELECT 1 FROM (
        SELECT io.import_id,o.content_type,MIN(o.occurred_at) AS first,MAX(o.occurred_at) AS last
        FROM observations o JOIN import_observations io ON o.id=io.observation_id
        WHERE o.source IN ('extended','standard') GROUP BY io.import_id,o.content_type
      ) coverage WHERE coverage.content_type=r.content_type AND r.occurred_at BETWEEN coverage.first AND coverage.last
    );
  `);
  bumpRevision(db);
}

const columns = [
  'id',
  'source',
  'content_type',
  'occurred_at',
  'timestamp_kind',
  'precision',
  'title',
  'artist',
  'album',
  'uri',
  'ms_played',
  'track_duration_ms',
  'skipped',
  'reason_end',
  'match_key',
  'identity_key',
  'occurrence',
  'raw_json',
] as const;
function insertObservation(db: Database, row: Observation): number {
  const inserted = db
    .query(
      `INSERT OR IGNORE INTO observations (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) RETURNING id`,
    )
    .get(...columns.map((k) => row[k]));
  // Bun's changes count includes trigger writes; only count the observation.
  return inserted ? 1 : 0;
}
function detectSource(rows: unknown[]): Source {
  const first = rows.find(
    (row) =>
      object(row) &&
      (('ts' in row && 'ms_played' in row) ||
        ('endTime' in row && 'msPlayed' in row) ||
        ('played_at' in row && 'track' in row)),
  );
  if (!first)
    throw new Error(
      'No history records found. Select a Spotify streaming-history JSON file.',
    );
  if (object(first) && 'ts' in first && 'ms_played' in first) return 'extended';
  if (object(first) && 'endTime' in first && 'msPlayed' in first)
    return 'standard';
  if (object(first) && 'played_at' in first && 'track' in first)
    return 'recent';
  throw new Error(
    'Unsupported history format. Account, payment, library and playlist files are not listening history.',
  );
}

export function importHistory(
  db: Database,
  name: string,
  input: unknown,
  forcedSource?: Source,
  onProgress?: (progress: ImportProgress) => void,
): ImportResult {
  if (object(input) && input.format === 'spoty-stats-archive')
    return restoreBackup(db, name, input, onProgress);
  if (!Array.isArray(input))
    throw new Error('Expected an array of Spotify history records.');
  if (input.length === 0) throw new Error('The history file is empty.');
  const source = forcedSource || detectSource(input);
  onProgress?.({ stage: 'validating', processed: 0, total: input.length });
  if (source === 'recent')
    for (const value of input) {
      if (object(value))
        ingestSpotifyCatalog(db, 'track', value.track, 'recent-api');
    }
  // Sorting canonical records makes whitespace, key ordering and row ordering immaterial.
  const id = hash(source + '\n' + input.map(stable).sort().join('\n'));
  const previous = db
    .query<{ rejected: number }, [string]>(
      'SELECT rejected FROM imports WHERE id=?',
    )
    .get(id);
  const archivedRows = db
    .query<{ n: number }, [string]>(
      'SELECT COUNT(*) AS n FROM source_records WHERE import_id=?',
    )
    .get(id)!.n;
  if (previous && archivedRows === input.length)
    return {
      name,
      source,
      records: input.length,
      inserted: 0,
      rejected: previous.rejected,
      already_imported: true,
    };
  return db.transaction(() => {
    db.query('INSERT OR IGNORE INTO imports VALUES (?,?,?,?,?,?)').run(
      id,
      basename(name),
      source,
      new Date().toISOString(),
      input.length,
      0,
    );
    let inserted = 0;
    let rejected = 0;
    const occurrences = new Map<string, number>();
    input.forEach((value, index) => {
      if (index % 250 === 0)
        onProgress?.({
          stage: 'importing',
          processed: index,
          total: input.length,
        });
      try {
        const initial = parseObservation(value, source);
        const occurrence =
          source === 'recent' ? 0 : occurrences.get(initial.id) || 0;
        occurrences.set(initial.id, occurrence + 1);
        const row = occurrence
          ? parseObservation(value, source, occurrence)
          : initial;
        inserted += insertObservation(db, row);
        db.query('INSERT OR IGNORE INTO import_observations VALUES (?,?)').run(
          id,
          row.id,
        );
        db.query('INSERT OR IGNORE INTO source_records VALUES (?,?,?,?)').run(
          id,
          index,
          row.id,
          JSON.stringify(value),
        );
      } catch (error) {
        rejected++;
        db.query('INSERT OR IGNORE INTO rejected_records VALUES (?,?,?,?)').run(
          id,
          index,
          error instanceof Error ? error.message : 'Invalid record',
          JSON.stringify(value),
        );
        db.query('INSERT OR IGNORE INTO source_records VALUES (?,?,?,?)').run(
          id,
          index,
          null,
          JSON.stringify(value),
        );
      }
    });
    db.query('UPDATE imports SET rejected=? WHERE id=?').run(rejected, id);
    onProgress?.({
      stage: 'reconciling',
      processed: input.length,
      total: input.length,
    });
    reconcile(db);
    return {
      name,
      source,
      records: input.length,
      inserted,
      rejected,
      already_imported: false,
    };
  })();
}

export function exportBackup(db: Database) {
  // A background importer can commit between SELECTs; pin one read snapshot.
  return db.transaction(() => ({
    format: 'spoty-stats-archive',
    version: 6,
    ...exportArtistSettings(db),
    track_groups: exportTrackGroups(db),
    exported_at: new Date().toISOString(),
    catalog: exportCatalog(db),
    associations: exportAssociations(db),
    imports: db.query('SELECT * FROM imports ORDER BY id').all(),
    observations: db.query('SELECT * FROM observations ORDER BY id').all(),
    import_observations: db
      .query(
        'SELECT * FROM import_observations ORDER BY import_id,observation_id',
      )
      .all(),
    rejected_records: db
      .query('SELECT * FROM rejected_records ORDER BY import_id,row_number')
      .all(),
    // Omit repeated raw JSON in backups; a null references the identical observation raw JSON.
    source_records: db
      .query(
        `SELECT s.import_id,s.row_number,s.observation_id,
      CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
      FROM source_records s LEFT JOIN observations o ON s.observation_id=o.id
      ORDER BY s.import_id,s.row_number`,
      )
      .all(),
  }))();
}

function restoreBackup(
  db: Database,
  name: string,
  input: Row,
  onProgress?: (progress: ImportProgress) => void,
): ImportResult {
  if (
    ![2, 3, 4, 5, 6].includes(Number(input.version)) ||
    (Number(input.version) >= 5 && !Array.isArray(input.track_groups)) ||
    (Number(input.version) >= 6 &&
      (!Array.isArray(input.artist_groups) ||
        !Array.isArray(input.artist_profiles))) ||
    !Array.isArray(input.observations) ||
    !Array.isArray(input.imports) ||
    !Array.isArray(input.import_observations) ||
    !Array.isArray(input.rejected_records) ||
    !Array.isArray(input.source_records)
  ) {
    throw new Error('Unsupported or incomplete archive backup.');
  }
  const observations = input.observations;
  const manifests = input.imports;
  const links = input.import_observations;
  const rejects = input.rejected_records;
  const sourceRecords = input.source_records;
  const total =
    observations.length +
    manifests.length +
    links.length +
    rejects.length +
    sourceRecords.length;
  let processed = 0;
  const progress = () => {
    if (processed++ % 250 === 0)
      onProgress?.({ stage: 'importing', processed: processed - 1, total });
  };
  onProgress?.({ stage: 'validating', processed: 0, total });
  return db.transaction(() => {
    for (const row of manifests) {
      progress();
      if (
        !object(row) ||
        typeof row.id !== 'string' ||
        typeof row.name !== 'string' ||
        typeof row.source !== 'string' ||
        typeof row.imported_at !== 'string' ||
        !Number.isSafeInteger(row.records) ||
        !Number.isSafeInteger(row.rejected)
      )
        throw new Error('Invalid import manifest.');
      db.query('INSERT OR IGNORE INTO imports VALUES (?,?,?,?,?,?)').run(
        row.id,
        row.name,
        row.source,
        row.imported_at,
        row.records as number,
        row.rejected as number,
      );
    }
    let inserted = 0;
    for (const value of observations) {
      progress();
      if (
        !object(value) ||
        !['extended', 'standard', 'recent'].includes(String(value.source)) ||
        typeof value.raw_json !== 'string' ||
        !Number.isSafeInteger(value.occurrence) ||
        Number(value.occurrence) < 0
      )
        throw new Error('Invalid backup observation.');
      const parsed = parseObservation(
        JSON.parse(value.raw_json),
        value.source as Source,
        value.occurrence as number,
      );
      if (parsed.id !== value.id)
        throw new Error(
          'Backup observation identity does not match its raw record.',
        );
      inserted += insertObservation(db, parsed);
    }
    for (const row of links) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        typeof row.observation_id !== 'string'
      )
        throw new Error('Invalid source link.');
      db.query('INSERT OR IGNORE INTO import_observations VALUES (?,?)').run(
        row.import_id,
        row.observation_id,
      );
    }
    for (const row of rejects) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        typeof row.raw_json !== 'string' ||
        typeof row.reason !== 'string' ||
        !Number.isSafeInteger(row.row_number)
      )
        throw new Error('Invalid rejected record.');
      db.query('INSERT OR IGNORE INTO rejected_records VALUES (?,?,?,?)').run(
        row.import_id,
        row.row_number as number,
        row.reason,
        row.raw_json,
      );
    }
    for (const row of sourceRecords) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        (row.raw_json !== null && typeof row.raw_json !== 'string') ||
        !Number.isSafeInteger(row.row_number) ||
        (row.observation_id !== null && typeof row.observation_id !== 'string')
      )
        throw new Error('Invalid raw source record.');
      const raw =
        row.raw_json ??
        db
          .query<{ raw_json: string }, [string]>(
            'SELECT raw_json FROM observations WHERE id=?',
          )
          .get(String(row.observation_id))?.raw_json;
      if (typeof raw !== 'string')
        throw new Error('Missing raw source record reference.');
      db.query('INSERT OR IGNORE INTO source_records VALUES (?,?,?,?)').run(
        row.import_id,
        row.row_number as number,
        row.observation_id as string | null,
        raw,
      );
    }
    const catalogInserted =
      input.catalog !== undefined ? restoreCatalog(db, input.catalog) : 0;
    const associationsInserted =
      input.associations !== undefined
        ? restoreAssociations(db, input.associations)
        : 0;
    const groupsInserted =
      input.track_groups !== undefined
        ? restoreTrackGroups(db, input.track_groups)
        : 0;
    const artistSettingsInserted = restoreArtistSettings(
      db,
      input.artist_groups ?? [],
      input.artist_profiles ?? [],
    );
    onProgress?.({ stage: 'reconciling', processed: total, total });
    reconcile(db);
    return {
      name,
      source: 'backup' as const,
      records: observations.length,
      inserted,
      catalog_inserted: catalogInserted,
      rejected: rejects.length,
      already_imported:
        inserted === 0 &&
        catalogInserted === 0 &&
        associationsInserted === 0 &&
        groupsInserted === 0 &&
        artistSettingsInserted === 0,
    };
  })();
}

/** CLI folder import intentionally reads history files only, never account/payment files. */
export function importPath(db: Database, path: string): ImportResult[] {
  const paths = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((n) => /^Streaming(?:_History_|History_).*\.json$/i.test(n))
        .sort()
        .map((n) => join(path, n))
    : [path];
  if (!paths.length)
    throw new Error('No Spotify history JSON files in this directory.');
  return paths.map((file) =>
    importHistory(db, basename(file), JSON.parse(readFileSync(file, 'utf8'))),
  );
}
