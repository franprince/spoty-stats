import type { Database } from 'bun:sqlite';
import type { Filters } from '../shared/types';
import type {
  ArtistOrigin,
  OriginArtistSearchResponse,
} from '../shared/listening-stories';
import { bumpStoriesRevision } from './database';
import { ISO_COUNTRIES as countries } from '../shared/countries';
import type { Analytics } from './explore/shared';
import { exportArtistSettings } from './artists';
import { normalize } from './importer';

type IndexedOriginArtist = {
  key: string;
  name: string;
  count: number;
  ms: number;
  rank: number;
  searchText: string;
};

const DEFAULT_SEARCH_LIMIT = 50;
const MAX_SEARCH_LIMIT = 100;
const MAX_INDEXED_FILTERS = 8;

/** Canonical search selection; shared by the cache key and the calculation. */
export function originArtistSelection(params: URLSearchParams) {
  const raw = params.get('limit');
  const parsed = raw === null || raw.trim() === '' ? NaN : Number(raw);
  const limit = Number.isFinite(parsed)
    ? Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(parsed)))
    : DEFAULT_SEARCH_LIMIT;
  return { q: normalize(params.get('q') || ''), limit };
}

/**
 * Archive-wide artist search for the origin editor. Runs inside the analytics
 * calculator (worker for file-backed archives), which is rebuilt on every
 * revision, so the per-filter index never outlives the data it was built from.
 */
export function createOriginArtistSearch(db: Database, analytics: Analytics) {
  const indexes = new Map<string, IndexedOriginArtist[]>();
  function index(filters: Filters) {
    const filterKey = JSON.stringify(filters);
    const cached = indexes.get(filterKey);
    if (cached) return cached;
    const data = analytics.exploreData(filters);
    const groupMembers = new Map(
      exportArtistSettings(db).artist_groups.map((group) => [
        group.key,
        group.members,
      ]),
    );
    const aggregated = new Map<
      string,
      { key: string; name: string; count: number; ms: number }
    >();
    for (const row of data.rows) {
      if (row.content_type !== 'music') continue;
      const artist = data.resolveArtist(row);
      let entry = aggregated.get(artist.key);
      if (!entry) {
        entry = { key: artist.key, name: artist.name, count: 0, ms: 0 };
        aggregated.set(artist.key, entry);
      }
      entry.count++;
      if (row.ms_played !== null) entry.ms += row.ms_played;
    }
    const indexed = [...aggregated.values()]
      .sort(
        (a, b) =>
          b.count - a.count || b.ms - a.ms || a.key.localeCompare(b.key),
      )
      .map((item, position) => {
        const members = groupMembers.get(item.key);
        return {
          ...item,
          rank: position + 1,
          searchText: members?.length
            ? `${normalize(item.name)} ${members.join(' ')}`
            : normalize(item.name),
        };
      });
    if (indexes.size >= MAX_INDEXED_FILTERS)
      indexes.delete(indexes.keys().next().value!);
    indexes.set(filterKey, indexed);
    return indexed;
  }
  return (
    filters: Filters,
    { q, limit }: ReturnType<typeof originArtistSelection>,
  ): OriginArtistSearchResponse => {
    const indexed = index({ ...filters, content: 'music' });
    const matches = q
      ? indexed.filter((item) => item.searchText.includes(q))
      : indexed;
    const page = matches.slice(0, limit);
    const originsByKey = new Map(
      listArtistOrigins(db).map((origin) => [origin.artist_key, origin]),
    );
    return {
      total: matches.length,
      archive_total: indexed.length,
      artists: page.map((item) => {
        const origin = originsByKey.get(item.key);
        return {
          key: item.key,
          name: item.name,
          count: item.count,
          ms: item.ms,
          rank: item.rank,
          ...(origin ? { origin } : {}),
        };
      }),
    };
  };
}

export function listArtistOrigins(db: Database): ArtistOrigin[] {
  return db
    .query<{ data: string }, []>(
      'SELECT data FROM artist_origins ORDER BY artist_key',
    )
    .all()
    .map((r) => JSON.parse(r.data));
}
function validate(input: unknown, restoring = false): ArtistOrigin {
  if (!input || typeof input !== 'object')
    throw new Error('Artist origin must be an object.');
  const v = input as Record<string, unknown>;
  if (
    typeof v.artist_key !== 'string' ||
    !v.artist_key.trim() ||
    v.artist_key.length > 300 ||
    [...v.artist_key].some((character) => character.charCodeAt(0) < 32)
  )
    throw new Error('Invalid artist identity.');
  if (
    !Array.isArray(v.countries) ||
    v.countries.length < 1 ||
    v.countries.length > 10 ||
    v.countries.some((c) => typeof c !== 'string' || !countries.has(c)) ||
    new Set(v.countries).size !== v.countries.length
  )
    throw new Error('Use one to ten distinct ISO country codes.');
  if (
    !['birthplace', 'formation', 'origin', 'associated country'].includes(
      String(v.meaning),
    )
  )
    throw new Error('Specify what this country means.');
  if (typeof v.source_url !== 'string' || v.source_url.length > 2000)
    throw new Error('Provide a source URL.');
  let url: URL;
  try {
    url = new URL(v.source_url);
  } catch {
    throw new Error('Provide a valid source URL.');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('Source must be an HTTP or HTTPS URL without credentials.');
  if (typeof v.note !== 'string' || v.note.length > 2000)
    throw new Error('Origin note is too long.');
  if (
    restoring &&
    (typeof v.updated_at !== 'string' ||
      !Number.isFinite(Date.parse(v.updated_at)))
  )
    throw new Error('Invalid origin timestamp.');
  return {
    artist_key: v.artist_key,
    countries: v.countries.toSorted(),
    meaning: v.meaning as ArtistOrigin['meaning'],
    source_url: url.href,
    note: v.note,
    updated_at: restoring ? String(v.updated_at) : new Date().toISOString(),
  };
}
export function saveArtistOrigin(db: Database, input: unknown) {
  const origin = validate(input);
  return db.transaction(() => {
    db.query(
      'INSERT INTO artist_origins VALUES (?,?) ON CONFLICT(artist_key) DO UPDATE SET data=excluded.data',
    ).run(origin.artist_key, JSON.stringify(origin));
    bumpStoriesRevision(db);
    return origin;
  })();
}
export function deleteArtistOrigin(db: Database, key: unknown) {
  if (typeof key !== 'string') throw new Error('Invalid artist identity.');
  return db.transaction(() => {
    const deleted =
      db.query('DELETE FROM artist_origins WHERE artist_key=?').run(key)
        .changes > 0;
    if (deleted) bumpStoriesRevision(db);
    return deleted;
  })();
}
export function restoreArtistOrigins(db: Database, input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid origins backup.');
  const seen = new Set<string>();
  let added = 0;
  for (const item of input) {
    const origin = validate(item, true);
    if (seen.has(origin.artist_key))
      throw new Error('Duplicate artist origin.');
    seen.add(origin.artist_key);
    const prior = db
      .query<{ data: string }, [string]>(
        'SELECT data FROM artist_origins WHERE artist_key=?',
      )
      .get(origin.artist_key);
    if (prior) {
      if (prior.data !== JSON.stringify(origin))
        throw new Error('Artist origin conflicts with this archive.');
    } else {
      db.query('INSERT INTO artist_origins VALUES (?,?)').run(
        origin.artist_key,
        JSON.stringify(origin),
      );
      added++;
    }
  }
  return added;
}
