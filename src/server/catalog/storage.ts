import type { Database } from 'bun:sqlite';
import type {
  CatalogItem,
  CatalogKind,
  CatalogSource,
} from '../../shared/types';
import { fieldNames, validId, validate } from './validation';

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
      const oldSource = base.fields?.[key]?.source ?? base.source;
      if (
        source === 'legacy-cache' &&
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
    db.query(
      'INSERT INTO catalog VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data_json=excluded.data_json',
    ).run(kind, id, JSON.stringify(next));
    db.exec(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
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
    let added = 0;
    const insert = db.query(
      'INSERT OR IGNORE INTO catalog (kind,id,data_json) VALUES (?,?,?)',
    );
    for (const item of items)
      added += insert.run(item.kind, item.id, JSON.stringify(item)).changes;
    if (added)
      db.exec(
        "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
      );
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

function readCatalogStamp(db: Database): string {
  const rows = db
    .query<{ key: string; value: string }, []>(
      "SELECT key,value FROM state WHERE key IN ('catalog_revision','catalog_lineage')",
    )
    .all();
  let revision = '';
  let lineage = '';
  for (const row of rows) {
    if (row.key === 'catalog_revision') revision = row.value;
    else if (row.key === 'catalog_lineage') lineage = row.value;
  }
  return `${revision}\0${lineage}`;
}

function cloneCatalogStats(stats: CatalogStats): CatalogStats {
  return {
    entities: stats.entities.map((entity) => ({ ...entity })),
  };
}

export function catalogStats(db: Database): CatalogStats {
  const key = readCatalogStamp(db);
  const cached = catalogStatsCache.get(db);
  if (cached && cached.key === key) return cloneCatalogStats(cached.value);
  const value: CatalogStats = {
    entities: db
      .query<{ kind: string; count: number; images: number }, []>(
        `SELECT kind,COUNT(*) AS count,SUM(json_extract(data_json,'$.image') IS NOT NULL) AS images FROM catalog GROUP BY kind ORDER BY kind`,
      )
      .all(),
  };
  catalogStatsCache.set(db, { key, value });
  return cloneCatalogStats(value);
}
