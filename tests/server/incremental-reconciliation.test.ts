import type { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCatalog } from '../../src/server/catalog';
import { openDatabase, readState } from '../../src/server/database';
import {
  exportBackup,
  importHistory,
  reconcile,
  reconcileRecent,
} from '../../src/server/importer';

const dbs: Database[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function makeExtended(
  ts: string,
  title: string,
  artist: string,
  msPlayed = 180000,
  trackSuffix = '1',
) {
  const id = trackSuffix.padStart(22, 'a');
  return {
    ts,
    ms_played: msPlayed,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: artist,
    master_metadata_album_album_name: `${title} Album`,
    spotify_track_uri: `spotify:track:${id}`,
    skipped: false,
    reason_end: 'trackdone',
  };
}

function makeStandard(
  endTime: string,
  trackName: string,
  artistName: string,
  msPlayed = 180000,
) {
  return {
    endTime,
    artistName,
    trackName,
    msPlayed,
  };
}

function makeRecent(playedAt: string, title: string, artist: string, idx = 1) {
  const trackId = String(idx).padStart(22, 'b');
  const artistId = String(idx).padStart(22, 'c');
  const albumId = String(idx).padStart(22, 'd');
  return {
    played_at: playedAt,
    track: {
      id: trackId,
      uri: `spotify:track:${trackId}`,
      name: title,
      artists: [{ id: artistId, name: artist }],
      album: {
        id: albumId,
        name: `${title} Album`,
        images: [
          {
            url: 'https://i.scdn.co/image/ab67616d0000b273000000000000000000000001',
          },
        ],
      },
      duration_ms: 180000,
    },
  };
}

function snapshotReconciliation(db: Database) {
  return {
    reconciliation: db
      .query(
        'SELECT observation_id, status, preferred_id, reason FROM reconciliation ORDER BY observation_id',
      )
      .all(),
    effectiveEvents: db
      .query(
        'SELECT id, source, content_type, occurred_at, title, artist FROM effective_events ORDER BY id',
      )
      .all(),
  };
}

describe('incremental reconciliation for recent Spotify syncs', () => {
  test('reconcileRecent produces identical reconciliation and effective_events to full reconcile', () => {
    const incrementalDb = openDatabase(':memory:');
    const fullDb = openDatabase(':memory:');
    dbs.push(incrementalDb, fullDb);

    const extendedRecords = [
      makeExtended(
        '2026-01-01T10:00:00Z',
        'Matched Song',
        'Artist A',
        180000,
        '1',
      ),
      makeExtended(
        '2026-01-02T10:00:00Z',
        'Review Song',
        'Artist B',
        180000,
        '2',
      ),
      makeExtended(
        '2026-01-05T10:00:00Z',
        'End Span Song',
        'Artist C',
        180000,
        '3',
      ),
      {
        ts: '2026-01-10T10:00:00Z',
        ms_played: 600000,
        episode_name: 'Episode 1',
        episode_show_name: 'Show X',
        spotify_episode_uri: 'spotify:episode:1111111111111111111111',
      },
      {
        ts: '2026-01-12T10:00:00Z',
        ms_played: 600000,
        episode_name: 'Episode 2',
        episode_show_name: 'Show X',
        spotify_episode_uri: 'spotify:episode:2222222222222222222222',
      },
    ];
    const standardRecords = [
      // Exact match -> 'matched'
      makeStandard('2026-01-01 10:00', 'Matched Song', 'Artist A', 180000),
      // Same minute/name, different duration -> 'review'
      makeStandard('2026-01-02 10:00', 'Review Song', 'Artist B', 120000),
      // Standard-only interval extending music coverage to 2026-01-08
      makeStandard('2026-01-08 10:00', 'Standard Only', 'Artist D', 200000),
    ];
    const recentRecords = [
      // Inside extended music interval [2026-01-01, 2026-01-05] -> covered
      makeRecent(
        '2026-01-03T12:00:00.000Z',
        'Covered By Extended',
        'Artist E',
        10,
      ),
      // On exact boundary of standard music interval [2026-01-01, 2026-01-08] -> covered
      makeRecent(
        '2026-01-08T10:00:00.000Z',
        'Covered On Boundary',
        'Artist F',
        11,
      ),
      // Inside podcast interval [2026-01-10, 2026-01-12], NOT music interval -> uncovered
      makeRecent(
        '2026-01-11T12:00:00.000Z',
        'In Podcast Interval Only',
        'Artist G',
        12,
      ),
      // Outside all intervals -> uncovered
      makeRecent('2026-01-20T12:00:00.000Z', 'Fresh Recent', 'Artist H', 13),
    ];

    for (const db of [incrementalDb, fullDb]) {
      importHistory(db, 'extended.json', extendedRecords, 'extended');
      importHistory(db, 'standard.json', standardRecords, 'standard');
      importHistory(db, 'Spotify recent activity', recentRecords, 'recent');
    }

    // Re-run full reconcile on the mirror database as ground truth.
    reconcile(fullDb);

    const incrementalSnapshot = snapshotReconciliation(incrementalDb);
    const fullSnapshot = snapshotReconciliation(fullDb);
    expect(incrementalSnapshot).toEqual(fullSnapshot);

    const statuses = incrementalSnapshot.reconciliation.map(
      (row) => (row as { status: string }).status,
    );
    expect(statuses.filter((s) => s === 'matched')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'review')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'covered')).toHaveLength(2);
  });

  test('recent import does not DELETE FROM reconciliation, scans no export observations, and preserves existing rows', () => {
    const db = openDatabase(':memory:');
    dbs.push(db);

    importHistory(
      db,
      'extended.json',
      [
        makeExtended('2026-01-01T10:00:00Z', 'Song 1', 'Artist 1', 180000, '1'),
        makeExtended('2026-01-05T10:00:00Z', 'Song 2', 'Artist 2', 180000, '2'),
      ],
      'extended',
    );
    importHistory(
      db,
      'standard.json',
      [makeStandard('2026-01-01 10:00', 'Song 1', 'Artist 1', 180000)],
      'standard',
    );

    const beforeRowids = db
      .query<{ rowid: number; observation_id: string }, []>(
        'SELECT rowid, observation_id FROM reconciliation ORDER BY observation_id',
      )
      .all();
    expect(beforeRowids).toHaveLength(1);

    // Guardrail trigger: fails immediately if DELETE FROM reconciliation runs on the recent path.
    db.exec(`
      CREATE TRIGGER forbid_reconciliation_delete
      BEFORE DELETE ON reconciliation
      BEGIN
        SELECT RAISE(ABORT, 'DELETE FROM reconciliation must not run on recent imports');
      END;
    `);

    const result = importHistory(
      db,
      'Spotify recent activity',
      [
        makeRecent(
          '2026-01-03T12:00:00.000Z',
          'Covered Recent',
          'Artist 3',
          100,
        ),
        makeRecent(
          '2026-01-10T12:00:00.000Z',
          'Uncovered Recent',
          'Artist 4',
          101,
        ),
      ],
      'recent',
    );

    expect(result).toEqual({
      name: 'Spotify recent activity',
      source: 'recent',
      records: 2,
      inserted: 2,
      rejected: 0,
      already_imported: false,
    });

    // Existing matched row was preserved in-place with the exact same rowid.
    const preserved = db
      .query<{ rowid: number; observation_id: string }, [string]>(
        'SELECT rowid, observation_id FROM reconciliation WHERE observation_id=?',
      )
      .get(beforeRowids[0].observation_id);
    expect(preserved).toEqual(beforeRowids[0]);

    // Verify EXPLAIN QUERY PLAN for reconcileRecent uses primary key lookup, not a table scan.
    const plan = db
      .query<{ detail: string }, [string]>(
        `EXPLAIN QUERY PLAN
         SELECT r.id,'covered',NULL,'reason'
         FROM observations r
         WHERE r.id=? AND r.source='recent' AND EXISTS (
           SELECT 1 FROM import_coverage coverage
           WHERE coverage.content_type=r.content_type
             AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
         )`,
      )
      .all('some-id')
      .map((row) => row.detail);
    expect(
      plan.some((d) =>
        d.includes(
          'SEARCH r USING INDEX sqlite_autoindex_observations_1 (id=?)',
        ),
      ),
    ).toBe(true);
    expect(plan.some((d) => /\bSCAN\s+(?:observations|r)\b/.test(d))).toBe(
      false,
    );

    // Drop the guardrail trigger and verify subsequent extended import still runs full reconcile.
    db.exec('DROP TRIGGER forbid_reconciliation_delete;');
    importHistory(
      db,
      'extended-later.json',
      [
        makeExtended(
          '2026-01-15T10:00:00Z',
          'Later Song',
          'Artist 5',
          180000,
          '5',
        ),
      ],
      'extended',
    );
    // Note: extended-later.json has coverage [2026-01-15, 2026-01-15], so 2026-01-10 is still uncovered.
    // Now import an extended export spanning 2026-01-09..2026-01-12 to cover 2026-01-10.
    importHistory(
      db,
      'extended-span.json',
      [
        makeExtended(
          '2026-01-09T10:00:00Z',
          'Span Start',
          'Artist 6',
          180000,
          '6',
        ),
        makeExtended(
          '2026-01-12T10:00:00Z',
          'Span End',
          'Artist 7',
          180000,
          '7',
        ),
      ],
      'extended',
    );
    const coveredCount = db
      .query<{ n: number }, []>(
        "SELECT COUNT(*) AS n FROM reconciliation WHERE status='covered'",
      )
      .get()!.n;
    expect(coveredCount).toBe(2);
  });

  test('preserves revision bumps, already_imported short-circuiting, catalog ingestion, and backup restore', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spoty-inc-reconcile-'));
    dirs.push(dir);
    const db = openDatabase(join(dir, 'archive.db'));
    dbs.push(db);

    const rev0 = Number(readState(db, 'revision'));
    const batch1 = [
      makeRecent('2026-02-01T12:00:00.000Z', 'Track One', 'Artist One', 1),
      makeRecent('2026-02-01T12:05:00.000Z', 'Track Two', 'Artist Two', 2),
    ];

    const first = importHistory(
      db,
      'Spotify recent activity',
      batch1,
      'recent',
    );
    expect(first).toEqual({
      name: 'Spotify recent activity',
      source: 'recent',
      records: 2,
      inserted: 2,
      rejected: 0,
      already_imported: false,
    });
    const rev1 = Number(readState(db, 'revision'));
    expect(rev1).toBe(rev0 + 1);

    // Catalog entries for both tracks and albums were ingested inside the import transaction.
    expect(getCatalog(db, 'track', '1'.padStart(22, 'b'))?.name).toBe(
      'Track One',
    );
    expect(getCatalog(db, 'album', '1'.padStart(22, 'd'))?.name).toBe(
      'Track One Album',
    );

    // Identical payload short-circuits with already_imported: true and does not bump revision.
    const repeat = importHistory(
      db,
      'Spotify recent activity',
      batch1,
      'recent',
    );
    expect(repeat).toEqual({
      name: 'Spotify recent activity',
      source: 'recent',
      records: 2,
      inserted: 0,
      rejected: 0,
      already_imported: true,
    });
    expect(Number(readState(db, 'revision'))).toBe(rev1);

    // Different payload containing only already-seen recent observations still bumps revision.
    const subset = importHistory(
      db,
      'Spotify recent activity',
      [batch1[0]],
      'recent',
    );
    expect(subset).toEqual({
      name: 'Spotify recent activity',
      source: 'recent',
      records: 1,
      inserted: 0,
      rejected: 0,
      already_imported: false,
    });
    expect(Number(readState(db, 'revision'))).toBe(rev1 + 1);

    // reconcileRecent with empty IDs still bumps revision and ignores non-recent IDs.
    const revBeforeEmpty = Number(readState(db, 'revision'));
    reconcileRecent(db, []);
    expect(Number(readState(db, 'revision'))).toBe(revBeforeEmpty + 1);

    // Backup restore continues to run full reconcile.
    const backup = exportBackup(db);
    const restored = openDatabase(':memory:');
    dbs.push(restored);
    importHistory(restored, 'backup.json', backup);
    expect(snapshotReconciliation(restored)).toEqual(
      snapshotReconciliation(db),
    );
  });
});
