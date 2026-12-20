import type { Database } from 'bun:sqlite';
import { isRecord } from '../../shared/guards';
import type { CatalogItem, CatalogKind } from '../../shared/types';
import { mergeCatalog } from './storage';
import { safeImage, str, validId } from './validation';

/** Project only catalog fields, without copying account state or rewriting listening observations. */
export function ingestSpotifyCatalog(
  db: Database,
  kind: CatalogKind,
  input: unknown,
  source: 'spotify-api' | 'recent-api' = 'spotify-api',
): number {
  if (!isRecord(input) || !validId(input.id) || !str(input.name)) return 0;
  const artists = Array.isArray(input.artists)
    ? input.artists
        .filter(isRecord)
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
        .filter(isRecord)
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
  if (isRecord(input.external_ids) && 'isrc' in input.external_ids)
    patch.isrc = str(input.external_ids.isrc) || null;
  if (kind === 'track' && isRecord(input.album)) {
    patch.album = str(input.album.name) || null;
    patch.album_id = validId(input.album.id) ? input.album.id : null;
    if (Array.isArray(input.album.images))
      patch.image =
        input.album.images
          .filter(isRecord)
          .map((i) => safeImage(i.url))
          .find(Boolean) ?? null;
    for (const key of ['release_date', 'release_date_precision'] as const)
      if (key in input.album) Object.assign(patch, { [key]: input.album[key] });
  }
  return db.transaction(() => {
    let changed = mergeCatalog(db, kind, input.id as string, patch, source);
    if (kind === 'track' && isRecord(input.album))
      changed += ingestSpotifyCatalog(db, 'album', input.album, source);
    return changed;
  })();
}
