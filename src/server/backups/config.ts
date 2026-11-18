import { existsSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';

export interface BackupConfig {
  /** BACKUP_DIR as written by the owner; the only path the API ever shows. */
  configured: string;
  /** Normalised location used for file operations. */
  directory: string;
  intervalHours: number;
  keep: number;
}

interface Context {
  /** DB_PATH; scheduled backups need a file-backed archive. */
  databasePath: string;
  /** Folders the HTTP server publishes, e.g. the built `dist`. */
  staticRoots?: string[];
  /** Folder holding the application code; defaults to this checkout. */
  applicationRoot?: string;
}

const within = (path: string, parent: string) =>
  path === parent ||
  path.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Resolve symlinks of whatever part of a (possibly missing) path exists. */
function real(path: string) {
  let existing = resolve(path);
  const missing: string[] = [];
  while (!existsSync(existing) && dirname(existing) !== existing) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...missing);
}

function integer(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  )
    throw new Error(
      `${name} must be a whole number from ${minimum} to ${maximum}.`,
    );
  return value;
}

/**
 * Scheduled backups are off unless BACKUP_DIR is set. The folder holds private
 * listening history, so it gets the same kind of path protection as the
 * database: never a published folder, the application itself or a server spool.
 */
export function backupConfig(
  env: Record<string, string | undefined>,
  context: Context,
): BackupConfig | null {
  const configured = env.BACKUP_DIR?.trim();
  if (!configured) return null;
  const intervalHours = integer(env, 'BACKUP_INTERVAL_HOURS', 24, 1, 8760);
  const keep = integer(env, 'BACKUP_KEEP', 7, 1, 365);
  if (configured.includes('\0') || !isAbsolute(configured))
    throw new Error('BACKUP_DIR must be an absolute path.');
  if (context.databasePath === ':memory:')
    throw new Error('BACKUP_DIR requires a file-backed archive (DB_PATH).');
  const directory = real(configured);
  if (existsSync(directory) && !statSync(directory).isDirectory())
    throw new Error('BACKUP_DIR must be a folder, not a file.');

  const application = real(
    context.applicationRoot ?? resolve(import.meta.dir, '../../..'),
  );
  const database = real(context.databasePath);
  const data = dirname(database);
  if (within(application, directory) || within(data, directory))
    throw new Error(
      data === directory
        ? 'BACKUP_DIR must be a dedicated folder, not the folder that holds the database. Use a subfolder such as "backups".'
        : 'BACKUP_DIR must be a dedicated folder; it cannot contain the application or its database.',
    );
  const published = [
    ...(context.staticRoots ?? []),
    join(application, 'dist'),
    join(application, 'public'),
  ].map(real);
  if (published.some((root) => within(directory, root)))
    throw new Error(
      'BACKUP_DIR must not be inside a folder the web server publishes; backups contain private listening history.',
    );
  // Private spools the server creates, scans and cleans beside the database.
  const spools = [
    join(data, 'exports'),
    join(data, 'soundtrack-videos'),
    database + '-imports',
  ];
  if (spools.some((spool) => within(directory, spool)))
    throw new Error(
      'BACKUP_DIR must not be one of the server’s own working folders beside the database.',
    );
  if (within(directory, application) && !within(directory, data))
    throw new Error(
      'BACKUP_DIR must not be inside the application folder. Use a folder outside it, or a subfolder of the database folder.',
    );
  if (
    (process.env.NODE_ENV === 'test' || process.env.VITEST) &&
    (!directory.startsWith(realpathSync(tmpdir()) + sep) ||
      within(directory, real(resolve(import.meta.dir, '../../..'))))
  )
    throw new Error(
      'Tests must use a unique BACKUP_DIR under the system temporary directory.',
    );
  return { configured, directory, intervalHours, keep };
}
