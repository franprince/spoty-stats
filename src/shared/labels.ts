import type { ArchiveExportSource } from './archive-export';
import type { ImportStage } from './import-jobs';
import type {
  CatalogField,
  CatalogKind,
  CatalogSource,
  ContentType,
  Observation,
  Source,
} from './types';

function assertNever(value: never): never {
  throw new Error(`Unhandled label value: ${String(value)}`);
}

export const sourceLabels = {
  extended: 'Extended export',
  standard: 'Standard export',
  recent: 'Spotify recent plays',
} as const satisfies Record<Source, string>;

export function formatSource(source: Source): string {
  switch (source) {
    case 'extended':
    case 'standard':
    case 'recent':
      return sourceLabels[source];
    default:
      return assertNever(source);
  }
}

export function formatSourceOrFallback(source: string): string {
  if (source in sourceLabels) return sourceLabels[source as Source];
  return source;
}

export const exportSourceLabels = {
  all: 'All sources',
  ...sourceLabels,
} as const satisfies Record<ArchiveExportSource, string>;

export function formatExportSource(source: ArchiveExportSource): string {
  switch (source) {
    case 'all':
    case 'extended':
    case 'standard':
    case 'recent':
      return exportSourceLabels[source];
    default:
      return assertNever(source);
  }
}

export const contentTypeLabels = {
  music: 'Music',
  podcast: 'Podcast',
  audiobook: 'Audiobook',
  unknown: 'Unknown',
} as const satisfies Record<ContentType, string>;

export function formatContentType(contentType: ContentType): string {
  switch (contentType) {
    case 'music':
    case 'podcast':
    case 'audiobook':
    case 'unknown':
      return contentTypeLabels[contentType];
    default:
      return assertNever(contentType);
  }
}

export const catalogSourceLabels = {
  'owner-selection': 'Selected by you',
  'legacy-cache': 'Previous Spotify cache',
  'spotify-oembed': 'Spotify embed lookup',
  'spotify-api': 'Spotify catalog',
  'recent-api': 'Spotify recent plays',
} as const satisfies Record<CatalogSource, string>;

export function formatCatalogSource(source: CatalogSource): string {
  switch (source) {
    case 'owner-selection':
    case 'legacy-cache':
    case 'spotify-oembed':
    case 'spotify-api':
    case 'recent-api':
      return catalogSourceLabels[source];
    default:
      return assertNever(source);
  }
}

export const catalogFieldStatusLabels = {
  supplied: 'Saved',
  absent: 'Not available',
  stale: 'May be outdated',
} as const satisfies Record<CatalogField['status'], string>;

export function formatCatalogFieldStatus(
  status: CatalogField['status'],
): string {
  switch (status) {
    case 'supplied':
    case 'absent':
    case 'stale':
      return catalogFieldStatusLabels[status];
    default:
      return assertNever(status);
  }
}

export const timestampKindLabels = {
  end: 'Finished at',
  reported: 'Recorded by Spotify',
} as const satisfies Record<Observation['timestamp_kind'], string>;

export function formatTimestampKind(
  kind: Observation['timestamp_kind'],
): string {
  switch (kind) {
    case 'end':
    case 'reported':
      return timestampKindLabels[kind];
    default:
      return assertNever(kind);
  }
}

export const precisionLabels = {
  minute: 'Nearest minute',
  second: 'Nearest second',
  millisecond: 'Exact timestamp',
} as const satisfies Record<Observation['precision'], string>;

export function formatPrecision(precision: Observation['precision']): string {
  switch (precision) {
    case 'minute':
    case 'second':
    case 'millisecond':
      return precisionLabels[precision];
    default:
      return assertNever(precision);
  }
}

export const importStageLabels = {
  uploading: 'Uploading file',
  queued: 'Waiting in queue',
  parsing: 'Reading file',
  validating: 'Checking entries',
  importing: 'Saving listens',
  reconciling: 'Merging duplicates',
  complete: 'Import complete',
  failed: 'Import failed',
  interrupted: 'Import interrupted',
} as const satisfies Record<ImportStage, string>;

export const importStageOrder: readonly ImportStage[] = [
  'uploading',
  'queued',
  'parsing',
  'validating',
  'importing',
  'reconciling',
  'complete',
  'failed',
  'interrupted',
];

export function formatImportStage(stage: ImportStage): string {
  switch (stage) {
    case 'uploading':
    case 'queued':
    case 'parsing':
    case 'validating':
    case 'importing':
    case 'reconciling':
    case 'complete':
    case 'failed':
    case 'interrupted':
      return importStageLabels[stage];
    default:
      return assertNever(stage);
  }
}

export const entityDetailsHeadings = {
  track: 'Track details',
  artist: 'Artist details',
  album: 'Album details',
} as const satisfies Record<CatalogKind, string>;

export function formatEntityDetailsHeading(kind: CatalogKind): string {
  switch (kind) {
    case 'track':
    case 'artist':
    case 'album':
      return entityDetailsHeadings[kind];
    default:
      return assertNever(kind);
  }
}
