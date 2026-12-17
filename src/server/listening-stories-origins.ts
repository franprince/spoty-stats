import type { Database } from 'bun:sqlite';
import type {
  ArtistOrigin,
  OriginArtistSearchResponse,
} from '../shared/listening-stories';
import { bumpRevision, readState } from './database';
import { ISO_COUNTRIES as countries } from '../shared/countries';
import { createAnalytics, parseFilters } from './analytics';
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

type OriginArtistCache = {
  analytics: ReturnType<typeof createAnalytics>;
  revision: number;
  byFilter: Map<string, IndexedOriginArtist[]>;
};

const originArtistCaches = new WeakMap<Database, OriginArtistCache>();
const MAX_CACHED_FILTERS = 8;

function getOriginArtistCache(db: Database): OriginArtistCache {
  let entry = originArtistCaches.get(db);
  if (!entry) {
    entry = {
      analytics: createAnalytics(db),
      revision: -1,
      byFilter: new Map(),
    };
    originArtistCaches.set(db, entry);
  }
  return entry;
}

function clampLimit(raw: string | null): number {
  if (raw === null || raw.trim() === '') return 50;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 50;
  return Math.min(100, Math.max(1, Math.floor(parsed)));
}

export function searchOriginArtists(
  db: Database,
  params: URLSearchParams,
): OriginArtistSearchResponse {
  const filters = { ...parseFilters(params), content: 'music' as const };
  const query = normalize(params.get('q') || '');
  const limit = clampLimit(params.get('limit'));
  const cache = getOriginArtistCache(db);
  const revision = Number(readState(db, 'revision'));
  if (cache.revision !== revision) {
    cache.byFilter.clear();
    cache.revision = revision;
  }
  const filterKey = JSON.stringify(filters);
  let indexed = cache.byFilter.get(filterKey);
  if (!indexed) {
    const data = cache.analytics.exploreData(filters);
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
    const sorted = [...aggregated.values()].sort(
      (a, b) => b.count - a.count || b.ms - a.ms || a.key.localeCompare(b.key),
    );
    indexed = sorted.map((item, index) => {
      const members = groupMembers.get(item.key);
      const searchText = members?.length
        ? `${normalize(item.name)} ${members.join(' ')}`
        : normalize(item.name);
      return {
        ...item,
        rank: index + 1,
        searchText,
      };
    });
    if (cache.byFilter.size >= MAX_CACHED_FILTERS) {
      const oldest = cache.byFilter.keys().next().value;
      if (oldest !== undefined) cache.byFilter.delete(oldest);
    }
    cache.byFilter.set(filterKey, indexed);
  }
  const originsByKey = new Map(
    listArtistOrigins(db).map((origin) => [origin.artist_key, origin]),
  );
  const matches = query
    ? indexed.filter((item) => item.searchText.includes(query))
    : indexed;
  return {
    total: matches.length,
    archive_total: indexed.length,
    artists: matches.slice(0, limit).map((item) => {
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
    countries: [...v.countries].sort(),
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
    bumpRevision(db);
    return origin;
  })();
}
export function deleteArtistOrigin(db: Database, key: unknown) {
  if (typeof key !== 'string') throw new Error('Invalid artist identity.');
  return db.transaction(() => {
    const deleted =
      db.query('DELETE FROM artist_origins WHERE artist_key=?').run(key)
        .changes > 0;
    if (deleted) bumpRevision(db);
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
