import type { Database } from 'bun:sqlite';
import type { CatalogKind } from '../../shared/types';
import { bumpCatalogRevision, getCatalog, mergeCatalog } from './storage';
import { createCatalog } from './lookup';
import { safeImage, validId } from './validation';

export function setImageOverride(
  db: Database,
  kind: CatalogKind,
  id: string,
  image: unknown,
  remove = false,
  catalog?: Pick<ReturnType<typeof createCatalog>, 'artistById'>,
) {
  if (!['track', 'artist', 'album'].includes(kind) || !validId(id))
    throw new Error('Invalid Spotify identity.');
  if (!remove && typeof image === 'string' && !image.trim())
    throw new Error(
      'Enter a supported HTTPS Spotify image URL, or send null to hide artwork.',
    );
  if (!remove && image !== null && !safeImage(image))
    throw new Error('Use a supported HTTPS Spotify image URL.');
  return db.transaction(() => {
    let item = getCatalog(db, kind, id);
    if (!item && kind === 'artist') {
      const identity = (catalog ?? createCatalog(db)).artistById(id);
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
    const nextRev = bumpCatalogRevision(db);
    db.query(
      'UPDATE catalog SET data_json=?, updated_rev=? WHERE kind=? AND id=?',
    ).run(JSON.stringify(item), nextRev, kind, id);
  })();
}
