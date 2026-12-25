import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogItem, CatalogSource } from '../../src/shared/types';
import { openDatabase, readState, writeState } from '../../src/server/database';
import {
  createCatalog,
  mergeCatalog,
  restoreAssociations,
  restoreCatalog,
  setImageOverride,
} from '../../src/server/catalog';

function memory() {
  return openDatabase(':memory:');
}

function idOf(prefix: string, n: number): string {
  return (prefix + String(n).padStart(22 - prefix.length, '0')).slice(0, 22);
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('openDatabase idempotently migrates existing v2 databases with catalog.updated_rev, index, and associations_revision', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spoty-v2-migrate-'));
  const dbPath = join(dir, 'listening.db');
  try {
    // Simulate a pre-migration v2 database (without updated_rev, catalog_updated_rev, or associations_revision).
    const raw = new Database(dbPath, { create: true, strict: true });
    raw.run(`
      CREATE TABLE schema_info (version INTEGER PRIMARY KEY CHECK(version=2));
      INSERT INTO schema_info VALUES (2);
      CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO state VALUES ('revision', '4');
      INSERT INTO state VALUES ('catalog_revision', '3');
      CREATE TABLE catalog (
        kind TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL,
        PRIMARY KEY(kind,id)
      );
    `);
    const existingTrack: CatalogItem = {
      kind: 'track',
      id: idOf('trk', 1),
      name: 'Existing Track',
      artist: 'Existing Artist',
      album: 'Existing Album',
      album_id: null,
      image: 'https://i.scdn.co/image/existing1',
      genres: [],
      release_date: '2020-01-01',
      source: 'spotify-api',
      recovered_at: '2026-01-01T00:00:00Z',
    };
    raw
      .query('INSERT INTO catalog (kind, id, data_json) VALUES (?,?,?)')
      .run('track', existingTrack.id, JSON.stringify(existingTrack));
    raw.close();

    // First openDatabase migrates idempotently while keeping schema_info at version 2.
    const migrated = openDatabase(dbPath);
    try {
      const version = migrated
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .get()?.version;
      expect(version).toBe(2);

      const cols = migrated
        .query<{ name: string }, []>('PRAGMA table_info(catalog)')
        .all()
        .map((c) => c.name);
      expect(cols).toContain('updated_rev');

      const indexes = migrated
        .query<{ name: string }, []>(
          "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='catalog'",
        )
        .all()
        .map((i) => i.name);
      expect(indexes).toContain('catalog_updated_rev');

      expect(readState(migrated, 'associations_revision')).toBe('0');
      expect(readState(migrated, 'catalog_revision')).toBe('3');

      const row = migrated
        .query<{ updated_rev: number }, [string]>(
          "SELECT updated_rev FROM catalog WHERE kind='track' AND id=?",
        )
        .get(existingTrack.id);
      expect(row?.updated_rev).toBe(0);

      // Verify existing data loads and subsequent writes stamp updated_rev > 3.
      const catalog = createCatalog(migrated);
      expect(
        catalog.find('track', 'Existing Track', 'Existing Artist')?.id,
      ).toBe(existingTrack.id);
      mergeCatalog(
        migrated,
        'track',
        idOf('trk', 2),
        {
          name: 'New Track',
          artist: 'New Artist',
          image: 'https://i.scdn.co/image/new2',
        },
        'spotify-api',
      );
      expect(readState(migrated, 'catalog_revision')).toBe('4');
      expect(
        migrated
          .query<{ updated_rev: number }, [string]>(
            "SELECT updated_rev FROM catalog WHERE kind='track' AND id=?",
          )
          .get(idOf('trk', 2))?.updated_rev,
      ).toBe(4);
      expect(catalog.find('track', 'New Track', 'New Artist')?.id).toBe(
        idOf('trk', 2),
      );
    } finally {
      migrated.close();
    }

    // Second openDatabase must be completely idempotent.
    const reopened = openDatabase(dbPath);
    try {
      expect(readState(reopened, 'catalog_revision')).toBe('4');
      expect(readState(reopened, 'associations_revision')).toBe('0');
      const catalog = createCatalog(reopened);
      expect(
        catalog.find('track', 'Existing Track', 'Existing Artist')?.id,
      ).toBe(existingTrack.id);
      expect(catalog.find('track', 'New Track', 'New Artist')?.id).toBe(
        idOf('trk', 2),
      );
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('randomized equivalence: incremental delta sync matches fresh full reload across all lookup methods', () => {
  const db = memory();
  const rand = mulberry32(0x5eed1234);
  const pick = <T>(arr: readonly T[]): T =>
    arr[Math.floor(rand() * arr.length)];

  const artistIds = Array.from({ length: 12 }, (_, i) => idOf('art', i + 1));
  const albumIds = Array.from({ length: 10 }, (_, i) => idOf('alb', i + 1));
  const trackIds = Array.from({ length: 24 }, (_, i) => idOf('trk', i + 1));

  // Small name pools intentionally create collisions, ambiguities, and Unicode variants.
  const artistNamePool = [
    'Alpha',
    'Beta',
    'Gamma',
    'Delta',
    'Élan',
    'Ａｌｐｈａ',
    'Shared Artist',
  ];
  const albumNamePool = ['First Album', 'Second Album', 'Shared Album', 'Live'];
  const trackNamePool = [
    'Song One',
    'Song Two',
    'Shared Song',
    'Ｓｏｎｇ Ｏｎｅ',
    'Bonus',
  ];
  const imagePool = [
    null,
    'https://i.scdn.co/image/coverA',
    'https://i.scdn.co/image/coverB',
    'https://i.scdn.co/image/coverC',
  ];
  const genrePool = [[], ['rock'], ['jazz', 'soul'], ['   '], ['electronic']];
  const sources: CatalogSource[] = [
    'legacy-cache',
    'spotify-oembed',
    'recent-api',
    'spotify-api',
  ];

  // Seed initial catalog so incremental sync stays below bulk threshold for single writes.
  for (let i = 0; i < 6; i++) {
    mergeCatalog(
      db,
      'track',
      trackIds[i],
      {
        name: trackNamePool[i % trackNamePool.length],
        artist: artistNamePool[i % artistNamePool.length],
        album: albumNamePool[i % albumNamePool.length],
        album_id: albumIds[i % 4],
        image: imagePool[i % imagePool.length],
        artists: [
          {
            id: artistIds[i % 6],
            name: artistNamePool[i % artistNamePool.length],
          },
        ],
      },
      'spotify-api',
    );
  }
  for (let i = 0; i < 2; i++) {
    mergeCatalog(
      db,
      'album',
      albumIds[i],
      {
        name: albumNamePool[i],
        artist: artistNamePool[i],
        image: imagePool[(i + 1) % imagePool.length],
        artists: [{ id: artistIds[i], name: artistNamePool[i] }],
      },
      'spotify-api',
    );
  }
  for (let i = 0; i < 3; i++) {
    mergeCatalog(
      db,
      'artist',
      artistIds[i],
      {
        name: artistNamePool[i],
        image: imagePool[i % imagePool.length],
        genres: genrePool[i % genrePool.length],
      },
      'spotify-api',
    );
  }

  let fullCatalogScans = 0;
  let deltaCatalogScans = 0;
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >')) {
      deltaCatalogScans++;
    } else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id')) {
      fullCatalogScans++;
    }
    return origQuery(sql, ...(rest as []));
  }) as typeof db.query;

  const inc = createCatalog(db);
  // Warm incremental catalog (1 full load).
  inc.snapshot();
  expect(fullCatalogScans).toBe(1);

  const assertEquivalent = () => {
    const fresh = createCatalog(db);
    const incSnap = inc.snapshot();
    const freshSnap = fresh.snapshot();

    expect(incSnap.isEmpty).toBe(freshSnap.isEmpty);

    // artistById for all known and unknown IDs (covers real & synthetic artists)
    for (const aid of [...artistIds, idOf('art', 999)]) {
      expect(inc.artistById(aid)).toEqual(fresh.artistById(aid));
      expect(incSnap.artistById(aid)).toEqual(freshSnap.artistById(aid));
    }

    // artistCandidates across single & multi-name queries
    for (const name of artistNamePool) {
      expect(inc.artistCandidates([name])).toEqual(
        fresh.artistCandidates([name]),
      );
      expect(incSnap.artistCandidates([name])).toEqual(
        freshSnap.artistCandidates([name]),
      );
    }
    expect(inc.artistCandidates(artistNamePool)).toEqual(
      fresh.artistCandidates(artistNamePool),
    );

    // find('artist', ...)
    for (const name of artistNamePool) {
      expect(inc.find('artist', name, name)).toEqual(
        fresh.find('artist', name, name),
      );
    }

    // find('album', ...) and albumArtwork(...)
    for (const alb of albumNamePool) {
      for (const art of artistNamePool) {
        expect(inc.find('album', alb, art)).toEqual(
          fresh.find('album', alb, art),
        );
        expect(inc.albumArtwork(alb, art)).toEqual(
          fresh.albumArtwork(alb, art),
        );
      }
    }

    // find('track', ...), candidates, association, trackArtworkIndex
    const incIdx = inc.trackArtworkIndex();
    const freshIdx = fresh.trackArtworkIndex();
    expect(incIdx.hasTrackArtwork).toBe(freshIdx.hasTrackArtwork);

    for (const tid of trackIds) {
      const uri = `spotify:track:${tid}`;
      expect(inc.find('track', 'X', 'Y', uri)).toEqual(
        fresh.find('track', 'X', 'Y', uri),
      );
      expect(incIdx.trackWithArtwork('X', 'Y', uri)).toEqual(
        freshIdx.trackWithArtwork('X', 'Y', uri),
      );
    }

    for (const trk of trackNamePool) {
      for (const art of artistNamePool) {
        expect(inc.find('track', trk, art)).toEqual(
          fresh.find('track', trk, art),
        );
        expect(
          inc.find('track', trk, art, `local:music:${art}:${trk}`),
        ).toEqual(fresh.find('track', trk, art, `local:music:${art}:${trk}`));
        expect(inc.candidates(trk, art)).toEqual(fresh.candidates(trk, art));
        expect(inc.association(trk, art)).toEqual(fresh.association(trk, art));
        expect(incIdx.trackWithArtwork(trk, art)).toEqual(
          freshIdx.trackWithArtwork(trk, art),
        );
      }
    }

    // decorate() for track, album, artist
    const trackRankings = trackNamePool.slice(0, 3).map((name, i) => ({
      key:
        i === 0
          ? `spotify:track:${trackIds[0]}`
          : `local:music:${artistNamePool[i]}:${name}`,
      name,
      artist: artistNamePool[i],
      events: 3,
      measured_ms: 1000,
    }));
    expect(inc.decorate('track', trackRankings)).toEqual(
      fresh.decorate('track', trackRankings),
    );
    const albumRankings = albumNamePool.slice(0, 3).map((name, i) => ({
      key: `${artistNamePool[i]}:${name}`,
      name,
      artist: artistNamePool[i],
      events: 2,
      measured_ms: 800,
    }));
    expect(inc.decorate('album', albumRankings)).toEqual(
      fresh.decorate('album', albumRankings),
    );
    const artistRankings = artistNamePool.slice(0, 3).map((name) => ({
      key: name.toLowerCase(),
      name,
      artist: name,
      events: 5,
      measured_ms: 2000,
    }));
    expect(inc.decorate('artist', artistRankings)).toEqual(
      fresh.decorate('artist', artistRankings),
    );
  };

  for (let step = 0; step < 180; step++) {
    const op = rand();
    if (op < 0.35) {
      // Track insert or metadata merge (including credits to synthetic/real artists & albums arriving later)
      const tid = pick(trackIds);
      const artName = pick(artistNamePool);
      const creditsCount = Math.floor(rand() * 3);
      const artists = Array.from({ length: creditsCount }, () => ({
        id: pick(artistIds),
        name: pick(artistNamePool),
      }));
      mergeCatalog(
        db,
        'track',
        tid,
        {
          name: pick(trackNamePool),
          artist: artName,
          album: rand() < 0.85 ? pick(albumNamePool) : null,
          album_id: rand() < 0.8 ? pick(albumIds) : null,
          image: pick(imagePool),
          artists,
        },
        pick(sources),
      );
    } else if (op < 0.5) {
      // Album insert or merge (often arriving after tracks already reference album_id)
      const aid = pick(albumIds);
      const credits =
        rand() < 0.7
          ? [{ id: pick(artistIds), name: pick(artistNamePool) }]
          : [];
      mergeCatalog(
        db,
        'album',
        aid,
        {
          name: pick(albumNamePool),
          artist: pick(artistNamePool),
          image: pick(imagePool),
          artists: credits,
        },
        pick(sources),
      );
    } else if (op < 0.65) {
      // Artist insert or merge (including owner-selection profiles and genre updates)
      const aid = pick(artistIds);
      const source: CatalogSource =
        rand() < 0.25 ? 'owner-selection' : pick(sources);
      mergeCatalog(
        db,
        'artist',
        aid,
        {
          name: pick(artistNamePool),
          image: pick(imagePool),
          genres: pick(genrePool),
        },
        source,
      );
    } else if (op < 0.82) {
      // Image override: set URL, hide (null), or remove
      const kind = pick(['track', 'album', 'artist'] as const);
      const entityId =
        kind === 'track'
          ? pick(trackIds)
          : kind === 'album'
            ? pick(albumIds)
            : pick(artistIds);
      const mode = rand();
      try {
        if (mode < 0.33)
          setImageOverride(
            db,
            kind,
            entityId,
            'https://i.scdn.co/image/override1',
          );
        else if (mode < 0.66) setImageOverride(db, kind, entityId, null);
        else setImageOverride(db, kind, entityId, null, true);
      } catch {
        // Entity not yet in catalog; skip
      }
    } else {
      // Association select / remove
      const trk = pick(trackNamePool);
      const art = pick(artistNamePool);
      if (rand() < 0.35) {
        inc.select(trk, art, undefined, true);
      } else {
        const cands = inc.candidates(trk, art);
        if (cands.length > 0) {
          inc.select(trk, art, pick(cands).id);
        }
      }
    }

    // Trigger incremental sync on every step so deltas stay small and incremental path is exercised.
    inc.snapshot();

    if (step % 15 === 14) {
      const scansBefore = fullCatalogScans;
      assertEquivalent();
      // assertEquivalent creates 1 fresh catalog (1 full scan), inc should do 0 full scans.
      expect(fullCatalogScans).toBe(scansBefore + 1);
    }
  }

  expect(deltaCatalogScans).toBeGreaterThan(50);
  assertEquivalent();
});

test('multi-instance sync: writes through one instance sync incrementally into another without reloading associations unnecessarily', () => {
  const db = memory();
  for (let i = 1; i <= 10; i++) {
    mergeCatalog(
      db,
      'track',
      idOf('trk', i),
      {
        name: `Track ${i}`,
        artist: `Artist ${i}`,
        album: `Album ${i}`,
        album_id: idOf('alb', i),
        image: `https://i.scdn.co/image/trk${i}`,
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'album',
      idOf('alb', i),
      {
        name: `Album ${i}`,
        artist: `Artist ${i}`,
        image: null,
      },
      'spotify-api',
    );
  }
  // Add a second edition for Track 1 so select() can choose between editions.
  const edition2 = idOf('ed2', 1);
  mergeCatalog(
    db,
    'track',
    edition2,
    {
      name: 'Track 1',
      artist: 'Artist 1',
      album: 'Deluxe Album 1',
      album_id: null,
      image: 'https://i.scdn.co/image/deluxe1',
    },
    'spotify-api',
  );

  const httpCatalog = createCatalog(db);
  const workerCatalog = createCatalog(db);

  // Warm both instances.
  expect(httpCatalog.find('track', 'Track 2', 'Artist 2')?.id).toBe(
    idOf('trk', 2),
  );
  expect(workerCatalog.find('track', 'Track 2', 'Artist 2')?.id).toBe(
    idOf('trk', 2),
  );

  let fullScans = 0;
  let deltaScans = 0;
  let assocScans = 0;
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >'))
      deltaScans++;
    else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id'))
      fullScans++;
    if (
      sql.includes('catalog_associations') &&
      sql.trimStart().toUpperCase().startsWith('SELECT')
    )
      assocScans++;
    return origQuery(sql, ...(rest as []));
  }) as typeof db.query;

  // 1. mergeCatalog write -> workerCatalog syncs incrementally with 0 full scans and 0 association queries.
  mergeCatalog(
    db,
    'album',
    idOf('alb', 2),
    {
      name: 'Album 2',
      artist: 'Artist 2',
      image: 'https://i.scdn.co/image/alb2new',
    },
    'spotify-api',
  );
  expect(workerCatalog.find('album', 'Album 2', 'Artist 2')?.image).toBe(
    'https://i.scdn.co/image/alb2new',
  );
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(1);
  expect(assocScans).toBe(0);

  // 2. setImageOverride -> workerCatalog sees hidden override immediately via delta sync.
  setImageOverride(db, 'track', idOf('trk', 3), null);
  expect(workerCatalog.find('track', 'Track 3', 'Artist 3')?.image).toBeNull();
  expect(
    workerCatalog.trackArtworkIndex().trackWithArtwork('Track 3', 'Artist 3')
      ?.overrides?.image,
  ).toBeNull();
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(2);
  expect(assocScans).toBe(0);

  // 3. Association write via httpCatalog.select -> workerCatalog reloads associations without scanning catalog rows.
  httpCatalog.select('Track 1', 'Artist 1', edition2);
  const deltaScansBeforeWorkerAssocRead = deltaScans;
  expect(workerCatalog.find('track', 'Track 1', 'Artist 1')?.id).toBe(edition2);
  expect(
    workerCatalog.trackArtworkIndex().trackWithArtwork('Track 1', 'Artist 1')
      ?.id,
  ).toBe(edition2);
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(deltaScansBeforeWorkerAssocRead);
  expect(assocScans).toBe(1);

  // 4. Association deletion via httpCatalog.select(..., true) -> workerCatalog clears artworkTrackByKey.
  httpCatalog.select('Track 1', 'Artist 1', undefined, true);
  expect(workerCatalog.find('track', 'Track 1', 'Artist 1')).toBeNull();
  expect(
    workerCatalog.trackArtworkIndex().trackWithArtwork('Track 1', 'Artist 1'),
  ).toBeNull();
  expect(fullScans).toBe(0);
  expect(assocScans).toBe(2);

  // 5. restoreAssociations -> workerCatalog observes it on next read.
  expect(
    restoreAssociations(db, [
      {
        name: 'Track 1',
        artist: 'Artist 1',
        track_id: idOf('trk', 1),
        selected_at: '2026-09-08T12:00:00Z',
      },
    ]),
  ).toBe(1);
  expect(workerCatalog.find('track', 'Track 1', 'Artist 1')?.id).toBe(
    idOf('trk', 1),
  );
  expect(fullScans).toBe(0);
  expect(assocScans).toBe(3);
});

test('falls back cleanly to full reload on bulk delta (>25%) and backwards catalog_revision', () => {
  const db = memory();
  for (let i = 1; i <= 20; i++) {
    mergeCatalog(
      db,
      'track',
      idOf('trk', i),
      { name: `Song ${i}`, artist: `Artist ${i}`, image: null },
      'spotify-api',
    );
  }
  const catalog = createCatalog(db);
  catalog.snapshot();

  let fullScans = 0;
  let deltaScans = 0;
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >'))
      deltaScans++;
    else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id'))
      fullScans++;
    return origQuery(sql, ...(rest as []));
  }) as typeof db.query;

  // Bulk restore of 10 rows (> 25% of 20) triggers full reload.
  const bulkItems: CatalogItem[] = Array.from({ length: 10 }, (_, idx) => ({
    kind: 'track',
    id: idOf('blk', idx + 1),
    name: `Bulk ${idx + 1}`,
    artist: `Bulk Artist ${idx + 1}`,
    album: null,
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'spotify-api',
    recovered_at: '2026-01-01T00:00:00Z',
  }));
  expect(restoreCatalog(db, bulkItems)).toBe(10);
  expect(catalog.find('track', 'Bulk 5', 'Bulk Artist 5')?.id).toBe(
    idOf('blk', 5),
  );
  expect(fullScans).toBe(1);
  expect(deltaScans).toBe(0);

  // Backwards catalog_revision triggers full reload.
  writeState(db, 'catalog_revision', '1');
  expect(catalog.find('track', 'Song 1', 'Artist 1')?.id).toBe(idOf('trk', 1));
  expect(fullScans).toBe(2);
  expect(deltaScans).toBe(0);
});

test('incremental delta sync updates track candidate index on name, artist, and album renames with zero full scans', () => {
  const db = memory();
  const track1 = idOf('trk', 1);
  const track2 = idOf('trk', 2);
  for (let i = 1; i <= 12; i++) {
    mergeCatalog(
      db,
      'track',
      idOf('trk', i),
      {
        name: i <= 2 ? 'Shared Song' : `Other ${i}`,
        artist: i <= 2 ? 'Shared Artist' : `Artist ${i}`,
        album: i === 1 ? 'Zeta' : i === 2 ? 'Beta' : `Album ${i}`,
      },
      'spotify-api',
    );
  }

  const inc = createCatalog(db);
  expect(
    inc.candidates('Shared Song', 'Shared Artist').map((c) => c.id),
  ).toEqual([track2, track1]);

  let fullScans = 0;
  let deltaScans = 0;
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >'))
      deltaScans++;
    else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id'))
      fullScans++;
    return origQuery(sql, ...(rest as []));
  }) as typeof db.query;

  // Album rename re-orders candidates incrementally.
  mergeCatalog(db, 'track', track1, { album: 'Alpha' }, 'spotify-api');
  expect(
    inc.candidates('Shared Song', 'Shared Artist').map((c) => c.id),
  ).toEqual([track1, track2]);
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(1);

  // Track name rename moves track1 out of old bucket into new bucket.
  mergeCatalog(db, 'track', track1, { name: 'New Song' }, 'spotify-api');
  expect(
    inc.candidates('Shared Song', 'Shared Artist').map((c) => c.id),
  ).toEqual([track2]);
  expect(inc.candidates('New Song', 'Shared Artist').map((c) => c.id)).toEqual([
    track1,
  ]);
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(2);

  // Artist rename moves track1 out of old bucket (deleting empty bucket) into new bucket.
  mergeCatalog(db, 'track', track1, { artist: 'New Artist' }, 'spotify-api');
  expect(inc.candidates('New Song', 'Shared Artist')).toEqual([]);
  expect(inc.candidates('New Song', 'New Artist').map((c) => c.id)).toEqual([
    track1,
  ]);
  expect(fullScans).toBe(0);
  expect(deltaScans).toBe(3);

  // Verify parity with a fresh catalog load.
  const fresh = createCatalog(db);
  for (const [name, artist] of [
    ['Shared Song', 'Shared Artist'],
    ['New Song', 'Shared Artist'],
    ['New Song', 'New Artist'],
  ] as const) {
    expect(inc.candidates(name, artist)).toEqual(
      fresh.candidates(name, artist),
    );
  }
});

test('benchmark: single mergeCatalog + catalog.snapshot() completes in under 5 ms at 10k, 25k, and 50k tracks', () => {
  const sizes = [10_000, 25_000, 50_000];
  for (const trackCount of sizes) {
    const db = memory();
    const artistCount = Math.floor(trackCount * 0.1);
    const albumCount = Math.floor(trackCount * 0.04);
    const recoveredAt = '2026-01-01T00:00:00Z';

    db.transaction(() => {
      const insert = db.query(
        'INSERT INTO catalog (kind, id, data_json, updated_rev) VALUES (?,?,?,1)',
      );
      for (let i = 0; i < artistCount; i++) {
        const id = idOf('art', i);
        insert.run(
          'artist',
          id,
          JSON.stringify({
            kind: 'artist',
            id,
            name: `Artist ${i}`,
            artist: `Artist ${i}`,
            album: null,
            album_id: null,
            image: `https://i.scdn.co/image/art${i}`,
            genres: i % 3 === 0 ? ['indie'] : [],
            release_date: null,
            source: 'spotify-api',
            recovered_at: recoveredAt,
          }),
        );
      }
      for (let i = 0; i < albumCount; i++) {
        const id = idOf('alb', i);
        insert.run(
          'album',
          id,
          JSON.stringify({
            kind: 'album',
            id,
            name: `Album ${i}`,
            artist: `Artist ${i % artistCount}`,
            album: `Album ${i}`,
            album_id: id,
            image: `https://i.scdn.co/image/alb${i}`,
            genres: [],
            release_date: '2022-01-01',
            source: 'spotify-api',
            recovered_at: recoveredAt,
          }),
        );
      }
      for (let i = 0; i < trackCount; i++) {
        const id = idOf('trk', i);
        const albIdx = i % albumCount;
        const artIdx = i % artistCount;
        insert.run(
          'track',
          id,
          JSON.stringify({
            kind: 'track',
            id,
            name: `Track ${i}`,
            artist: `Artist ${artIdx}`,
            album: `Album ${albIdx}`,
            album_id: idOf('alb', albIdx),
            image: `https://i.scdn.co/image/trk${i}`,
            genres: [],
            release_date: '2022-01-01',
            source: 'spotify-api',
            recovered_at: recoveredAt,
          }),
        );
      }
      writeState(db, 'catalog_revision', '1');
    })();

    const catalog = createCatalog(db);
    // Warm cold load once.
    const coldSnap = catalog.snapshot();
    expect(coldSnap.find('track', 'Track 0', 'Artist 0')?.id).toBe(
      idOf('trk', 0),
    );

    // Warm up JIT with 2 single-item writes.
    for (let w = 0; w < 2; w++) {
      mergeCatalog(
        db,
        'track',
        idOf('trk', w),
        { image: `https://i.scdn.co/image/warm${w}` },
        'spotify-api',
      );
      catalog.snapshot();
    }

    // Measure 5 runs and take median.
    const timings: number[] = [];
    for (let r = 0; r < 5; r++) {
      const targetId = idOf('trk', 100 + r);
      const t0 = performance.now();
      mergeCatalog(
        db,
        'track',
        targetId,
        { image: `https://i.scdn.co/image/bench${r}` },
        'spotify-api',
      );
      const snap = catalog.snapshot();
      const elapsed = performance.now() - t0;
      timings.push(elapsed);
      expect(
        snap.find(
          'track',
          `Track ${100 + r}`,
          `Artist ${(100 + r) % artistCount}`,
        )?.image,
      ).toBe(`https://i.scdn.co/image/bench${r}`);
    }
    timings.sort((a, b) => a - b);
    const medianMs = timings[Math.floor(timings.length / 2)];
    console.log(
      `[catalog-delta-sync bench] ${trackCount} tracks: median mergeCatalog+snapshot = ${medianMs.toFixed(3)} ms (runs: ${timings.map((t) => t.toFixed(2)).join(', ')} ms)`,
    );
    expect(medianMs).toBeLessThan(5);
    db.close();
  }
});

test('delta updates flush deferred artist renames, credit removals, and final unstored credit deletion', () => {
  const db = memory();
  const storedArtistId = idOf('art', 1);
  const unstoredArtistId = idOf('art', 2);
  const rivalArtistId = idOf('art', 3);
  const albumId = idOf('alb', 1);
  const trackId = idOf('trk', 1);
  const rivalTrackId = idOf('trk', 2);

  // Seed enough filler rows so single-item updates take the incremental delta path.
  for (let i = 10; i < 25; i++) {
    mergeCatalog(
      db,
      'track',
      idOf('trk', i),
      { name: `Filler ${i}`, artist: `Filler Artist ${i}`, image: null },
      'spotify-api',
    );
  }
  mergeCatalog(
    db,
    'artist',
    storedArtistId,
    {
      name: 'Original Stored',
      image: 'https://i.scdn.co/image/stored1',
      genres: ['rock'],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'album',
    albumId,
    {
      name: 'Credit Album',
      artist: 'Credit Album Name',
      artists: [{ id: unstoredArtistId, name: 'Credit Album Name' }],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    trackId,
    {
      name: 'Credit Track',
      artist: 'Credit Track Name',
      artists: [{ id: unstoredArtistId, name: 'Credit Track Name' }],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    rivalTrackId,
    {
      name: 'Rival Track',
      artist: 'Credit Track Name',
      artists: [{ id: rivalArtistId, name: 'Credit Track Name' }],
    },
    'spotify-api',
  );

  const inc = createCatalog(db);
  // Warm incremental catalog.
  expect(inc.artistById(unstoredArtistId)?.name).toBe('Credit Album Name');
  expect(inc.find('artist', 'Credit Track Name', '')).toBeNull();

  let fullScans = 0;
  let deltaScans = 0;
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >'))
      deltaScans++;
    else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id'))
      fullScans++;
    return origQuery(sql, ...(rest as []));
  }) as typeof db.query;

  const assertArtistParity = () => {
    const scansBefore = fullScans;
    const fresh = createCatalog(db);
    for (const aid of [storedArtistId, unstoredArtistId, rivalArtistId]) {
      expect(inc.artistById(aid)).toEqual(fresh.artistById(aid));
    }
    for (const name of [
      'Original Stored',
      'Renamed Stored',
      'Credit Album Name',
      'Credit Track Name',
    ]) {
      expect(inc.find('artist', name, '')).toEqual(
        fresh.find('artist', name, ''),
      );
      expect(inc.artistCandidates([name])).toEqual(
        fresh.artistCandidates([name]),
      );
    }
    // Only the fresh catalog should have performed a full scan.
    expect(fullScans).toBe(scansBefore + 1);
  };

  // 1. Rename stored artist: old alias is cleared, new alias resolves.
  const scansBeforeStep1 = fullScans;
  mergeCatalog(
    db,
    'artist',
    storedArtistId,
    { name: 'Renamed Stored' },
    'spotify-api',
  );
  expect(inc.find('artist', 'Original Stored', '')).toBeNull();
  expect(inc.find('artist', 'Renamed Stored', '')?.id).toBe(storedArtistId);
  expect(fullScans).toBe(scansBeforeStep1);
  expect(deltaScans).toBe(1);
  assertArtistParity();

  // 2. Replace album credit so unstoredArtistId loses its album credit: falls back to track credit name and clears old album alias.
  const scansBeforeStep2 = fullScans;
  const replacementArtistId = idOf('art', 4);
  mergeCatalog(
    db,
    'album',
    albumId,
    { artists: [{ id: replacementArtistId, name: 'Replacement Artist' }] },
    'spotify-api',
  );
  expect(inc.artistById(unstoredArtistId)?.name).toBe('Credit Track Name');
  expect(inc.find('artist', 'Credit Album Name', '')).toBeNull();
  expect(inc.find('artist', 'Credit Track Name', '')).toBeNull(); // still ambiguous with rival
  expect(inc.find('artist', 'Replacement Artist', '')?.id).toBe(
    replacementArtistId,
  );
  expect(fullScans).toBe(scansBeforeStep2);
  expect(deltaScans).toBe(2);
  assertArtistParity();

  // 3. Replace final credit of unstoredArtistId: deletes synthetic byId entry and disambiguates rival alias.
  const scansBeforeStep3 = fullScans;
  mergeCatalog(
    db,
    'track',
    trackId,
    { artists: [{ id: replacementArtistId, name: 'Replacement Artist' }] },
    'spotify-api',
  );
  expect(inc.artistById(unstoredArtistId)).toBeNull();
  expect(inc.find('artist', 'Credit Track Name', '')?.id).toBe(rivalArtistId);
  expect(fullScans).toBe(scansBeforeStep3);
  expect(deltaScans).toBe(3);
  assertArtistParity();

  // 4. Replace final credit of rivalArtistId: deletes synthetic byId entry and clears alias completely.
  const scansBeforeStep4 = fullScans;
  mergeCatalog(
    db,
    'track',
    rivalTrackId,
    { artists: [{ id: replacementArtistId, name: 'Replacement Artist' }] },
    'spotify-api',
  );
  expect(inc.artistById(rivalArtistId)).toBeNull();
  expect(inc.find('artist', 'Credit Track Name', '')).toBeNull();
  expect(inc.artistCandidates(['Credit Track Name'])).toEqual([]);
  expect(fullScans).toBe(scansBeforeStep4);
  expect(deltaScans).toBe(4);
  assertArtistParity();
});

test('cold fullLoad scales linearly for prolific unstored artists and album-first stored artists', () => {
  const buildProlificDb = (trackCount: number) => {
    const db = memory();
    const unstoredId = idOf('art', 1);
    const storedId = idOf('art', 2);
    const recoveredAt = '2026-01-01T00:00:00Z';

    db.transaction(() => {
      const insert = db.query(
        'INSERT INTO catalog (kind, id, data_json, updated_rev) VALUES (?,?,?,1)',
      );
      insert.run(
        'artist',
        storedId,
        JSON.stringify({
          kind: 'artist',
          id: storedId,
          name: 'Stored Prolific',
          artist: 'Stored Prolific',
          album: null,
          album_id: null,
          image: 'https://i.scdn.co/image/storedprolific',
          genres: ['electronic'],
          release_date: null,
          source: 'spotify-api',
          recovered_at: recoveredAt,
        }),
      );
      for (let i = 0; i < trackCount; i++) {
        const tid = idOf('trk', i);
        insert.run(
          'track',
          tid,
          JSON.stringify({
            kind: 'track',
            id: tid,
            name: `Track ${i}`,
            artist: 'Unstored Prolific',
            album: `Album ${i % 50}`,
            album_id: null,
            image: null,
            genres: [],
            release_date: '2022-01-01',
            source: 'spotify-api',
            recovered_at: recoveredAt,
            artists: [{ id: unstoredId, name: 'Unstored Prolific' }],
          }),
        );
      }
      for (let i = 0; i < trackCount / 2; i++) {
        const aid = idOf('alb', i);
        insert.run(
          'album',
          aid,
          JSON.stringify({
            kind: 'album',
            id: aid,
            name: `Stored Album ${i}`,
            artist: 'Stored Prolific',
            album: `Stored Album ${i}`,
            album_id: aid,
            image: null,
            genres: [],
            release_date: '2022-01-01',
            source: 'spotify-api',
            recovered_at: recoveredAt,
            artists: [{ id: storedId, name: 'Stored Prolific' }],
          }),
        );
      }
      writeState(db, 'catalog_revision', '1');
    })();

    return { db, unstoredId, storedId };
  };

  const { db, unstoredId, storedId } = buildProlificDb(4_000);
  try {
    const t0 = performance.now();
    const snap = createCatalog(db).snapshot();
    const elapsedMs = performance.now() - t0;

    expect(snap.artistById(unstoredId)?.name).toBe('Unstored Prolific');
    expect(snap.find('artist', 'Unstored Prolific', '')?.id).toBe(unstoredId);
    expect(snap.artistById(storedId)?.image).toBe(
      'https://i.scdn.co/image/storedprolific',
    );
    expect(snap.find('artist', 'Stored Prolific', '')?.id).toBe(storedId);
    // Previously quadratic O(K^2) took ~800-1000+ ms at 4k tracks; deferred flush is linear (~100 ms).
    expect(elapsedMs).toBeLessThan(500);
  } finally {
    db.close();
  }
});
