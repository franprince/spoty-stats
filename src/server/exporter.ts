import type { Database } from 'bun:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  realpath,
  unlink,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  ArchiveExportFilters,
  ArchiveExportSource,
  PreparedExport,
} from '../shared/archive-export';

const maxArtifacts = 2;
const maxBytes = 1024 ** 3;
const lifetime = 60 * 60 * 1000;
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const artifactName =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/;

function filtersFrom(input: unknown): ArchiveExportFilters {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Export options must be an object.');
  const fields = input as Record<string, unknown>;
  if (
    Object.keys(fields).some(
      (key) => !['source', 'from', 'to', 'incremental'].includes(key),
    )
  )
    throw new Error('Unknown export option.');
  const source = 'source' in fields ? fields.source : 'recent';
  if (
    typeof source !== 'string' ||
    !['all', 'recent', 'standard', 'extended'].includes(source)
  )
    throw new Error('Invalid export source.');
  if ('incremental' in fields && typeof fields.incremental !== 'boolean')
    throw new Error('Incremental must be a boolean.');
  function date(key: 'from' | 'to') {
    if (!(key in fields)) return null;
    const value = fields[key];
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new Error('Export dates must use YYYY-MM-DD in UTC.');
    const timestamp = Date.parse(value + 'T00:00:00Z');
    if (
      !Number.isFinite(timestamp) ||
      new Date(timestamp).toISOString().slice(0, 10) !== value
    )
      throw new Error('Invalid export date.');
    return value;
  }
  const from = date('from');
  const to = date('to');
  if (from && to && from > to)
    throw new Error('Export from date must not follow the to date.');
  return {
    source: source as ArchiveExportSource,
    from,
    to,
    incremental: fields.incremental === true,
  };
}

interface Artifact {
  id: string;
  path: string;
  scope: string;
  expires: number;
  result?: PreparedExport;
  reserved: number;
  child?: {
    kill(signal?: number | NodeJS.Signals): void;
    exited: Promise<number>;
  };
  discarded: boolean;
}

async function removeFile(path: string) {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** Prepared artifacts are process-local; only explicit confirmations persist. */
export async function createExports(db: Database, databasePath: string) {
  if (databasePath === ':memory:' || db.filename === ':memory:')
    throw new Error('Prepared exports require a file-backed archive.');
  const path = await realpath(databasePath);
  if (path !== (await realpath(db.filename)))
    throw new Error('Export database path does not match the open archive.');
  const directory = join(dirname(path), 'exports');
  await mkdir(directory, { mode: 0o700 }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    },
  );
  const directoryInfo = await lstat(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink())
    throw new Error(
      'The export directory must be a private regular directory.',
    );
  await chmod(directory, 0o700);
  // A restart invalidates old IDs. Never recurse or remove non-artifact entries.
  for (const entry of await readdir(directory, { withFileTypes: true }))
    if (entry.isFile() && artifactName.test(entry.name))
      await removeFile(join(directory, entry.name));

  const artifacts = new Map<string, Artifact>();
  let closed = false;
  let generation: Promise<void> = Promise.resolve();
  let closing: Promise<void> | undefined;
  function assertOpen() {
    if (closed) throw new Error('The export controller is closed.');
  }
  async function discard(artifact: Artifact) {
    artifact.discarded = true;
    artifact.child?.kill();
    // Running files are removed by their preparation's finally/catch after exit.
    if (artifact.child) return;
    await removeFile(artifact.path);
    artifacts.delete(artifact.id);
  }
  async function expire() {
    for (const artifact of artifacts.values())
      if (artifact.expires <= Date.now()) await discard(artifact);
  }
  const timer = setInterval(() => {
    void expire().catch(() => {
      // Keep failed removals counted; later access/prepare retries cleanup.
    });
  }, 60_000);
  timer.unref();

  async function prepare(input: unknown): Promise<PreparedExport> {
    assertOpen();
    const filters = filtersFrom(input);
    await expire();
    assertOpen();
    if (artifacts.size >= maxArtifacts)
      throw new Error(
        'Two exports are already prepared or running. Wait for an export to expire.',
      );
    const id = randomUUID();
    // Incremental deliberately does not participate in the checkpoint scope.
    const scope =
      'archive_export_checkpoint:' +
      createHash('sha256')
        .update(JSON.stringify([filters.source, filters.from, filters.to]))
        .digest('hex');
    const artifact: Artifact = {
      id,
      path: join(directory, id + '.json'),
      scope,
      expires: Date.now() + lifetime,
      reserved: 0,
      discarded: false,
    };
    artifacts.set(id, artifact);
    // Serialize writers so each child has an exact remaining aggregate budget.
    const task = generation.then(async () => {
      try {
        assertOpen();
        if (artifact.discarded || artifact.expires <= Date.now())
          throw new Error('Export preparation expired.');
        const available =
          maxBytes -
          [...artifacts.values()].reduce(
            (total, current) =>
              total + (current.result?.bytes ?? current.reserved),
            0,
          );
        if (available <= 0)
          throw new Error('The export storage limit has been reached.');
        // If cleanup fails, continue accounting for any partial file on disk.
        artifact.reserved = available;
        const child = Bun.spawn({
          cmd: [
            process.execPath,
            '--no-env-file',
            join(import.meta.dir, 'export-worker.ts'),
            path,
            artifact.path,
            JSON.stringify(filters),
            scope,
            String(available),
          ],
          cwd: dirname(path),
          env: { TZ: 'UTC' },
          stdin: 'ignore',
          stdout: 'pipe',
          stderr: 'pipe',
        });
        artifact.child = child;
        const [code, stdout, stderr] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
        ]);
        artifact.child = undefined;
        assertOpen();
        if (artifact.discarded || artifact.expires <= Date.now())
          throw new Error('Export preparation expired.');
        if (code !== 0)
          throw new Error(
            `Export preparation failed: ${stderr.trim().slice(0, 500) || `worker exited with code ${code}`}`,
          );
        const info = JSON.parse(stdout) as {
          observations: number;
          watermark: number;
          bytes: number;
        };
        if (
          ![info.observations, info.watermark, info.bytes].every(
            (value) => Number.isSafeInteger(value) && value >= 0,
          ) ||
          info.bytes > available
        )
          throw new Error(
            'The export worker returned invalid artifact details.',
          );
        const file = await lstat(artifact.path);
        if (!file.isFile() || file.isSymbolicLink() || file.size !== info.bytes)
          throw new Error('The prepared export is incomplete.');
        await chmod(artifact.path, 0o600);
        assertOpen();
        if (artifact.discarded || artifact.expires <= Date.now())
          throw new Error('Export preparation expired.');
        const result: PreparedExport = {
          ...filters,
          ...info,
          id,
          expires_at: new Date(artifact.expires).toISOString(),
          filename: `spoty-stats-partial-${filters.source}-${id}.json`,
        };
        artifact.result = result;
        return { ...result };
      } catch (error) {
        artifact.child?.kill();
        await artifact.child?.exited;
        artifact.child = undefined;
        await removeFile(artifact.path);
        artifacts.delete(id);
        throw error;
      }
    });
    generation = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async function completed(id: string) {
    assertOpen();
    if (typeof id !== 'string' || !uuid.test(id))
      throw new Error('Export not found or expired.');
    const artifact = artifacts.get(id);
    if (!artifact || artifact.discarded || !artifact.result)
      throw new Error('Export not found or not yet prepared.');
    if (artifact.expires <= Date.now()) {
      await discard(artifact);
      throw new Error('Export expired. Prepare it again.');
    }
    const file = await lstat(artifact.path).catch(() => null);
    if (
      !file?.isFile() ||
      file.isSymbolicLink() ||
      file.size !== artifact.result.bytes
    )
      throw new Error(
        'The prepared export file is unavailable. Prepare it again.',
      );
    assertOpen();
    if (artifact.discarded || artifact.expires <= Date.now())
      throw new Error('Export expired. Prepare it again.');
    return artifact as Artifact & { result: PreparedExport };
  }

  async function download(id: string): Promise<Response> {
    const artifact = await completed(id);
    return new Response(Bun.file(artifact.path), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(artifact.result.bytes),
        'Content-Disposition': `attachment; filename="${artifact.result.filename}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  async function confirm(id: string): Promise<{ confirmed: true }> {
    const artifact = await completed(id);
    db.query(
      `INSERT INTO state(key,value) VALUES (?,?)
      ON CONFLICT(key) DO UPDATE SET value=CAST(MAX(CAST(state.value AS INTEGER),CAST(excluded.value AS INTEGER)) AS TEXT)`,
    ).run(artifact.scope, String(artifact.result.watermark));
    return { confirmed: true };
  }

  async function release(id: string): Promise<{ discarded: true }> {
    const artifact = await completed(id);
    try {
      await discard(artifact);
    } catch (error) {
      // Keep a failed explicit removal available for retry.
      artifact.discarded = false;
      throw error;
    }
    return { discarded: true };
  }

  function close(): Promise<void> {
    if (closing) return closing;
    closed = true;
    clearInterval(timer);
    for (const artifact of artifacts.values()) artifact.child?.kill();
    closing = (async () => {
      await generation;
      for (const artifact of artifacts.values()) await discard(artifact);
    })();
    return closing;
  }
  return { prepare, download, confirm, release, close };
}
