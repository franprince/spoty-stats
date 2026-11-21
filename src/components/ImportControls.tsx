import { dependentAnalyticsKeys } from '../analytics-queries';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileMusic, Upload } from 'lucide-react';
import { api, number } from '../api';
import { terminalImport, type ImportJob } from '../shared/import-jobs';
import type { Coverage } from '../shared/types';
import {
  deckReading,
  holdBatch,
  noteJobs,
  settleBatch,
  shareDone,
  stageWords,
  watchJobs,
  type FinishedBatch,
} from './archive/import-tape';
import { TapeDeck } from './motion/TapeDeck';
import { TapeSpine } from './motion/TapeSpine';
import './archive/import-tape.css';

const jobsKey = ['import-jobs'] as const;
const pollLimit = 30 * 60 * 1000;
type Jobs = { jobs: ImportJob[] };

const stages = {
  uploading: 'Uploading to the server',
  queued: 'Queued on the server',
  parsing: 'Parsing JSON on the server',
  validating: 'Validating records',
  importing: 'Importing records',
  reconciling: 'Reconciling observations',
  complete: 'Import complete',
  failed: 'Import failed',
  interrupted: 'Import interrupted',
};

function newestJob(previous: ImportJob | undefined, next: ImportJob) {
  if (!previous) return next;
  const difference =
    Date.parse(previous.updated_at) - Date.parse(next.updated_at);
  if (difference > 0) return previous;
  if (difference === 0) {
    if (terminalImport(previous) && !terminalImport(next)) return previous;
    // Several progress updates can share a millisecond. Stages only move
    // forward within an attempt; an explicit retry replaces the old attempt.
    const order = Object.keys(stages);
    if (
      !terminalImport(previous) &&
      !terminalImport(next) &&
      order.indexOf(previous.stage) > order.indexOf(next.stage)
    )
      return previous;
    if (
      previous.stage === next.stage &&
      (previous.processed ?? -1) > (next.processed ?? -1)
    )
      return previous;
  }
  return next;
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** A job's tape in the rack: what it added, or how it stopped. */
function tapeTitle(job: ImportJob) {
  if (job.stage === 'complete')
    return job.result
      ? job.result.already_imported
        ? 'Already on the tape'
        : `+${number(job.result.inserted)}`
      : 'Done';
  if (job.stage === 'failed') return 'Failed';
  if (job.stage === 'interrupted') return 'Interrupted';
  return stageWords(job.stage);
}

/**
 * Background imports on a tape deck: the running file's tape fast-forwards
 * while it records, and every job is a tape in the rack beside it, with the
 * server's own words. A batch this page started or saw running is handed to
 * `onFinished` once it settles with something new, so the page can certify
 * it; `coverage` is the archive as the batch starts.
 */
export function ImportControls({
  coverage,
  onFinished,
  children,
}: {
  coverage?: Coverage;
  onFinished?: (batch: FinishedBatch) => void;
  /** The page's own words beside the deck, before the jobs. */
  children?: ReactNode;
} = {}) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const completed = useRef(new Set<string>());
  const [activity, setActivity] = useState('');
  const [error, setError] = useState('');
  // The file this page is sending, and its place in the selection.
  const [loading, setLoading] = useState<{
    name: string;
    at: number;
    of: number;
  } | null>(null);
  const jobsQuery = useQuery({
    queryKey: jobsKey,
    queryFn: async ({ signal }) => {
      const before = client.getQueryData<Jobs>(jobsKey);
      const response = await api<Jobs>('/api/import-jobs', { signal });
      signal.throwIfAborted();
      const current = client.getQueryData<Jobs>(jobsKey);
      // A list request can overlap a newly accepted upload or a detail poll.
      return {
        jobs: [
          ...response.jobs.map((job) =>
            newestJob(
              current?.jobs.find((saved) => saved.id === job.id),
              job,
            ),
          ),
          ...(current?.jobs.filter(
            (job) =>
              !response.jobs.some((saved) => saved.id === job.id) &&
              !before?.jobs.some((saved) => saved.id === job.id),
          ) ?? []),
        ],
      };
    },
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.jobs.some((job) => !terminalImport(job)) ? 1000 : 30000,
  });
  const jobs = jobsQuery.data?.jobs;
  const active = jobs?.some((job) => !terminalImport(job)) ?? false;
  const disabled =
    !!activity || active || jobsQuery.isPending || jobsQuery.isError;

  useEffect(
    () => () => {
      // A selection cut short never holds its batch open.
      if (operation.current) holdBatch(false);
      operation.current?.abort();
      operation.current = null;
    },
    [],
  );

  useEffect(() => {
    let changed = false;
    for (const job of jobs ?? []) {
      const version = `${job.id}:${job.updated_at}`;
      if (job.stage === 'complete' && !completed.current.has(version)) {
        completed.current.add(version);
        changed = true;
      }
    }
    if (changed) {
      for (const key of [
        'archive',
        'analytics-revision',
        'report',
        ...dependentAnalyticsKeys,
        'review',
        'track-groups',
        'metadata-status',
      ]) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    }
  }, [client, jobs]);

  // Every job seen running joins the batch, which settles once none runs.
  const watch = useEffectEvent((ids: string[]) => watchJobs(ids, coverage));
  const finished = useEffectEvent((batch: FinishedBatch) =>
    onFinished?.(batch),
  );
  const listedAt = jobsQuery.dataUpdatedAt;
  useEffect(() => {
    if (!jobs) return;
    watch(jobs.filter((job) => !terminalImport(job)).map((job) => job.id));
    noteJobs(jobs);
    if (activity || active) return;
    const batch = settleBatch(jobs, new Date(), listedAt);
    if (batch && batch !== 'pending') finished(batch);
  }, [jobs, activity, active, listedAt]);

  async function remember(job: ImportJob, signal: AbortSignal, retry = false) {
    signal.throwIfAborted();
    // Cancel older list responses before publishing a detail/retry response.
    await client.cancelQueries({ queryKey: jobsKey, exact: true });
    signal.throwIfAborted();
    let saved = job;
    client.setQueryData<Jobs>(jobsKey, (previous) => {
      const known = previous?.jobs.find((item) => item.id === job.id);
      saved = retry ? job : newestJob(known, job);
      return {
        jobs: known
          ? previous!.jobs.map((item) => (item.id === job.id ? saved : item))
          : [...(previous?.jobs ?? []), saved],
      };
    });
    return saved;
  }

  async function waitForImport(initial: ImportJob, parent: AbortSignal) {
    const controller = new AbortController();
    const abort = () => controller.abort(parent.reason);
    parent.throwIfAborted();
    parent.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(
      () =>
        controller.abort(
          new Error(
            'Stopped waiting after 30 minutes. The server job may still be running; check its status before uploading again.',
          ),
        ),
      pollLimit,
    );
    const signal = controller.signal;
    try {
      let job = initial;
      while (!terminalImport(job)) {
        await pause(1000, signal);
        const next = await api<ImportJob>(
          `/api/import-jobs/${encodeURIComponent(job.id)}`,
          { signal },
        );
        job = await remember(next, signal);
      }
      if (job.stage !== 'complete') {
        throw new Error(job.error || stages[job.stage]);
      }
    } finally {
      clearTimeout(timer);
      parent.removeEventListener('abort', abort);
    }
  }

  function begin() {
    if (
      operation.current ||
      disabled ||
      client
        .getQueryData<Jobs>(jobsKey)
        ?.jobs.some((job) => !terminalImport(job))
    )
      return;
    const controller = new AbortController();
    operation.current = controller;
    setError('');
    return controller;
  }

  function finish(controller: AbortController) {
    if (controller.signal.aborted || operation.current !== controller) return;
    operation.current = null;
    holdBatch(false);
    setActivity('');
    setLoading(null);
    if (input.current) input.current.value = '';
    void client.invalidateQueries({ queryKey: jobsKey });
  }

  async function importFiles(selection: File[]) {
    if (!selection.length) return;
    const controller = begin();
    if (!controller) return;
    const { signal } = controller;
    const files = [...selection].sort(
      (a, b) =>
        Number(!a.name.startsWith('Streaming_History')) -
        Number(!b.name.startsWith('Streaming_History')),
    );
    let index = 0;
    try {
      for (; index < files.length; index++) {
        const file = files[index];
        signal.throwIfAborted();
        setActivity(`Uploading ${file.name}…`);
        setLoading({ name: file.name, at: index, of: files.length });
        holdBatch(true, coverage);
        const job = await api<ImportJob>(
          `/api/import-jobs?name=${encodeURIComponent(file.name)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: file,
            signal,
          },
        );
        const saved = await remember(job, signal);
        watchJobs([saved.id], coverage);
        setActivity(`Waiting for ${file.name} to finish…`);
        await waitForImport(saved, signal);
      }
    } catch (cause) {
      if (!signal.aborted) {
        setError(
          `${files[index].name}: ${cause instanceof Error ? cause.message : 'Import request failed.'} ${
            index < files.length - 1
              ? 'Remaining selected files were not uploaded. '
              : ''
          }Earlier completed imports are kept.`,
        );
      }
    } finally {
      finish(controller);
    }
  }

  async function retryJob(job: ImportJob) {
    const controller = begin();
    if (!controller) return;
    const { signal } = controller;
    setActivity(`Retrying ${job.name}…`);
    setLoading({ name: job.name, at: 0, of: 1 });
    holdBatch(true, coverage);
    try {
      const retried = await api<ImportJob>(
        `/api/import-jobs/${encodeURIComponent(job.id)}/retry`,
        {
          method: 'POST',
          signal,
        },
      );
      const saved = await remember(retried, signal, true);
      watchJobs([saved.id], coverage);
      setActivity(`Waiting for ${job.name} to finish…`);
      await waitForImport(saved, signal);
    } catch (cause) {
      if (!signal.aborted)
        setError(
          `${job.name}: ${cause instanceof Error ? cause.message : 'Retry request failed.'} Earlier completed imports are kept.`,
        );
    } finally {
      finish(controller);
    }
  }

  const running = jobs?.find((job) => !terminalImport(job));
  const reading = deckReading(running, loading);
  const message = (job: ImportJob) =>
    job.stage === 'complete' ? (
      <span className="import-line" role="status">
        {job.name}:{' '}
        {job.result
          ? job.result.already_imported
            ? 'already imported'
            : `${number(job.result.inserted)} observations added`
          : 'Import complete'}
        {!!job.result?.catalog_inserted &&
          ` · ${number(job.result.catalog_inserted)} catalog records added`}
        {!!job.result?.rejected &&
          ` · ${number(job.result.rejected)} rejected records retained`}
      </span>
    ) : terminalImport(job) ? (
      <>
        <span className="import-line error" role="alert">
          {job.name}: {stages[job.stage]}
          {job.error ? ` — ${job.error}` : ''}
        </span>
        {job.retryable && (
          <button
            className="import-retry"
            disabled={disabled}
            onClick={() => void retryJob(job)}
          >
            Retry {job.name}
          </button>
        )}
      </>
    ) : (
      <span className="import-line" role="status">
        {job.name}: {stages[job.stage]}
        {job.processed !== undefined
          ? ` · ${number(job.processed)}${job.total !== undefined ? ` / ${number(job.total)}` : ''} rows processed`
          : job.total !== undefined
            ? ` · ${number(job.total)} rows total`
            : ''}
      </span>
    );

  return (
    <div className="import-tape">
      <div className="import-deck">
        <TapeDeck
          plate={
            <>
              <span className="import-plate-name">{reading.plate}</span>
              <span className="import-plate-model">
                {reading.blank
                  ? 'Fast-forwards as it records'
                  : loading && loading.of > 1
                    ? `Import deck · file ${loading.at + 1} of ${loading.of}`
                    : 'Import deck'}
              </span>
            </>
          }
          counter={reading.counter}
          title={reading.title}
          subtitle={reading.subtitle}
          picture={
            <span className="import-file">
              <FileMusic aria-hidden="true" />
            </span>
          }
          color="var(--accent)"
          blank={reading.blank}
          reels={reading.reels}
          progress={reading.progress}
        >
          <button
            className="primary import-key"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            <Upload size={18} aria-hidden="true" /> Import JSON files
          </button>
        </TapeDeck>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          disabled={disabled}
          aria-label="History JSON files"
          onChange={(event) =>
            void importFiles(Array.from(event.target.files ?? []))
          }
        />
      </div>
      <div className="import-words">
        {children}
        <p className="muted">
          Files are uploaded one at a time and processed on this server.
          Refreshing recovers server job status; files still waiting to upload
          must be selected again. Maximum 512 MiB per file.
        </p>
        {jobsQuery.isPending && <p role="status">Loading import status…</p>}
        {activity && <p role="status">{activity}</p>}
        {active && (
          <p role="status">
            An import is ongoing on the server. New uploads are available when
            it finishes.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {jobsQuery.error && (
          <p className="error" role="alert">
            Could not load import status: {jobsQuery.error.message}
          </p>
        )}
        {jobsQuery.isError && (
          <button
            disabled={jobsQuery.isFetching}
            onClick={() => void jobsQuery.refetch()}
          >
            Refresh import status
          </button>
        )}
        {!!jobs?.length && (
          <ul className="import-rack" aria-label="Import jobs">
            {jobs.map((job, index) => {
              const share = shareDone(job);
              return (
                <li key={job.id}>
                  <TapeSpine
                    title={tapeTitle(job)}
                    color="var(--accent)"
                    blank={
                      job.stage === 'failed' || job.stage === 'interrupted'
                    }
                    index={index}
                    side={
                      share !== undefined && !terminalImport(job)
                        ? `${Math.floor(share * 100)}%`
                        : undefined
                    }
                    level={
                      job.stage === 'complete'
                        ? 1
                        : terminalImport(job)
                          ? undefined
                          : (share ??
                            (job.stage === 'reconciling' ? 1 : undefined))
                    }
                  >
                    {message(job)}
                  </TapeSpine>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
