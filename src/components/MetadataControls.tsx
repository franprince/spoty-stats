import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { CatalogKind, CatalogListItem } from '../shared/types';
import { jobFailed } from './metadata-job';
import './catalog-controls.css';

export function MetadataControls({
  kind,
  id,
  catalog,
}: {
  kind: CatalogKind;
  id: string;
  catalog?: CatalogListItem | null;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [embed, setEmbed] = useState(false);
  const [override, setOverride] = useState('');
  async function resolve(
    provider: 'spotify-api' | 'spotify-oembed',
    force = false,
  ) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<{
        job: { status: string; error: string | null };
        embed_url: string | null;
      }>('/api/metadata/resolve', {
        method: 'POST',
        body: JSON.stringify({ kind, id, provider, force }),
      });
      if (result.job.status === 'done') {
        setMessage(
          provider === 'spotify-api'
            ? 'Available catalog fields saved.'
            : 'Artwork lookup saved.',
        );
        if (provider === 'spotify-oembed') setEmbed(true);
      } else if (jobFailed(result.job.status))
        setError(result.job.error || `Metadata ${result.job.status}.`);
      // Queued for a retry (a provider cooldown) or unavailable at the
      // provider is news, not a failure: it reads as plain status.
      else setMessage(result.job.error || `Metadata ${result.job.status}.`);
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Metadata lookup failed.');
    } finally {
      setBusy(false);
    }
  }
  async function saveOverride(remove = false) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/metadata/artwork', {
        method: remove ? 'DELETE' : 'POST',
        body: JSON.stringify({ kind, id, image: override || null }),
      });
      setMessage(
        remove
          ? 'Artwork override removed.'
          : 'Artwork override saved; provider refreshes will not replace it.',
      );
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Override failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="metadata-controls">
      <div className="ui-actions">
        <button
          disabled={busy}
          onClick={() =>
            embed
              ? setEmbed(false)
              : catalog?.image
                ? setEmbed(true)
                : void resolve('spotify-oembed')
          }
        >
          {embed
            ? 'Hide Spotify player'
            : catalog?.image
              ? 'Load Spotify player'
              : 'Load artwork / Spotify player'}
        </button>
        <button disabled={busy} onClick={() => void resolve('spotify-api')}>
          Fetch missing details
        </button>
      </div>
      {busy && <p role="status">Loading metadata…</p>}
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <p className="ui-muted">
        Artwork and the player can load without connecting your account. Full
        catalog details require the Spotify connection in Your data. Playback
        availability is controlled by Spotify.
      </p>
      {embed && (
        <iframe
          className="spotify-embed"
          title="Spotify player"
          src={`https://open.spotify.com/embed/${kind}/${id}`}
          width="100%"
          height="152"
          allow="encrypted-media; fullscreen; picture-in-picture"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      )}
      <details>
        <summary>Refresh or correct artwork</summary>
        <div className="ui-actions">
          <button
            disabled={busy}
            onClick={() => void resolve('spotify-oembed', true)}
          >
            Refresh artwork
          </button>
          <button
            disabled={busy}
            onClick={() => void resolve('spotify-api', true)}
          >
            Refresh catalog details
          </button>
        </div>
        {catalog && (
          <>
            <label>
              Spotify artwork URL
              <input
                value={override}
                onChange={(e) => setOverride(e.target.value)}
                placeholder="https://i.scdn.co/image/…"
              />
            </label>
            <div className="ui-actions">
              <button disabled={busy} onClick={() => void saveOverride()}>
                Save artwork override
              </button>
              {catalog.overrides && (
                <button disabled={busy} onClick={() => void saveOverride(true)}>
                  Remove override
                </button>
              )}
            </div>
            <p className="ui-muted">
              Leave the URL empty to hide artwork. Overrides are included in
              backups and can be removed.
            </p>
          </>
        )}
      </details>
    </section>
  );
}
