import { exportExclusions } from './exclusions';
import { listEraNames } from './listening-stories-eras';
import { listArtistOrigins } from './listening-stories-origins';
import { artistResolver } from './artists';
import { Database } from 'bun:sqlite';
import { closeSync, openSync, writeFileSync } from 'node:fs';
import {
  partialExportNotice,
  type ArchiveExportFilters,
} from '../shared/archive-export';
import type { CatalogItem, Observation } from '../shared/types';
import { exportAssociations, exportCatalog } from './catalog';
import { normalize } from './importer';
import { exportTrackGroups } from './track-groups';
import { exportArtistSettings } from './artists';

const namesKey = (name: string, artist: string) =>
  JSON.stringify([normalize(name), normalize(artist)]);
// Match the broader owner-reviewed edition candidates in createCatalog.
// Association keys and observation identities continue to use NFC.
const candidatesKey = (name: string, artist: string) =>
  JSON.stringify(
    [name, artist].map((value) => value.normalize('NFKC').trim().toLowerCase()),
  );

function selectCatalog(db: Database, observations: Observation[]) {
  const music = observations.filter((row) => row.content_type === 'music');
  const names = new Set(music.map((row) => namesKey(row.title, row.artist)));
  const candidates = new Set(
    music.map((row) => candidatesKey(row.title, row.artist)),
  );
  const uris = new Set(music.map((row) => row.uri));
  const artistNames = new Set(music.map((row) => normalize(row.artist)));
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

function snapshot(
  db: Database,
  filters: ArchiveExportFilters,
  checkpointKey: string,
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
  const selected = `SELECT o.* FROM observations o
    JOIN observation_arrivals a ON a.observation_id=o.id
    WHERE ${clauses.join(' AND ')}`;
  const observations = db
    .query<Observation, (number | string)[]>(selected + ' ORDER BY o.id')
    .all(...parameters);
  const related = (sql: string) =>
    db.query(`WITH selected AS (${selected}) ${sql}`).all(...parameters);
  const resolveOriginArtist = artistResolver(db);
  const originArtistKeys = new Set(
    observations.map((row) => resolveOriginArtist(row).key),
  );
  const backup = {
    format: 'spoty-stats-archive',
    version: 9,
    exclusions: exportExclusions(db, observations),
    chapters: [],
    era_names: listEraNames(db).filter((era) =>
      observations.some(
        (row) =>
          new Date(row.occurred_at).toISOString().slice(0, 7) === era.month,
      ),
    ),
    artist_origins: listArtistOrigins(db).filter((origin) =>
      originArtistKeys.has(origin.artist_key),
    ),
    partial: true,
    notice: partialExportNotice,
    exported_at: new Date().toISOString(),
    ...selectCatalog(db, observations),
    observations,
    imports: related(`SELECT * FROM imports WHERE id IN (
      SELECT io.import_id FROM import_observations io JOIN selected o ON o.id=io.observation_id
      UNION SELECT s.import_id FROM source_records s JOIN selected o ON o.id=s.observation_id
    ) ORDER BY id`),
    import_observations: related(`SELECT io.* FROM import_observations io
      JOIN selected o ON o.id=io.observation_id ORDER BY io.import_id,io.observation_id`),
    source_records: related(`SELECT s.import_id,s.row_number,s.observation_id,
      CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
      FROM source_records s JOIN selected o ON o.id=s.observation_id
      ORDER BY s.import_id,s.row_number`),
    rejected_records: [],
  };
  return { backup, watermark };
}

if (import.meta.main) {
  let db: Database | undefined;
  try {
    // Only the controller supplies these positional arguments; no shell or user path.
    const [databasePath, outputPath, encodedFilters, checkpointKey, limit] =
      process.argv.slice(2);
    const maxBytes = Number(limit);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
      throw new Error('The export storage limit has been reached.');
    db = new Database(databasePath, { readonly: true, strict: true });
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    const { backup, watermark } = snapshot(
      db,
      JSON.parse(encodedFilters) as ArchiveExportFilters,
      checkpointKey,
    );
    // All selection and JSON serialization stay in this child process.
    const json = JSON.stringify(backup);
    db.exec('COMMIT');
    const bytes = Buffer.byteLength(json);
    if (bytes > maxBytes)
      throw new Error('The export would exceed the 1 GiB total storage limit.');
    const fd = openSync(outputPath, 'wx', 0o600);
    try {
      writeFileSync(fd, json, 'utf8');
    } finally {
      closeSync(fd);
    }
    process.stdout.write(
      JSON.stringify({
        observations: backup.observations.length,
        watermark,
        bytes,
      }),
    );
  } catch (error) {
    process.stderr.write(
      error instanceof Error ? error.message : 'Export failed.',
    );
    process.exitCode = 1;
  } finally {
    db?.close();
  }
}
