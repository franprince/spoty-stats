import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, Download } from 'lucide-react';
import { api, number } from '../api';
import type { Coverage, ImportResult } from '../shared/types';
import { MetadataPanel } from './MetadataPanel';
import { TrackGrouping } from './TrackGrouping';

interface ArchiveData {
  catalog?: { entities: { kind: string; count: number; images: number }[] };
  coverage: Coverage;
  imports: {
    id: string;
    name: string;
    source: string;
    imported_at: string;
    records: number;
    rejected: number;
  }[];
  spotify: {
    configured: boolean;
    connected: boolean;
    enabled: boolean;
    syncing: boolean;
    interval_minutes: number;
    last_success: string | null;
    last_error: string | null;
    possible_gap: string | null;
    cooldown_until: number;
  };
}
export function Archive() {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<ImportResult[]>([]);
  const [review, setReview] = useState(false);
  const {
    data,
    error: queryError,
    isPending,
  } = useQuery({
    queryKey: ['archive'],
    queryFn: () => api<ArchiveData>('/api/archive'),
    refetchInterval: 30000,
  });
  const reviewQuery = useQuery({
    queryKey: ['review'],
    queryFn: () =>
      api<{
        ambiguous: { title: string; artist: string; reason: string }[];
        rejected: { name: string; row_number: number; reason: string }[];
      }>('/api/review'),
    enabled: review,
  });
  async function importFiles(files: File[]) {
    setError('');
    setResults([]);
    // Prefer extended history first; final reconciliation is independent of import order.
    files.sort(
      (a, b) =>
        Number(!a.name.startsWith('Streaming_History')) -
        Number(!b.name.startsWith('Streaming_History')),
    );
    try {
      for (const file of files) {
        setBusy('Importing ' + file.name + '…');
        const result = await api<ImportResult>('/api/import', {
          method: 'POST',
          body: JSON.stringify({
            name: file.name,
            data: JSON.parse(await file.text()),
          }),
        });
        setResults((old) => [...old, result]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy('');
      if (input.current) input.current.value = '';
      await client.invalidateQueries();
    }
  }
  async function spotifyAction(action: string) {
    setBusy('Updating Spotify connection…');
    setError('');
    try {
      const result = await api<{ url?: string }>(`/api/spotify/${action}`, {
        method: 'POST',
      });
      if (result.url) window.location.assign(result.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Spotify request failed.');
    } finally {
      setBusy('');
      await client.invalidateQueries();
    }
  }
  const c = data?.coverage;
  return (
    <div className="archive-layout">
      {isPending && <p role="status">Loading archive details…</p>}
      <section className="panel import-panel archive-wide">
        <span className="eyebrow">YOUR DATA, KEPT INTACT</span>
        <h2>Add your listening history</h2>
        <p>
          Select the streaming-history JSON files from your Spotify export, or a
          Spoty Stats archive backup. Extended and standard exports are
          supported. Reimporting files is safe.
        </p>
        <div className="actions">
          <button
            className="primary"
            disabled={!!busy}
            onClick={() => input.current?.click()}
          >
            <Upload size={18} /> Import JSON files
          </button>
          <a className="button" href="/api/export" download>
            <Download size={18} /> Download archive backup
          </a>
        </div>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          aria-label="History JSON files"
          onChange={(e) => void importFiles(Array.from(e.target.files || []))}
        />
        <p className="muted">
          Choose files named Streaming_History_Audio… or StreamingHistory_music…
          / podcast…. Account, payment and playlist files are unnecessary.
          Imports stay on this server.
        </p>
        {busy && <p role="status">{busy}</p>}
        {(error || queryError) && (
          <p className="error" role="alert">
            {error || queryError?.message}
          </p>
        )}
        {results.length > 0 && (
          <ul className="results">
            {results.map((r, i) => (
              <li key={i}>
                {r.name}:{' '}
                {r.already_imported
                  ? 'already imported'
                  : `${number(r.inserted)} observations added`}
                {r.catalog_inserted
                  ? ` · ${number(r.catalog_inserted)} catalog records added`
                  : ''}
                {r.rejected ? ` · ${r.rejected} rejected records retained` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>
      {c && (
        <section className="panel archive-wide">
          <h2>Archive coverage</h2>
          <p>
            These dates describe available records, not a guarantee that every
            listen was captured.
          </p>
          <div className="coverage-grid">
            <div>
              <strong>{number(c.observations)}</strong>
              <span>Raw observations retained</span>
            </div>
            <div>
              <strong>{number(c.effective)}</strong>
              <span>Events used in reports</span>
            </div>
            <div>
              <strong>{number(c.reconciled)}</strong>
              <span>Overlaps superseded</span>
            </div>
            <div>
              <strong>{number(c.review + c.rejected)}</strong>
              <span>Records to review</span>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Effective events</th>
                  <th>First timestamp (UTC)</th>
                  <th>Last timestamp (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {c.sources.map((s) => (
                  <tr key={s.source}>
                    <td>{s.source}</td>
                    <td>{number(s.count)}</td>
                    <td>{s.first.replace('T', ' ').slice(0, 19)}</td>
                    <td>{s.last.replace('T', ' ').slice(0, 19)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Matching standard records yield to extended records. Ambiguous
            overlaps are retained but excluded from reports. Provisional API
            events within an imported export interval are superseded by that
            export. A fresh extended export is the preferred way to reconcile
            gaps.
          </p>
          <button onClick={() => setReview(!review)}>
            {review ? 'Hide' : 'Inspect'} review records
          </button>
          {review && (
            <div className="review-list">
              {reviewQuery.isPending && <p>Loading…</p>}
              {reviewQuery.error && (
                <p role="alert" className="error">
                  {reviewQuery.error.message}
                </p>
              )}
              {reviewQuery.data?.ambiguous.map((r, i) => (
                <p key={i}>
                  <strong>
                    {r.title} — {r.artist}
                  </strong>
                  <br />
                  {r.reason}
                </p>
              ))}
              {reviewQuery.data?.rejected.map((r, i) => (
                <p key={'r' + i}>
                  <strong>
                    {r.name}, row {r.row_number + 1}
                  </strong>
                  <br />
                  {r.reason}
                </p>
              ))}
              {reviewQuery.data &&
                !reviewQuery.data.ambiguous.length &&
                !reviewQuery.data.rejected.length && (
                  <p>No records require review.</p>
                )}
              <p className="muted">
                Up to 100 entries per category. All original observations and
                rejected records are included in your backup.
              </p>
            </div>
          )}
        </section>
      )}
      <section className="panel connection-panel">
        <div className="section-heading">
          <div>
            <h2>Spotify connection</h2>
            <p>
              Optional recent activity · your imported archive works without it
            </p>
          </div>
          <span className="badge">
            {data?.spotify.connected ? 'Connected' : 'Not connected'}
          </span>
        </div>
        <p>
          Collection runs on the server every{' '}
          {data?.spotify.interval_minutes || 15} minutes when connected. It
          cannot recover lifetime history or measure exact listening duration.
          Spotify access and quota restrictions may interrupt collection.
        </p>
        {data?.spotify.last_success && (
          <p>
            Last successful sync:{' '}
            {new Date(data.spotify.last_success).toLocaleString()}
          </p>
        )}
        {data?.spotify.last_error && (
          <p className="notice">{data.spotify.last_error}</p>
        )}
        {!!data?.spotify.cooldown_until &&
          data.spotify.cooldown_until > Date.now() && (
            <p>
              Paused until{' '}
              {new Date(data.spotify.cooldown_until).toLocaleString()}.
            </p>
          )}
        {data?.spotify.possible_gap && (
          <p className="notice">
            A possible collection gap was observed. Reconcile it with a newer
            export.
          </p>
        )}
        <div className="actions">
          {data?.spotify.connected ? (
            <>
              <button
                disabled={!!busy || data.spotify.syncing}
                onClick={() => void spotifyAction('sync')}
              >
                Sync recent activity
              </button>
              <button
                disabled={!!busy}
                onClick={() => void spotifyAction('disconnect')}
              >
                Disconnect Spotify
              </button>
              <button
                disabled={!!busy}
                onClick={async () => {
                  setBusy('Updating polling…');
                  try {
                    await api('/api/spotify/polling', {
                      method: 'POST',
                      body: JSON.stringify({ enabled: !data.spotify.enabled }),
                    });
                    await client.invalidateQueries();
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : 'Polling update failed.',
                    );
                  } finally {
                    setBusy('');
                  }
                }}
              >
                {data.spotify.enabled
                  ? 'Pause history polling'
                  : 'Enable history polling'}
              </button>
            </>
          ) : (
            <button
              disabled={!!busy || !data?.spotify.configured}
              onClick={() => void spotifyAction('connect')}
            >
              Connect Spotify
            </button>
          )}
        </div>
        {!data?.spotify.configured && (
          <p className="muted">
            Spotify connection has not been configured by this server’s owner.
          </p>
        )}
      </section>
      <MetadataPanel />
      <TrackGrouping />
      <section className="panel archive-wide">
        <h2>Saved artist and album data</h2>
        <p>
          Catalog information is independent of your listening records. Saved
          artwork URLs load from Spotify when you are online; unavailable images
          have a placeholder. Background completion runs only when you enable
          it.
        </p>
        {data?.catalog?.entities.length ? (
          <ul className="results">
            {data.catalog.entities.map((item) => (
              <li key={item.kind}>
                {number(item.count)} {item.kind} records · {number(item.images)}{' '}
                saved artwork URLs
              </li>
            ))}
          </ul>
        ) : (
          <p>
            No catalog cache imported yet. The server owner can recover a
            previous Spoty Stats cache using the command documented in the
            README.
          </p>
        )}
        <p className="muted">
          Original legacy cache dates are unknown; new lookups record field
          sources. Catalog data is included in archive backups; artwork image
          files are not embedded.
        </p>
      </section>
      <section className="panel archive-wide">
        <h2>Import history</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>File</th>
                <th>Source</th>
                <th>Records</th>
                <th>Imported</th>
              </tr>
            </thead>
            <tbody>
              {data?.imports.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{i.source}</td>
                  <td>
                    {number(i.records)}
                    {i.rejected ? ` (${i.rejected} rejected)` : ''}
                  </td>
                  <td>{new Date(i.imported_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
