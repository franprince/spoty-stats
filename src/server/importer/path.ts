import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Database } from 'bun:sqlite';
import type { ImportResult } from '../../shared/types';
import { importHistory } from './history';

/** CLI folder import intentionally reads history files only, never account/payment files. */
export function importPath(db: Database, path: string): ImportResult[] {
  const paths = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((n) => /^Streaming(?:_History_|History_).*\.json$/i.test(n))
        .sort()
        .map((n) => join(path, n))
    : [path];
  if (!paths.length)
    throw new Error('No Spotify history JSON files in this directory.');
  return paths.map((file) =>
    importHistory(db, basename(file), JSON.parse(readFileSync(file, 'utf8'))),
  );
}
