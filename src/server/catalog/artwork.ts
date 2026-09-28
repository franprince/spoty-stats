import type { Database } from 'bun:sqlite';
import type { CatalogKind } from '../../shared/types';
import { getCatalog, mergeCatalog } from './storage';
import { createCatalog } from './lookup';
import { safeImage, validId } from './validation';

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
  return db.transaction(() => {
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
  })();
}
