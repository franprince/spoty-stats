import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, number } from '../../api';
import type { BackupStatus } from '../../shared/backups';
import { counted } from '../../shared/labels';
import '../query-feedback.css';

const queryKey = ['archive', 'backups'];
const when = (iso: string) => new Date(iso).toLocaleString();
const sizeFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});
function size(bytes: number) {
  const units = ['KiB', 'MiB', 'GiB'];
  if (bytes < 1024) return `${number(bytes)} bytes`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${sizeFormat.format(value)} ${units[unit]}`;
}

function nextBackup(status: BackupStatus) {
  if (status.running) return 'running now';
  if (!status.next_due_at) return 'unknown';
  if (status.changed_since_last === false)
    return `when the archive next changes, not before ${when(status.next_due_at)}`;
  return `${when(status.next_due_at)} or shortly after`;
}

export function ScheduledBackups() {
  const client = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey,
    queryFn: () => api<BackupStatus>('/api/backups'),
    // Follow a running backup closely; otherwise match the other archive panels.
    refetchInterval: (current) => (current.state.data?.running ? 2000 : 30000),
  });
  const status = query.data;

  async function run() {
    setStarting(true);
    setError('');
    try {
      // A backup changes nothing in the archive, so it is not announced as a
      // mutation that would make every statistic reload.
      const response = await fetch('/api/backups/run', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const body = (await response.json().catch(() => null)) as
        (BackupStatus & { error?: string }) | null;
      if (!response.ok || !body)
        throw new Error(
          body?.error || `The backup could not start (${response.status}).`,
        );
      client.setQueryData(queryKey, body);
      setRequested(true);
    } catch (e) {
      setRequested(false);
      setError(e instanceof Error ? e.message : 'The backup could not start.');
    } finally {
      setStarting(false);
    }
  }

  return (
    <section
      className="ui-panel archive-wide"
      aria-labelledby="scheduled-backups-title"
    >
      <h2 id="scheduled-backups-title">Scheduled backups</h2>
      {!status && !query.error && <p role="status">Loading backup status…</p>}
      {query.error && !query.isFetching && (
        <div className="query-error ui-notice is-error" role="alert">
          <div>
            <strong>
              {status
                ? "Couldn't update the backup status. Showing the last known status."
                : "Couldn't load the backup status."}
            </strong>
            <span>{query.error.message}</span>
          </div>
          <button type="button" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {status && status.enabled !== true && (
        <>
          <p>
            Scheduled backups are off. Use Download archive backup above to save
            a complete backup by hand.
          </p>
          <details>
            <summary>Server setup instructions</summary>
            <p>
              To have this server save a complete archive backup to a folder on
              a schedule, set <code>BACKUP_DIR</code> to an absolute folder path
              in the server’s environment and restart it.
            </p>
            <p className="ui-muted">
              Optional: <code>BACKUP_INTERVAL_HOURS</code> (default 24) and{' '}
              <code>BACKUP_KEEP</code> (default 7 files).
            </p>
          </details>
        </>
      )}
      {status?.enabled === true && (
        <>
          <p>
            This server saves a complete archive backup — the same content as
            Download archive backup, compressed — every{' '}
            {status.interval_hours === 1
              ? 'hour'
              : `${number(status.interval_hours ?? 0)} hours`}{' '}
            when something has changed, and keeps the newest{' '}
            {number(status.keep ?? 0)}.
          </p>
          <ul className="ui-results">
            <li>
              Folder on the server: <code>{status.directory}</code>
            </li>
            <li>
              Last backup:{' '}
              {status.last_success
                ? `${when(status.last_success.at)} · archive revision ${number(status.last_success.revision)} · ${counted(status.last_success.observations, 'observation')} · ${size(status.last_success.bytes)}`
                : 'none written yet'}
            </li>
            {status.last_success && (
              <li>
                Latest file: <code>{status.last_success.file}</code>
              </li>
            )}
            <li>
              In the folder:{' '}
              {status.files
                ? `${number(status.files.count)} backup ${status.files.count === 1 ? 'file' : 'files'} · ${size(status.files.bytes)}`
                : 'unknown (the folder could not be read)'}
            </li>
            <li>Next backup: {nextBackup(status)}</li>
          </ul>
          {status.last_error && (
            <p className="ui-notice is-error" role="alert">
              <strong>Backup problem</strong> ({when(status.last_error.at)}):{' '}
              {status.last_error.message}
            </p>
          )}
          <div className="ui-actions">
            <button
              type="button"
              disabled={starting || status.running}
              onClick={() => void run()}
            >
              Back up now
            </button>
          </div>
          {(starting || status.running) && <p role="status">Backing up…</p>}
          {requested &&
            !starting &&
            !status.running &&
            !status.last_error &&
            status.last_success && (
              <p role="status">Backup written: {status.last_success.file}</p>
            )}
          <p className="ui-muted">
            Backups stay on this server and contain your private listening
            history; Spotify credentials, passkeys and sessions are left out.
            Copy the folder to another machine to protect against losing this
            one. Only files this feature wrote are ever removed.
          </p>
        </>
      )}
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
