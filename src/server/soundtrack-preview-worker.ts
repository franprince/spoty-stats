import { Database } from 'bun:sqlite';
import {
  buildSoundtrackPreviewSnapshot,
  SoundtrackValidationError,
} from './soundtrack';

declare const self: Worker;
let db: Database | undefined;

self.onmessage = (
  event: MessageEvent<{
    id: number;
    path: string;
    input: unknown;
  }>,
) => {
  const { id, path, input } = event.data;
  try {
    if (!db) {
      db = new Database(path, { readonly: true, strict: true });
      db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
    }
    const result = buildSoundtrackPreviewSnapshot(db, input);
    self.postMessage({ id, result });
  } catch (error) {
    if (error instanceof SoundtrackValidationError) {
      self.postMessage({
        id,
        error: error.message,
        status: 400,
      });
    } else {
      self.postMessage({
        id,
        error: 'Soundtrack preview calculation failed. Retry shortly.',
        status: 503,
      });
    }
  }
};
