/** Status of the optional scheduled backups (`BACKUP_DIR`). */
export interface BackupStatus {
  enabled: boolean;
  /** BACKUP_DIR exactly as the owner configured it; never a resolved server path. */
  directory: string | null;
  interval_hours: number | null;
  keep: number | null;
  running: boolean;
  last_success: {
    at: string;
    revision: number;
    observations: number;
    /** Size of the compressed file. */
    bytes: number;
    /** File name only. */
    file: string;
  } | null;
  /** Cleared by the next successful backup. */
  last_error: { at: string; message: string } | null;
  /** Backup files of this feature in the folder; null when it cannot be read. */
  files: { count: number; bytes: number } | null;
  /** Earliest time the next scheduled attempt can start. */
  next_due_at: string | null;
  /** Null until a first backup exists to compare with. */
  changed_since_last: boolean | null;
}

export const disabledBackupStatus: BackupStatus = {
  enabled: false,
  directory: null,
  interval_hours: null,
  keep: null,
  running: false,
  last_success: null,
  last_error: null,
  files: null,
  next_due_at: null,
  changed_since_last: null,
};

export const backupsDisabledMessage =
  'Scheduled backups are off. Set BACKUP_DIR on the server to enable them.';
