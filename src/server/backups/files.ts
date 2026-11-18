import { lstat, open, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/** Only names this feature generates are ever counted, pruned or cleaned. */
const backupName = /^music-stats-backup-(\d{8}T\d{6}Z)-rev(\d+)\.json\.gz$/;
const temporaryName =
  /^\.music-stats-backup-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.tmp$/;

export const isBackupName = (name: string) => backupName.test(name);

/** Not a backup name, so an interrupted write can never pass for a backup. */
export const temporaryBackupName = (id: string) =>
  `.music-stats-backup-${id}.tmp`;

/** Fixed-width UTC timestamps make names sort chronologically. */
export function backupFileName(at: Date, revision: number) {
  const stamp = at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
  return `music-stats-backup-${stamp}-rev${revision}.json.gz`;
}

export async function removeFile(path: string) {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export interface BackupFile {
  name: string;
  bytes: number;
}

/** Regular files with this feature's names, newest first. */
export async function listBackups(directory: string): Promise<BackupFile[]> {
  const files: (BackupFile & { stamp: string; revision: number })[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const match = entry.name.match(backupName);
    if (!match || !entry.isFile()) continue;
    const info = await lstat(join(directory, entry.name)).catch(() => null);
    if (!info?.isFile()) continue;
    files.push({
      name: entry.name,
      bytes: info.size,
      stamp: match[1],
      revision: Number(match[2]),
    });
  }
  return files
    .sort(
      (a, b) =>
        b.stamp.localeCompare(a.stamp) ||
        b.revision - a.revision ||
        b.name.localeCompare(a.name),
    )
    .map(({ name, bytes }) => ({ name, bytes }));
}

/** Keep the newest `keep` backups; anything else in the folder is not ours. */
export async function pruneBackups(directory: string, keep: number) {
  const removed: string[] = [];
  for (const file of (await listBackups(directory)).slice(keep)) {
    await removeFile(join(directory, file.name));
    removed.push(file.name);
  }
  return removed;
}

/** Leftovers of a crashed or killed write. Call only while no write runs. */
export async function removeTemporaryBackups(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true }))
    if (entry.isFile() && temporaryName.test(entry.name))
      await removeFile(join(directory, entry.name));
}

/** Make a completed rename durable; some filesystems cannot sync a folder. */
export async function syncDirectory(directory: string) {
  try {
    const handle = await open(directory, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Best effort: the file itself was synced before it was renamed.
  }
}
