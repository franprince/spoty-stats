import type { ArchiveExportSource } from './archive-export';
import type { ImportStage } from './import-jobs';
import type {
  CatalogField,
  CatalogSource,
  ContentType,
  Observation,
  Source,
} from './types';

/**
 * Reads a label from a map that `satisfies Record<Enum, string>`, so a new
 * enum member without a label fails to compile. At run time the value comes
 * from the server, and an older or newer archive can carry one this client
 * does not know: that value is shown as it is rather than thrown, so one odd
 * row never takes a section (or the server render) down.
 */
function label<K extends string>(labels: Record<K, string>, value: K): string {
  return Object.hasOwn(labels, value) ? labels[value] : String(value ?? '');
}

const whole = new Intl.NumberFormat();

/**
 * "1 observation", "0 observations", "1,204 observations". The noun agrees
 * with the number as shown, so 0.96 shown as "1" with one decimal reads
 * "1 allocated event".
 */
export function counted(
  count: number,
  one: string,
  many = `${one}s`,
  format: Intl.NumberFormat = whole,
): string {
  const digits = format.resolvedOptions().maximumFractionDigits ?? 3;
  const shown = Number(count.toFixed(digits));
  return `${format.format(count)} ${shown === 1 ? one : many}`;
}

export const sourceLabels = {
  extended: 'Extended history',
  standard: 'Standard history',
  recent: 'Recent activity',
} as const satisfies Record<Source, string>;

export const formatSource = (source: Source) => label(sourceLabels, source);

export const exportSourceLabels = {
  recent: 'Recent activity (Spotify API)',
  all: 'All sources',
  standard: 'Standard history',
  extended: 'Extended history',
} as const satisfies Record<ArchiveExportSource, string>;

export const formatExportSource = (source: ArchiveExportSource) =>
  label(exportSourceLabels, source);

export const contentTypeLabels = {
  music: 'Music',
  podcast: 'Podcast',
  audiobook: 'Audiobook',
  unknown: 'Unknown',
} as const satisfies Record<ContentType, string>;

export const formatContentType = (contentType: ContentType) =>
  label(contentTypeLabels, contentType);

export const catalogSourceLabels = {
  'owner-selection': 'Selected by you',
  'legacy-cache': 'Previous Spotify cache',
  'spotify-oembed': 'Spotify oEmbed',
  'spotify-api': 'Spotify API',
  'recent-api': 'Recent activity',
} as const satisfies Record<CatalogSource, string>;

export const formatCatalogSource = (source: CatalogSource) =>
  label(catalogSourceLabels, source);

export const catalogFieldStatusLabels = {
  supplied: 'Supplied',
  absent: 'Missing',
  stale: 'Stale',
} as const satisfies Record<CatalogField['status'], string>;

export const formatCatalogFieldStatus = (status: CatalogField['status']) =>
  label(catalogFieldStatusLabels, status);

export const timestampKindLabels = {
  end: 'Ended',
  reported: 'Reported',
} as const satisfies Record<Observation['timestamp_kind'], string>;

export const formatTimestampKind = (kind: Observation['timestamp_kind']) =>
  label(timestampKindLabels, kind);

export const precisionLabels = {
  minute: 'minute precision',
  second: 'second precision',
  millisecond: 'millisecond precision',
} as const satisfies Record<Observation['precision'], string>;

export const formatPrecision = (precision: Observation['precision']) =>
  label(precisionLabels, precision);

/** In the order an import moves through them. */
export const importStageLabels = {
  uploading: 'Uploading to the server',
  queued: 'Queued on the server',
  parsing: 'Parsing JSON on the server',
  validating: 'Validating records',
  importing: 'Importing records',
  reconciling: 'Reconciling observations',
  complete: 'Import complete',
  failed: 'Import failed',
  interrupted: 'Import interrupted',
} as const satisfies Record<ImportStage, string>;

export const importStageOrder = Object.keys(
  importStageLabels,
) as readonly ImportStage[];

export const formatImportStage = (stage: ImportStage) =>
  label(importStageLabels, stage);
