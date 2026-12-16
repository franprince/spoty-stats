import { useEffect, useRef, useState } from 'react';
import { api, number } from '../api';
import {
  partialExportNotice,
  type ArchiveExportSource,
  type PreparedExport,
} from '../shared/archive-export';
import { formatExportSource } from '../shared/labels';

export function ExportControls() {
  const [source, setSource] = useState<ArchiveExportSource>('recent');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [incremental, setIncremental] = useState(false);
  const [prepared, setPrepared] = useState<PreparedExport | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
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

  async function prepare() {
    setBusy('Preparing export…');
    setError('');
    try {
      setPrepared(
        await api<PreparedExport>('/api/exports', {
          method: 'POST',
          body: JSON.stringify({
            source,
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
            incremental,
          }),
        }),
      );
      setDownloaded(false);
      setConfirmed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export preparation failed.');
    } finally {
      setBusy('');
    }
  }

  async function download() {
    if (!prepared) return;
    setBusy('Downloading export…');
    setError('');
    setDownloaded(false);
    try {
      const response = await fetch(
        `/api/exports/${encodeURIComponent(prepared.id)}`,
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
      if (blob.size !== prepared.bytes)
        throw new Error(
          'The export download was incomplete. Please try again.',
        );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = prepared.filename;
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

  async function discard() {
    if (!prepared) return;
    setBusy('Discarding prepared export…');
    setError('');
    try {
      const result = await api<{ discarded: true }>(
        `/api/exports/${encodeURIComponent(prepared.id)}`,
        { method: 'DELETE' },
      );
      if (result.discarded !== true) throw new Error('Export discard failed.');
      setPrepared(null);
      setDownloaded(false);
      setConfirmed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export discard failed.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section
      className="panel archive-wide"
      aria-labelledby="selective-export-title"
    >
      <h2 id="selective-export-title">Export a selection</h2>
      <p>{partialExportNotice}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void prepare();
        }}
      >
        <div className="export-filters">
          <label>
            Export source
            <select
              value={source}
              disabled={!!busy}
              onChange={(event) =>
                setSource(event.target.value as ArchiveExportSource)
              }
            >
              <option value="recent">{formatExportSource('recent')}</option>
              <option value="all">{formatExportSource('all')}</option>
              <option value="standard">{formatExportSource('standard')}</option>
              <option value="extended">{formatExportSource('extended')}</option>
            </select>
          </label>
          <label>
            From date (UTC)
            <input
              type="date"
              value={from}
              disabled={!!busy}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            To date (UTC)
            <input
              type="date"
              value={to}
              disabled={!!busy}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
        </div>
        <p className="muted">
          Dates filter listens in UTC, including both selected days. Leave
          either date empty for no limit.
        </p>
        <label>
          <input
            type="checkbox"
            checked={incremental}
            disabled={!!busy}
            onChange={(event) => setIncremental(event.target.checked)}
          />{' '}
          Only new entries since confirmed export (same filters)
        </label>
        <p className="muted">
          New means added to this library, even if played earlier. This does not
          track metadata changes. Preparing or downloading a file does not
          advance the confirmed export.
        </p>
        <button type="submit" disabled={!!busy}>
          Prepare export
        </button>
      </form>
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {prepared && (
        <div>
          <p>
            {number(prepared.observations)} imported entries ·{' '}
            {number(prepared.bytes)} bytes (exact JSON size)
          </p>
          <p className="muted">
            Prepared selection: {formatExportSource(prepared.source)};{' '}
            {prepared.from ?? 'no start date'} to {prepared.to ?? 'no end date'}{' '}
            (UTC);{' '}
            {prepared.incremental
              ? 'new entries since confirmed export'
              : 'all matching entries'}
            . Expires {new Date(prepared.expires_at).toISOString()}.
          </p>
          {prepared.observations === 0 && (
            <p>
              No entries match this selection. The empty partial export is still
              importable.
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void download()}
            >
              Download file
            </button>
            <button
              type="button"
              disabled={!!busy || !downloaded || confirmed}
              onClick={() => void confirm()}
            >
              I saved this export
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void discard()}
            >
              Discard prepared export
            </button>
          </div>
          <p className="muted">
            Discard frees a prepared export slot on this server. It does not
            delete a file you saved or advance the confirmed export.
          </p>
          <p className="muted">
            Your browser cannot verify that the file was saved to your
            filesystem. Confirm only after you have saved it; this advances the
            next incremental export for these same source and date filters.
          </p>
          {confirmed && (
            <p role="status">
              Saved export confirmed. The next incremental export with these
              filters will include newly added entries.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
