import { afterEach, describe, expect, test } from 'bun:test';
import {
  bumpRevision,
  readArchiveCatalogStamp,
  createObservationContextWriter,
  readRevisionState,
  writeState,
} from '../../src/server/database';
import {
  insertObservations,
  parseObservation,
} from '../../src/server/importer/observations';
import { readStamp } from '../../src/server/analytics-cache/request';
import { getCoverage } from '../../src/server/analytics/coverage';
import { readBackupMarker } from '../../src/server/backups/marker';
import { catalogStats } from '../../src/server/catalog/storage';
import { createMetadata } from '../../src/server/metadata';
import { createSpotify } from '../../src/server/spotify';
import { closeDatabases, memory as database } from './fixtures/database';

afterEach(closeDatabases);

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

describe('createObservationContextWriter', () => {
  test('packs labels with empty-string fallbacks, replaces existing rows, and caches full-batch statements', () => {
    const db = database();
    const obs = Array.from({ length: 5 }, (_, i) =>
      parseObservation(
        {
          ts: `2026-01-0${i + 1}T10:00:00Z`,
          ms_played: 180000,
          master_metadata_track_name: `Song ${i}`,
          master_metadata_album_artist_name: `Artist ${i}`,
          platform: `Platform ${i}`,
          shuffle: i % 2 === 0,
          offline: false,
          reason_start: 'clickrow',
          reason_end: 'trackdone',
          conn_country: 'US',
        },
        'extended',
      ),
    );
    expect(insertObservations(db, obs)).toBe(obs.length);

    // Single-row write replaces existing row and fills missing labels with ''.
    const singleWriter = createObservationContextWriter(db);
    singleWriter.add(obs[0].id, ['iOS', 'Yes']);
    expect(singleWriter.flush()).toBe(1);
    expect(
      db
        .query(
          'SELECT platform, shuffle, offline, reason_start, reason_end, country FROM observation_context WHERE observation_id=?',
        )
        .get(obs[0].id),
    ).toEqual({
      platform: 'iOS',
      shuffle: 'Yes',
      offline: '',
      reason_start: '',
      reason_end: '',
      country: '',
    });

    // Batch writer buffers, reuses full-batch prepared statement, flushes remainder, and returns total count.
    const originalQuery = db.query.bind(db);
    let preparedFullBatches = 0;
    let preparedPartialBatches = 0;
    db.query = ((sql: string, ...args: unknown[]) => {
      if (sql.startsWith('INSERT OR REPLACE INTO observation_context')) {
        const rows = sql.split('VALUES ')[1].split('),(').length;
        if (rows === 2) preparedFullBatches++;
        else preparedPartialBatches++;
      }
      return originalQuery(sql, ...(args as []));
    }) as typeof db.query;

    try {
      const writer = createObservationContextWriter(db, 2);
      expect(writer.flush()).toBe(0);
      for (let i = 0; i < obs.length; i++) {
        writer.add(obs[i].id, [`P${i}`, 'No', 'Yes', 'playbtn', 'fwdbtn']);
      }
      expect(writer.flush()).toBe(5);
      // Repeated flush with empty buffer is a no-op returning cumulative count.
      expect(writer.flush()).toBe(5);
    } finally {
      db.query = originalQuery;
    }

    // 5 rows with batchSize=2 => two full batches (1 cached stmt) + 1 partial batch.
    expect(preparedFullBatches).toBe(1);
    expect(preparedPartialBatches).toBe(1);
    expect(
      db
        .query(
          'SELECT platform, shuffle, offline, reason_start, reason_end, country FROM observation_context WHERE observation_id=?',
        )
        .get(obs[4].id),
    ).toEqual({
      platform: 'P4',
      shuffle: 'No',
      offline: 'Yes',
      reason_start: 'playbtn',
      reason_end: 'fwdbtn',
      country: '',
    });
  });
});
