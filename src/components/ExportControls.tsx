import { useEffect, useId, useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { api } from '../api';
import {
  partialExportNotice,
  type ArchiveExportSource,
  type PreparedExport,
} from '../shared/archive-export';
import { isInvertedDateRange } from '../shared/calendar';
import {
  formatBytes,
  formatCalendarDate,
  formatUtcDateTime,
} from '../shared/format';
import { counted, formatExportSource } from '../shared/labels';
import type { Coverage } from '../shared/types';
import { Button, Checkbox, DateSwapButton, Field, Input, Select } from './ui';

const sourceOptions = ['recent', 'all', 'standard', 'extended'] as const;
const countFormatter = new Intl.NumberFormat('en-US');

type EmptySelection = {
  source: ArchiveExportSource;
  from: string | null;
  to: string | null;
  bytes: number;
};

function hasIncompleteSourceCounts(coverage: Coverage | undefined): boolean {
  return !!coverage && (coverage.reconciled > 0 || coverage.review > 0);
}

function countForSource(
  coverage: Coverage | undefined,
  value: ArchiveExportSource,
): number | null {
  if (!coverage) return null;
  if (value === 'all') {
    if (coverage.observations === 0 && hasIncompleteSourceCounts(coverage))
      return null;
    return coverage.observations;
  }
  if (hasIncompleteSourceCounts(coverage)) return null;
  return coverage.sources.find((entry) => entry.source === value)?.count ?? 0;
}

function defaultExportSource(
  coverage: Coverage | undefined,
): ArchiveExportSource {
  if (!coverage) return 'recent';
  if (hasIncompleteSourceCounts(coverage)) return 'all';
  const populated = coverage.sources.filter((entry) => entry.count > 0);
  if (populated.length === 1) return populated[0].source;
  return 'all';
}

function populatedSourceFallback(
  coverage: Coverage | undefined,
): ArchiveExportSource | null {
  if (!coverage) return null;
  if (hasIncompleteSourceCounts(coverage))
    return coverage.observations > 0 ? 'all' : null;
  const populated = coverage.sources.filter((entry) => entry.count > 0);
  if (populated.length === 1) return populated[0].source;
  if (populated.length >= 2 || coverage.observations > 0) return 'all';
  return null;
}

export function ExportControls({
  embedded = false,
  coverage,
}: {
  embedded?: boolean;
  coverage?: Coverage;
}) {
  const id = useId();
  const dateErrorId = `${id}-date-error`;
  const sourceSelectRef = useRef<HTMLSelectElement>(null);
  const fromInputRef = useRef<HTMLInputElement>(null);
  const [selectedSource, setSelectedSource] =
    useState<ArchiveExportSource | null>(null);
  const source = selectedSource ?? defaultExportSource(coverage);
  const selectedCount = countForSource(coverage, source);
  const populatedFallback = populatedSourceFallback(coverage);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const invertedDateRange = isInvertedDateRange(from, to);
  const [incremental, setIncremental] = useState(false);
  const [prepared, setPrepared] = useState<PreparedExport | null>(null);
  const [emptySelection, setEmptySelection] = useState<EmptySelection | null>(
    null,
  );
  const [prevSource, setPrevSource] = useState(source);
  if (prevSource !== source) {
    setPrevSource(source);
    setEmptySelection(null);
  }
  const activeEmptySelection =
    emptySelection &&
    emptySelection.source === source &&
    emptySelection.from === (from || null) &&
    emptySelection.to === (to || null) &&
    !incremental
      ? emptySelection
      : null;
  const [downloaded, setDownloaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const downloads = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const urls = downloads.current;
    return () => {
      for (const [url, timer] of urls) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  async function downloadFile(target: PreparedExport) {
    setBusy('Downloading export…');
    const response = await fetch(
      `/api/exports/${encodeURIComponent(target.id)}`,
      {
        credentials: 'same-origin',
      },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(
        body?.error || `Export download failed (${response.status}).`,
      );
    }
    const blob = await response.blob();
    if (blob.size !== target.bytes)
      throw new Error('The export download was incomplete. Please try again.');
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = target.filename;
    try {
      document.body.appendChild(anchor);
      anchor.click();
      setDownloaded(true);
    } finally {
      anchor.remove();
      // Allow the browser to consume the object URL before releasing the blob.
      const timer = setTimeout(() => {
        downloads.current.delete(url);
        URL.revokeObjectURL(url);
      }, 60_000);
      downloads.current.set(url, timer);
    }
  }

  async function exportSelection(allowEmpty = false) {
    if (isInvertedDateRange(from, to)) return;
    setBusy('Preparing export…');
    setError('');
    setSummary('');
    setEmptySelection(null);
    let next: PreparedExport;
    try {
      next = await api<PreparedExport>('/api/exports', {
        method: 'POST',
        body: JSON.stringify({
          source,
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          incremental,
        }),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export preparation failed.');
      setBusy('');
      return;
    }

    if (next.incremental) {
      setPrepared(next);
      setDownloaded(false);
      setConfirmed(false);
      try {
        await downloadFile(next);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Export download failed.');
      } finally {
        setBusy('');
      }
      return;
    }

    setPrepared(null);
    setDownloaded(false);
    setConfirmed(false);
    if (next.observations === 0 && !allowEmpty) {
      try {
        await api(`/api/exports/${encodeURIComponent(next.id)}`, {
          method: 'DELETE',
        }).catch(() => undefined);
        setEmptySelection({
          source: next.source,
          from: next.from,
          to: next.to,
          bytes: next.bytes,
        });
      } finally {
        setBusy('');
      }
      return;
    }

    try {
      await downloadFile(next);
      setSummary(
        next.observations === 0
          ? `Exported 0 observations (${formatBytes(next.bytes)}). The empty partial export is still importable.`
          : `Exported ${counted(next.observations, 'observation')} (${formatBytes(next.bytes)}).`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export download failed.');
    } finally {
      await api(`/api/exports/${encodeURIComponent(next.id)}`, {
        method: 'DELETE',
      }).catch(() => undefined);
      setBusy('');
    }
  }

  async function retryDownload() {
    if (!prepared) return;
    setError('');
    setDownloaded(false);
    try {
      await downloadFile(prepared);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export download failed.');
    } finally {
      setBusy('');
    }
  }

  async function confirm() {
    if (!prepared || !downloaded) return;
    setBusy('Confirming saved export…');
    setError('');
    try {
      const result = await api<{ confirmed: true }>(
        `/api/exports/${encodeURIComponent(prepared.id)}/confirm`,
        { method: 'POST' },
      );
      if (result.confirmed !== true)
        throw new Error('Export confirmation failed.');
      setConfirmed(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export confirmation failed.');
    } finally {
      setBusy('');
    }
  }

  async function cancel() {
    if (!prepared) return;
    setBusy('Canceling prepared export…');
    setError('');
    try {
      const result = await api<{ discarded: true }>(
        `/api/exports/${encodeURIComponent(prepared.id)}`,
        { method: 'DELETE' },
      );
      if (result.discarded !== true) throw new Error('Export cancel failed.');
      setPrepared(null);
      setDownloaded(false);
      setConfirmed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export cancel failed.');
    } finally {
      setBusy('');
    }
  }

  const content = (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void exportSelection();
        }}
      >
        <div className="export-filters">
          <Field label="Export source">
            <Select
              ref={sourceSelectRef}
              value={source}
              disabled={!!busy}
              onChange={(event) => {
                setSelectedSource(event.target.value as ArchiveExportSource);
                setEmptySelection(null);
              }}
            >
              {sourceOptions.map((value) => {
                const count = countForSource(coverage, value);
                return (
                  <option key={value} value={value}>
                    {count === null
                      ? formatExportSource(value)
                      : `${formatExportSource(value)} (${countFormatter.format(count)})`}
                  </option>
                );
              })}
            </Select>
          </Field>
          <Field label="From date (UTC)">
            <Input
              ref={fromInputRef}
              type="date"
              value={from}
              disabled={!!busy}
              aria-invalid={invertedDateRange || undefined}
              aria-describedby={invertedDateRange ? dateErrorId : undefined}
              title="Inclusive UTC start date; leave empty for no limit"
              onChange={(event) => {
                setFrom(event.target.value);
                setEmptySelection(null);
              }}
            />
          </Field>
          {invertedDateRange && (
            <DateSwapButton
              className="archive-export-swap"
              disabled={!!busy}
              title="Swap start and end dates"
              focusTargetRef={fromInputRef}
              onSwap={() => {
                setFrom(to);
                setTo(from);
                setEmptySelection(null);
              }}
            >
              <ArrowLeftRight size={14} aria-hidden="true" />
              Swap
            </DateSwapButton>
          )}
          <Field label="To date (UTC)">
            <Input
              type="date"
              value={to}
              disabled={!!busy}
              aria-invalid={invertedDateRange || undefined}
              aria-describedby={invertedDateRange ? dateErrorId : undefined}
              title="Inclusive UTC end date; leave empty for no limit"
              onChange={(event) => {
                setTo(event.target.value);
                setEmptySelection(null);
              }}
            />
          </Field>
        </div>
        {invertedDateRange && (
          <p
            id={dateErrorId}
            role="alert"
            className="archive-export-date-error"
          >
            Start date must be on or before end date.
          </p>
        )}
        {selectedCount !== null && selectedCount > 0 && (
          <p className="ui-muted archive-export-coverage">
            {source === 'all'
              ? `${counted(selectedCount, 'observation')} across all sources.`
              : `${counted(selectedCount, 'observation')} in ${formatExportSource(source)}.`}
          </p>
        )}
        {selectedCount === 0 && (
          <div role="status" className="ui-notice archive-export-notice">
            <span>
              {populatedFallback
                ? `${formatExportSource(source)} has 0 observations in this archive.`
                : 'This archive has 0 observations to export.'}
            </span>
            {populatedFallback && populatedFallback !== source && (
              <Button
                size="compact"
                disabled={!!busy}
                onClick={() => {
                  setSelectedSource(populatedFallback);
                  setEmptySelection(null);
                  setSummary('');
                  setError('');
                  sourceSelectRef.current?.focus();
                }}
              >
                Switch to {formatExportSource(populatedFallback)}
              </Button>
            )}
          </div>
        )}
        <div className="archive-export-footer">
          <div className="archive-export-options">
            <Checkbox
              checked={incremental}
              disabled={!!busy}
              onChange={(event) => {
                setIncremental(event.target.checked);
                setEmptySelection(null);
              }}
              label="New observations since confirmed export"
            />
            <details className="archive-export-help">
              <summary>How selective exports work</summary>
              <p>{partialExportNotice}</p>
              <p className="ui-muted">
                Dates filter observation timestamps in UTC, including both
                selected days. Leave either bound empty for no limit.
              </p>
              <p className="ui-muted">
                Incremental exports include observations newly added to this
                archive (even if played earlier) and do not track metadata
                changes. Your browser cannot verify that a file was saved, so
                confirm saving after download to advance the next incremental
                export for the same filters.
              </p>
            </details>
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={!!busy || invertedDateRange}
          >
            Export selection
          </Button>
        </div>
      </form>
      {busy && <p role="status">{busy}</p>}
      {summary && <p role="status">{summary}</p>}
      {activeEmptySelection && (
        <div role="status" className="ui-notice archive-export-notice">
          <span>
            No observations match this selection (
            {formatExportSource(activeEmptySelection.source)}
            {activeEmptySelection.from || activeEmptySelection.to
              ? `; ${activeEmptySelection.from ? formatCalendarDate(activeEmptySelection.from) : 'no start date'} to ${activeEmptySelection.to ? formatCalendarDate(activeEmptySelection.to) : 'no end date'} UTC`
              : ''}
            ). No file was downloaded.
          </span>
          <Button
            variant="secondary"
            size="compact"
            disabled={!!busy}
            onClick={() => void exportSelection(true)}
          >
            Download empty file anyway
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="ui-notice is-error">
          {error}
        </p>
      )}
      {prepared?.incremental && (
        <div className="archive-export-confirm">
          <p>
            {counted(prepared.observations, 'observation')} ·{' '}
            {formatBytes(prepared.bytes)} (
            {prepared.bytes >= 1024
              ? `${counted(prepared.bytes, 'byte')}, exact JSON size`
              : 'exact JSON size'}
            )
          </p>
          <p className="ui-muted">
            Prepared selection: {formatExportSource(prepared.source)};{' '}
            {prepared.from
              ? formatCalendarDate(prepared.from)
              : 'no start date'}{' '}
            to {prepared.to ? formatCalendarDate(prepared.to) : 'no end date'}{' '}
            (UTC); new observations since confirmed export. Expires{' '}
            {formatUtcDateTime(prepared.expires_at)}.
          </p>
          {prepared.observations === 0 && (
            <p>
              No observations match this selection. The empty partial export is
              still importable.
            </p>
          )}
          <p className="ui-muted">
            Confirm only after saving the file to advance the next incremental
            export for these filters.
          </p>
          <div className="ui-actions">
            <Button
              variant="primary"
              disabled={!!busy || !downloaded || confirmed}
              onClick={() => void confirm()}
            >
              I saved this export
            </Button>
            {/* Always offered: the browser can't tell whether the file was
                really saved (a cancelled Save dialog looks like success). */}
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() => void retryDownload()}
            >
              Download again
            </Button>
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() => void cancel()}
            >
              {confirmed ? 'Done' : 'Cancel'}
            </Button>
          </div>
          {confirmed && (
            <p role="status">
              Saved export confirmed. The next incremental export with these
              filters will include newly added observations.
            </p>
          )}
        </div>
      )}
    </>
  );

  if (embedded) return <div className="archive-export-embedded">{content}</div>;

  return (
    <section
      className="ui-panel archive-wide"
      aria-labelledby="selective-export-title"
    >
      <h2 id="selective-export-title">Export a selection</h2>
      {content}
    </section>
  );
}
