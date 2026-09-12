import type { ImportResult } from './types';

export type ImportStage =
  | 'uploading'
  | 'queued'
  | 'parsing'
  | 'validating'
  | 'importing'
  | 'reconciling'
  | 'complete'
  | 'failed'
  | 'interrupted';

export interface ImportProgress {
  stage: 'validating' | 'importing' | 'reconciling';
  processed?: number;
  total?: number;
}

export interface ImportJob {
  id: string;
  name: string;
  stage: ImportStage;
  bytes: number;
  created_at: string;
  updated_at: string;
  processed?: number;
  total?: number;
  result?: ImportResult;
  error?: string;
  retryable: boolean;
}

export const terminalImport = (job: ImportJob) =>
  ['complete', 'failed', 'interrupted'].includes(job.stage);
