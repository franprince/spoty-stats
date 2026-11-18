import {
  backupsDisabledMessage,
  disabledBackupStatus,
} from '../../shared/backups';
import { BackupError, type Backups } from '../backups';
import { json } from './response';

/** Behind the session and mutation-origin checks, like every archive route. */
export async function routeBackups(
  req: Request,
  url: URL,
  backups: Backups | undefined,
): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/backups' && req.method === 'GET')
    return json(backups ? await backups.status() : disabledBackupStatus);
  if (path === '/api/backups/run' && req.method === 'POST') {
    if (!backups) throw new BackupError(backupsDisabledMessage);
    // Accepted, not finished: the backup runs off-thread and GET reports its outcome.
    return json(await backups.runNow(), 202);
  }
  return null;
}
