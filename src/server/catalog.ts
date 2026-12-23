/** Public catalog API; metadata remains separate from listening observations. */
export { isImageHidden, safeImage, validId } from './catalog/validation';
export {
  catalogStats,
  displayCatalog,
  exportCatalog,
  getCatalog,
  mergeCatalog,
  restoreCatalog,
  slimCatalog,
} from './catalog/storage';
export { setImageOverride } from './catalog/artwork';
export { ingestSpotifyCatalog } from './catalog/spotify';
export { importLegacyCatalog } from './catalog/legacy';
export {
  exportAssociations,
  restoreAssociations,
} from './catalog/associations';
export {
  createCatalog,
  type CatalogSnapshot,
  type TrackArtworkIndex,
} from './catalog/lookup';
