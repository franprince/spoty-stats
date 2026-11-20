import { number } from '../../api';
import { terminalImport, type ImportJob } from '../../shared/import-jobs';
import type { Coverage } from '../../shared/types';
import type { Tier } from '../motion/certification';
import type { Reels } from '../motion/TapeDeck';

/** What the archive held at a moment: its range, its counted events and its
 * revision, to compare before and after an import. */
export type CoverageSnapshot = {
  first: string | null;
  last: string | null;
  effective: number;
  revision: number;
};

export const snapshot = (c: Coverage): CoverageSnapshot => ({
  first: c.first,
  last: c.last,
  effective: c.effective,
  revision: c.revision,
});

/** A batch of imports that settled with something new on the tape. */
export type FinishedBatch = {
  /** The last new job and its time, unique to this batch. */
  key: string;
  /** Completed jobs that added records. */
  files: number;
  /** That file's name when there is one, else ''. */
  name: string;
  inserted: number;
  records: number;
  rejected: number;
  catalog: number;
  /** The archive when the batch started, when it was known. */
  before: CoverageSnapshot | null;
  /** When the batch settled, as an ISO time. */
  at: string;
};

type Batch = { ids: string[]; before: CoverageSnapshot | null };

const BATCH_KEY = 'spotystats-import-batch';
// The batch when storage refuses it, for the rest of the page load.
let inMemory: Batch | null = null;

function isSnapshot(value: unknown): value is CoverageSnapshot {
  const s = value as CoverageSnapshot;
  return (
    !!s &&
    typeof s.effective === 'number' &&
    typeof s.revision === 'number' &&
    (s.first === null || typeof s.first === 'string') &&
    (s.last === null || typeof s.last === 'string')
  );
}

function readBatch(): Batch | null {
  try {
    const raw = localStorage.getItem(BATCH_KEY);
    if (raw === null) return inMemory;
    const value = JSON.parse(raw) as Batch;
    return Array.isArray(value?.ids) &&
      value.ids.every((id) => typeof id === 'string') &&
      (value.before === null || isSnapshot(value.before))
      ? value
      : null;
  } catch {
    return inMemory;
  }
}

function writeBatch(batch: Batch | null) {
  try {
    if (batch) localStorage.setItem(BATCH_KEY, JSON.stringify(batch));
    else localStorage.removeItem(BATCH_KEY);
    inMemory = null;
  } catch {
    // Kept in memory for this page load.
    inMemory = batch;
  }
}

/**
 * Remember jobs this page started or saw running, so their batch can be
 * certified when it settles, even after a reload. The first job of a batch
 * takes the archive's coverage as it was before.
 */
export function watchJobs(ids: string[], coverage?: Coverage) {
  if (!ids.length) return;
  const batch = readBatch() ?? {
    ids: [],
    before: coverage ? snapshot(coverage) : null,
  };
  if (ids.every((id) => batch.ids.includes(id)) && batch.ids.length) return;
  writeBatch({ ...batch, ids: [...new Set([...batch.ids, ...ids])] });
}

/**
 * The watched batch once every job in it has ended: 'pending' while one still
 * runs; else the batch is forgotten and its new records summed, or null when
 * nothing new came in (already imported, nothing inserted, or failed). A job
 * the server no longer lists has ended without a result.
 */
export function settleBatch(
  jobs: ImportJob[],
  now: Date,
): FinishedBatch | null | 'pending' {
  const batch = readBatch();
  if (!batch) return null;
  const watched = batch.ids.flatMap((id) => {
    const found = jobs.find((item) => item.id === id);
    return found ? [found] : [];
  });
  if (watched.some((item) => !terminalImport(item))) return 'pending';
  writeBatch(null);
  const done = watched.filter(
    (item) =>
      item.stage === 'complete' &&
      !!item.result &&
      !item.result.already_imported &&
      item.result.inserted > 0,
  );
  if (!done.length) return null;
  const sum = (pick: (result: NonNullable<ImportJob['result']>) => number) =>
    done.reduce((total, item) => total + pick(item.result!), 0);
  const last = done.at(-1)!;
  return {
    key: `${last.id}@${last.updated_at}`,
    files: done.length,
    name: done.length === 1 ? last.name : '',
    inserted: sum((r) => r.inserted),
    records: sum((r) => r.records),
    rejected: sum((r) => r.rejected),
    catalog: sum((r) => r.catalog_inserted ?? 0),
    before: batch.before,
    at: now.toISOString(),
  };
}

/** What the deck shows: never a status sentence, which the page says in words. */
export type DeckReading = {
  /** The plate: the file's name, or the deck's own when no tape is in. */
  plate: string;
  /** The label: a stage word, and what it is doing. */
  title: string;
  subtitle: string;
  counter: string;
  reels: Reels;
  progress: number;
  blank: boolean;
};

const WORDS: Record<ImportJob['stage'], string> = {
  uploading: 'Sending',
  queued: 'Waiting',
  parsing: 'Reading',
  validating: 'Checking',
  importing: 'Recording',
  reconciling: 'Lining up',
  complete: 'Recorded',
  failed: 'Stopped',
  interrupted: 'Stopped',
};

/** A stage in the deck's words. */
export const stageWords = (stage: ImportJob['stage']) => WORDS[stage];

/** The share of rows done, when the server counts both. */
export function shareDone(job: ImportJob): number | undefined {
  if (job.processed === undefined || !job.total) return undefined;
  return Math.min(1, Math.max(0, job.processed / job.total));
}

const rows = (n: number) => `${number(n)} ${n === 1 ? 'row' : 'rows'}`;

/** What a stage is doing, on the label under its word. */
function doing(job: ImportJob) {
  const { stage, processed, total } = job;
  if (stage === 'importing' && processed !== undefined)
    return total !== undefined
      ? `${number(processed)} of ${rows(total)}`
      : `${rows(processed)} so far`;
  if (stage === 'validating' && total !== undefined)
    return `${rows(total)} to check`;
  if (stage === 'reconciling' && processed !== undefined)
    return `${rows(processed)}, matching overlaps`;
  return {
    uploading: 'On its way to the server',
    queued: 'Next in line on the server',
    parsing: 'Opening the file',
    validating: 'Checking every record',
    importing: 'Writing to the archive',
    reconciling: 'Matching overlaps',
    complete: 'On the tape',
    failed: 'Stopped',
    interrupted: 'Stopped',
  }[stage];
}

/**
 * The deck for the running job, else a file still uploading, else a blank
 * tape waiting. The counter shows a percentage only when the server counts
 * the rows done and the total, the rows done alone while reconciling, and
 * dashes otherwise.
 */
export function deckReading(
  job: ImportJob | undefined,
  uploading: { name: string } | null,
): DeckReading {
  if (!job && uploading)
    return {
      plate: uploading.name,
      title: WORDS.uploading,
      subtitle: doing({ stage: 'uploading' } as ImportJob),
      counter: '--',
      reels: 'play',
      progress: 0,
      blank: false,
    };
  if (!job)
    return {
      plate: 'Import deck',
      title: 'Ready',
      subtitle: 'Spotify JSON or a Music Stats backup',
      counter: '--',
      reels: 'still',
      progress: 0,
      blank: true,
    };
  const share = shareDone(job);
  const reconciling = job.stage === 'reconciling';
  return {
    plate: job.name,
    title: WORDS[job.stage],
    subtitle: doing(job),
    counter:
      share !== undefined
        ? `${Math.floor(share * 100)}%`
        : reconciling && job.processed !== undefined
          ? number(job.processed)
          : '--',
    reels:
      job.stage === 'importing' || reconciling
        ? 'wind'
        : terminalImport(job)
          ? 'still'
          : 'play',
    progress: reconciling ? 1 : (share ?? 0),
    blank: false,
  };
}

/** A milestone the import unlocked, as the summary lists it. */
export type Unlocked = {
  id: string;
  tier: Tier;
  /** The pill's short number, "10K". */
  pill: string;
  /** Read before the pill's line, "Gold milestone:". */
  spoken: string;
  /** "10,000 counted listens of Pearl Jam". */
  line: string;
};

/** The latest finished import, as the summary keeps it. */
export type StoredSummary = FinishedBatch & {
  /** The archive after the import; null when it could not be read. */
  after?: CoverageSnapshot | null;
  /** What the import unlocked; [] when nothing or when unreadable. */
  unlocked?: Unlocked[];
  /** Milestones seeded silently past the shown ones. */
  quiet?: number;
  dismissed?: boolean;
};

const SUMMARY_KEY = 'spotystats-import-summary';
let summaryInMemory: StoredSummary | null = null;

/** The latest finished import, or null. Never throws. */
export function readSummary(): StoredSummary | null {
  try {
    const raw = localStorage.getItem(SUMMARY_KEY);
    if (raw === null) return summaryInMemory;
    const value = JSON.parse(raw) as StoredSummary;
    return value &&
      typeof value.key === 'string' &&
      typeof value.inserted === 'number' &&
      typeof value.files === 'number'
      ? value
      : null;
  } catch {
    return summaryInMemory;
  }
}

/** Keep the latest finished import. Never throws. */
export function writeSummary(summary: StoredSummary): void {
  try {
    localStorage.setItem(SUMMARY_KEY, JSON.stringify(summary));
    summaryInMemory = null;
  } catch {
    summaryInMemory = summary;
  }
}
