import { describe, expect, it } from 'vitest';
import {
  catalogFieldStatusLabels,
  catalogSourceLabels,
  contentTypeLabels,
  entityDetailsHeadings,
  exportSourceLabels,
  formatCatalogFieldStatus,
  formatCatalogSource,
  formatContentType,
  formatEntityDetailsHeading,
  formatExportSource,
  formatImportStage,
  formatPrecision,
  formatSource,
  formatSourceOrFallback,
  formatTimestampKind,
  importStageLabels,
  importStageOrder,
  precisionLabels,
  sourceLabels,
  timestampKindLabels,
} from '../../src/shared/labels';
import type { ArchiveExportSource } from '../../src/shared/archive-export';
import type { ImportStage } from '../../src/shared/import-jobs';
import type {
  CatalogField,
  CatalogKind,
  CatalogSource,
  ContentType,
  Observation,
  Source,
} from '../../src/shared/types';

describe('centralized plain-language label formatters', () => {
  it('formats every Source variant without raw enum strings', () => {
    const sources: Source[] = ['extended', 'standard', 'recent'];
    expect(sources.map(formatSource)).toEqual([
      'Extended export',
      'Standard export',
      'Spotify recent plays',
    ]);
    for (const source of sources) {
      expect(formatSource(source)).toBe(sourceLabels[source]);
      expect(formatSource(source)).not.toBe(source);
    }
    expect(formatSourceOrFallback('extended')).toBe('Extended export');
    expect(formatSourceOrFallback('custom-source')).toBe('custom-source');
  });

  it('formats every ArchiveExportSource variant', () => {
    const sources: ArchiveExportSource[] = [
      'all',
      'extended',
      'standard',
      'recent',
    ];
    expect(sources.map(formatExportSource)).toEqual([
      'All sources',
      'Extended export',
      'Standard export',
      'Spotify recent plays',
    ]);
    for (const source of sources) {
      expect(formatExportSource(source)).toBe(exportSourceLabels[source]);
    }
  });

  it('formats every ContentType variant', () => {
    const types: ContentType[] = ['music', 'podcast', 'audiobook', 'unknown'];
    expect(types.map(formatContentType)).toEqual([
      'Music',
      'Podcast',
      'Audiobook',
      'Unknown',
    ]);
    for (const type of types) {
      expect(formatContentType(type)).toBe(contentTypeLabels[type]);
    }
  });

  it('formats every CatalogSource variant without raw enum strings', () => {
    const sources: CatalogSource[] = [
      'owner-selection',
      'legacy-cache',
      'spotify-oembed',
      'spotify-api',
      'recent-api',
    ];
    expect(sources.map(formatCatalogSource)).toEqual([
      'Selected by you',
      'Previous Spotify cache',
      'Spotify embed lookup',
      'Spotify catalog',
      'Spotify recent plays',
    ]);
    for (const source of sources) {
      expect(formatCatalogSource(source)).toBe(catalogSourceLabels[source]);
      expect(formatCatalogSource(source)).not.toBe(source);
    }
  });

  it('formats every CatalogField status variant without raw enum strings', () => {
    const statuses: CatalogField['status'][] = ['supplied', 'absent', 'stale'];
    expect(statuses.map(formatCatalogFieldStatus)).toEqual([
      'Saved',
      'Not available',
      'May be outdated',
    ]);
    for (const status of statuses) {
      expect(formatCatalogFieldStatus(status)).toBe(
        catalogFieldStatusLabels[status],
      );
      expect(formatCatalogFieldStatus(status)).not.toBe(status);
    }
  });

  it('formats every Observation timestamp_kind and precision variant', () => {
    const kinds: Observation['timestamp_kind'][] = ['end', 'reported'];
    expect(kinds.map(formatTimestampKind)).toEqual([
      'Finished at',
      'Recorded by Spotify',
    ]);
    for (const kind of kinds) {
      expect(formatTimestampKind(kind)).toBe(timestampKindLabels[kind]);
    }

    const precisions: Observation['precision'][] = [
      'minute',
      'second',
      'millisecond',
    ];
    expect(precisions.map(formatPrecision)).toEqual([
      'Nearest minute',
      'Nearest second',
      'Exact timestamp',
    ]);
    for (const precision of precisions) {
      expect(formatPrecision(precision)).toBe(precisionLabels[precision]);
    }
  });

  it('formats every ImportStage variant and preserves stage order', () => {
    const stages: ImportStage[] = [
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
    expect(importStageOrder).toEqual(stages);
    expect(stages.map(formatImportStage)).toEqual([
      'Uploading file',
      'Waiting in queue',
      'Reading file',
      'Checking entries',
      'Saving listens',
      'Merging duplicates',
      'Import complete',
      'Import failed',
      'Import interrupted',
    ]);
    for (const stage of stages) {
      expect(formatImportStage(stage)).toBe(importStageLabels[stage]);
    }
  });

  it('formats every CatalogKind entity details heading', () => {
    const kinds: CatalogKind[] = ['track', 'artist', 'album'];
    expect(kinds.map(formatEntityDetailsHeading)).toEqual([
      'Track details',
      'Artist details',
      'Album details',
    ]);
    for (const kind of kinds) {
      expect(formatEntityDetailsHeading(kind)).toBe(
        entityDetailsHeadings[kind],
      );
    }
  });
});
