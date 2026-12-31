import type { Database } from 'bun:sqlite';
import type {
  CatalogItem,
  CatalogKind,
  CatalogListItem,
  CatalogSource,
} from '../../shared/types';
import { catalogLookupKeys } from './lookup-keys';
import { fieldNames, validId, validate } from './validation';
import { readRevisionState, readState } from '../database';

export function bumpCatalogRevision(db: Database): number {
  const row = db
    .query<{ value: string }, []>(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision' RETURNING value",
    )
    .get();
  if (row) return Number(row.value);
  db.run("INSERT OR REPLACE INTO state VALUES ('catalog_revision', '1')");
  return 1;
}

export function bumpAssociationsRevision(db: Database): void {
  const res = db.run(
    "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='associations_revision'",
  );
  if (res.changes === 0)
    db.run(
      "INSERT OR REPLACE INTO state VALUES ('associations_revision', '1')",
    );
}

function catalogMetadataFlags(
  item: Pick<CatalogItem, 'image' | 'album_id' | 'release_date'>,
) {
  return {
    hasImage: item.image != null ? 1 : 0,
    hasAlbumId: item.album_id != null ? 1 : 0,
    hasReleaseDate: item.release_date != null ? 1 : 0,
  };
}

export function getCatalog(
  db: Database,
  kind: CatalogKind,
  id: string,
): CatalogItem | null {
  const row = db
    .query<{ data_json: string }, [string, string]>(
      'SELECT data_json FROM catalog WHERE kind=? AND id=?',
    )
    .get(kind, id);
  return row ? validate(JSON.parse(row.data_json)) : null;
}
export function displayCatalog(item: CatalogItem): CatalogItem {
  return { ...item, ...item.overrides };
}
export function slimCatalog(
  item: CatalogItem | null,
  options?: { includeDuration?: boolean },
): CatalogListItem | null {
  if (!item) return null;
  const slim: CatalogListItem = {
    kind: item.kind,
    id: item.id,
    name: item.name,
    image: item.image,
  };
  if (item.overrides !== undefined) slim.overrides = item.overrides;
  if (item.fetched_at !== undefined) slim.fetched_at = item.fetched_at;
  if (item.recovered_at !== undefined) slim.recovered_at = item.recovered_at;
  if (options?.includeDuration && item.duration_ms !== undefined) {
    slim.duration_ms = item.duration_ms;
  }
  return slim;
}
export function mergeCatalog(
  db: Database,
  kind: CatalogKind,
  id: string,
  patch: Partial<CatalogItem>,
  source: CatalogSource,
  at = new Date().toISOString(),
) {
  if (!validId(id)) throw new Error('Invalid Spotify ID.');
  return db.transaction(() => {
    const previous = getCatalog(db, kind, id);
    const base: CatalogItem = previous ?? {
      kind,
      id,
      name: patch.name || id,
      artist: '',
      album: null,
      album_id: null,
      image: null,
      genres: [],
      release_date: null,
      source,
      recovered_at: at,
    };
    const clean = validate({
      ...base,
      ...patch,
      kind,
      id,
      source,
      recovered_at: base.recovered_at,
    });
    const next = { ...base, fields: { ...base.fields } };
    for (const key of fieldNames)
      if (previous && !(key in next.fields) && base[key] !== undefined)
        next.fields[key] = {
          source: base.source,
          fetched_at: base.fetched_at ?? null,
          status: base[key] === null ? 'absent' : 'supplied',
        };
    const priority: Record<CatalogSource, number> = {
      'owner-selection': -1,
      'legacy-cache': 0,
      'spotify-oembed': 1,
      'recent-api': 2,
      'spotify-api': 3,
    };
    let changed = false;
    for (const key of fieldNames) {
      if (!(key in patch)) continue;
      const incoming = clean[key];
      const existing = base[key];
      const has = (v: unknown) =>
        v !== null &&
        v !== undefined &&
        v !== '' &&
        (!Array.isArray(v) || v.length > 0);
      const oldField = next.fields[key];
      const oldSource = oldField?.source ?? base.source;
      const oldStatus = oldField?.status;
      if (
        source === 'legacy-cache' &&
        JSON.stringify(existing) === JSON.stringify(incoming)
      )
        continue;
      if (
        previous &&
        source === 'recent-api' &&
        priority[oldSource] >= priority[source] &&
        oldStatus !== 'stale' &&
        JSON.stringify(existing) === JSON.stringify(incoming)
      )
        continue;
      // An embedding title/image cannot replace richer catalog evidence; explicit image overrides are applied separately.
      if (has(existing) && priority[source] < priority[oldSource]) continue;
      if (has(incoming) || !has(existing))
        Object.assign(next, { [key]: incoming });
      next.fields[key] = {
        source: has(incoming) || !has(existing) ? source : oldSource,
        fetched_at:
          source === 'legacy-cache' || source === 'owner-selection' ? null : at,
        status: has(incoming) ? 'supplied' : has(existing) ? 'stale' : 'absent',
      };
      changed = true;
    }
    if (!changed && previous) return 0;
    next.source = source;
    if (source !== 'legacy-cache' && source !== 'owner-selection')
      next.fetched_at = at;
    const nextRev = bumpCatalogRevision(db);
    const flags = catalogMetadataFlags(next);
    const lookupKeys = catalogLookupKeys(next);
    db.query(
      `INSERT INTO catalog (kind, id, data_json, updated_rev, has_image, has_album_id, has_release_date, name_norm, candidate_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(kind, id) DO UPDATE SET
         data_json=excluded.data_json,
         updated_rev=excluded.updated_rev,
         has_image=excluded.has_image,
         has_album_id=excluded.has_album_id,
         has_release_date=excluded.has_release_date,
         name_norm=excluded.name_norm,
         candidate_key=excluded.candidate_key`,
    ).run(
      kind,
      id,
      JSON.stringify(next),
      nextRev,
      flags.hasImage,
      flags.hasAlbumId,
      flags.hasReleaseDate,
      lookupKeys.nameNorm,
      lookupKeys.candidateKey,
    );
    return 1;
  })();
}

export function exportCatalog(db: Database): CatalogItem[] {
  return db
    .query<{ data_json: string }, []>(
      'SELECT data_json FROM catalog ORDER BY kind,id',
    )
    .all()
    .map((r) => validate(JSON.parse(r.data_json)));
}
export function restoreCatalog(db: Database, values: unknown): number {
  if (!Array.isArray(values)) throw new Error('Invalid catalog backup.');
  const items = values.map(validate);
  return db.transaction(() => {
    const nextRev = Number(readState(db, 'catalog_revision') ?? '0') + 1;
    let added = 0;
    const insert = db.query(
      'INSERT OR IGNORE INTO catalog (kind,id,data_json,updated_rev,has_image,has_album_id,has_release_date,name_norm,candidate_key) VALUES (?,?,?,?,?,?,?,?,?)',
    );
    for (const item of items) {
      const flags = catalogMetadataFlags(item);
      const lookupKeys = catalogLookupKeys(item);
      added += insert.run(
        item.kind,
        item.id,
        JSON.stringify(item),
        nextRev,
        flags.hasImage,
        flags.hasAlbumId,
        flags.hasReleaseDate,
        lookupKeys.nameNorm,
        lookupKeys.candidateKey,
      ).changes;
    }
    if (added) bumpCatalogRevision(db);
    return added;
  })();
}

type CatalogStats = {
  entities: Array<{ kind: string; count: number; images: number }>;
};

const catalogStatsCache = new WeakMap<
  Database,
  { key: string; value: CatalogStats }
>();

function cloneCatalogStats(stats: CatalogStats): CatalogStats {
  return {
    entities: stats.entities.map((entity) => ({ ...entity })),
  };
}

export function catalogStats(db: Database): CatalogStats {
  const state = readRevisionState(db);
  const key = `${state.catalog_revision ?? ''}\0${state.catalog_lineage ?? ''}`;
  const cached = catalogStatsCache.get(db);
  if (cached && cached.key === key) return cloneCatalogStats(cached.value);
  const value: CatalogStats = {
    entities: db
      .query<{ kind: string; count: number; images: number }, []>(
        'SELECT kind, COUNT(*) AS count, SUM(has_image) AS images FROM catalog GROUP BY kind ORDER BY kind',
      )
      .all(),
  };
  catalogStatsCache.set(db, { key, value });
  return cloneCatalogStats(value);
}
