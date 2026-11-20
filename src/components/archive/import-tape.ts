import { number } from '../../api';
import { terminalImport, type ImportJob } from '../../shared/import-jobs';
import type { Coverage } from '../../shared/types';
import type { Tier } from '../motion/certification';
import type { Reels } from '../motion/TapeDeck';

/** What the archive held at a moment: its range and its counted events, to
 * compare before and after an import. */
export type CoverageSnapshot = {
  first: string | null;
  last: string | null;
  effective: number;
};

export const snapshot = (c: Coverage): CoverageSnapshot => ({
  first: c.first,
  last: c.last,
  effective: c.effective,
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

/** A watched job as it ended, kept after the server stops listing it. */
type Ended = Pick<ImportJob, 'id' | 'name' | 'stage' | 'updated_at' | 'result'>;

type Batch = {
  ids: string[];
  before: CoverageSnapshot | null;
  /** When each id joined the batch, in ms. */
  since: Record<string, number>;
  /** Watched jobs seen ended, by id. */
  ended: Record<string, Ended>;
  /** While a selection is between files: when that hold lapses, in ms. */
  hold?: number;
};

const BATCH_KEY = 'spotystats-import-batch';
/** A job the list doesn't show is gone only once a list this much newer than
 * its watch says so; an older list may simply predate it (another tab). */
const LIST_GRACE_MS = 5000;
/** How long a selection between files holds its batch open. */
const HOLD_MS = 10 * 60 * 1000;
// The batch when storage refuses it, for the rest of the page load.
let inMemory: Batch | null = null;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function isSnapshot(value: unknown): value is CoverageSnapshot {
  const s = value as CoverageSnapshot;
  return (
    !!s &&
    typeof s.effective === 'number' &&
    (s.first === null || typeof s.first === 'string') &&
    (s.last === null || typeof s.last === 'string')
  );
}

function readBatch(): Batch | null {
  try {
    const raw = localStorage.getItem(BATCH_KEY);
    if (raw === null) return inMemory;
    const value = JSON.parse(raw) as Partial<Batch>;
    if (
      !Array.isArray(value?.ids) ||
      !value.ids.every((id) => typeof id === 'string') ||
      !(value.before === null || isSnapshot(value.before))
    )
      return null;
    return {
      ids: value.ids,
      before: value.before,
      since: isRecord(value.since) ? (value.since as Batch['since']) : {},
      ended: isRecord(value.ended) ? (value.ended as Batch['ended']) : {},
      ...(typeof value.hold === 'number' && { hold: value.hold }),
    };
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

const newBatch = (coverage?: Coverage): Batch => ({
  ids: [],
  before: coverage ? snapshot(coverage) : null,
  since: {},
  ended: {},
});

/**
 * Remember jobs this page started or saw running, so their batch can be
 * certified when it settles, even after a reload. The first job of a batch
 * takes the archive's coverage as it was before.
 */
export function watchJobs(
  ids: string[],
  coverage?: Coverage,
  now = Date.now(),
) {
  const batch = readBatch() ?? newBatch(coverage);
  const fresh = ids.filter((id) => !batch.ids.includes(id));
  if (!fresh.length) return;
  writeBatch({
    ...batch,
    ids: [...batch.ids, ...fresh],
    since: {
      ...batch.since,
      ...Object.fromEntries(fresh.map((id) => [id, now])),
    },
  });
}

/**
 * Hold the batch open while a selection is between files (`on`), so no page,
 * in this tab or another, settles it before the next file is posted; release
 * it when the selection ends. A hold lapses on its own after `HOLD_MS`.
 */
export function holdBatch(on: boolean, coverage?: Coverage, now = Date.now()) {
  const batch = readBatch();
  if (on) writeBatch({ ...(batch ?? newBatch(coverage)), hold: now + HOLD_MS });
  else if (batch?.hold !== undefined) {
    const released: Batch = { ...batch };
    delete released.hold;
    writeBatch(released);
  }
}

/** Keep how each watched job ended, so a job the server later drops (it keeps
 * a few, and evicts the oldest complete ones) still counts. */
export function noteJobs(jobs: ImportJob[]) {
  const batch = readBatch();
  if (!batch) return;
  const ended = { ...batch.ended };
  let changed = false;
  for (const job of jobs) {
    if (!batch.ids.includes(job.id)) continue;
    if (terminalImport(job)) {
      if (ended[job.id]?.updated_at === job.updated_at) continue;
      const { id, name, stage, updated_at, result } = job;
      ended[job.id] = { id, name, stage, updated_at, result };
      changed = true;
    } else if (ended[job.id]) {
      // Retried: it runs again.
      delete ended[job.id];
      changed = true;
    }
  }
  if (changed) writeBatch({ ...batch, ended });
}

/**
 * The watched batch once every job in it has ended: 'pending' while one still
 * runs, while a selection holds it, or while a job is missing from a list too
 * old to prove it gone. Else the batch is forgotten and its new records
 * summed, or null when nothing new came in (already imported, nothing
 * inserted, or failed). `listedAt` is when the job list was fetched, in ms.
 */
export function settleBatch(
  jobs: ImportJob[],
  now: Date,
  listedAt: number,
): FinishedBatch | null | 'pending' {
  noteJobs(jobs);
  const batch = readBatch();
  if (!batch) return null;
  if (batch.hold !== undefined && batch.hold > now.getTime()) return 'pending';
  const ended: Ended[] = [];
  for (const id of batch.ids) {
    const listed = jobs.find((item) => item.id === id);
    if (listed && !terminalImport(listed)) return 'pending';
    if (batch.ended[id]) ended.push(batch.ended[id]);
    else if (listedAt < (batch.since[id] ?? 0) + LIST_GRACE_MS)
      return 'pending';
    // Else the server dropped it before this page saw it end: no result.
  }
  writeBatch(null);
  const done = ended.filter(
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
