/** Offline child process: the full archive snapshot and JSON serialization never run on HTTP's thread. */
import { Database } from 'bun:sqlite';
import { exportBackup } from './importer/backup';

const CHUNK_CHARS = 256 * 1024;

function writeChunk(chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(chunk, 'utf8', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function writeStdout(payload: string): Promise<void> {
  let offset = 0;
  while (offset < payload.length) {
    let end = Math.min(offset + CHUNK_CHARS, payload.length);
    // Avoid splitting a UTF-16 surrogate pair across chunk boundaries.
    if (end < payload.length) {
      const code = payload.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end--;
    }
    await writeChunk(payload.slice(offset, end));
    offset = end;
  }
}

if (import.meta.main) {
  let db: Database | undefined;
  try {
    // Only the controller supplies this positional argument; no shell or user path.
    const [databasePath] = process.argv.slice(2);
    if (!databasePath)
      throw new Error('Invalid archive export worker arguments.');
    db = new Database(databasePath, { readonly: true, strict: true });
    // Pin one read-only WAL snapshot for the entire archive export.
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
    const backup = exportBackup(db);
    db.exec('COMMIT');
    db.close();
    db = undefined;
    const payload = JSON.stringify(backup);
    await writeStdout(payload);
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
