/** Offline child process: the snapshot, JSON and gzip never run on HTTP's thread. */
import { Database } from 'bun:sqlite';
import { closeSync, fstatSync, fsyncSync, openSync, unlinkSync } from 'node:fs';
import { streamGzip } from './backups/gzip';
import { readBackupMarker } from './backups/marker';
import { streamBackup } from './importer/backup';

if (import.meta.main) {
  let db: Database | undefined;
  let fd: number | undefined;
  let outputPath: string | undefined;
  let fileCreated = false;
  try {
    // Only the controller supplies these positional arguments; no shell or user path.
    const [databasePath, targetPath] = process.argv.slice(2);
    if (!databasePath || !targetPath)
      throw new Error('Invalid backup worker arguments.');
    outputPath = targetPath;
    db = new Database(databasePath, { readonly: true, strict: true });
    // The first read pins one WAL snapshot for the marker and the whole backup.
    db.run('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    const { revision, marker } = readBackupMarker(db);
    // Exclusive creation: never follow or overwrite an existing entry.
    fd = openSync(outputPath, 'wx', 0o600);
    fileCreated = true;
    // The same builder as Download archive backup: one serialization path.
    const { exported_at, observations } = await streamGzip(fd, (write) =>
      streamBackup(db!, write),
    );
    db.run('COMMIT');
    db.close();
    db = undefined;
    fsyncSync(fd);
    const bytes = fstatSync(fd).size;
    closeSync(fd);
    fd = undefined;
    process.stdout.write(
      JSON.stringify({
        revision,
        marker,
        exported_at,
        observations,
        bytes,
      }),
    );
  } catch (error) {
    if (fd !== undefined) {
      closeSync(fd);
      fd = undefined;
    }
    if (fileCreated && outputPath) {
      try {
        unlinkSync(outputPath);
      } catch {
        // Ignore cleanup errors so the original failure message is preserved.
      }
    }
    process.stderr.write(
      error instanceof Error ? error.message : 'Backup failed.',
    );
    process.exitCode = 1;
  } finally {
    if (fd !== undefined) closeSync(fd);
    db?.close();
  }
}
