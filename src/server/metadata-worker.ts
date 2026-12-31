import { Database } from 'bun:sqlite';
import {
  createMetadataScanner,
  type BacklogCandidatesScanResult,
  type MetadataCoverageScanResult,
} from './metadata-scan';

export type MetadataWorkerRequest =
  | { id: number; path: string; kind: 'coverage' }
  | { id: number; path: string; kind: 'backlog'; now: number; limit: number };

export type MetadataWorkerResponse =
  | { id: number; kind: 'coverage'; result: MetadataCoverageScanResult }
  | { id: number; kind: 'backlog'; result: BacklogCandidatesScanResult }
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
    if (message.kind === 'coverage') {
      const result = scanner.coverage();
      const response: MetadataWorkerResponse = {
        id: message.id,
        kind: 'coverage',
        result,
      };
      self.postMessage(response);
    } else {
      const result = scanner.selectBacklogCandidates(
        message.now,
        message.limit,
      );
      const response: MetadataWorkerResponse = {
        id: message.id,
        kind: 'backlog',
        result,
      };
      self.postMessage(response);
    }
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
