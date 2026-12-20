import type { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  bumpRevision,
  openDatabase,
  readArchiveCatalogStamp,
  readRevisionState,
  writeState,
} from '../../src/server/database';
import { readStamp } from '../../src/server/analytics-cache/request';
import { getCoverage } from '../../src/server/analytics/coverage';
import { readBackupMarker } from '../../src/server/backups/marker';
import { catalogStats } from '../../src/server/catalog/storage';
import { createMetadata } from '../../src/server/metadata';
import { createSpotify } from '../../src/server/spotify';

const dbs: Database[] = [];
const database = () => {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
};

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

describe('readRevisionState', () => {
  test('returns all four seeded revision and lineage keys and reflects updates', () => {
    const db = database();
    const initial = readRevisionState(db);

    expect(initial.revision).toBe('0');
    expect(initial.catalog_revision).toBe('0');
    expect(initial.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(initial.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);

    bumpRevision(db);
    writeState(db, 'catalog_revision', '3');
    const updated = readRevisionState(db);

    expect(updated.revision).toBe('1');
    expect(updated.catalog_revision).toBe('3');
    expect(updated.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.revision_lineage).not.toBe(initial.revision_lineage);
    expect(updated.catalog_lineage).not.toBe(initial.catalog_lineage);
  });

  test('omits missing keys without coercing absent rows', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage')",
    );
    expect(readRevisionState(db)).toEqual({
      revision: '0',
      catalog_revision: '0',
    });

    db.run("DELETE FROM state WHERE key IN ('revision','catalog_revision')");
    expect(readRevisionState(db)).toEqual({});
  });

  test('preserves caller-specific missing-key semantics across stamp readers', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage')",
    );

    const stampWithoutLineages = readStamp(db);
    expect(stampWithoutLineages).toEqual({
      revision: 0,
      catalog_revision: 0,
      revision_lineage: undefined,
      catalog_lineage: undefined,
    });

    const markerWithoutLineages = readBackupMarker(db);
    expect(markerWithoutLineages.revision).toBe(0);
    expect(JSON.parse(markerWithoutLineages.marker)).toEqual([
      0,
      null,
      0,
      null,
      0,
      '',
    ]);

    db.run("DELETE FROM state WHERE key IN ('revision','catalog_revision')");

    const stampMissingAll = readStamp(db);
    expect(Number.isNaN(stampMissingAll.revision)).toBe(true);
    expect(Number.isNaN(stampMissingAll.catalog_revision)).toBe(true);
    expect(stampMissingAll.revision_lineage).toBeUndefined();
    expect(stampMissingAll.catalog_lineage).toBeUndefined();

    expect(() => readBackupMarker(db)).toThrow(
      'The archive revision is unreadable.',
    );

    expect(getCoverage(db).revision).toBe(0);
    expect(catalogStats(db)).toEqual({ entities: [] });

    const metadata = createMetadata(db, createSpotify(db, {}));
    expect(metadata.status().coverage).toEqual({
      tracks: 0,
      events: null,
      tracks_with_artwork: null,
      events_with_artwork: null,
    });
  });

  test('readArchiveCatalogStamp formats revision and catalog_revision including missing keys', () => {
    const db = database();
    expect(readArchiveCatalogStamp(db)).toBe('0:0');

    bumpRevision(db);
    writeState(db, 'catalog_revision', '4');
    expect(readArchiveCatalogStamp(db)).toBe('1:4');

    db.run("DELETE FROM state WHERE key='revision'");
    expect(readArchiveCatalogStamp(db)).toBe(':4');

    writeState(db, 'revision', '2');
    db.run("DELETE FROM state WHERE key='catalog_revision'");
    expect(readArchiveCatalogStamp(db)).toBe('2:');

    db.run("DELETE FROM state WHERE key='revision'");
    expect(readArchiveCatalogStamp(db)).toBe(':');
  });
});
