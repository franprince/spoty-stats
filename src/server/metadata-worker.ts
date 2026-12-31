import { Database } from 'bun:sqlite';
import {
  createMetadataScanner,
  type MetadataCoverageScanResult,
} from './metadata-scan';

export type MetadataWorkerRequest = { id: number; path: string };

export type MetadataWorkerResponse =
  | { id: number; result: MetadataCoverageScanResult }
  | { id: number; error: string };

declare const self: Worker;

let db: Database | undefined;
let scanner: ReturnType<typeof createMetadataScanner> | undefined;
let openedPath: string | undefined;

self.onmessage = (event: MessageEvent<MetadataWorkerRequest>) => {
  const message = event.data;
  try {
    if (!scanner || openedPath !== message.path) {
      db?.close();
      db = new Database(message.path, { readonly: true, strict: true });
      db.run('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
      scanner = createMetadataScanner(db);
      openedPath = message.path;
    }
    const response: MetadataWorkerResponse = {
      id: message.id,
      result: scanner.coverage(),
    };
    self.postMessage(response);
  } catch (error) {
    const response: MetadataWorkerResponse = {
      id: message.id,
      error:
        error instanceof Error
          ? error.message
          : 'Metadata scan failed in worker.',
    };
    self.postMessage(response);
  }
};
