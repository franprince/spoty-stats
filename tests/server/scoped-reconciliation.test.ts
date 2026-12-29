import { afterEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { readState } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import {
  RECONCILE_MATCHED_SQL,
  RECONCILE_REVIEW_SQL,
  reconcile,
} from '../../src/server/importer/reconciliation';
import { closeDatabases, memory } from './fixtures/database';

afterEach(closeDatabases);

const ORIGINAL_RECONCILE_SQL = `
  DELETE FROM reconciliation;
  INSERT INTO reconciliation
  WITH extended AS (
    SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
    FROM observations WHERE source='extended'
  ), standard AS (
    SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
    FROM observations WHERE source='standard'
  )
  SELECT s.id,'matched',e.id,'Same credited names, UTC end minute and measured duration; matched one-to-one.'
  FROM standard s JOIN extended e ON s.match_key=e.match_key AND s.n=e.n;
  INSERT OR IGNORE INTO reconciliation
  SELECT s.id,'review',NULL,'An extended observation has the same names and end minute; duration or multiplicity differs.'
  FROM observations s WHERE s.source='standard' AND EXISTS (
    SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
  );
  INSERT OR IGNORE INTO reconciliation
  SELECT r.id,'covered',NULL,'Provisional API observation falls within an imported export interval for this content type.'
  FROM observations r WHERE r.source='recent' AND EXISTS (
    SELECT 1 FROM import_coverage coverage
    WHERE coverage.content_type=r.content_type
      AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
  );
`;

function explainDetails(db: Database, sql: string): string[] {
  return db
    .query<{ detail: string }, []>(`EXPLAIN QUERY PLAN ${sql}`)
    .all()
    .map((row) => row.detail);
}

function snapshot(db: Database) {
  return {
    reconciliation: db
      .query(
        'SELECT observation_id, status, preferred_id, reason FROM reconciliation ORDER BY observation_id',
      )
      .all(),
    effectiveEvents: db
      .query('SELECT * FROM effective_events ORDER BY id')
      .all(),
  };
}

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

describe('scoped reconciliation queries', () => {
  test('EXPLAIN QUERY PLAN scopes extended CTE to standard_keys and checks reconciliation before observations_identity', () => {
    const db = memory();

    const matchedPlan = explainDetails(db, RECONCILE_MATCHED_SQL);
    expect(
      matchedPlan.some((d) =>
        d.includes(
          'SEARCH observations USING COVERING INDEX observations_source_match (source=? AND match_key=?)',
        ),
      ),
    ).toBe(true);
    expect(matchedPlan.some((d) => d.includes('standard_keys'))).toBe(true);
    expect(matchedPlan.some((d) => /\bSCAN\s+observations\b/.test(d))).toBe(
      false,
    );

    const reviewPlan = explainDetails(db, RECONCILE_REVIEW_SQL);
    const recIdx = reviewPlan.findIndex((d) =>
      d.includes(
        'SEARCH rec USING COVERING INDEX sqlite_autoindex_reconciliation_1 (observation_id=?)',
      ),
    );
    // Newer SQLite versions label an EXISTS probe turned into a join as
    // "SEARCH e EXISTS USING INDEX"; both forms are the same index lookup.
    const identityProbe =
      /SEARCH e (?:EXISTS )?USING INDEX observations_identity \(identity_key=\?\)/;
    const identityIdx = reviewPlan.findIndex((d) => identityProbe.test(d));
    expect(recIdx).toBeGreaterThanOrEqual(0);
    expect(identityIdx).toBeGreaterThan(recIdx);
    expect(
      reviewPlan.some((d) => /\bSCAN\s+(?:observations|s|e)\b/.test(d)),
    ).toBe(false);
  });

  test('produces bit-for-bit identical reconciliation and effective_events to original SQL across edge cases', () => {
    const scopedDb = memory();
    const referenceDb = memory();

    const extendedRecords = [
      // Single exact match
      makeExtended(
        '2026-01-01T10:00:10Z',
        'Exact Match',
        'Artist A',
        180000,
        '1',
      ),
      // Duplicate match_key tie: 2 extended plays in the same UTC minute with identical duration
      makeExtended(
        '2026-01-02T10:00:05Z',
        'Tie More Std',
        'Artist B',
        150000,
        '2',
      ),
      makeExtended(
        '2026-01-02T10:00:45Z',
        'Tie More Std',
        'Artist B',
        150000,
        '2',
      ),
      // Duplicate match_key tie: 3 extended plays vs 1 standard play
      makeExtended(
        '2026-01-03T10:00:05Z',
        'Tie More Ext',
        'Artist C',
        160000,
        '3',
      ),
      makeExtended(
        '2026-01-03T10:00:20Z',
        'Tie More Ext',
        'Artist C',
        160000,
        '3',
      ),
      makeExtended(
        '2026-01-03T10:00:50Z',
        'Tie More Ext',
        'Artist C',
        160000,
        '3',
      ),
      // Review mismatch: same identity_key (minute + title + artist), different duration
      makeExtended(
        '2026-01-04T10:00:15Z',
        'Review Diff Dur',
        'Artist D',
        210000,
        '4',
      ),
      // Unmatched extended play far from any standard key
      makeExtended(
        '2026-01-06T10:00:00Z',
        'Extended Only',
        'Artist E',
        190000,
        '5',
      ),
      // Podcast coverage span [2026-01-10, 2026-01-12]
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
      // Exact match
      makeStandard('2026-01-01 10:00', 'Exact Match', 'Artist A', 180000),
      // 3 standard plays against 2 extended plays -> 2 matched (1-to-1) + 1 review (excess multiplicity)
      makeStandard('2026-01-02 10:00', 'Tie More Std', 'Artist B', 150000),
      makeStandard('2026-01-02 10:00', 'Tie More Std', 'Artist B', 150000),
      makeStandard('2026-01-02 10:00', 'Tie More Std', 'Artist B', 150000),
      // 1 standard play against 3 extended plays -> 1 matched (earliest extended by occurred_at, id)
      makeStandard('2026-01-03 10:00', 'Tie More Ext', 'Artist C', 160000),
      // Review mismatch (different duration)
      makeStandard('2026-01-04 10:00', 'Review Diff Dur', 'Artist D', 95000),
      // Standard-only play (survives as effective_event and extends music coverage to 2026-01-08)
      makeStandard('2026-01-08 10:00', 'Standard Only', 'Artist F', 200000),
    ];

    const recentRecords = [
      // Covered by extended music range
      makeRecent(
        '2026-01-05T12:00:00.000Z',
        'Covered Extended',
        'Artist G',
        10,
      ),
      // Covered on exact boundary of standard music range
      makeRecent(
        '2026-01-08T10:00:00.000Z',
        'Covered Boundary',
        'Artist H',
        11,
      ),
      // Inside podcast range only -> not covered for music
      makeRecent(
        '2026-01-11T12:00:00.000Z',
        'Podcast Window Music',
        'Artist I',
        12,
      ),
      // Outside all ranges -> uncovered
      makeRecent('2026-01-20T12:00:00.000Z', 'Fresh Recent', 'Artist J', 13),
    ];

    for (const db of [scopedDb, referenceDb]) {
      importHistory(db, 'extended.json', extendedRecords, 'extended');
      importHistory(db, 'standard.json', standardRecords, 'standard');
      importHistory(db, 'Spotify recent activity', recentRecords, 'recent');
    }

    const revBefore = Number(readState(scopedDb, 'revision'));
    reconcile(scopedDb);
    expect(Number(readState(scopedDb, 'revision'))).toBe(revBefore + 1);

    referenceDb.run(ORIGINAL_RECONCILE_SQL);

    const scopedSnap = snapshot(scopedDb);
    const refSnap = snapshot(referenceDb);
    expect(scopedSnap).toEqual(refSnap);

    const byStatus = new Map<string, number>();
    for (const row of scopedSnap.reconciliation as { status: string }[]) {
      byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
    }
    expect(byStatus.get('matched')).toBe(4);
    expect(byStatus.get('review')).toBe(2);
    expect(byStatus.get('covered')).toBe(2);

    // Re-running reconcile is idempotent and bumps revision again.
    reconcile(scopedDb);
    expect(Number(readState(scopedDb, 'revision'))).toBe(revBefore + 2);
    expect(snapshot(scopedDb)).toEqual(refSnap);
  });

  test('matches original SQL on empty, extended-only, standard-only, and recent-only archives', () => {
    const cases: {
      name: string;
      seed: (db: Database) => void;
    }[] = [
      {
        name: 'empty',
        seed: () => {},
      },
      {
        name: 'extended-only',
        seed: (db) => {
          importHistory(
            db,
            'ext.json',
            [makeExtended('2026-01-01T10:00:00Z', 'Solo Ext', 'Artist A')],
            'extended',
          );
        },
      },
      {
        name: 'standard-only',
        seed: (db) => {
          importHistory(
            db,
            'std.json',
            [makeStandard('2026-01-01 10:00', 'Solo Std', 'Artist B')],
            'standard',
          );
        },
      },
      {
        name: 'recent-only',
        seed: (db) => {
          importHistory(
            db,
            'recent',
            [makeRecent('2026-01-01T10:00:00.000Z', 'Solo Rec', 'Artist C')],
            'recent',
          );
        },
      },
    ];

    for (const c of cases) {
      const scopedDb = memory();
      const referenceDb = memory();
      c.seed(scopedDb);
      c.seed(referenceDb);

      reconcile(scopedDb);
      referenceDb.run(ORIGINAL_RECONCILE_SQL);

      expect(snapshot(scopedDb)).toEqual(snapshot(referenceDb));
    }
  });
});
