import { Database } from 'bun:sqlite';
import { afterEach, expect, spyOn, test } from 'bun:test';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  backupConfig,
  createBackups,
  type BackupWorker,
} from '../../src/server/backups';
import { backupFileName } from '../../src/server/backups/files';
import { streamGzip, writeGzip } from '../../src/server/backups/gzip';
import { readBackupMarker } from '../../src/server/backups/marker';
import { listChapters, saveChapter } from '../../src/server/chapters';
import { openDatabase, readState, writeState } from '../../src/server/database';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
  trackDatabase,
} from './fixtures/database';
import { addExclusion, listExclusions } from '../../src/server/exclusions';
import { createApp } from '../../src/server/http';
import type { ImportJobs } from '../../src/server/import-jobs';
import { exportBackup, importHistory } from '../../src/server/importer';
import type { BackupStatus } from '../../src/shared/backups';

const directories: string[] = [];
afterEach(closeDatabases);
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const id = (letter: string) => letter.repeat(22);
const extended = (ts: string, letter = 'a', title = 'Café 🎧') => ({
  ts,
  ms_played: 61000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${id(letter)}`,
  skipped: false,
});
const hour = 3600000;
const start = Date.parse('2026-11-18T03:15:00Z');

function fixture(
  env: Record<string, string> = {},
  options: Parameters<typeof createBackups>[3] = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'spotystats-backup-test-'));
  directories.push(root);
  const path = join(root, 'archive.db');
  const db = trackDatabase(openDatabase(path));
  importHistory(db, 'history.json', [
    extended('2026-01-01T12:00:00Z', 'a'),
    extended('2026-01-02T12:00:00Z', 'b', 'Second'),
  ]);
  const folder = join(root, 'backups');
  const config = backupConfig(
    { BACKUP_DIR: folder, ...env },
    { databasePath: path },
  )!;
  const clock = { now: start };
  async function controller(extra: Parameters<typeof createBackups>[3] = {}) {
    const backups = await createBackups(db, path, config, {
      now: () => clock.now,
      ...options,
      ...extra,
    });
    onBeforeDatabaseClose(() => backups.close());
    return backups;
  }
  return { root, path, db, folder, config, clock, controller };
}

/** Stands in for the child process; writes a tiny complete file. */
function fakeWorker(
  f: { db: ReturnType<typeof openDatabase>; clock: { now: number } },
  hooks: { before?: () => Promise<void> | void } = {},
) {
  const calls: string[] = [];
  const worker: BackupWorker = async (_database, output) => {
    calls.push(output);
    await hooks.before?.();
    const { revision, marker } = readBackupMarker(f.db);
    const body = `backup ${calls.length}`;
    writeFileSync(output, body, { flag: 'wx', mode: 0o600 });
    return {
      revision,
      marker,
      exported_at: new Date(f.clock.now).toISOString(),
      observations: 2,
      bytes: Buffer.byteLength(body),
    };
  };
  return { worker, calls };
}
const names = (folder: string) => readdirSync(folder).sort();

// Real disk setup and worker startup can exceed Bun's 5s default on shared runners.
test('a scheduled backup is the complete download, gzip-compressed, private, and restores into a fresh archive', async () => {
  const f = fixture();
  saveChapter(f.db, {
    title: 'First flat',
    note: 'Moved in January.',
    from_day: '2026-01-01',
    to_day: '2026-01-31',
  });
  addExclusion(f.db, { kind: 'artist', key: 'artist' });
  writeState(f.db, 'spotify_tokens', 'fixture-secret-not-for-backup');
  const backups = await f.controller();
  // A missing folder is created private.
  expect(statSync(f.folder).mode & 0o777).toBe(0o700);
  expect((await backups.status()).last_success).toBeNull();

  await backups.tick();
  const status = await backups.status();
  const revision = Number(readState(f.db, 'revision'));
  expect(names(f.folder)).toEqual([status.last_success!.file]);
  expect(status.last_success!.file).toMatch(
    new RegExp(
      `^music-stats-backup-\\d{8}T\\d{6}Z-rev${revision}\\.json\\.gz$`,
    ),
  );
  const file = join(f.folder, status.last_success!.file);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(statSync(file).size).toBe(status.last_success!.bytes);
  expect(status).toMatchObject({
    enabled: true,
    directory: f.folder,
    interval_hours: 24,
    keep: 7,
    running: false,
    last_error: null,
    files: { count: 1, bytes: status.last_success!.bytes },
    changed_since_last: false,
    last_success: { revision, observations: 2 },
  });

  const text = gunzipSync(readFileSync(file)).toString('utf8');
  expect(text).not.toContain('fixture-secret-not-for-backup');
  expect(text).not.toContain('scheduled_backup');
  const restored = JSON.parse(text);
  // Same builder as the download: identical apart from the export time.
  expect({ ...restored, exported_at: '' }).toEqual(
    JSON.parse(JSON.stringify({ ...exportBackup(f.db), exported_at: '' })),
  );
  expect(restored).toMatchObject({ format: 'spoty-stats-archive', version: 9 });
  expect(restored.partial).toBeUndefined();

  const fresh = memory();
  const result = importHistory(fresh, 'restore.json', restored);
  expect(result).toMatchObject({ source: 'backup', records: 2, inserted: 2 });
  const observations = (db: typeof fresh) =>
    db.query('SELECT * FROM observations ORDER BY id').all();
  expect(observations(fresh)).toEqual(observations(f.db));
  expect(listChapters(fresh)).toEqual(listChapters(f.db));
  expect(listChapters(fresh)).toHaveLength(1);
  expect(listExclusions(fresh)).toEqual(listExclusions(f.db));
  expect(listExclusions(fresh)).toHaveLength(1);

  // Operational state is persisted beside the archive, never inside a backup.
  const saved = JSON.parse(readState(f.db, 'scheduled_backup')!);
  expect(saved.last_success.file).toBe(status.last_success!.file);
  expect(exportBackup(f.db)).not.toHaveProperty('state');
}, 30000);

test('compressed text survives slices that fall inside a surrogate pair', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spotystats-backup-test-'));
  directories.push(root);
  const text = JSON.stringify({ title: 'a🎧🎧b🎧c'.repeat(50) });
  for (const slice of [1, 2, 3, 7]) {
    const path = join(root, `slice-${slice}.gz`);
    const fd = openSync(path, 'wx', 0o600);
    await writeGzip(fd, text, slice);
    closeSync(fd);
    expect(gunzipSync(readFileSync(path)).toString('utf8')).toBe(text);
  }
});

test('a scheduled run waits for the interval, then skips while nothing changed', async () => {
  const f = fixture();
  const { worker, calls } = fakeWorker(f);
  const backups = await f.controller({ worker });
  await backups.tick();
  expect(calls).toHaveLength(1);
  const first = (await backups.status()).last_success!;
  expect(first.file).toBe(backupFileName(new Date(start), first.revision));
  expect((await backups.status()).next_due_at).toBe(
    new Date(start + 24 * hour).toISOString(),
  );

  // Changed, but not due yet.
  importHistory(f.db, 'more.json', [extended('2026-02-01T12:00:00Z', 'c')]);
  f.clock.now = start + 23 * hour;
  await backups.tick();
  expect(calls).toHaveLength(1);
  expect((await backups.status()).changed_since_last).toBe(true);

  f.clock.now = start + 24 * hour;
  await backups.tick();
  expect(calls).toHaveLength(2);
  const second = (await backups.status()).last_success!;
  expect(second.revision).toBeGreaterThan(first.revision);

  // Due again, but the archive revision is unchanged: no new file.
  f.clock.now = start + 72 * hour;
  await backups.tick();
  await backups.tick();
  expect(calls).toHaveLength(2);
  expect(names(f.folder)).toEqual([first.file, second.file]);
  expect((await backups.status()).changed_since_last).toBe(false);

  // Life chapters do not move the archive revision but are part of a backup.
  saveChapter(f.db, {
    title: 'Chapter',
    note: '',
    from_day: '2026-01-01',
    to_day: '2026-01-02',
  });
  await backups.tick();
  expect(calls).toHaveLength(3);

  // An unchanged archive whose last backup file is gone is backed up again.
  f.clock.now = start + 200 * hour;
  await backups.tick();
  expect(calls).toHaveLength(3);
  rmSync(join(f.folder, (await backups.status()).last_success!.file));
  await backups.tick();
  expect(calls).toHaveLength(4);
});

test('a restart does not back up again until the interval has passed', async () => {
  const f = fixture();
  const { worker, calls } = fakeWorker(f);
  const first = await f.controller({ worker });
  await first.tick();
  await first.close();
  importHistory(f.db, 'more.json', [extended('2026-02-01T12:00:00Z', 'c')]);

  f.clock.now = start + hour;
  const restarted = await f.controller({ worker });
  expect((await restarted.status()).last_success!.file).toBe(
    backupFileName(new Date(start), 1),
  );
  await restarted.tick();
  expect(calls).toHaveLength(1);
  f.clock.now = start + 24 * hour;
  await restarted.tick();
  expect(calls).toHaveLength(2);
});

test('the timer first checks shortly after startup, not immediately', async () => {
  const f = fixture();
  const { worker, calls } = fakeWorker(f);
  const backups = await f.controller({
    worker,
    startupDelayMs: 150,
    tickMs: 20,
  });
  expect((await backups.status()).next_due_at).toBe(
    new Date(start + 150).toISOString(),
  );
  const stop = backups.start();
  await Bun.sleep(50);
  expect(calls).toHaveLength(0);
  await Bun.sleep(300);
  await backups.idle();
  expect(calls).toHaveLength(1);
  stop();
  // Stopped with the scheduler: later changes are not picked up.
  importHistory(f.db, 'more.json', [extended('2026-02-01T12:00:00Z', 'c')]);
  f.clock.now = start + 48 * hour;
  await Bun.sleep(80);
  expect(calls).toHaveLength(1);
});

test('pruning keeps the newest backups and never touches other files', async () => {
  const f = fixture({ BACKUP_KEEP: '2' });
  mkdirSync(f.folder, { mode: 0o700 });
  const foreign = [
    'notes.txt',
    'music-stats-backup-20200101T000000Z-rev1.json',
    'music-stats-backup-2020-rev1.json.gz',
    'other-backup-20200101T000000Z-rev1.json.gz',
    'music-stats-backup-20200101T000000Z-rev1.json.gz.partial',
  ];
  for (const name of foreign) writeFileSync(join(f.folder, name), 'keep me');
  // A folder and a link that merely look like backups are not ours either.
  mkdirSync(join(f.folder, 'music-stats-backup-20190101T000000Z-rev1.json.gz'));
  symlinkSync(
    join(f.folder, 'notes.txt'),
    join(f.folder, 'music-stats-backup-20190202T000000Z-rev1.json.gz'),
  );
  const old = [
    'music-stats-backup-20251230T000000Z-rev9.json.gz',
    'music-stats-backup-20251231T000000Z-rev10.json.gz',
    'music-stats-backup-20260101T000000Z-rev2.json.gz',
  ];
  for (const name of old) writeFileSync(join(f.folder, name), 'old backup');

  const { worker } = fakeWorker(f);
  const backups = await f.controller({ worker });
  expect((await backups.status()).files).toEqual({ count: 3, bytes: 30 });
  await backups.tick();
  const latest = (await backups.status()).last_success!.file;
  expect(names(f.folder)).toEqual(
    [
      ...foreign,
      'music-stats-backup-20190101T000000Z-rev1.json.gz',
      'music-stats-backup-20190202T000000Z-rev1.json.gz',
      // Newest two by timestamp, not by revision number.
      'music-stats-backup-20260101T000000Z-rev2.json.gz',
      latest,
    ].sort(),
  );
  expect(readFileSync(join(f.folder, 'notes.txt'), 'utf8')).toBe('keep me');
  expect((await backups.status()).files!.count).toBe(2);
});

test('a failed write leaves no partial or backup-looking file and is retried with backoff', async () => {
  const f = fixture();
  let mode: 'crash' | 'short' | 'ok' = 'crash';
  const good = fakeWorker(f);
  let attempts = 0;
  const worker: BackupWorker = async (database, output, signal) => {
    attempts++;
    if (mode === 'ok') return good.worker(database, output, signal);
    writeFileSync(output, 'half a back', { flag: 'wx' });
    if (mode === 'crash') throw new Error(`disk full writing ${output}`);
    const { revision, marker } = readBackupMarker(f.db);
    return {
      revision,
      marker,
      exported_at: new Date(f.clock.now).toISOString(),
      observations: 2,
      bytes: 999,
    };
  };
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const backups = await f.controller({ worker });
    await backups.tick();
    expect(names(f.folder)).toEqual([]);
    let status = await backups.status();
    expect(status.last_success).toBeNull();
    expect(status.last_error).toEqual({
      at: new Date(start).toISOString(),
      message: expect.stringContaining('disk full writing'),
    });
    expect(status.files).toEqual({ count: 0, bytes: 0 });
    // The failure is persisted as operational state.
    expect(
      JSON.parse(readState(f.db, 'scheduled_backup')!).last_error.message,
    ).toContain('disk full');
    // A first failure is retried on the next tick.
    expect(status.next_due_at).toBe(new Date(start + 60000).toISOString());

    // A file whose size differs from what the worker reported is rejected.
    mode = 'short';
    f.clock.now = start + 60000;
    await backups.tick();
    expect(attempts).toBe(2);
    expect(names(f.folder)).toEqual([]);
    status = await backups.status();
    expect(status.last_error!.message).toBe('The backup file is incomplete.');

    // Repeated failures are not retried on every tick: bounded effort.
    expect(status.next_due_at).toBe(new Date(start + 6 * 60000).toISOString());
    f.clock.now = start + 5 * 60000;
    await backups.tick();
    expect(attempts).toBe(2);
    f.clock.now = start + 6 * 60000;
    await backups.tick();
    expect(attempts).toBe(3);
    expect((await backups.status()).next_due_at).toBe(
      new Date(start + 16 * 60000).toISOString(),
    );

    mode = 'ok';
    f.clock.now = start + 15 * 60000;
    await backups.tick();
    expect(attempts).toBe(3);
    f.clock.now = start + 16 * 60000;
    await backups.tick();
    expect(attempts).toBe(4);
    status = await backups.status();
    expect(status.last_error).toBeNull();
    expect(names(f.folder)).toEqual([status.last_success!.file]);
    expect(errors).toHaveBeenCalledTimes(3);
  } finally {
    errors.mockRestore();
  }
});

test('leftovers of a crash are cleaned up and a failing worker process leaves nothing behind', async () => {
  const f = fixture();
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  try {
    // A server killed mid-write leaves only a temporary name, never a backup name.
    mkdirSync(f.folder, { mode: 0o700 });
    const stale =
      '.music-stats-backup-a0000000-0000-4000-8000-000000000000.tmp';
    writeFileSync(join(f.folder, stale), 'interrupted');
    writeFileSync(join(f.folder, '.other.tmp'), 'not ours');
    const backups = await f.controller();
    expect(names(f.folder)).toEqual(['.other.tmp']);
    expect((await backups.status()).files).toEqual({ count: 0, bytes: 0 });

    // The real worker process fails on an unreadable archive and exits non-zero.
    f.db.run('DROP TABLE life_chapters');
    await backups.tick();
    const status = await backups.status();
    expect(status.last_success).toBeNull();
    expect(status.last_error!.message).toContain('life_chapters');
    expect(names(f.folder)).toEqual(['.other.tmp']);
  } finally {
    errors.mockRestore();
  }
}, 30000);

test('stopping the server aborts a running backup without leaving a file or an error', async () => {
  const f = fixture();
  let aborted = false;
  let writing!: () => void;
  const started = new Promise<void>((done) => (writing = done));
  const worker: BackupWorker = (_database, output, signal) =>
    new Promise((_resolve, reject) => {
      writeFileSync(output, 'half a back', { flag: 'wx' });
      writing();
      signal.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('killed'));
      });
    });
  const backups = await f.controller({ worker });
  const stop = backups.start();
  await backups.runNow();
  await started;
  expect(names(f.folder)).toHaveLength(1);
  expect(names(f.folder)[0]).toMatch(/^\.music-stats-backup-.*\.tmp$/);
  expect((await backups.status()).files).toEqual({ count: 0, bytes: 0 });
  stop();
  await backups.close();
  expect(aborted).toBe(true);
  expect(names(f.folder)).toEqual([]);
  expect(readState(f.db, 'scheduled_backup')).toBeNull();
  expect(backups.runNow()).rejects.toThrow('The server is stopping.');
});

test('status that cannot be saved while a writer holds the archive is kept and saved later', async () => {
  const f = fixture();
  const { worker } = fakeWorker(f);
  const backups = await f.controller({ worker });
  // As in the running server: competing writers fail promptly.
  f.db.run('PRAGMA busy_timeout=0');
  const writer = new Database(f.path);
  try {
    writer.run('BEGIN IMMEDIATE');
    await backups.runNow();
    await backups.idle();
    const status = await backups.status();
    expect(status.last_success!.file).toBe(names(f.folder)[0]);
    expect(readState(f.db, 'scheduled_backup')).toBeNull();
    writer.run('COMMIT');
    await backups.tick();
    expect(
      JSON.parse(readState(f.db, 'scheduled_backup')!).last_success.file,
    ).toBe(status.last_success!.file);
  } finally {
    writer.close();
  }
});

test('Back up now is single-flight and always writes, even when nothing changed', async () => {
  const f = fixture();
  let release!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  const { worker, calls } = fakeWorker(f, { before: () => gate });
  const backups = await f.controller({ worker });
  const [a, b] = await Promise.all([backups.runNow(), backups.runNow()]);
  expect(a.running).toBe(true);
  expect(b.running).toBe(true);
  // A scheduled tick during a manual run does not start a second writer.
  await backups.tick();
  expect(backups.running()).toBe(true);
  release();
  await backups.idle();
  expect(calls).toHaveLength(1);
  expect(names(f.folder)).toHaveLength(1);
  expect((await backups.status()).running).toBe(false);

  // Same second, same revision: a distinct later name instead of overwriting.
  await backups.runNow();
  await backups.idle();
  expect(calls).toHaveLength(2);
  const revision = Number(readState(f.db, 'revision'));
  expect(names(f.folder)).toEqual([
    backupFileName(new Date(start), revision),
    backupFileName(new Date(start + 1000), revision),
  ]);
});

test('no backup starts while an import or another writer is at work', async () => {
  const f = fixture();
  const { worker, calls } = fakeWorker(f);
  let writing = true;
  const backups = await f.controller({
    worker,
    busy: () => writing,
    busyWaitMs: 2000,
  });
  // Scheduled: skipped without recording a failure; retried on the next tick.
  await backups.tick();
  await backups.tick();
  expect(calls).toHaveLength(0);
  expect((await backups.status()).last_error).toBeNull();
  // Manual: waits for the writer instead of snapshotting mid-import.
  expect((await backups.runNow()).running).toBe(true);
  await Bun.sleep(250);
  expect(calls).toHaveLength(0);
  expect(names(f.folder)).toEqual([]);
  writing = false;
  await backups.idle();
  expect(calls).toHaveLength(1);

  writing = true;
  f.clock.now = start + 48 * hour;
  importHistory(f.db, 'more.json', [extended('2026-02-01T12:00:00Z', 'c')]);
  await backups.tick();
  expect(calls).toHaveLength(1);
  writing = false;
  await backups.tick();
  expect(calls).toHaveLength(2);
});

test('Back up now gives up, with a recorded error, when writers never finish', async () => {
  const f = fixture();
  const { worker, calls } = fakeWorker(f);
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const backups = await f.controller({
      worker,
      busy: () => true,
      busyWaitMs: 150,
    });
    await backups.runNow();
    await backups.idle();
    expect(calls).toHaveLength(0);
    expect((await backups.status()).last_error!.message).toContain(
      'being changed by other activity',
    );
  } finally {
    errors.mockRestore();
  }
});

async function http(
  options: Partial<Parameters<typeof createApp>[1]>,
  db: ReturnType<typeof openDatabase>,
) {
  const origin = 'https://backups.test';
  const app = createApp(db, {
    publicUrl: origin,
    password: 'fixture-only',
    ...options,
  });
  let cookie = '';
  const request = (
    path: string,
    method = 'GET',
    override: Record<string, string> = {},
  ) =>
    app.handle(
      new Request(origin + path, {
        method,
        headers: {
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...override,
        },
      }),
    );
  const signIn = async () => {
    const login = await app.handle(
      new Request(origin + '/api/session', {
        method: 'POST',
        headers: { Origin: origin },
        body: JSON.stringify({ password: 'fixture-only' }),
      }),
    );
    cookie = login.headers.get('set-cookie')!.split(';')[0];
  };
  return { app, request, signIn };
}

test('the backup API needs a session and a same-origin mutation, runs once, and hides server paths', async () => {
  const f = fixture({ BACKUP_INTERVAL_HOURS: '6', BACKUP_KEEP: '3' });
  let release!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  const { worker, calls } = fakeWorker(f, { before: () => gate });
  const backups = await f.controller({ worker });
  let importing = false;
  const { app, request, signIn } = await http(
    {
      backups,
      importJobs: { busy: () => importing } as unknown as ImportJobs,
    },
    f.db,
  );
  expect((await request('/api/backups')).status).toBe(401);
  expect((await request('/api/backups/run', 'POST')).status).toBe(401);
  await signIn();
  expect(
    (
      await request('/api/backups/run', 'POST', {
        Origin: 'https://foreign.test',
      })
    ).status,
  ).toBe(403);
  expect((await request('/api/backups/run', 'GET')).status).toBe(404);

  const before = await request('/api/backups');
  expect(before.status).toBe(200);
  expect(before.headers.get('cache-control')).toBe('no-store');
  expect((await before.json()) as BackupStatus).toEqual({
    enabled: true,
    directory: f.folder,
    interval_hours: 6,
    keep: 3,
    running: false,
    last_success: null,
    last_error: null,
    files: { count: 0, bytes: 0 },
    next_due_at: new Date(start + 60000).toISOString(),
    changed_since_last: null,
  });

  // Writers are refused while an import runs, like every other mutation.
  importing = true;
  const refused = await request('/api/backups/run', 'POST');
  expect(refused.status).toBe(409);
  expect((await refused.json()).error).toContain('History import is running');
  expect(calls).toHaveLength(0);
  importing = false;

  const [first, second] = await Promise.all([
    request('/api/backups/run', 'POST'),
    request('/api/backups/run', 'POST'),
  ]);
  expect(first.status).toBe(202);
  expect(second.status).toBe(202);
  expect(((await first.json()) as BackupStatus).running).toBe(true);
  expect(((await second.json()) as BackupStatus).running).toBe(true);
  // The request returns at once; the health endpoint is not held up by the run.
  expect((await request('/api/health')).status).toBe(200);
  expect(app.backgroundBusy()).toBe(false);
  release();
  await backups.idle();
  expect(calls).toHaveLength(1);

  const after = (await (await request('/api/backups')).json()) as BackupStatus;
  expect(after.running).toBe(false);
  expect(after.files!.count).toBe(1);
  expect(after.last_success!.file).toBe(names(f.folder)[0]);
  // Only the configured folder and bare file names are ever reported.
  const text = JSON.stringify(after).replaceAll(f.folder, '');
  expect(text).not.toContain(f.root);
  expect(text).not.toContain('archive.db');
});

test('without BACKUP_DIR the feature is off, says so, and refuses to run', async () => {
  const db = memory();
  expect(backupConfig({}, { databasePath: ':memory:' })).toBeNull();
  expect(
    backupConfig(
      // Compose passes unset variables through as empty strings.
      { BACKUP_DIR: '  ', BACKUP_INTERVAL_HOURS: 'x', BACKUP_KEEP: '' },
      { databasePath: ':memory:' },
    ),
  ).toBeNull();
  const disabled = await createBackups(db, ':memory:', null);
  expect(await disabled.status()).toMatchObject({
    enabled: false,
    directory: null,
    next_due_at: null,
  });
  expect(disabled.runNow()).rejects.toThrow('Set BACKUP_DIR');
  disabled.start()();
  await disabled.close();

  for (const backups of [disabled, undefined]) {
    const { request, signIn } = await http({ backups }, db);
    await signIn();
    const status = await request('/api/backups');
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ enabled: false, files: null });
    const run = await request('/api/backups/run', 'POST');
    expect(run.status).toBe(409);
    expect((await run.json()).error).toBe(
      'Scheduled backups are off. Set BACKUP_DIR on the server to enable them.',
    );
  }
});

test('invalid or unsafe backup settings are rejected at startup with a clear reason', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spotystats-backup-test-'));
  directories.push(root);
  const application = join(root, 'app');
  const data = join(application, 'data');
  mkdirSync(join(application, 'dist', 'assets'), { recursive: true });
  mkdirSync(data);
  const databasePath = join(data, 'listening.db');
  writeFileSync(join(root, 'file.txt'), '');
  symlinkSync(join(application, 'dist'), join(root, 'link'));
  const context = {
    databasePath,
    applicationRoot: application,
    staticRoots: [join(application, 'dist')],
  };
  const config = (env: Record<string, string>) => backupConfig(env, context);
  const ok = join(root, 'backups');

  expect(config({ BACKUP_DIR: ok })).toEqual({
    configured: ok,
    directory: ok,
    intervalHours: 24,
    keep: 7,
  });
  expect(
    config({
      BACKUP_DIR: ` ${ok} `,
      BACKUP_INTERVAL_HOURS: '1',
      BACKUP_KEEP: '365',
    }),
  ).toMatchObject({ configured: ok, intervalHours: 1, keep: 365 });
  // The documented Docker layout: a subfolder of the persistent data volume.
  expect(config({ BACKUP_DIR: join(data, 'backups') })).toMatchObject({
    directory: join(data, 'backups'),
  });
  // Validation never creates the folder.
  expect(existsSync(ok)).toBe(false);

  for (const value of ['0', '-1', '1.5', '24h', 'abc', '8761', '1e2'])
    expect(() =>
      config({ BACKUP_DIR: ok, BACKUP_INTERVAL_HOURS: value }),
    ).toThrow('BACKUP_INTERVAL_HOURS must be a whole number from 1 to 8760.');
  for (const value of ['0', '366', '-3', '2.5', 'all'])
    expect(() => config({ BACKUP_DIR: ok, BACKUP_KEEP: value })).toThrow(
      'BACKUP_KEEP must be a whole number from 1 to 365.',
    );

  for (const value of ['backups', './backups', '../backups', 'data/backups'])
    expect(() => config({ BACKUP_DIR: value })).toThrow(
      'BACKUP_DIR must be an absolute path.',
    );
  expect(() => config({ BACKUP_DIR: join(root, 'file.txt') })).toThrow(
    'must be a folder, not a file',
  );
  for (const value of [
    join(application, 'dist'),
    join(application, 'dist', 'assets', 'backups'),
    join(application, 'public'),
    // Reached through a symbolic link or a path that climbs back in.
    join(root, 'link', 'backups'),
    join(root, 'backups', '..', 'app', 'dist'),
  ])
    expect(() => config({ BACKUP_DIR: value })).toThrow(
      'must not be inside a folder the web server publishes',
    );
  for (const value of ['/', root, application])
    expect(() => config({ BACKUP_DIR: value })).toThrow(
      'cannot contain the application or its database',
    );
  expect(() => config({ BACKUP_DIR: data })).toThrow(
    'not the folder that holds the database',
  );
  for (const value of [
    join(data, 'exports'),
    join(data, 'soundtrack-videos', 'x'),
    databasePath + '-imports',
  ])
    expect(() => config({ BACKUP_DIR: value })).toThrow(
      'own working folders beside the database',
    );
  for (const value of [join(application, 'src'), join(application, 'backups')])
    expect(() => config({ BACKUP_DIR: value })).toThrow(
      'must not be inside the application folder',
    );
  expect(() =>
    backupConfig({ BACKUP_DIR: ok }, { databasePath: ':memory:' }),
  ).toThrow('requires a file-backed archive');
  // The test-mode guard mirrors the database: only unique temporary folders.
  expect(() =>
    backupConfig(
      { BACKUP_DIR: resolve(import.meta.dir, '../../data/backups') },
      { databasePath: resolve(import.meta.dir, '../../data/listening.db') },
    ),
  ).toThrow('Tests must use a unique BACKUP_DIR');

  // A folder that exists but cannot be a backup target stops startup too.
  const db = trackDatabase(openDatabase(join(root, 'archive.db')));
  const blocked = join(root, 'blocked');
  writeFileSync(blocked, '');
  expect(
    createBackups(db, join(root, 'archive.db'), {
      configured: join(blocked, 'backups'),
      directory: join(blocked, 'backups'),
      intervalHours: 24,
      keep: 7,
    }),
  ).rejects.toThrow('cannot be used for backups');
});

test('streamGzip streams chunks cleanly and propagates producer errors', async () => {
  const root = mkdtempSync(join(tmpdir(), 'spotystats-stream-gzip-'));
  directories.push(root);
  const okPath = join(root, 'ok.gz');
  const okFd = openSync(okPath, 'wx', 0o600);
  const count = await streamGzip(okFd, async (write) => {
    await write('{"title":"Café 🎧",');
    await write('"items":[1,2,3]}');
    return 3;
  });
  closeSync(okFd);
  expect(count).toBe(3);
  expect(gunzipSync(readFileSync(okPath)).toString('utf8')).toBe(
    '{"title":"Café 🎧","items":[1,2,3]}',
  );

  const errPath = join(root, 'err.gz');
  const errFd = openSync(errPath, 'wx', 0o600);
  try {
    await expect(
      streamGzip(errFd, async (write) => {
        await write('{"partial":');
        throw new Error('producer boom');
      }),
    ).rejects.toThrow('producer boom');
  } finally {
    closeSync(errFd);
  }
});
