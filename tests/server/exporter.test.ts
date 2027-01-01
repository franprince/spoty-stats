import { addExclusion, listExclusions } from '../../src/server/exclusions';
import { Database } from 'bun:sqlite';
import { afterEach, expect, spyOn, test } from 'bun:test';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, writeState } from '../../src/server/database';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
  trackDatabase,
} from './fixtures/database';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';
import { createExports } from '../../src/server/exporter';
import {
  buildPartialExportQueries,
  candidatesKey,
  openExportDatabase,
  selectCatalog,
  SELECTED_OBSERVATIONS_DDL,
  streamPartialExport,
  type CatalogSelectionKeys,
} from '../../src/server/export-worker';
import {
  exportBackup,
  importHistory,
  normalize,
} from '../../src/server/importer';
import {
  exportAssociations,
  exportCatalog,
  mergeCatalog,
  restoreAssociations,
  restoreCatalog,
} from '../../src/server/catalog';
import {
  exportTrackGroups,
  restoreTrackGroups,
} from '../../src/server/track-groups';
import type { PreparedExport } from '../../src/shared/archive-export';
import type { CatalogItem, Observation } from '../../src/shared/types';
import { createArtists, exportArtistSettings } from '../../src/server/artists';
import { setImageOverride } from '../../src/server/catalog';

afterEach(closeDatabases);
afterEach(removeTempDirs);

async function fixture() {
  const directory = createTempDir('spotystats-export-test-');
  const path = join(directory, 'archive.db');
  const db = trackDatabase(openDatabase(path));
  async function controller() {
    const manager = await createExports(db, path);
    onBeforeDatabaseClose(() => manager.close());
    return manager;
  }
  return { directory, path, db, controller, exports: await controller() };
}
const id = (letter: string) => letter.repeat(22);
const uri = (letter: string) => `spotify:track:${id(letter)}`;
const extended = (
  ts = '2026-01-01T12:00:00Z',
  ms = 1500,
  letter = 'a',
  patch: Record<string, unknown> = {},
) => ({
  ts,
  ms_played: ms,
  master_metadata_track_name: 'Café',
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: uri(letter),
  custom_field: 'original',
  skipped: false,
  ...patch,
});
const recent = (ts = '2026-01-01T12:00:00.000Z', letter = 'a') => ({
  played_at: ts,
  track: {
    id: id(letter),
    uri: uri(letter),
    name: 'Café',
    artists: [{ name: 'Artist' }],
    duration_ms: 180000,
  },
});
type Payload = ReturnType<typeof exportBackup> & {
  partial: boolean;
  notice: string;
  observations: Observation[];
  imports: { id: string; name: string; records: number; rejected: number }[];
  source_records: {
    import_id: string;
    row_number: number;
    observation_id: string;
    raw_json: string | null;
  }[];
  import_observations: { import_id: string; observation_id: string }[];
};
async function contents(exports: Exports, prepared: PreparedExport) {
  const response = await exports.download(prepared.id);
  const text = await response.text();
  expect(Buffer.byteLength(text)).toBe(prepared.bytes);
  expect(response.headers.get('Content-Length')).toBe(String(prepared.bytes));
  return { text, backup: JSON.parse(text) as Payload };
}
const checkpoints = (db: ReturnType<typeof openDatabase>) =>
  db
    .query<{ key: string; value: string }, []>(
      "SELECT * FROM state WHERE key LIKE 'archive_export_checkpoint:%' ORDER BY key",
    )
    .all();

// Real disk setup, worker startup and backup restores can exceed Bun's 5s
// default on shared CI runners. Keep a bounded integration-test budget.
test('selective backups retain complete relevant artist decisions and artwork without exporting unselected listening', async () => {
  const f = await fixture();
  importHistory(f.db, 'artist-names.json', [
    extended('2026-01-01T12:00:00Z', 60000, 'a'),
    extended('2026-01-02T12:00:00Z', 60000, 'b', {
      master_metadata_album_artist_name: 'Alias',
    }),
    extended('2026-01-03T12:00:00Z', 60000, 'c', {
      master_metadata_album_artist_name: 'Unrelated',
    }),
  ]);
  const artists = createArtists(f.db);
  for (const [key, letter] of [
    ['artist', 'j'],
    ['alias', 'k'],
    ['unrelated', 'l'],
  ])
    artists.profile({
      key,
      revision: artists.configuration(key).revision,
      id: id(letter),
    });
  const group = artists.group({
    key: 'artist',
    revision: artists.configuration('artist').revision,
    name: 'Combined',
    members: ['artist', 'alias'],
  });
  artists.profile({
    key: group.key,
    revision: artists.configuration(group.key).revision,
    id: id('m'),
  });
  setImageOverride(f.db, 'artist', id('m'), 'https://i.scdn.co/image/abc');
  const prepared = await f.exports.prepare({
    source: 'all',
    from: '2026-01-01',
    to: '2026-01-01',
  });
  const { backup } = await contents(f.exports, prepared);
  expect(backup.version).toBe(9);
  expect(backup.observations).toHaveLength(1);
  expect(backup.observations[0].artist).toBe('Artist');
  expect(backup.artist_groups[0].members).toEqual(['alias', 'artist']);
  expect(backup.artist_profiles.map((p) => p.artist_id).sort()).toEqual(
    ['j', 'k', 'm'].map(id),
  );
  expect(backup.catalog.some((c) => c.id === id('l'))).toBe(false);
  const restored = memory();
  importHistory(restored, 'partial.json', backup);
  const settings = exportArtistSettings(restored);
  expect(settings.artist_groups).toEqual(backup.artist_groups);
  expect(settings.artist_profiles).toEqual(backup.artist_profiles);
  const restoredArtists = createArtists(restored);
  expect(restoredArtists.find(group.key)?.image).toBe(
    'https://i.scdn.co/image/abc',
  );
  expect(
    restoredArtists
      .configuration(group.key)
      .members.find((m) => m.key === 'alias')?.count,
  ).toBe(0);
  const undone = memory();
  importHistory(undone, 'partial.json', backup);
  const undoneArtists = createArtists(undone);
  undoneArtists.undo({
    key: group.key,
    revision: undoneArtists.configuration(group.key).revision,
  });
  const undoneCopy = memory();
  importHistory(undoneCopy, 'after-undo.json', exportBackup(undone));
  expect(
    exportArtistSettings(undoneCopy)
      .artist_profiles.map((p) => p.artist_id)
      .sort(),
  ).toEqual(['j', 'k'].map(id));
  // Later observations use the explicit decision carried by the partial backup.
  importHistory(restored, 'later.json', [
    extended('2026-01-02T12:00:00Z', 60000, 'b', {
      master_metadata_album_artist_name: 'Alias',
    }),
  ]);
  expect(
    restoredArtists
      .configuration(group.key)
      .members.find((m) => m.key === 'alias')?.count,
  ).toBe(1);
}, 30000);

test('selective v6 restores exact observations, repeats, raw variants and original row numbers without operational state', async () => {
  const f = await fixture();
  importHistory(f.db, 'mixed.json', [
    extended('2026-01-01T00:00:00Z', 0),
    null,
    extended('2026-01-01T12:00:00Z', 1500),
    extended('2026-01-01T12:00:00Z', 1500),
    extended('2026-01-01T23:59:59.999Z', 17, 'b'),
    extended('2026-01-02T00:00:00Z', 12000),
  ]);
  importHistory(f.db, 'variant.json', [
    extended('2026-01-01T12:00:00Z', 1500, 'a', {
      custom_field: 'raw variant',
    }),
  ]);
  importHistory(f.db, 'recent.json', [recent('2026-01-01T13:00:00.001Z')]);
  importHistory(f.db, 'standard.json', [
    {
      endTime: '2026-01-01 15:00',
      trackName: 'Café',
      artistName: 'Artist',
      msPlayed: 3,
    },
  ]);
  writeState(f.db, 'spotify_credentials', 'fixture-secret-not-for-export');
  writeState(f.db, 'archive_export_checkpoint:unrelated', '12345');
  f.db
    .query('INSERT INTO metadata VALUES (?,?,?)')
    .run('private-uri', 'private-artwork', '2026-01-01');
  f.db
    .query('INSERT INTO metadata_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(
      'private-job',
      'track',
      id('a'),
      'spotify-api',
      'queued',
      0,
      0,
      0,
      0,
      null,
      '2026-01-01',
    );
  const before = exportBackup(f.db);
  const prepared = await f.exports.prepare({
    source: 'all',
    from: '2026-01-01',
    to: '2026-01-01',
  });
  const { backup, text } = await contents(f.exports, prepared);
  const expected = (before.observations as Observation[]).filter(
    (row) => row.occurred_at < Date.parse('2026-01-02T00:00:00Z'),
  );
  expect(prepared.observations).toBe(6);
  expect(backup.observations).toEqual(expected);
  expect(backup.observations.map((row) => row.ms_played)).toContain(null);
  expect(backup.observations.map((row) => row.ms_played)).toContain(0);
  expect(
    backup.observations.find((row) => row.source === 'recent')
      ?.track_duration_ms,
  ).toBe(180000);
  const selected = new Set(expected.map((row) => row.id));
  expect(backup.source_records).toEqual(
    (before.source_records as Payload['source_records']).filter((row) =>
      selected.has(row.observation_id),
    ),
  );
  expect(backup.import_observations).toEqual(
    (before.import_observations as Payload['import_observations']).filter(
      (row) => selected.has(row.observation_id),
    ),
  );
  const mixed = backup.imports.find((row) => row.name === 'mixed.json')!;
  expect(mixed).toMatchObject({ records: 6, rejected: 1 });
  expect(
    backup.source_records
      .filter((row) => row.import_id === mixed.id)
      .map((row) => row.row_number),
  ).toEqual([0, 2, 3, 4]);
  expect(backup.source_records.some((row) => row.raw_json === null)).toBe(true);
  expect(text).toContain('raw variant');
  expect(backup.rejected_records).toEqual([]);
  expect(backup.partial).toBe(true);
  expect(backup.notice).toContain('not a full archive backup');
  for (const secret of [
    'fixture-secret',
    'private-job',
    'private-artwork',
    'observation_arrivals',
    'archive_export_checkpoint',
    'metadata_jobs',
  ])
    expect(text).not.toContain(secret);
  const restored = memory();
  expect(importHistory(restored, prepared.filename, backup).inserted).toBe(
    expected.length,
  );
  expect(exportBackup(restored).observations).toEqual(expected);
  expect(exportBackup(restored).source_records).toEqual(backup.source_records);
  expect(
    importHistory(restored, prepared.filename, backup).already_imported,
  ).toBe(true);
  expect(exportBackup(f.db).observations).toEqual(before.observations);
});

test('preview and repeated downloads do not confirm; frozen artifacts and monotonic confirmations include late arrivals', async () => {
  const f = await fixture();
  importHistory(f.db, 'recent.json', [recent('2026-06-01T12:00:00Z')]);
  const first = await f.exports.prepare({});
  expect(first).toMatchObject({
    source: 'recent',
    from: null,
    to: null,
    incremental: false,
    observations: 1,
  });
  const frozen = (await contents(f.exports, first)).text;
  const preview = await f.exports.prepare({ incremental: true });
  expect(preview.observations).toBe(1);
  expect(checkpoints(f.db)).toEqual([]);
  importHistory(f.db, 'late.json', [recent('2010-01-01T12:00:00Z', 'b')]);
  expect((await contents(f.exports, first)).text).toBe(frozen);
  expect(checkpoints(f.db)).toEqual([]);
  expect(await f.exports.confirm(first.id)).toEqual({ confirmed: true });
  expect(checkpoints(f.db).map((row) => Number(row.value))).toEqual([
    first.watermark,
  ]);
  await f.exports.close();
  const exports = await f.controller();
  const late = await exports.prepare({ incremental: true });
  expect(late.observations).toBe(1);
  expect(
    (await contents(exports, late)).backup.observations[0].occurred_at,
  ).toBe(Date.parse('2010-01-01T12:00:00Z'));
  importHistory(f.db, 'same-time.json', [recent('2026-06-01T12:00:00Z', 'c')]);
  const newer = await exports.prepare({});
  expect(newer.observations).toBe(3);
  await exports.confirm(newer.id);
  await exports.confirm(late.id);
  await exports.confirm(newer.id);
  expect(checkpoints(f.db).map((row) => Number(row.value))).toEqual([
    newer.watermark,
  ]);
  const catalogOnly = recent('2026-06-01T12:00:00Z', 'c');
  catalogOnly.track.duration_ms = 222000;
  expect(
    importHistory(f.db, 'metadata-change.json', [catalogOnly]).inserted,
  ).toBe(0);
  await exports.close();
  const restarted = await f.controller();
  expect((await restarted.prepare({ incremental: true })).observations).toBe(0);
  // Same source/date scope, independently of the incremental switch.
  expect((await restarted.prepare({ incremental: false })).observations).toBe(
    3,
  );
});

test('checkpoints belong only to the normalized source/from/to scope and retain late records inside UTC bounds', async () => {
  const f = await fixture();
  importHistory(f.db, 'history.json', [
    extended('2026-01-01T00:00:00Z'),
    extended('2026-01-02T00:00:00Z'),
  ]);
  importHistory(f.db, 'recent.json', [recent('2026-01-01T23:59:59.999Z')]);
  const filters = {
    source: 'all' as const,
    from: '2026-01-01',
    to: '2026-01-01',
  };
  const first = await f.exports.prepare(filters);
  expect(first.observations).toBe(2);
  await f.exports.confirm(first.id);
  importHistory(f.db, 'backfill.json', [
    extended('2026-01-01T01:00:00Z', 2, 'b'),
    extended('2025-12-31T23:59:59.999Z'),
  ]);
  const incremental = await f.exports.prepare({
    ...filters,
    incremental: true,
  });
  expect(incremental.observations).toBe(1);
  await f.exports.close();
  const exports = await f.controller();
  expect(
    (
      await exports.prepare({
        ...filters,
        source: 'extended',
        incremental: true,
      })
    ).observations,
  ).toBe(2);
  expect(
    (await exports.prepare({ ...filters, to: '2026-01-02', incremental: true }))
      .observations,
  ).toBe(4);
  expect(checkpoints(f.db)).toHaveLength(1);
});

const cached = (
  kind: CatalogItem['kind'],
  letter: string,
  patch: Partial<CatalogItem> = {},
): CatalogItem => ({
  kind,
  id: id(letter),
  name: 'Café',
  artist: 'Artist',
  album: null,
  album_id: null,
  image: null,
  genres: [],
  release_date: null,
  source: 'legacy-cache',
  recovered_at: '2026-09-12T00:00:00Z',
  ...patch,
});

test('keeps whole observed groups, every matching catalog candidate, associations and transitive album/artist dependencies', async () => {
  const f = await fixture();
  importHistory(f.db, 'groups.json', [
    extended(undefined, 0, 'a'),
    extended('2026-01-01T12:01:00Z', 1, 'b'),
    extended('2026-01-01T12:02:00Z', 2, 'c', {
      master_metadata_track_name: 'Other',
    }),
    extended('2026-01-02T12:03:00Z', 3, 'd', {
      master_metadata_track_name: 'Other',
    }),
  ]);
  restoreTrackGroups(f.db, [
    {
      key: uri('a'),
      members: [uri('a'), uri('b')],
      joined_at: '2026-09-12T00:00:00Z',
    },
    {
      key: uri('c'),
      members: [uri('c'), uri('d')],
      joined_at: '2026-09-12T00:00:00Z',
    },
  ]);
  restoreCatalog(f.db, [
    cached('track', 'a', {
      name: 'Different catalog title',
      album_id: id('e'),
      artists: [{ id: id('f'), name: 'Artist' }],
    }),
    cached('track', 'y', {
      name: ' CAFE\u0301 ',
      artist: ' ARTIST ',
      album_id: id('e'),
    }),
    cached('track', 'z', { album_id: id('e') }),
    cached('track', 'w', { name: 'Ｃａｆé', artist: 'Ａｒｔｉｓｔ' }),
    cached('track', 'x', {
      name: 'Saved display edition',
      album_id: id('h'),
      overrides: { image: 'https://i.scdn.co/image/abc123' },
      fields: {
        name: { source: 'legacy-cache', status: 'supplied', fetched_at: null },
      },
    }),
    cached('album', 'e', { artists: [{ id: id('g'), name: 'Album artist' }] }),
    cached('album', 'h', {
      artists: [{ id: id('q'), name: 'Identity without metadata' }],
    }),
    cached('artist', 'f'),
    cached('artist', 'g'),
    cached('track', 'u', { name: 'Unrelated', album_id: id('u') }),
    cached('album', 'u'),
    cached('artist', 'u'),
  ]);
  restoreAssociations(f.db, [
    {
      name: 'café',
      artist: 'artist',
      track_id: id('x'),
      selected_at: '2026-09-12T00:00:00Z',
    },
    {
      name: 'unrelated',
      artist: 'artist',
      track_id: id('u'),
      selected_at: '2026-09-12T00:00:00Z',
    },
  ]);
  const before = exportBackup(f.db);
  const prepared = await f.exports.prepare({ source: 'all', to: '2026-01-01' });
  const { backup } = await contents(f.exports, prepared);
  expect(backup.track_groups).toEqual([before.track_groups[0]]);
  expect(backup.catalog).toEqual(
    exportCatalog(f.db).filter((item) => item.id !== id('u')),
  );
  expect(backup.catalog.some((item) => item.id === id('q'))).toBe(false);
  expect(backup.associations).toEqual([
    {
      name: 'café',
      artist: 'artist',
      track_id: id('x'),
      selected_at: '2026-09-12T00:00:00Z',
    },
  ]);
  const restored = memory();
  importHistory(restored, 'partial.json', backup);
  expect(exportTrackGroups(restored)).toEqual(backup.track_groups);
  expect(exportCatalog(restored)).toEqual(backup.catalog);
  expect(exportBackup(restored).observations).toEqual(backup.observations);
  expect(importHistory(restored, 'again.json', backup).already_imported).toBe(
    true,
  );
});

test('rejects unknown options, invalid types/dates/ranges before consuming an artifact slot; empty exports restore', async () => {
  const f = await fixture();
  for (const input of [
    null,
    [],
    'recent',
    { unknown: true },
    { source: 'spotify' },
    { source: null },
    { source: undefined },
    { incremental: 'true' },
    { incremental: null },
    { from: 2026 },
    { from: null },
    { from: '' },
    { from: '2026-02-30' },
    { to: '2025-02-29' },
    { from: '2026-1-01' },
    { to: '2026-01-01T00:00:00Z' },
    { from: '2026-02-01', to: '2026-01-01' },
  ])
    await expect(f.exports.prepare(input)).rejects.toThrow();
  const prepared = await f.exports.prepare({
    from: '2024-02-29',
    to: '2024-02-29',
  });
  expect(prepared.observations).toBe(0);
  const { backup } = await contents(f.exports, prepared);
  expect(backup.imports).toEqual([]);
  expect(backup.catalog).toEqual([]);
  expect(backup.track_groups).toEqual([]);
  expect(importHistory(memory(), 'empty.json', backup).inserted).toBe(0);
  expect(checkpoints(f.db)).toEqual([]);
});

test('limits prepared/running artifacts, uses private modes, rejects unsafe IDs, and expires without confirmation', async () => {
  const f = await fixture();
  const first = f.exports.prepare({});
  const second = f.exports.prepare({ source: 'all' });
  await expect(f.exports.prepare({ source: 'standard' })).rejects.toThrow(
    'Two exports',
  );
  const results = await Promise.all([first, second]);
  const directory = join(f.directory, 'exports');
  expect(statSync(directory).mode & 0o777).toBe(0o700);
  expect(readdirSync(directory)).toHaveLength(2);
  for (const result of results)
    expect(statSync(join(directory, result.id + '.json')).mode & 0o777).toBe(
      0o600,
    );
  await expect(f.exports.download('../archive.db')).rejects.toThrow(
    'not found',
  );
  await expect(f.exports.confirm(results[0].id + '/..')).rejects.toThrow(
    'not found',
  );
  const clock = spyOn(Date, 'now').mockReturnValue(Date.now() + 3600001);
  try {
    await expect(f.exports.confirm(results[0].id)).rejects.toThrow('expired');
    await expect(f.exports.download(results[1].id)).rejects.toThrow('expired');
  } finally {
    clock.mockRestore();
  }
  expect(readdirSync(directory)).toEqual([]);
  expect(checkpoints(f.db)).toEqual([]);
  expect((await f.exports.prepare({})).observations).toBe(0);
});

test('reports a failed child and frees its slot; restart cleanup only removes UUID artifacts', async () => {
  const f = await fixture();
  importHistory(f.db, 'extended.json', [extended()]);
  f.db
    .query('INSERT INTO catalog (kind, id, data_json) VALUES (?,?,?)')
    .run('track', id('a'), 'malformed JSON');
  await expect(f.exports.prepare({ source: 'extended' })).rejects.toThrow(
    'Export preparation failed',
  );
  expect(checkpoints(f.db)).toEqual([]);
  expect(readdirSync(join(f.directory, 'exports'))).toEqual([]);
  f.db.run('DELETE FROM catalog');
  const prepared = await f.exports.prepare({});
  await f.exports.close();
  writeFileSync(
    join(f.directory, 'exports', prepared.id + '.json'),
    'orphaned synthetic artifact',
  );
  writeFileSync(join(f.directory, 'exports', 'keep.txt'), 'unrelated file');
  const restarted = await f.controller();
  expect(readdirSync(join(f.directory, 'exports'))).toEqual(['keep.txt']);
  await expect(restarted.download(prepared.id)).rejects.toThrow('not found');
  await expect(restarted.confirm(prepared.id)).rejects.toThrow('not found');
  expect((await restarted.prepare({})).observations).toBe(0);
});

test('worker enforces its remaining byte budget before writing an artifact', async () => {
  const f = await fixture();
  const output = join(
    f.directory,
    'exports',
    'a0000000-0000-4000-8000-000000000000.json',
  );
  const child = Bun.spawn({
    cmd: [
      process.execPath,
      '--no-env-file',
      join(import.meta.dir, '../../src/server/export-worker.ts'),
      f.path,
      output,
      JSON.stringify({
        source: 'all',
        from: null,
        to: null,
        incremental: false,
      }),
      'archive_export_checkpoint:test',
      '10',
    ],
    cwd: f.directory,
    env: { TZ: 'UTC' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ]);
  expect(code).toBe(1);
  expect(stderr).toContain('storage limit');
  expect(readdirSync(join(f.directory, 'exports'))).toEqual([]);
  expect(checkpoints(f.db)).toEqual([]);
});

test('close terminates a running child, cancels queued preparation, and leaves no artifacts or checkpoints', async () => {
  const f = await fixture();
  const spawn = spyOn(Bun, 'spawn');
  try {
    const outcomes = Promise.allSettled([
      f.exports.prepare({}),
      f.exports.prepare({ source: 'all' }),
    ]);
    // Wait for the first spawn, without letting its pipe reads complete.
    for (let turn = 0; turn < 20 && !spawn.mock.calls.length; turn++)
      await Promise.resolve();
    expect(spawn.mock.calls).toHaveLength(1);
    const closed = f.exports.close();
    expect(f.exports.close()).toBe(closed);
    await closed;
    expect((await outcomes).map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(readdirSync(join(f.directory, 'exports'))).toEqual([]);
    expect(checkpoints(f.db)).toEqual([]);
    await expect(f.exports.prepare({})).rejects.toThrow('closed');
  } finally {
    spawn.mockRestore();
  }
});

test('release frees a completed slot without confirming or deleting arbitrary files, including after confirmation', async () => {
  const f = await fixture();
  importHistory(f.db, 'recent.json', [recent()]);
  const first = await f.exports.prepare({});
  const second = await f.exports.prepare({ source: 'all' });
  const saved = join(f.directory, 'saved-export.json');
  writeFileSync(saved, (await contents(f.exports, first)).text);
  const unknown = 'b0000000-0000-4000-8000-000000000000';
  const unowned = join(f.directory, 'exports', unknown + '.json');
  writeFileSync(unowned, 'not registered to this controller');
  await expect(f.exports.release('../saved-export.json')).rejects.toThrow(
    'not found',
  );
  await expect(f.exports.release(unknown)).rejects.toThrow('not found');
  expect(await Bun.file(unowned).text()).toBe(
    'not registered to this controller',
  );
  expect(await f.exports.release(first.id)).toEqual({ discarded: true });
  expect(
    await Bun.file(join(f.directory, 'exports', first.id + '.json')).exists(),
  ).toBe(false);
  expect(await Bun.file(saved).exists()).toBe(true);
  expect(checkpoints(f.db)).toEqual([]);
  await expect(f.exports.download(first.id)).rejects.toThrow('not found');
  await expect(f.exports.confirm(first.id)).rejects.toThrow('not found');
  await expect(f.exports.release(first.id)).rejects.toThrow('not found');
  expect((await f.exports.prepare({ incremental: true })).observations).toBe(1);
  await f.exports.confirm(second.id);
  const confirmed = checkpoints(f.db);
  // Confirmation leaves the artifact available until explicit release or expiry.
  expect((await contents(f.exports, second)).backup.observations).toHaveLength(
    1,
  );
  await f.exports.release(second.id);
  expect(checkpoints(f.db)).toEqual(confirmed);
  expect(await Bun.file(saved).exists()).toBe(true);
});

test('selective exports retain excluded raw records and only relevant complete exclusion rules', async () => {
  const f = await fixture();
  importHistory(f.db, 'history.json', [
    extended('2026-01-01T12:00:00Z'),
    extended('2026-01-02T12:00:00Z', 1500, 'b'),
    extended('2026-02-01T12:00:00Z', 1500, 'c', {
      master_metadata_album_artist_name: 'Other',
    }),
  ]);
  restoreTrackGroups(f.db, [
    {
      key: uri('a'),
      members: [uri('a'), uri('b')],
      joined_at: new Date().toISOString(),
    },
  ]);
  const relevant = addExclusion(f.db, { kind: 'track', key: uri('a') });
  addExclusion(f.db, { kind: 'artist', key: 'other' });
  const prepared = await f.exports.prepare({
    source: 'all',
    from: '2026-01-01',
    to: '2026-01-01',
  });
  const { backup } = await contents(f.exports, prepared);
  expect(backup.version).toBe(9);
  expect(backup.observations).toHaveLength(1);
  expect(backup.exclusions).toEqual([relevant]);
  expect(backup.exclusions[0].members).toEqual([uri('a'), uri('b')]);
  const restored = memory();
  importHistory(restored, 'partial.json', backup);
  expect(listExclusions(restored)).toEqual([relevant]);
});

test('full-range streamed partial export matches exportBackup fields and restores cleanly', async () => {
  const f = await fixture();
  importHistory(f.db, 'history.json', [
    extended('2026-01-01T12:00:00Z', 180000, 'a', {
      master_metadata_track_name: 'Café 🎵',
    }),
    extended('2026-01-02T12:00:00Z', 210000, 'b', {
      master_metadata_track_name: 'Second 🎧',
      master_metadata_album_artist_name: 'Artist Two',
    }),
  ]);
  importHistory(f.db, 'variant.json', [
    extended('2026-01-01T12:00:00Z', 180000, 'a', {
      master_metadata_track_name: 'Café 🎵',
      custom_field: 'different-raw',
    }),
  ]);
  addExclusion(f.db, { kind: 'artist', key: 'artist two' });

  const direct = exportBackup(f.db);
  const prepared = await f.exports.prepare({ source: 'all' });
  const { backup } = await contents(f.exports, prepared);

  expect(backup.format).toBe(direct.format);
  expect(backup.version).toBe(direct.version);
  expect(backup.exclusions).toEqual(direct.exclusions);
  expect(backup.artist_groups).toEqual(direct.artist_groups);
  expect(backup.artist_profiles).toEqual(direct.artist_profiles);
  expect(backup.artist_origins).toEqual(direct.artist_origins);
  expect(backup.era_names).toEqual(direct.era_names);
  expect(backup.track_groups).toEqual(direct.track_groups);
  expect(backup.catalog).toEqual(direct.catalog);
  expect(backup.associations).toEqual(direct.associations);
  expect(backup.imports).toEqual(direct.imports);
  expect(backup.observations).toEqual(direct.observations);
  expect(backup.import_observations).toEqual(direct.import_observations);
  expect(backup.source_records).toEqual(direct.source_records);

  const restored = memory();
  const result = importHistory(restored, prepared.filename, backup);
  expect(result.inserted).toBe(2);
  expect({ ...exportBackup(restored), exported_at: '' }).toEqual({
    ...direct,
    exported_at: '',
  });
});

test('worker aborts mid-stream and deletes partial file when written bytes exceed maxBytes', async () => {
  const f = await fixture();
  const rows = Array.from({ length: 1200 }, (_, i) =>
    extended(
      new Date(Date.parse('2026-01-01T00:00:00Z') + i * 60_000).toISOString(),
      180_000,
      'a',
      {
        master_metadata_track_name: `Track ${i} 🎵`,
      },
    ),
  );
  importHistory(f.db, 'bulk.json', rows);

  // Budget is larger than one 256 KiB flush so the file is created on disk
  // before a later chunk crosses maxBytes, verifying mid-stream abort + unlink.
  const output = join(
    f.directory,
    'exports',
    'b0000000-0000-4000-8000-000000000000.json',
  );
  const child = Bun.spawn({
    cmd: [
      process.execPath,
      '--no-env-file',
      join(import.meta.dir, '../../src/server/export-worker.ts'),
      f.path,
      output,
      JSON.stringify({
        source: 'all',
        from: null,
        to: null,
        incremental: false,
      }),
      'archive_export_checkpoint:midstream',
      String(300 * 1024),
    ],
    cwd: f.directory,
    env: { TZ: 'UTC' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [code, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ]);
  expect(code).toBe(1);
  expect(stderr).toContain('storage limit');
  expect(readdirSync(join(f.directory, 'exports'))).toEqual([]);
  expect(checkpoints(f.db)).toEqual([]);
});

test('partial export query plans materialize filtered selections once into a clustered temp table, drive incremental selections from observation_arrivals first, and stream unfiltered exports without temp tables or temp sorts', () => {
  const db = memory();
  db.run(SELECTED_OBSERVATIONS_DDL);
  const explain = (sql: string, params: (number | string)[]) =>
    db
      .query<{ detail: string }, (number | string)[]>(
        `EXPLAIN QUERY PLAN ${sql}`,
      )
      .all(...params)
      .map((row) => row.detail);

  const assertFilteredSectionPlans = (
    queries: ReturnType<typeof buildPartialExportQueries>,
  ) => {
    for (const sql of [
      queries.metadata,
      queries.observations,
      queries.imports,
      queries.importObservations,
      queries.sourceRecords,
    ]) {
      const plan = explain(sql, []);
      expect(plan.some((d) => d.includes('MATERIALIZE selected'))).toBe(false);
      expect(plan.some((d) => d.includes('observation_arrivals'))).toBe(false);
      expect(
        plan.some((d) =>
          /^SCAN (o|observations|import_observations|io|source_records|sr)\b/.test(
            d,
          ),
        ),
      ).toBe(false);
    }

    for (const sql of [
      queries.metadata,
      queries.observations,
      queries.sourceRecords,
    ]) {
      const plan = explain(sql, []);
      expect(
        plan.some((d) =>
          d.includes('SEARCH o USING INTEGER PRIMARY KEY (rowid=?)'),
        ),
      ).toBe(true);
    }

    const linksPlan = explain(queries.importObservations, []);
    expect(
      linksPlan.some((d) => d.includes('import_observations_observation')),
    ).toBe(true);
    const sourcesPlan = explain(queries.sourceRecords, []);
    expect(
      sourcesPlan.some((d) => d.includes('source_records_observation')),
    ).toBe(true);
  };

  const dateCases = [
    {
      source: 'all' as const,
      from: '2026-01-01',
      to: '2026-01-31',
      incremental: false,
    },
    {
      source: 'all' as const,
      from: '2026-01-01',
      to: null,
      incremental: false,
    },
    {
      source: 'all' as const,
      from: null,
      to: '2026-01-31',
      incremental: false,
    },
    {
      source: 'all' as const,
      from: '2026-01-01',
      to: '2026-01-31',
      incremental: true,
    },
  ];

  for (const filters of dateCases) {
    const queries = buildPartialExportQueries(filters, 0, 100);
    expect(queries.materialize).not.toBeNull();
    const matPlan = explain(queries.materialize!, queries.parameters);
    expect(matPlan.some((d) => d.includes('observations_date_id'))).toBe(true);
    expect(matPlan.some((d) => d.includes('observation_arrivals'))).toBe(false);
    expect(matPlan.some((d) => /^SCAN (o|observations)\b/.test(d))).toBe(false);
    assertFilteredSectionPlans(queries);
  }

  const sourceOnlyQueries = buildPartialExportQueries(
    { source: 'extended', from: null, to: null, incremental: false },
    0,
    100,
  );
  expect(sourceOnlyQueries.materialize).not.toBeNull();
  const sourceOnlyPlan = explain(
    sourceOnlyQueries.materialize!,
    sourceOnlyQueries.parameters,
  );
  expect(
    sourceOnlyPlan.some(
      (d) =>
        d.includes('observations_source_match') ||
        d.includes('observations_source_date_id'),
    ),
  ).toBe(true);
  expect(sourceOnlyPlan.some((d) => d.includes('observation_arrivals'))).toBe(
    false,
  );
  expect(sourceOnlyPlan.some((d) => /^SCAN (o|observations)\b/.test(d))).toBe(
    false,
  );
  assertFilteredSectionPlans(sourceOnlyQueries);

  const sourceDateCases = [
    {
      filters: {
        source: 'extended' as const,
        from: '2026-01-01',
        to: '2026-01-31',
        incremental: false,
      },
      expectedPredicate: '(source=? AND occurred_at>? AND occurred_at<?)',
    },
    {
      filters: {
        source: 'extended' as const,
        from: '2026-01-01',
        to: null,
        incremental: false,
      },
      expectedPredicate: '(source=? AND occurred_at>?)',
    },
    {
      filters: {
        source: 'extended' as const,
        from: null,
        to: '2026-01-31',
        incremental: false,
      },
      expectedPredicate: '(source=? AND occurred_at<?)',
    },
    {
      filters: {
        source: 'extended' as const,
        from: '2026-01-01',
        to: '2026-01-31',
        incremental: true,
      },
      expectedPredicate: '(source=? AND occurred_at>? AND occurred_at<?)',
    },
    {
      filters: {
        source: 'standard' as const,
        from: '2026-01-01',
        to: '2026-01-31',
        incremental: false,
      },
      expectedPredicate: '(source=? AND occurred_at>? AND occurred_at<?)',
    },
    {
      filters: {
        source: 'recent' as const,
        from: '2026-01-01',
        to: '2026-01-31',
        incremental: false,
      },
      expectedPredicate: '(source=? AND occurred_at>? AND occurred_at<?)',
    },
  ];

  for (const { filters, expectedPredicate } of sourceDateCases) {
    const queries = buildPartialExportQueries(filters, 0, 100);
    expect(queries.materialize).not.toBeNull();
    const matPlan = explain(queries.materialize!, queries.parameters);
    expect(
      matPlan.some(
        (d) =>
          d.includes('observations_source_date_id') &&
          d.includes(expectedPredicate),
      ),
    ).toBe(true);
    expect(matPlan.some((d) => d.includes('observations_source_match'))).toBe(
      false,
    );
    expect(matPlan.some((d) => d.includes('observation_arrivals'))).toBe(false);
    expect(matPlan.some((d) => /^SCAN (o|observations)\b/.test(d))).toBe(false);
    assertFilteredSectionPlans(queries);
  }

  const incrementalCases = [
    { source: 'all' as const, from: null, to: null, incremental: true },
    { source: 'extended' as const, from: null, to: null, incremental: true },
    {
      source: 'extended' as const,
      from: '2026-01-01',
      to: '2026-01-31',
      incremental: true,
    },
  ];

  for (const filters of incrementalCases) {
    const queries = buildPartialExportQueries(filters, 50, 100);
    expect(queries.fromClause).toContain(
      'observation_arrivals a CROSS JOIN observations o',
    );
    expect(queries.materialize).not.toBeNull();
    const matPlan = explain(queries.materialize!, queries.parameters);
    expect(matPlan[0]).toContain(
      'SEARCH a USING INTEGER PRIMARY KEY (rowid>? AND rowid<?)',
    );
    expect(matPlan.some((d) => d.includes('observations_source_match'))).toBe(
      false,
    );
    expect(
      matPlan.some((d) =>
        /^SCAN (o|observations|a|observation_arrivals)\b/.test(d),
      ),
    ).toBe(false);
    assertFilteredSectionPlans(queries);
  }

  for (const incremental of [false, true]) {
    const unfiltered = buildPartialExportQueries(
      { source: 'all', from: null, to: null, incremental },
      0,
      100,
    );
    expect(unfiltered.materialize).toBeNull();
    expect(unfiltered.parameters).toEqual([]);
    for (const sql of [
      unfiltered.metadata,
      unfiltered.observations,
      unfiltered.imports,
      unfiltered.importObservations,
      unfiltered.sourceRecords,
    ]) {
      expect(sql).not.toContain('selected_observations');
      const plan = explain(sql, unfiltered.parameters);
      expect(plan.some((d) => d.includes('MATERIALIZE'))).toBe(false);
      expect(plan.some((d) => d.includes('observation_arrivals'))).toBe(false);
    }
    for (const sql of [
      unfiltered.observations,
      unfiltered.importObservations,
      unfiltered.sourceRecords,
    ]) {
      const plan = explain(sql, unfiltered.parameters);
      expect(plan.some((d) => d.includes('USE TEMP B-TREE FOR ORDER BY'))).toBe(
        false,
      );
    }
  }
});

test('export worker database connection allows temp table creation while blocking writes to main archive tables', async () => {
  const f = await fixture();
  importHistory(f.db, 'extended.json', [
    extended('2026-01-15T12:00:00Z', 2000, 'a'),
  ]);

  const workerDb = trackDatabase(openExportDatabase(f.path));
  workerDb.run(SELECTED_OBSERVATIONS_DDL);
  workerDb
    .query(
      'INSERT INTO temp.selected_observations (obs_rowid, id) SELECT rowid, id FROM observations',
    )
    .run();
  expect(
    workerDb
      .query<{ n: number }, []>(
        'SELECT COUNT(*) AS n FROM temp.selected_observations',
      )
      .get()!.n,
  ).toBe(1);

  expect(() =>
    workerDb
      .query("INSERT INTO state (key, value) VALUES ('forbidden', '1')")
      .run(),
  ).toThrow(/readonly/i);
  expect(() => workerDb.query('DELETE FROM observations').run()).toThrow(
    /readonly/i,
  );
  expect(() =>
    workerDb.query("UPDATE state SET value = '0' WHERE key = 'revision'").run(),
  ).toThrow(/readonly/i);

  workerDb.run('DROP TABLE temp.selected_observations');
  workerDb.run('COMMIT');
});

test('streamPartialExport enables PRAGMA query_only before metadata reads and rejects temp and main writes for both filtered and unfiltered exports', async () => {
  const f = await fixture();
  importHistory(f.db, 'extended.json', [
    extended('2026-01-15T12:00:00Z', 2000, 'a'),
  ]);
  importHistory(f.db, 'recent.json', [recent('2026-01-16T12:00:00Z', 'b')]);

  const cases = [
    {
      name: 'filtered',
      filters: {
        source: 'extended' as const,
        from: '2026-01-15',
        to: '2026-01-15',
        incremental: false,
      },
      expectedCount: 1,
      hasTempTable: true,
    },
    {
      name: 'unfiltered',
      filters: {
        source: 'all' as const,
        from: null,
        to: null,
        incremental: false,
      },
      expectedCount: 2,
      hasTempTable: false,
    },
  ];

  for (const testCase of cases) {
    const workerDb = trackDatabase(openExportDatabase(f.path));
    const origPrepare = workerDb.prepare.bind(workerDb);
    let queryOnlyAtMetadataRead: number | undefined;
    workerDb.prepare = ((sql: string) => {
      if (
        queryOnlyAtMetadataRead === undefined &&
        sql.includes('content_type')
      ) {
        const pragma = origPrepare('PRAGMA query_only');
        try {
          queryOnlyAtMetadataRead = (
            pragma.get() as { query_only: number } | null
          )?.query_only;
        } finally {
          pragma.finalize();
        }
      }
      return origPrepare(sql);
    }) as typeof workerDb.prepare;

    const chunks: string[] = [];
    const result = await streamPartialExport(
      workerDb,
      testCase.filters,
      `archive_export_checkpoint:${testCase.name}`,
      (chunk) => {
        chunks.push(chunk);
      },
    );

    expect(queryOnlyAtMetadataRead).toBe(1);
    expect(
      workerDb.query<{ query_only: number }, []>('PRAGMA query_only').get()
        ?.query_only,
    ).toBe(1);
    expect(result.observations).toBe(testCase.expectedCount);
    const parsed = JSON.parse(chunks.join('')) as Payload;
    expect(parsed.observations).toHaveLength(testCase.expectedCount);

    expect(() =>
      workerDb.run('CREATE TEMP TABLE forbidden_temp (id INTEGER)'),
    ).toThrow(/readonly/i);
    if (testCase.hasTempTable) {
      expect(() =>
        workerDb
          .query(
            "INSERT INTO temp.selected_observations (obs_rowid, id) VALUES (999999, 'forbidden')",
          )
          .run(),
      ).toThrow(/readonly/i);
      expect(() =>
        workerDb.run('DROP TABLE temp.selected_observations'),
      ).toThrow(/readonly/i);
    }

    expect(() =>
      workerDb
        .query("INSERT INTO state (key, value) VALUES ('forbidden', '1')")
        .run(),
    ).toThrow(/readonly/i);
    expect(() => workerDb.query('DELETE FROM observations').run()).toThrow(
      /readonly/i,
    );
    expect(() =>
      workerDb
        .query("UPDATE state SET value = '0' WHERE key = 'revision'")
        .run(),
    ).toThrow(/readonly/i);

    workerDb.run('COMMIT');
  }

  const prepared = await f.exports.prepare({
    source: 'extended',
    from: '2026-01-15',
    to: '2026-01-15',
  });
  expect(prepared.observations).toBe(1);
  const { backup } = await contents(f.exports, prepared);
  expect(backup.observations).toHaveLength(1);
  expect(backup.observations[0].source).toBe('extended');
});

test('partial export parity holds across one-sided/two-sided ranges, incremental checkpoints, and unfiltered exports with rejected-only imports', async () => {
  const f = await fixture();
  importHistory(f.db, 'extended.json', [
    extended('2025-12-31T23:59:59Z', 1000, 'a'),
    null,
    extended('2026-01-15T12:00:00Z', 2000, 'b'),
    extended('2026-02-01T00:00:00Z', 3000, 'c'),
  ]);
  importHistory(f.db, 'recent.json', [recent('2026-01-15T18:00:00Z', 'd')]);
  importHistory(f.db, 'rejected-only.json', [
    { ts: 'not-a-timestamp', ms_played: 1000 },
  ]);
  f.db
    .query(
      'INSERT INTO imports (id, name, source, imported_at, records, rejected) VALUES (?,?,?,?,?,?)',
    )
    .run(
      'imp-null-obs',
      'null-obs.json',
      'extended',
      '2026-01-16T00:00:00Z',
      1,
      0,
    );
  f.db
    .query(
      'INSERT INTO source_records (import_id, row_number, observation_id, raw_json) VALUES (?,?,?,?)',
    )
    .run('imp-null-obs', 0, null, '{"unlinked":true}');

  const full = exportBackup(f.db);
  const allObs = full.observations as Observation[];
  const allLinks = full.import_observations as Payload['import_observations'];
  const allSources = full.source_records as Payload['source_records'];
  const allImports = full.imports as Payload['imports'];

  const expectSliceMatches = async (
    input: Record<string, unknown>,
    predicate: (obs: Observation) => boolean,
  ) => {
    const prepared = await f.exports.prepare(input);
    const { backup } = await contents(f.exports, prepared);
    const expectedObs = allObs.filter(predicate);
    const ids = new Set(expectedObs.map((o) => o.id));
    const expectedLinks = allLinks.filter((l) => ids.has(l.observation_id));
    const expectedSources = allSources.filter(
      (s) => s.observation_id !== null && ids.has(s.observation_id),
    );
    const importIds = new Set([
      ...expectedLinks.map((l) => l.import_id),
      ...expectedSources.map((s) => s.import_id),
    ]);
    const expectedImports = allImports.filter((imp) => importIds.has(imp.id));
    expect(prepared.observations).toBe(expectedObs.length);
    expect(backup.observations).toEqual(expectedObs);
    expect(backup.import_observations).toEqual(expectedLinks);
    expect(backup.source_records).toEqual(expectedSources);
    expect(backup.imports).toEqual(expectedImports);
    expect(
      backup.imports.some((imp) => imp.name === 'rejected-only.json'),
    ).toBe(false);
    expect(backup.imports.some((imp) => imp.id === 'imp-null-obs')).toBe(false);
    return prepared;
  };

  const unfiltered = await expectSliceMatches({ source: 'all' }, () => true);
  await f.exports.release(unfiltered.id);

  const fromOnly = await expectSliceMatches(
    { source: 'all', from: '2026-01-15' },
    (o) => o.occurred_at >= Date.parse('2026-01-15T00:00:00Z'),
  );
  await f.exports.release(fromOnly.id);

  const toOnly = await expectSliceMatches(
    { source: 'all', to: '2026-01-15' },
    (o) => o.occurred_at < Date.parse('2026-01-16T00:00:00Z'),
  );
  await f.exports.release(toOnly.id);

  const twoSided = await expectSliceMatches(
    { source: 'all', from: '2026-01-15', to: '2026-01-15' },
    (o) =>
      o.occurred_at >= Date.parse('2026-01-15T00:00:00Z') &&
      o.occurred_at < Date.parse('2026-01-16T00:00:00Z'),
  );
  const incZero = await expectSliceMatches(
    { source: 'all', from: '2026-01-15', to: '2026-01-15', incremental: true },
    (o) =>
      o.occurred_at >= Date.parse('2026-01-15T00:00:00Z') &&
      o.occurred_at < Date.parse('2026-01-16T00:00:00Z'),
  );
  expect(incZero.watermark).toBe(twoSided.watermark);
  await f.exports.confirm(twoSided.id);
  await f.exports.release(twoSided.id);
  await f.exports.release(incZero.id);

  // Late-arriving play inside the confirmed date range should be captured by incremental checkpoint > 0.
  importHistory(f.db, 'late-jan.json', [
    extended('2026-01-15T06:00:00Z', 4000, 'e'),
  ]);
  const incAfter = await f.exports.prepare({
    source: 'all',
    from: '2026-01-15',
    to: '2026-01-15',
    incremental: true,
  });
  const { backup: incBackup } = await contents(f.exports, incAfter);
  expect(incAfter.observations).toBe(1);
  expect(incBackup.observations[0].occurred_at).toBe(
    Date.parse('2026-01-15T06:00:00Z'),
  );
  expect(incBackup.imports.map((imp) => imp.name)).toEqual(['late-jan.json']);
  await f.exports.release(incAfter.id);

  // Incremental source export filters arrivals by source while preserving raw_json deduplication.
  const initialExt = await f.exports.prepare({
    source: 'extended',
    incremental: true,
  });
  await f.exports.confirm(initialExt.id);
  await f.exports.release(initialExt.id);

  importHistory(f.db, 'late-recent.json', [
    recent('2026-01-20T10:00:00Z', 'f'),
  ]);
  importHistory(f.db, 'late-extended.json', [
    extended('2026-01-20T12:00:00Z', 5000, 'g'),
  ]);
  const fullAfterLate = exportBackup(f.db);
  const lateExtObs = (fullAfterLate.observations as Observation[]).find(
    (o) => o.occurred_at === Date.parse('2026-01-20T12:00:00Z'),
  )!;
  const incExt = await f.exports.prepare({
    source: 'extended',
    incremental: true,
  });
  const { backup: incExtBackup } = await contents(f.exports, incExt);
  expect(incExt.observations).toBe(1);
  expect(incExtBackup.observations).toEqual([lateExtObs]);
  expect(incExtBackup.imports.map((imp) => imp.name)).toEqual([
    'late-extended.json',
  ]);
  expect(incExtBackup.import_observations).toEqual(
    (
      fullAfterLate.import_observations as Payload['import_observations']
    ).filter((l) => l.observation_id === lateExtObs.id),
  );
  expect(incExtBackup.source_records).toEqual(
    (fullAfterLate.source_records as Payload['source_records']).filter(
      (s) => s.observation_id === lateExtObs.id,
    ),
  );
  await f.exports.release(incExt.id);
}, 30000);

function baselineSelectCatalog(db: Database, keys: CatalogSelectionKeys) {
  const namesKey = (name: string, artist: string) =>
    JSON.stringify([normalize(name), normalize(artist)]);
  const { names, candidates, uris } = keys;
  const artistNames = new Set(keys.artistNames);
  const artistSettings = exportArtistSettings(db, artistNames);
  const artistTargets = new Set(
    artistSettings.artist_profiles.map((p) => p.artist_id),
  );
  for (const group of artistSettings.artist_groups)
    for (const name of group.members) artistNames.add(name);
  const associations = exportAssociations(db) as {
    name: string;
    artist: string;
    track_id: string;
    selected_at: string;
  }[];
  const selectedAssociations = associations.filter((row) =>
    names.has(namesKey(row.name, row.artist)),
  );
  const targets = new Set(selectedAssociations.map((row) => row.track_id));
  const catalog = exportCatalog(db);
  const byId = new Map(
    catalog.map((item) => [`${item.kind}:${item.id}`, item]),
  );
  const retained = new Set<string>();
  const pending: CatalogItem[] = [];
  function retain(item: CatalogItem | undefined) {
    if (!item) return;
    const key = `${item.kind}:${item.id}`;
    if (retained.has(key)) return;
    retained.add(key);
    pending.push(item);
  }
  for (const item of catalog) {
    if (
      item.kind === 'artist' &&
      (artistNames.has(normalize(item.name)) || artistTargets.has(item.id))
    )
      retain(item);
    if (
      item.kind === 'track' &&
      (uris.has(`spotify:track:${item.id}`) ||
        candidates.has(candidatesKey(item.name, item.artist)) ||
        targets.has(item.id))
    )
      retain(item);
  }
  for (const targetId of targets)
    if (!retained.has(`track:${targetId}`))
      throw new Error('A selected display association has no catalog track.');
  while (pending.length) {
    const item = pending.pop()!;
    if (item.album_id) retain(byId.get(`album:${item.album_id}`));
    for (const artist of item.artists ?? [])
      retain(byId.get(`artist:${artist.id}`));
  }
  return {
    ...artistSettings,
    catalog: catalog.filter((item) => retained.has(`${item.kind}:${item.id}`)),
    associations: selectedAssociations,
    track_groups: exportTrackGroups(db).filter((group) =>
      group.members.every((memberUri) => uris.has(memberUri)),
    ),
  };
}

test('selectCatalog matches baseline output across empty, small, medium, and Unicode cases in read-only mode without validating unrelated rows', () => {
  const dir = createTempDir('spotystats-select-catalog-parity-');
  const dbPath = join(dir, 'archive.db');
  const db = trackDatabase(openDatabase(dbPath));

  // Verify catalog table does not add extra lookup columns or indexes.
  const catalogColumns = db
    .query<{ name: string }, []>('PRAGMA table_info(catalog)')
    .all()
    .map((c) => c.name);
  expect(catalogColumns).not.toContain('name_norm');
  expect(catalogColumns).not.toContain('candidate_key');
  const lookupIndexes = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='index' AND name IN ('catalog_kind_name_norm', 'catalog_kind_candidate_key')",
    )
    .all();
  expect(lookupIndexes).toEqual([]);

  const padId = (prefix: string, n: number) =>
    `${prefix}${String(n).padStart(22 - prefix.length, '0')}`;

  const items: CatalogItem[] = [];
  for (let i = 1; i <= 100; i++) {
    const artistId = padId('ar', i);
    const albumArtistId = padId('aa', i);
    const albumId = padId('al', i);
    const trackId = padId('tr', i);
    items.push(
      cached('artist', 'a', { id: artistId, name: `Artist ${i}` }),
      cached('artist', 'a', { id: albumArtistId, name: `Album Artist ${i}` }),
      cached('album', 'a', {
        id: albumId,
        name: `Album ${i}`,
        artists: [{ id: albumArtistId, name: `Album Artist ${i}` }],
      }),
      cached('track', 'a', {
        id: trackId,
        name: `Track ${i}`,
        artist: `Artist ${i}`,
        album_id: albumId,
        artists: [{ id: artistId, name: `Artist ${i}` }],
      }),
    );
  }
  // Unicode NFC & NFKC variants + missing transitive album/artist metadata.
  const unicodeTrackId = padId('ut', 1);
  const fullwidthTrackId = padId('ut', 2);
  const assocTargetId = padId('ut', 3);
  const unicodeArtistId = padId('ua', 1);
  const profileArtistId = padId('ua', 2);
  const groupArtistId = padId('ua', 3);
  const unicodeAlbumId = padId('ul', 1);
  items.push(
    cached('artist', 'a', { id: unicodeArtistId, name: ' CAFE\u0301 ' }),
    cached('artist', 'a', {
      id: profileArtistId,
      name: 'Profile Only Artist',
    }),
    cached('artist', 'a', { id: groupArtistId, name: 'Grouped Alias' }),
    cached('album', 'a', {
      id: unicodeAlbumId,
      name: 'Unicode Album',
      artists: [{ id: padId('mx', 1), name: 'Missing Artist Metadata' }],
    }),
    cached('track', 'a', {
      id: unicodeTrackId,
      name: ' CAFE\u0301 ',
      artist: ' ARTIST ',
      album_id: unicodeAlbumId,
    }),
    cached('track', 'a', {
      id: fullwidthTrackId,
      name: 'Ｃａｆé',
      artist: 'Ａｒｔｉｓｔ',
      album_id: padId('ma', 1), // Missing album row
    }),
    cached('track', 'a', {
      id: assocTargetId,
      name: 'Association Target',
      artist: 'Other',
    }),
  );
  restoreCatalog(db, items);
  restoreAssociations(db, [
    {
      name: 'café',
      artist: 'artist',
      track_id: assocTargetId,
      selected_at: '2026-09-12T00:00:00Z',
    },
  ]);
  db.query(
    'INSERT INTO artist_profiles (artist_key, artist_id, selected_at) VALUES (?, ?, ?)',
  ).run('café', profileArtistId, '2026-09-12T00:00:00Z');
  db.query(
    'INSERT INTO artist_groups (key, name, updated_at) VALUES (?, ?, ?)',
  ).run('group:cafe', 'Café Group', '2026-09-12T00:00:00Z');
  db.query(
    'INSERT INTO artist_group_members (artist_key, group_key) VALUES (?, ?)',
  ).run('café', 'group:cafe');
  db.query(
    'INSERT INTO artist_group_members (artist_key, group_key) VALUES (?, ?)',
  ).run('grouped alias', 'group:cafe');

  // Verify EXPLAIN QUERY PLAN uses the primary key index for ID lookups and kind-scoped reads.
  const ro = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  ro.run('PRAGMA query_only=ON');
  const idPlan = ro
    .query<{ detail: string }, [string, string]>(
      'EXPLAIN QUERY PLAN SELECT kind, id, data_json FROM catalog WHERE kind = ? AND id IN (SELECT value FROM json_each(?))',
    )
    .all('track', JSON.stringify([padId('tr', 1)]))
    .map((r) => r.detail);
  expect(
    idPlan.some((d) =>
      d.includes('SEARCH catalog USING INDEX sqlite_autoindex_catalog_1'),
    ),
  ).toBe(true);

  const cases: { name: string; keys: CatalogSelectionKeys }[] = [
    {
      name: 'empty',
      keys: {
        names: new Set(),
        candidates: new Set(),
        uris: new Set(),
        artistNames: new Set(),
      },
    },
    {
      name: 'small',
      keys: {
        names: new Set(),
        candidates: new Set(),
        uris: new Set([`spotify:track:${padId('tr', 1)}`]),
        artistNames: new Set([normalize('Artist 2')]),
      },
    },
    {
      name: 'medium',
      keys: {
        names: new Set(),
        candidates: new Set(
          Array.from({ length: 25 }, (_, idx) =>
            candidatesKey(`Track ${idx + 1}`, `Artist ${idx + 1}`),
          ),
        ),
        uris: new Set(
          Array.from(
            { length: 25 },
            (_, idx) => `spotify:track:${padId('tr', idx + 26)}`,
          ),
        ),
        artistNames: new Set(
          Array.from({ length: 20 }, (_, idx) =>
            normalize(`Artist ${idx + 51}`),
          ),
        ),
      },
    },
    {
      name: 'unicode-nfkc-nfc-and-associations',
      keys: {
        names: new Set([
          JSON.stringify([normalize('café'), normalize('artist')]),
        ]),
        candidates: new Set([candidatesKey('café', 'artist')]),
        uris: new Set(),
        artistNames: new Set([normalize('café')]),
      },
    },
  ];

  for (const testCase of cases) {
    const actual = selectCatalog(ro, testCase.keys);
    const expected = baselineSelectCatalog(db, testCase.keys);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  }

  // Verify empty selection executes zero catalog queries, and non-empty selection never runs a full catalog scan.
  const catalogSqls: string[] = [];
  const origQuery = ro.query.bind(ro);
  ro.query = ((sql: string) => {
    if (sql.includes('FROM catalog') && !sql.includes('catalog_associations')) {
      catalogSqls.push(sql);
    }
    return origQuery(sql);
  }) as typeof ro.query;

  selectCatalog(ro, cases[0].keys);
  expect(catalogSqls).toEqual([]);

  selectCatalog(ro, cases[1].keys);
  expect(catalogSqls.length).toBeGreaterThan(0);
  expect(
    catalogSqls.some(
      (sql) =>
        sql.includes('ORDER BY kind,id') || !sql.includes('WHERE kind ='),
    ),
  ).toBe(false);

  // Unrelated malformed or invalid-schema rows in catalog must not be validated by selectCatalog.
  db.query('INSERT INTO catalog (kind, id, data_json) VALUES (?, ?, ?)').run(
    'track',
    padId('zz', 99),
    'malformed JSON',
  );
  db.query('INSERT INTO catalog (kind, id, data_json) VALUES (?, ?, ?)').run(
    'artist',
    padId('zz', 98),
    JSON.stringify({
      kind: 'artist',
      id: padId('zz', 98),
      name: 'Unrelated Invalid',
      source: 'bogus',
    }),
  );
  const roAfterCorrupt = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  roAfterCorrupt.run('PRAGMA query_only=ON');
  expect(
    roAfterCorrupt
      .query<{ n: number }, [string]>(
        "SELECT COUNT(*) AS n FROM catalog WHERE kind = 'track' AND id = ?",
      )
      .get(padId('zz', 99))?.n,
  ).toBe(1);
  expect(
    selectCatalog(roAfterCorrupt, cases[1].keys).catalog.length,
  ).toBeGreaterThan(0);
  expect(
    selectCatalog(roAfterCorrupt, cases[2].keys).catalog.length,
  ).toBeGreaterThan(0);
  expect(selectCatalog(roAfterCorrupt, cases[0].keys).catalog).toEqual([]);

  // Missing association target throws the exact baseline error.
  db.query('DELETE FROM catalog WHERE kind = ? AND id = ?').run(
    'track',
    assocTargetId,
  );
  const roAfterDelete = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  roAfterDelete.run('PRAGMA query_only=ON');
  expect(() => selectCatalog(roAfterDelete, cases[3].keys)).toThrow(
    'A selected display association has no catalog track.',
  );
});

test('selectCatalog maintains parity after previous-version rollback inserts and renames catalog rows on the same volume', () => {
  const dir = createTempDir('spotystats-select-catalog-rollback-parity-');
  const dbPath = join(dir, 'archive.db');
  const padId = (prefix: string, n: number) =>
    `${prefix}${String(n).padStart(22 - prefix.length, '0')}`;

  const existingArtistId = padId('ra', 1);
  const existingTrackId = padId('rt', 1);
  const newArtistId = padId('ra', 2);
  const newTrackId = padId('rt', 2);

  // 1. Initial database opened and populated by the current version.
  const initial = openDatabase(dbPath);
  mergeCatalog(
    initial,
    'artist',
    existingArtistId,
    { name: 'Old Artist' },
    'spotify-oembed',
  );
  mergeCatalog(
    initial,
    'track',
    existingTrackId,
    { name: 'Old Track', artist: 'Old Artist' },
    'spotify-oembed',
  );
  initial.close();

  // 2. Simulate rollback to the previous version using the same SQLite volume:
  //    previous version only writes the original 7 catalog columns on insert/update.
  const rolledBack = new Database(dbPath, { strict: true });
  const prevUpsert = rolledBack.query(
    `INSERT INTO catalog (kind, id, data_json, updated_rev, has_image, has_album_id, has_release_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(kind, id) DO UPDATE SET
       data_json=excluded.data_json,
       updated_rev=excluded.updated_rev,
       has_image=excluded.has_image,
       has_album_id=excluded.has_album_id,
       has_release_date=excluded.has_release_date`,
  );
  // Insert brand-new artist and track as the previous version.
  prevUpsert.run(
    'artist',
    newArtistId,
    JSON.stringify(
      cached('artist', 'a', { id: newArtistId, name: 'Rollback New Artist' }),
    ),
    3,
    0,
    0,
    0,
  );
  prevUpsert.run(
    'track',
    newTrackId,
    JSON.stringify(
      cached('track', 'a', {
        id: newTrackId,
        name: 'Rollback New Track',
        artist: 'Rollback New Artist',
      }),
    ),
    4,
    0,
    0,
    0,
  );
  // Rename existing artist and track as the previous version.
  prevUpsert.run(
    'artist',
    existingArtistId,
    JSON.stringify(
      cached('artist', 'a', { id: existingArtistId, name: 'Renamed Artist' }),
    ),
    5,
    0,
    0,
    0,
  );
  prevUpsert.run(
    'track',
    existingTrackId,
    JSON.stringify(
      cached('track', 'a', {
        id: existingTrackId,
        name: 'Renamed Track',
        artist: 'Renamed Artist',
      }),
    ),
    6,
    0,
    0,
    0,
  );
  rolledBack.close();

  // 3. Re-upgrade by reopening with openDatabase, then query via read-only connection.
  const upgraded = trackDatabase(openDatabase(dbPath));
  const ro = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  ro.run('PRAGMA query_only=ON');

  const cases: { name: string; keys: CatalogSelectionKeys }[] = [
    {
      name: 'rollback-inserted-artist-and-track',
      keys: {
        names: new Set(),
        candidates: new Set([
          candidatesKey('Rollback New Track', 'Rollback New Artist'),
        ]),
        uris: new Set(),
        artistNames: new Set([normalize('Rollback New Artist')]),
      },
    },
    {
      name: 'rollback-renamed-artist-and-track',
      keys: {
        names: new Set(),
        candidates: new Set([candidatesKey('Renamed Track', 'Renamed Artist')]),
        uris: new Set(),
        artistNames: new Set([normalize('Renamed Artist')]),
      },
    },
    {
      name: 'stale-old-names-must-not-match',
      keys: {
        names: new Set(),
        candidates: new Set([candidatesKey('Old Track', 'Old Artist')]),
        uris: new Set(),
        artistNames: new Set([normalize('Old Artist')]),
      },
    },
  ];

  for (const testCase of cases) {
    const actual = selectCatalog(ro, testCase.keys);
    const expected = baselineSelectCatalog(upgraded, testCase.keys);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  }
});
