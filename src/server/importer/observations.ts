import type { Database } from 'bun:sqlite';
import { isRecord } from '../../shared/guards';
import type { ContentType, Observation, Source } from '../../shared/types';
import { allowedLabels, type ContextLabels } from '../context-fields';
import { hash, normalize, str } from './values';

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
  if (!isRecord(value)) throw new Error('Record must be an object.');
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
    if (!isRecord(track)) throw new Error('Missing recently played track.');
    title = str(track.name);
    const artists = Array.isArray(track.artists)
      ? track.artists.filter(isRecord)
      : [];
    artist = str(artists[0]?.name);
    album = isRecord(track.album) ? str(track.album.name) : null;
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
const columnList = columns.join(',');
const rowPlaceholders = `(${columns.map(() => '?').join(',')})`;
export const OBSERVATION_BATCH_SIZE = 50;

function observationInsertSql(rowCount: number) {
  return `INSERT OR IGNORE INTO observations (${columnList}) VALUES ${Array.from(
    { length: rowCount },
    () => rowPlaceholders,
  ).join(',')} RETURNING id`;
}

const contextRowPlaceholders = '(?,?,?,?,?,?,?)';

function observationContextInsertSql(rowCount: number) {
  return `INSERT OR REPLACE INTO observation_context (observation_id, platform, shuffle, offline, reason_start, reason_end, country) VALUES ${Array.from(
    { length: rowCount },
    () => contextRowPlaceholders,
  ).join(',')}`;
}

export function insertObservation(
  db: Database,
  row: Observation,
  context?: ContextLabels,
): number {
  const inserted = db
    .query(observationInsertSql(1))
    .get(...columns.map((k) => row[k]));
  if (inserted && row.source === 'extended') {
    const labels = context ?? allowedLabels(row.raw_json);
    db.query(observationContextInsertSql(1)).run(
      row.id,
      labels[0] ?? '',
      labels[1] ?? '',
      labels[2] ?? '',
      labels[3] ?? '',
      labels[4] ?? '',
      labels[5] ?? '',
    );
  }
  // Bun's changes count includes trigger writes; only count the observation.
  return inserted ? 1 : 0;
}

export function insertObservations(
  db: Database,
  rows: readonly Observation[],
  insertedIds?: Set<string>,
  contexts?: ReadonlyMap<string, ContextLabels>,
): number {
  if (rows.length === 0) return 0;
  let inserted = 0;
  let fullBatchStmt: ReturnType<typeof db.query> | null = null;
  let fullContextStmt: ReturnType<typeof db.query> | null = null;
  for (let offset = 0; offset < rows.length; offset += OBSERVATION_BATCH_SIZE) {
    const end = Math.min(offset + OBSERVATION_BATCH_SIZE, rows.length);
    const count = end - offset;
    const stmt =
      count === OBSERVATION_BATCH_SIZE
        ? (fullBatchStmt ??= db.query(
            observationInsertSql(OBSERVATION_BATCH_SIZE),
          ))
        : db.query(observationInsertSql(count));
    const params: (string | number | null)[] = new Array(
      count * columns.length,
    );
    let p = 0;
    for (let i = offset; i < end; i++) {
      const row = rows[i];
      for (let c = 0; c < columns.length; c++) {
        params[p++] = row[columns[c]];
      }
    }
    const returned = stmt.all(...params) as { id: string }[];
    inserted += returned.length;
    if (returned.length > 0) {
      const returnedSet = new Set<string>();
      for (const row of returned) {
        returnedSet.add(row.id);
        insertedIds?.add(row.id);
      }
      const contextParams: string[] = [];
      for (let i = offset; i < end; i++) {
        const row = rows[i];
        if (row.source !== 'extended' || !returnedSet.delete(row.id)) continue;
        const labels = contexts?.get(row.id) ?? allowedLabels(row.raw_json);
        contextParams.push(
          row.id,
          labels[0] ?? '',
          labels[1] ?? '',
          labels[2] ?? '',
          labels[3] ?? '',
          labels[4] ?? '',
          labels[5] ?? '',
        );
      }
      const ctxCount = contextParams.length / 7;
      if (ctxCount > 0) {
        const ctxStmt =
          ctxCount === OBSERVATION_BATCH_SIZE
            ? (fullContextStmt ??= db.query(
                observationContextInsertSql(OBSERVATION_BATCH_SIZE),
              ))
            : db.query(observationContextInsertSql(ctxCount));
        ctxStmt.run(...contextParams);
      }
    }
  }
  return inserted;
}
export function detectSource(rows: unknown[]): Source {
  const first = rows.find(
    (row) =>
      isRecord(row) &&
      (('ts' in row && 'ms_played' in row) ||
        ('endTime' in row && 'msPlayed' in row) ||
        ('played_at' in row && 'track' in row)),
  );
  if (!first)
    throw new Error(
      'No history records found. Select a Spotify streaming-history JSON file.',
    );
  if (isRecord(first) && 'ts' in first && 'ms_played' in first)
    return 'extended';
  if (isRecord(first) && 'endTime' in first && 'msPlayed' in first)
    return 'standard';
  if (isRecord(first) && 'played_at' in first && 'track' in first)
    return 'recent';
  throw new Error(
    'Unsupported history format. Account, payment, library and playlist files are not listening history.',
  );
}
