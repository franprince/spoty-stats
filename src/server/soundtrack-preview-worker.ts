import { Database } from 'bun:sqlite';
import {
  createSoundtrackPreviewContext,
  SoundtrackValidationError,
  type SoundtrackPreviewContext,
} from './soundtrack';

declare const self: Worker;
let db: Database | undefined;
let context: SoundtrackPreviewContext | undefined;

self.onmessage = (
  event: MessageEvent<{
    id: number;
    path: string;
    input: unknown;
  }>,
) => {
  const { id, path, input } = event.data;
  try {
    if (!db || !context) {
      db?.close();
      db = new Database(path, { readonly: true, strict: true });
      db.run('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
      context = createSoundtrackPreviewContext(db);
    }
    const result = context.build(input);
    self.postMessage({ id, result });
  } catch (error) {
    if (error instanceof SoundtrackValidationError) {
      self.postMessage({
        id,
        error: error.message,
        status: 400,
      });
    } else {
      context?.reset();
      self.postMessage({
        id,
        error: 'Soundtrack preview calculation failed. Retry shortly.',
        status: 503,
      });
    }
  }
};
