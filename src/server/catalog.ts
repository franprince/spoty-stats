import { Database } from 'bun:sqlite';
import type {
  CatalogItem,
  CatalogKind,
  CatalogSource,
  CatalogField,
  Ranking,
} from '../shared/types';
import { readState } from './database';

const normalize = (s: string) => s.normalize('NFC').trim().toLowerCase();
// Broader equivalence is only for owner-reviewed candidates, never history or automatic aliases.
const candidateName = (s: string) => s.normalize('NFKC').trim().toLowerCase();
export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9]{22}$/.test(value);
const str = (value: unknown) => (typeof value === 'string' ? value : '');
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Render only known Spotify artwork URLs, never arbitrary URLs from a backup. */
export function safeImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      [
        'i.scdn.co',
        'image-cdn-fa.spotifycdn.com',
        'image-cdn-ak.spotifycdn.com',
      ].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^\/image\/[a-zA-Z0-9]+$/.test(url.pathname)
      ? url.origin + url.pathname
      : null;
  } catch {
    return null;
  }
}
function validate(value: unknown): CatalogItem {
  if (
    !record(value) ||
    !['track', 'artist', 'album'].includes(str(value.kind)) ||
    !validId(value.id) ||
    !str(value.name).trim() ||
    ![
      'legacy-cache',
      'spotify-oembed',
      'spotify-api',
      'recent-api',
      'owner-selection',
    ].includes(str(value.source)) ||
    !Number.isFinite(Date.parse(str(value.recovered_at)))
  )
    throw new Error('Invalid catalog record.');
  return {
    kind: value.kind as CatalogKind,
    id: value.id,
    name: str(value.name),
    artist: str(value.artist),
    album: str(value.album) || null,
    album_id: validId(value.album_id) ? value.album_id : null,
    image: safeImage(value.image),
    genres: Array.isArray(value.genres)
      ? value.genres.filter((v): v is string => typeof v === 'string')
      : [],
    release_date: /^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(str(value.release_date))
      ? str(value.release_date)
      : null,
    source: value.source as CatalogSource,
    recovered_at: str(value.recovered_at),
    ...(typeof value.fetched_at === 'string' &&
    Number.isFinite(Date.parse(value.fetched_at))
      ? { fetched_at: value.fetched_at }
      : {}),
    ...(Array.isArray(value.artists)
      ? {
          artists: value.artists
            .filter(record)
            .filter((a) => validId(a.id) && typeof a.name === 'string')
            .map((a) => ({ id: a.id as string, name: a.name as string })),
        }
      : {}),
    ...(value.release_date_precision !== undefined
      ? {
          release_date_precision: ['year', 'month', 'day'].includes(
            str(value.release_date_precision),
          )
            ? str(value.release_date_precision)
            : null,
        }
      : {}),
    ...(value.duration_ms !== undefined
      ? {
          duration_ms:
            Number.isSafeInteger(value.duration_ms) &&
            Number(value.duration_ms) >= 0
              ? Number(value.duration_ms)
              : null,
        }
      : {}),
    ...(value.isrc !== undefined ? { isrc: str(value.isrc) || null } : {}),
    ...(record(value.fields) ? { fields: validateFields(value.fields) } : {}),
    ...(record(value.overrides) && 'image' in value.overrides
      ? { overrides: { image: safeImage(value.overrides.image) } }
      : {}),
  };
}
const fieldNames = [
  'name',
  'artist',
  'album',
  'album_id',
  'image',
  'genres',
  'release_date',
  'artists',
  'release_date_precision',
  'duration_ms',
  'isrc',
] as const;
function validateFields(
  value: Record<string, unknown>,
): Record<string, CatalogField> {
  const fields: Record<string, CatalogField> = {};
  for (const key of fieldNames) {
    const v = value[key];
    if (
      record(v) &&
      [
        'legacy-cache',
        'spotify-oembed',
        'spotify-api',
        'recent-api',
        'owner-selection',
      ].includes(str(v.source)) &&
      ['supplied', 'absent', 'stale'].includes(str(v.status))
    )
      fields[key] = {
        source: v.source as CatalogSource,
        status: v.status as CatalogField['status'],
        fetched_at:
          typeof v.fetched_at === 'string' &&
          Number.isFinite(Date.parse(v.fetched_at))
            ? v.fetched_at
            : null,
      };
  }
  return fields;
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
export function setImageOverride(
  db: Database,
  kind: CatalogKind,
  id: string,
  image: unknown,
  remove = false,
) {
  if (!['track', 'artist', 'album'].includes(kind) || !validId(id))
    throw new Error('Invalid Spotify identity.');
  if (!remove && image !== null && !safeImage(image))
    throw new Error('Use a supported HTTPS Spotify image URL.');
  let item = getCatalog(db, kind, id);
  if (!item && kind === 'artist') {
    const identity = createCatalog(db).artistById(id);
    if (identity) {
      mergeCatalog(db, kind, id, { name: identity.name }, 'owner-selection');
      item = getCatalog(db, kind, id);
    }
  }
  if (!item)
    throw new Error(
      'Choose a metadata profile or load metadata before overriding artwork.',
    );
  if (remove) delete item.overrides;
  else item.overrides = { image: safeImage(image) };
  db.query('UPDATE catalog SET data_json=? WHERE kind=? AND id=?').run(
    JSON.stringify(item),
    kind,
    id,
  );
  db.exec(
    "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
  );
}

/** Project only catalog fields, without copying account state or rewriting listening observations. */
export function ingestSpotifyCatalog(
  db: Database,
  kind: CatalogKind,
  input: unknown,
  source: 'spotify-api' | 'recent-api' = 'spotify-api',
): number {
  if (!record(input) || !validId(input.id) || !str(input.name)) return 0;
  const artists = Array.isArray(input.artists)
    ? input.artists
        .filter(record)
        .filter((a) => validId(a.id) && str(a.name))
        .map((a) => ({ id: a.id as string, name: a.name as string }))
    : [];
  const patch: Partial<CatalogItem> = { name: input.name as string };
  if (Array.isArray(input.artists)) {
    patch.artists = artists;
    patch.artist = artists.map((a) => a.name).join(', ');
  }
  if (Array.isArray(input.images))
    patch.image =
      input.images
        .filter(record)
        .map((i) => safeImage(i.url))
        .find(Boolean) ?? null;
  if ('genres' in input)
    patch.genres = Array.isArray(input.genres)
      ? input.genres.filter((g): g is string => typeof g === 'string')
      : [];
  for (const key of [
    'release_date',
    'release_date_precision',
    'duration_ms',
  ] as const)
    if (key in input) Object.assign(patch, { [key]: input[key] });
  if (record(input.external_ids) && 'isrc' in input.external_ids)
    patch.isrc = str(input.external_ids.isrc) || null;
  if (kind === 'track' && record(input.album)) {
    patch.album = str(input.album.name) || null;
    patch.album_id = validId(input.album.id) ? input.album.id : null;
    if (Array.isArray(input.album.images))
      patch.image =
        input.album.images
          .filter(record)
          .map((i) => safeImage(i.url))
          .find(Boolean) ?? null;
    for (const key of ['release_date', 'release_date_precision'] as const)
      if (key in input.album) Object.assign(patch, { [key]: input.album[key] });
  }
  return db.transaction(() => {
    let changed = mergeCatalog(db, kind, input.id as string, patch, source);
    if (kind === 'track' && record(input.album))
      changed += ingestSpotifyCatalog(db, 'album', input.album, source);
    return changed;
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

/** Explicit, read-only recovery; never read account, token, user or history tables. */
export function importLegacyCatalog(db: Database, path: string) {
  const legacy = new Database(path, { readonly: true, strict: true });
  try {
    const recovered_at = new Date().toISOString();
    const items: CatalogItem[] = [];
    const albums = new Map<string, CatalogItem>();
    const hasArtistIds = legacy
      .query<{ name: string }, []>('PRAGMA table_info(tracks)')
      .all()
      .some((c) => c.name === 'artist_ids');
    const rows = legacy
      .query<Record<string, unknown>, []>(
        `SELECT id,name,artist_names,album_name,album_id,album_image,release_date${hasArtistIds ? ',artist_ids' : ''} FROM tracks ORDER BY id`,
      )
      .all();
    for (const row of rows) {
      if (!validId(row.id) || !str(row.name).trim()) continue;
      const item: CatalogItem = {
        kind: 'track',
        id: row.id,
        name: str(row.name),
        artist: str(row.artist_names),
        album: str(row.album_name) || null,
        album_id: validId(row.album_id) ? row.album_id : null,
        image: safeImage(row.album_image),
        release_date: str(row.release_date) || null,
        genres: [],
        source: 'legacy-cache',
        recovered_at,
        ...(validId(row.artist_ids)
          ? { artists: [{ id: row.artist_ids, name: str(row.artist_names) }] }
          : {}),
      };
      items.push(item);
      if (item.album_id && item.album) {
        const previous = albums.get(item.album_id);
        if (!previous || (!previous.image && item.image))
          albums.set(item.album_id, {
            ...item,
            kind: 'album',
            id: item.album_id,
            name: item.album,
          });
      }
    }
    items.push(...albums.values());
    for (const row of legacy
      .query<Record<string, unknown>, []>(
        'SELECT id,name,image,genres FROM artists ORDER BY id',
      )
      .all()) {
      if (!validId(row.id) || !str(row.name).trim()) continue;
      let genres: unknown = [];
      try {
        genres = JSON.parse(str(row.genres) || '[]');
      } catch {
        /* Unknown legacy value stays unknown. */
      }
      items.push({
        kind: 'artist',
        id: row.id,
        name: str(row.name),
        artist: str(row.name),
        album: null,
        album_id: null,
        image: safeImage(row.image),
        genres: Array.isArray(genres)
          ? genres.filter((g): g is string => typeof g === 'string')
          : [],
        release_date: null,
        source: 'legacy-cache',
        recovered_at,
      });
    }
    const inserted = db.transaction(() =>
      items.reduce(
        (count, item) =>
          count + mergeCatalog(db, item.kind, item.id, item, 'legacy-cache'),
        0,
      ),
    )();
    return { inserted, available: items.length, ...catalogStats(db) };
  } finally {
    legacy.close();
  }
}
export function catalogStats(db: Database) {
  return {
    entities: db
      .query<{ kind: string; count: number; images: number }, []>(
        `SELECT kind,COUNT(*) AS count,SUM(json_extract(data_json,'$.image') IS NOT NULL) AS images FROM catalog GROUP BY kind ORDER BY kind`,
      )
      .all(),
  };
}

export function exportAssociations(db: Database) {
  return db
    .query('SELECT * FROM catalog_associations ORDER BY name,artist')
    .all();
}

export function restoreAssociations(db: Database, input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid display associations.');
  let inserted = 0;
  for (const row of input) {
    if (
      !record(row) ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      typeof row.artist !== 'string' ||
      !row.artist.trim() ||
      !validId(row.track_id) ||
      !getCatalog(db, 'track', row.track_id) ||
      typeof row.selected_at !== 'string' ||
      !Number.isFinite(Date.parse(row.selected_at))
    )
      throw new Error('Invalid display association.');
    inserted += db
      .query('INSERT OR IGNORE INTO catalog_associations VALUES (?,?,?,?)')
      .run(
        normalize(row.name),
        normalize(row.artist),
        row.track_id,
        row.selected_at,
      ).changes;
  }
  if (inserted)
    db.run(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
    );
  return inserted;
}

export function createCatalog(db: Database) {
  let revision: string | null = null;
  let byId = new Map<string, CatalogItem>();
  let aliases = new Map<string, CatalogItem | null>();
  let artistNames = new Map<string, Set<string>>();
  function load() {
    const current = readState(db, 'catalog_revision');
    if (revision === current) return;
    revision = current;
    const items = exportCatalog(db).map(displayCatalog);
    byId = new Map(items.map((item) => [`${item.kind}:${item.id}`, item]));
    aliases = new Map();
    artistNames = new Map();
    const artistName = (name: string, id: string) => {
      const key = candidateName(name);
      const ids = artistNames.get(key) ?? new Set<string>();
      ids.add(id);
      artistNames.set(key, ids);
    };
    const alias = (key: string, item: CatalogItem) => {
      if (!aliases.has(key)) aliases.set(key, item);
      else if (aliases.get(key)?.id !== item.id) aliases.set(key, null);
    };
    for (const item of items) {
      if (item.kind === 'artist') {
        artistName(item.name, item.id);
        if (item.source !== 'owner-selection')
          alias(`artist:${normalize(item.name)}`, item);
      }
      if (item.kind === 'track') {
        alias(`track:${normalize(item.artist)}:${normalize(item.name)}`, item);
        const album = item.album_id && byId.get(`album:${item.album_id}`);
        if (album && item.album)
          alias(
            `album:${normalize(item.artist)}:${normalize(item.album)}`,
            album,
          );
      }
    }
    // Track/album responses often include an exact artist ID without a full
    // artist object. Keep that identity usable for explicit artwork lookups,
    // without borrowing an album cover or inventing artist metadata.
    for (const item of items) {
      if (item.kind === 'artist') continue;
      for (const artist of item.artists ?? []) {
        if (!artist.name.trim()) continue;
        const saved = byId.get(`artist:${artist.id}`);
        const source = item.fields?.artists?.source ?? item.source;
        const identity: CatalogItem = saved ?? {
          kind: 'artist',
          id: artist.id,
          name: artist.name,
          artist: artist.name,
          album: null,
          album_id: null,
          image: null,
          genres: [],
          release_date: null,
          source,
          recovered_at: item.recovered_at,
          fields: {
            name: {
              source,
              status: 'supplied',
              fetched_at:
                item.fields?.artists?.fetched_at ?? item.fetched_at ?? null,
            },
          },
        };
        byId.set(`artist:${artist.id}`, identity);
        artistName(artist.name, artist.id);
        alias(`artist:${normalize(artist.name)}`, identity);
      }
    }
  }
  function artistCandidates(names: string[]) {
    load();
    const ids = new Set(
      names.flatMap((name) => [
        ...(artistNames.get(candidateName(name)) ?? []),
      ]),
    );
    return [...ids]
      .map((id) => byId.get(`artist:${id}`)!)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  function artistById(id: string) {
    load();
    return byId.get(`artist:${id}`) ?? null;
  }
  function association(name: string, artist: string) {
    return db
      .query(
        'SELECT track_id,selected_at FROM catalog_associations WHERE name=? AND artist=?',
      )
      .get(normalize(name), normalize(artist)) as {
      track_id: string;
      selected_at: string;
    } | null;
  }
  function candidates(name: string, artist: string) {
    load();
    return [...byId.values()]
      .filter(
        (item) =>
          item.kind === 'track' &&
          candidateName(item.name) === candidateName(name) &&
          candidateName(item.artist) === candidateName(artist),
      )
      .sort(
        (a, b) =>
          (a.album || '').localeCompare(b.album || '') ||
          a.id.localeCompare(b.id),
      );
  }
  function select(name: unknown, artist: unknown, id: unknown, remove = false) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof artist !== 'string' ||
      !artist.trim()
    )
      throw new Error('Track and artist names are required.');
    if (
      !remove &&
      (!validId(id) || !candidates(name, artist).some((c) => c.id === id))
    )
      throw new Error('Choose a saved edition matching this track and artist.');
    if (remove)
      db.query(
        'DELETE FROM catalog_associations WHERE name=? AND artist=?',
      ).run(normalize(name), normalize(artist));
    else
      db.query(
        'INSERT INTO catalog_associations VALUES (?,?,?,?) ON CONFLICT(name,artist) DO UPDATE SET track_id=excluded.track_id,selected_at=excluded.selected_at',
      ).run(
        normalize(name),
        normalize(artist),
        id as string,
        new Date().toISOString(),
      );
    db.run(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
    );
  }
  function find(
    kind: CatalogKind,
    name: string,
    artist: string,
    uri: string | null = null,
  ) {
    load();
    if (kind === 'track' && uri && !uri.startsWith('local:music:')) {
      const match = uri.match(/^spotify:track:([a-zA-Z0-9]{22})$/);
      // A known URI must never fall back to an unrelated namesake.
      return match ? (byId.get(`track:${match[1]}`) ?? null) : null;
    }
    if (kind === 'track') {
      const selected = association(name, artist);
      if (selected) return byId.get('track:' + selected.track_id) ?? null;
    }
    return (
      aliases.get(
        `${kind}:${kind === 'artist' ? normalize(name) : normalize(artist) + ':' + normalize(name)}`,
      ) ?? null
    );
  }
  const decorate = (kind: CatalogKind, items: Ranking[]) =>
    items.map((item) => ({
      ...item,
      catalog: find(
        kind,
        item.name,
        item.artist,
        kind === 'track' ? item.uri || item.key : null,
      ),
    }));
  return {
    find,
    decorate,
    candidates,
    association,
    select,
    artistCandidates,
    artistById,
  };
}
