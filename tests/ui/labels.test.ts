// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  counted,
  formatCatalogFieldStatus,
  formatCatalogSource,
  formatContentType,
  formatExportSource,
  formatImportStage,
  formatPrecision,
  formatSource,
  formatTimestampKind,
  importStageOrder,
} from '../../src/shared/labels';
import type { ArchiveExportSource } from '../../src/shared/archive-export';
import type { ImportStage } from '../../src/shared/import-jobs';
import type {
  CatalogField,
  CatalogSource,
  ContentType,
  Observation,
  Source,
} from '../../src/shared/types';

describe('label formatters', () => {
  it('names every known value', () => {
    expect(
      (['extended', 'standard', 'recent'] as Source[]).map(formatSource),
    ).toEqual(['Extended history', 'Standard history', 'Recent activity']);
    expect(
      (['recent', 'all', 'standard', 'extended'] as ArchiveExportSource[]).map(
        formatExportSource,
      ),
    ).toEqual([
      'Recent activity (Spotify API)',
      'All sources',
      'Standard history',
      'Extended history',
    ]);
    expect(
      (['music', 'podcast', 'audiobook', 'unknown'] as ContentType[]).map(
        formatContentType,
      ),
    ).toEqual(['Music', 'Podcast', 'Audiobook', 'Unknown']);
    expect(
      (
        [
          'owner-selection',
          'legacy-cache',
          'spotify-oembed',
          'spotify-api',
          'recent-api',
        ] as CatalogSource[]
      ).map(formatCatalogSource),
    ).toEqual([
      'Selected by you',
      'Previous Spotify cache',
      'Spotify oEmbed',
      'Spotify API',
      'Recent activity',
    ]);
    expect(
      (['supplied', 'absent', 'stale'] as CatalogField['status'][]).map(
        formatCatalogFieldStatus,
      ),
    ).toEqual(['Supplied', 'Missing', 'Stale']);
    expect(
      (['end', 'reported'] as Observation['timestamp_kind'][]).map(
        formatTimestampKind,
      ),
    ).toEqual(['Ended', 'Reported']);
    expect(
      (['minute', 'second', 'millisecond'] as Observation['precision'][]).map(
        formatPrecision,
      ),
    ).toEqual([
      'minute precision',
      'second precision',
      'millisecond precision',
    ]);
    expect(importStageOrder.map(formatImportStage)).toEqual([
      'Uploading to the server',
      'Queued on the server',
      'Parsing JSON on the server',
      'Validating records',
      'Importing records',
      'Reconciling observations',
      'Import complete',
      'Import failed',
      'Import interrupted',
    ]);
  });

  it('shows an unknown value as it is instead of throwing', () => {
    // Older or newer archives can carry values this client was built without.
    const unknown = <T>(value: string) => value as unknown as T;
    expect(formatSource(unknown<Source>('future-source'))).toBe(
      'future-source',
    );
    expect(formatExportSource(unknown<ArchiveExportSource>('cloud'))).toBe(
      'cloud',
    );
    expect(formatContentType(unknown<ContentType>('video'))).toBe('video');
    expect(formatCatalogSource(unknown<CatalogSource>('lastfm'))).toBe(
      'lastfm',
    );
    expect(
      formatCatalogFieldStatus(unknown<CatalogField['status']>('pending')),
    ).toBe('pending');
    expect(
      formatTimestampKind(unknown<Observation['timestamp_kind']>('start')),
    ).toBe('start');
    expect(formatPrecision(unknown<Observation['precision']>('day'))).toBe(
      'day',
    );
    expect(formatImportStage(unknown<ImportStage>('compacting'))).toBe(
      'compacting',
    );
    // Inherited object keys are not labels.
    expect(formatSource(unknown<Source>('toString'))).toBe('toString');
    expect(formatSource(unknown<Source>('constructor'))).toBe('constructor');
    expect(formatSource(unknown<Source>(undefined as never))).toBe('');
  });
});

describe('counted', () => {
  it('agrees the noun with one, zero and many', () => {
    expect(counted(1, 'observation')).toBe('1 observation');
    expect(counted(0, 'observation')).toBe('0 observations');
    expect(counted(2, 'rejected record')).toBe('2 rejected records');
    expect(counted(1204, 'event')).toBe(`${(1204).toLocaleString()} events`);
    expect(counted(1, 'person', 'people')).toBe('1 person');
    expect(counted(3, 'person', 'people')).toBe('3 people');
  });

  it('keeps whole counts whole and decimals only where asked for', () => {
    expect(counted(12, 'event')).toBe('12 events');
    const oneDecimal = new Intl.NumberFormat(undefined, {
      maximumFractionDigits: 1,
    });
    expect(counted(12.5, 'allocated event', undefined, oneDecimal)).toBe(
      `${(12.5).toLocaleString()} allocated events`,
    );
    // The noun follows the number as shown.
    expect(counted(0.96, 'allocated event', undefined, oneDecimal)).toBe(
      '1 allocated event',
    );
    expect(counted(1.04, 'allocated event', undefined, oneDecimal)).toBe(
      '1 allocated event',
    );
    expect(counted(1.06, 'allocated event', undefined, oneDecimal)).toBe(
      `${(1.1).toLocaleString()} allocated events`,
    );
  });
});
