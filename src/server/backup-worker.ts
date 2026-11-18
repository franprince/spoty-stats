/** Offline child process: the snapshot, JSON and gzip never run on HTTP's thread. */
import { Database } from 'bun:sqlite';
import { closeSync, fstatSync, fsyncSync, openSync } from 'node:fs';
import { writeGzip } from './backups/gzip';
import { readBackupMarker } from './backups/marker';
import { exportBackup } from './importer/backup';

if (import.meta.main) {
  let db: Database | undefined;
  let fd: number | undefined;
  try {
    // Only the controller supplies these positional arguments; no shell or user path.
    const [databasePath, outputPath] = process.argv.slice(2);
    if (!databasePath || !outputPath)
      throw new Error('Invalid backup worker arguments.');
    db = new Database(databasePath, { readonly: true, strict: true });
    // The first read pins one WAL snapshot for the marker and the whole backup.
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    const { revision, marker } = readBackupMarker(db);
    // The same builder as Download archive backup: one serialization path.
    const backup = exportBackup(db);
    db.exec('COMMIT');
    db.close();
    db = undefined;
    // Exclusive creation: never follow or overwrite an existing entry.
    fd = openSync(outputPath, 'wx', 0o600);
    await writeGzip(fd, JSON.stringify(backup));
    fsyncSync(fd);
    const bytes = fstatSync(fd).size;
    closeSync(fd);
    fd = undefined;
    process.stdout.write(
      JSON.stringify({
        revision,
        marker,
        exported_at: backup.exported_at,
        observations: backup.observations.length,
        bytes,
      }),
    );
  } catch (error) {
    process.stderr.write(
      error instanceof Error ? error.message : 'Backup failed.',
    );
    process.exitCode = 1;
  } finally {
    if (fd !== undefined) closeSync(fd);
    db?.close();
  }
}
