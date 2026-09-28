import type { Database } from 'bun:sqlite';
import type { ArtistOrigin } from '../shared/listening-stories';
import { bumpRevision } from './database';
import { ISO_COUNTRIES as countries } from '../shared/countries';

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
