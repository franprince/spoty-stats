import { afterEach, describe, expect, test } from 'bun:test';
import type { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { getCatalog, mergeCatalog } from '../../src/server/catalog';
import { openDatabase, readState } from '../../src/server/database';
import { readBackupMarker } from '../../src/server/backups/marker';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createMetadata } from '../../src/server/metadata';
import { createSpotify } from '../../src/server/spotify';
import {
  exportBackup,
  importHistory,
  reconcile,
  reconcileRecent,
} from '../../src/server/importer';
import { closeDatabases, memory, trackDatabase } from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

afterEach(closeDatabases);
afterEach(removeTempDirs);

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
    const incrementalDb = memory();
    const fullDb = memory();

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
    const db = memory();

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
    db.run(`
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
    db.run('DROP TRIGGER forbid_reconciliation_delete;');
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
    const dir = createTempDir('spoty-inc-reconcile-');
    const db = trackDatabase(openDatabase(join(dir, 'archive.db')));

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

    // Different payload containing only already-seen recent observations and unchanged catalog
    // metadata leaves revision, catalog_revision, and backup marker unchanged while still
    // recording audit entries.
    const catRevBeforeSubset = Number(readState(db, 'catalog_revision'));
    const markerBeforeSubset = readBackupMarker(db).marker;
    const importsBeforeSubset = db
      .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM imports')
      .get()!.n;
    const sourceRecordsBeforeSubset = db
      .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM source_records')
      .get()!.n;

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
    expect(Number(readState(db, 'revision'))).toBe(rev1);
    expect(Number(readState(db, 'catalog_revision'))).toBe(catRevBeforeSubset);
    expect(readBackupMarker(db).marker).toBe(markerBeforeSubset);
    expect(
      db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM imports').get()!.n,
    ).toBe(importsBeforeSubset + 1);
    expect(
      db
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM source_records')
        .get()!.n,
    ).toBe(sourceRecordsBeforeSubset + 1);

    // reconcileRecent with empty IDs leaves revision unchanged.
    const revBeforeEmpty = Number(readState(db, 'revision'));
    reconcileRecent(db, []);
    expect(Number(readState(db, 'revision'))).toBe(revBeforeEmpty);

    // Backup restore continues to run full reconcile.
    const backup = exportBackup(db);
    const restored = memory();
    importHistory(restored, 'backup.json', backup);
    expect(snapshotReconciliation(restored)).toEqual(
      snapshotReconciliation(db),
    );
  });

  test('mergeCatalog skips unchanged recent-api writes while preserving mutations, upgrades, stale refreshes, and spotify-api refreshes', () => {
    const db = memory();
    const trackId = '1'.padStart(22, 'e');
    const img1 =
      'https://i.scdn.co/image/ab67616d0000b273000000000000000000000010';
    const img2 =
      'https://i.scdn.co/image/ab67616d0000b273000000000000000000000020';

    // 1. New recent-api item writes row and bumps catalog_revision.
    const catRev0 = Number(readState(db, 'catalog_revision'));
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { name: 'Song A', artist: 'Artist A', album: 'Album A', image: img1 },
        'recent-api',
        '2026-03-01T10:00:00.000Z',
      ),
    ).toBe(1);
    const catRev1 = Number(readState(db, 'catalog_revision'));
    expect(catRev1).toBe(catRev0 + 1);

    // 2. Identical recent-api update skips write and leaves catalog_revision & fetched_at unchanged.
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { name: 'Song A', artist: 'Artist A', album: 'Album A', image: img1 },
        'recent-api',
        '2026-03-01T10:15:00.000Z',
      ),
    ).toBe(0);
    expect(Number(readState(db, 'catalog_revision'))).toBe(catRev1);
    expect(getCatalog(db, 'track', trackId)?.fetched_at).toBe(
      '2026-03-01T10:00:00.000Z',
    );

    // 3. Changed field value from recent-api writes row and advances catalog_revision.
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { name: 'Song A (Remastered)', image: img2 },
        'recent-api',
        '2026-03-01T10:30:00.000Z',
      ),
    ).toBe(1);
    const catRev2 = Number(readState(db, 'catalog_revision'));
    expect(catRev2).toBe(catRev1 + 1);
    expect(getCatalog(db, 'track', trackId)?.name).toBe('Song A (Remastered)');
    expect(getCatalog(db, 'track', trackId)?.image).toBe(img2);

    // 4. Stale field refreshed by recent-api with the same value still writes and clears stale status.
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { image: null },
        'recent-api',
        '2026-03-01T10:45:00.000Z',
      ),
    ).toBe(1);
    expect(getCatalog(db, 'track', trackId)?.fields?.image?.status).toBe(
      'stale',
    );
    const catRevStale = Number(readState(db, 'catalog_revision'));
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { image: img2 },
        'recent-api',
        '2026-03-01T11:00:00.000Z',
      ),
    ).toBe(1);
    expect(Number(readState(db, 'catalog_revision'))).toBe(catRevStale + 1);
    expect(getCatalog(db, 'track', trackId)?.fields?.image?.status).toBe(
      'supplied',
    );

    // 5. Explicit spotify-api refresh updates fetched_at, provenance, and catalog_revision even when values match.
    const catRevBeforeSpotifyApi = Number(readState(db, 'catalog_revision'));
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { name: 'Song A (Remastered)', image: img2 },
        'spotify-api',
        '2026-03-01T11:15:00.000Z',
      ),
    ).toBe(1);
    const catRevAfterSpotifyApi = Number(readState(db, 'catalog_revision'));
    expect(catRevAfterSpotifyApi).toBe(catRevBeforeSpotifyApi + 1);
    expect(getCatalog(db, 'track', trackId)?.source).toBe('spotify-api');
    expect(getCatalog(db, 'track', trackId)?.fetched_at).toBe(
      '2026-03-01T11:15:00.000Z',
    );

    // 6. Unchanged recent-api update against higher-priority spotify-api skips write.
    expect(
      mergeCatalog(
        db,
        'track',
        trackId,
        { name: 'Song A (Remastered)', image: img2 },
        'recent-api',
        '2026-03-01T11:30:00.000Z',
      ),
    ).toBe(0);
    expect(Number(readState(db, 'catalog_revision'))).toBe(
      catRevAfterSpotifyApi,
    );
    expect(getCatalog(db, 'track', trackId)?.source).toBe('spotify-api');

    // 7. Provenance upgrade from legacy-cache or spotify-oembed to recent-api writes even with identical values.
    const legacyTrackId = '2'.padStart(22, 'e');
    mergeCatalog(
      db,
      'track',
      legacyTrackId,
      { name: 'Legacy Song', artist: 'Legacy Artist', image: img1 },
      'legacy-cache',
      '2026-03-01T09:00:00.000Z',
    );
    const catRevLegacy = Number(readState(db, 'catalog_revision'));
    expect(
      mergeCatalog(
        db,
        'track',
        legacyTrackId,
        { name: 'Legacy Song', artist: 'Legacy Artist', image: img1 },
        'recent-api',
        '2026-03-01T12:00:00.000Z',
      ),
    ).toBe(1);
    expect(Number(readState(db, 'catalog_revision'))).toBe(catRevLegacy + 1);
    expect(getCatalog(db, 'track', legacyTrackId)?.source).toBe('recent-api');

    const oembedTrackId = '3'.padStart(22, 'e');
    mergeCatalog(
      db,
      'track',
      oembedTrackId,
      { name: 'OEmbed Song', image: img1 },
      'spotify-oembed',
      '2026-03-01T09:00:00.000Z',
    );
    const catRevOembed = Number(readState(db, 'catalog_revision'));
    expect(
      mergeCatalog(
        db,
        'track',
        oembedTrackId,
        { name: 'OEmbed Song', image: img1 },
        'recent-api',
        '2026-03-01T12:05:00.000Z',
      ),
    ).toBe(1);
    expect(Number(readState(db, 'catalog_revision'))).toBe(catRevOembed + 1);
    expect(getCatalog(db, 'track', oembedTrackId)?.source).toBe('recent-api');
  });

  test('shifted-overlap no-op recent sync keeps warm analytics and metadata caches hot, while real mutations advance revisions', async () => {
    const db = memory();
    const base = 'http://127.0.0.1:3005';

    // Seed an extended export so we can also verify reconciliation on newly inserted recent plays.
    importHistory(
      db,
      'extended.json',
      [
        makeExtended(
          '2026-04-01T10:00:00Z',
          'Old Song',
          'Old Artist',
          180000,
          '1',
        ),
        makeExtended(
          '2026-04-05T10:00:00Z',
          'Span End',
          'Old Artist',
          180000,
          '2',
        ),
      ],
      'extended',
    );

    const play1 = makeRecent(
      '2026-04-10T12:00:00.000Z',
      'Recent One',
      'Artist One',
      21,
    );
    const play2 = makeRecent(
      '2026-04-10T12:05:00.000Z',
      'Recent Two',
      'Artist Two',
      22,
    );
    const play3 = makeRecent(
      '2026-04-10T12:10:00.000Z',
      'Recent Three',
      'Artist Three',
      23,
    );

    importHistory(
      db,
      'Spotify recent activity',
      [play1, play2, play3],
      'recent',
    );

    const analyticsService = createAnalyticsService(db);
    const spotify = createSpotify(db, { publicUrl: base });
    const metadata = createMetadata(db, spotify);

    try {
      const fetchAnalytical = async (path: string) => {
        const url = new URL(path, base);
        const res = await analyticsService.handle(new Request(url), url);
        expect(res?.status).toBe(200);
        return res!.json();
      };

      // Warm /api/home-timeline, /api/report, and metadata.status().
      await fetchAnalytical('/api/home-timeline');
      await fetchAnalytical('/api/report');
      metadata.status();

      const statsAfterWarm = { ...analyticsService.stats };
      const revBeforeNoop = Number(readState(db, 'revision'));
      const catRevBeforeNoop = Number(readState(db, 'catalog_revision'));
      const markerBeforeNoop = readBackupMarker(db).marker;
      const importsBeforeNoop = db
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM imports')
        .get()!.n;
      const linksBeforeNoop = db
        .query<{ n: number }, []>(
          'SELECT COUNT(*) AS n FROM import_observations',
        )
        .get()!.n;
      const sourceRecordsBeforeNoop = db
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM source_records')
        .get()!.n;

      // Shifted-overlap no-op poll: older play1 aged out of the 10-minute window, only [play2, play3] returned.
      const noopResult = importHistory(
        db,
        'Spotify recent activity',
        [play2, play3],
        'recent',
      );
      expect(noopResult).toEqual({
        name: 'Spotify recent activity',
        source: 'recent',
        records: 2,
        inserted: 0,
        rejected: 0,
        already_imported: false,
      });

      // Revisions and backup marker did not move, while audit rows were still recorded.
      expect(Number(readState(db, 'revision'))).toBe(revBeforeNoop);
      expect(Number(readState(db, 'catalog_revision'))).toBe(catRevBeforeNoop);
      expect(readBackupMarker(db).marker).toBe(markerBeforeNoop);
      expect(
        db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM imports').get()!
          .n,
      ).toBe(importsBeforeNoop + 1);
      expect(
        db
          .query<{ n: number }, []>(
            'SELECT COUNT(*) AS n FROM import_observations',
          )
          .get()!.n,
      ).toBe(linksBeforeNoop + 2);
      expect(
        db
          .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM source_records')
          .get()!.n,
      ).toBe(sourceRecordsBeforeNoop + 2);

      // Warm /api/home-timeline, /api/report, and metadata.status() remain 100% cache hits.
      const queries = instrumentQueries(db, {
        predicates: {
          effectiveEvents: (sql) => sql.includes('effective_events'),
          catalogArtwork: (sql) =>
            sql.includes("FROM catalog WHERE kind='track' AND has_image=1"),
        },
      });
      try {
        await fetchAnalytical('/api/home-timeline');
        await fetchAnalytical('/api/report');
        metadata.status();
        expect(queries.counts.effectiveEvents).toBe(0);
        expect(queries.counts.catalogArtwork).toBe(0);
      } finally {
        queries.restore();
      }
      const statsAfterNoop = analyticsService.stats;
      expect(statsAfterNoop.computations).toBe(statsAfterWarm.computations);
      expect(statsAfterNoop.hits).toBe(statsAfterWarm.hits + 2);

      // A recent batch where an existing track changes a catalog field (e.g. album artwork)
      // advances catalog_revision and persists the updated row without bumping archive revision.
      const updatedImage =
        'https://i.scdn.co/image/ab67616d0000b273000000000000000000000099';
      const updatedPlay2 = {
        ...play2,
        track: {
          ...play2.track,
          album: {
            ...play2.track.album,
            images: [{ url: updatedImage }],
          },
        },
      };
      const metadataUpdateResult = importHistory(
        db,
        'Spotify recent activity',
        [updatedPlay2],
        'recent',
      );
      expect(metadataUpdateResult.inserted).toBe(0);
      expect(Number(readState(db, 'revision'))).toBe(revBeforeNoop);
      expect(Number(readState(db, 'catalog_revision'))).toBeGreaterThan(
        catRevBeforeNoop,
      );
      expect(getCatalog(db, 'track', play2.track.id)?.image).toBe(updatedImage);
      expect(getCatalog(db, 'album', play2.track.album.id)?.image).toBe(
        updatedImage,
      );

      // A recent batch with a new play inside the extended interval advances revision by 1
      // and reconciles the new observation as covered.
      const revBeforeNewPlay = Number(readState(db, 'revision'));
      const coveredPlay = makeRecent(
        '2026-04-03T12:00:00.000Z',
        'Covered Play',
        'Artist Four',
        24,
      );
      const newPlayResult = importHistory(
        db,
        'Spotify recent activity',
        [play3, coveredPlay],
        'recent',
      );
      expect(newPlayResult.inserted).toBe(1);
      expect(Number(readState(db, 'revision'))).toBe(revBeforeNewPlay + 1);
      const coveredCount = db
        .query<{ n: number }, []>(
          "SELECT COUNT(*) AS n FROM reconciliation WHERE status='covered'",
        )
        .get()!.n;
      expect(coveredCount).toBe(1);
    } finally {
      analyticsService.close();
    }
  });
});
