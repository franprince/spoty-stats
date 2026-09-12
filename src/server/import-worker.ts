/** Offline child process: expensive parsing/SQLite work never runs on HTTP's thread. */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { openDatabase } from './database';
import { importHistory } from './importer';
import type { ImportProgress } from '../shared/import-jobs';

const [databasePath, uploadPath, name, mode] = process.argv.slice(2);
if (
  !databasePath ||
  !uploadPath ||
  !name ||
  !['raw', 'envelope'].includes(mode)
)
  throw new Error('Invalid import worker arguments.');

const send = (value: unknown) => process.send?.(value);
let db: ReturnType<typeof openDatabase> | undefined;
try {
  send({ stage: 'parsing' });
  let input: unknown;
  try {
    input = JSON.parse(await readFile(uploadPath, 'utf8'));
  } catch {
    throw new Error('The uploaded file is not valid JSON.');
  }
  let filename = name;
  if (mode === 'envelope') {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('A filename and history data are required.');
    const envelope = input as { name?: unknown; data?: unknown };
    if (
      typeof envelope.name !== 'string' ||
      !envelope.name.trim() ||
      envelope.name.length > 255 ||
      [...envelope.name].some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error('A filename is required.');
    filename = basename(envelope.name.replaceAll('\\', '/'));
    input = envelope.data;
  }
  db = openDatabase(databasePath);
  const progress = (value: ImportProgress) => send(value);
  // Also include catalog ingestion preceding importHistory's inner transaction.
  const result = db.transaction(() =>
    importHistory(db!, filename, input, undefined, progress),
  )();
  send({ result });
} catch (error) {
  send({
    error:
      error instanceof Error ? error.message.slice(0, 500) : 'Import failed.',
  });
  process.exitCode = 1;
} finally {
  db?.close();
  process.disconnect?.();
}
