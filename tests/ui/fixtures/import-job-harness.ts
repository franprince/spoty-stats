import { vi } from 'vitest';
import type { ImportJob } from '../../../src/shared/import-jobs';
import { json } from './query-harness';

export function teardownImportJobHarness() {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

export function job(overrides: Partial<ImportJob> = {}): ImportJob {
  return {
    id: 'job-1',
    name: 'history.json',
    stage: 'queued',
    bytes: 2,
    created_at: '2026-09-12T12:00:00.000Z',
    updated_at: '2026-09-12T12:00:01.000Z',
    retryable: false,
    ...overrides,
  };
}

export function complete(
  initial: ImportJob,
  overrides: Partial<ImportJob['result']> = {},
): ImportJob {
  return {
    ...initial,
    stage: 'complete',
    updated_at: '2026-09-12T12:10:00.000Z',
    retryable: false,
    result: {
      name: initial.name,
      source: 'standard',
      records: 4,
      inserted: 3,
      rejected: 1,
      already_imported: false,
      ...overrides,
    },
  };
}

export function mockApi(handler: (url: string, init: RequestInit) => unknown) {
  const fetcher = vi.fn(async (url: string, init: RequestInit = {}) => {
    const response = await handler(url, init);
    return response instanceof Response ? response : json(response);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
