import { Database } from 'bun:sqlite';
import type { CatalogItem } from '../../shared/types';
import { catalogStats, mergeCatalog } from './storage';
import { safeImage, str, validId } from './validation';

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
