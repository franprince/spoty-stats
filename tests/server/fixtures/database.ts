import { openDatabase } from '../../../src/server/database';
import { parseFilters } from '../../../src/server/analytics';

type TestDatabase = ReturnType<typeof openDatabase>;

const databases: TestDatabase[] = [];
const beforeClose: (() => void | Promise<void>)[] = [];

export function trackDatabase(db: TestDatabase): TestDatabase {
  databases.push(db);
  return db;
}

export function untrackDatabase(db: TestDatabase) {
  const index = databases.indexOf(db);
  if (index >= 0) databases.splice(index, 1);
}

export function memory(): TestDatabase {
  return trackDatabase(openDatabase(':memory:'));
}

export function onBeforeDatabaseClose(fn: () => void | Promise<void>) {
  beforeClose.push(fn);
}

/**
 * Closes every tracked database after running its close callbacks. Each test
 * file registers `afterEach(closeDatabases)` itself: `bun test` shares one
 * module cache across files, so a hook registered here would only run for the
 * first file that imports this module.
 */
export async function closeDatabases() {
  for (const fn of beforeClose.splice(0)) await fn();
  for (const db of databases.splice(0)) db.close();
}

export const uri = (id: string | number) =>
  'spotify:track:' +
  (typeof id === 'number'
    ? String(id).padStart(22, '0')
    : id.replace(/\W/g, '').padEnd(22, '0').slice(0, 22));

/**
 * Pass `skipped: undefined` or an undefined album in `extra` to leave that
 * source field unset, as raw rows without it are imported.
 */
export const event = (
  ts: string | number,
  title = 'One',
  artist = 'Alpha',
  extra: Record<string, unknown> = {},
) => ({
  ts:
    typeof ts === 'number'
      ? new Date(ts).toISOString()
      : ts.includes('T')
        ? ts
        : ts + 'T12:00:00Z',
  ms_played: 120000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: artist + ' album',
  spotify_track_uri: uri(artist + title),
  skipped: false,
  ...extra,
});

export const soundtrackEvent = (
  day: string,
  artist = 'Alpha',
  ms: number | null = 3600000,
) =>
  event(day, 'Song', artist, {
    ms_played: ms,
    skipped: undefined,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: 'spotify:track:' + 'a'.repeat(22),
  });

export const filters = (query = '') => parseFilters(new URLSearchParams(query));

export const at = (iso: string) => () => Date.parse(iso);
