export type ArchiveExportSource = 'all' | 'recent' | 'standard' | 'extended';

export interface ArchiveExportInput {
  source?: ArchiveExportSource;
  from?: string;
  to?: string;
  incremental?: boolean;
}

export interface ArchiveExportFilters {
  source: ArchiveExportSource;
  from: string | null;
  to: string | null;
  incremental: boolean;
}

export interface PreparedExport extends ArchiveExportFilters {
  id: string;
  observations: number;
  bytes: number;
  expires_at: string;
  filename: string;
  watermark: number;
}

export const partialExportNotice =
  'This is a partial export, not a full archive backup. Life chapters are omitted. Rejected records are omitted because they cannot be reliably filtered by date. Original import manifests may refer to larger imports. Only relevant metadata, complete track groups, relevant exclusions and artist settings are included; artist group definitions can name entries outside the selected dates. Restored reports may differ when reconciliation is recalculated.';
