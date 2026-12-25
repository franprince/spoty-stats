/** Offline child process: the full archive snapshot and JSON serialization never run on HTTP's thread. */
import { Database } from 'bun:sqlite';
import { streamBackup } from './importer/backup';

function writeChunk(chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(chunk, 'utf8', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

if (import.meta.main) {
  let db: Database | undefined;
  try {
    // Only the controller supplies this positional argument; no shell or user path.
    const [databasePath] = process.argv.slice(2);
    if (!databasePath)
      throw new Error('Invalid archive export worker arguments.');
    db = new Database(databasePath, { readonly: true, strict: true });
    // Pin one read-only WAL snapshot for the entire streamed archive export.
    db.run('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    await streamBackup(db, writeChunk);
    db.run('COMMIT');
    db.close();
    db = undefined;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code !== 'EPIPE') {
      process.stderr.write(
        error instanceof Error ? error.message : 'Archive export failed.',
      );
      process.exitCode = 1;
    }
  } finally {
    db?.close();
  }
}
