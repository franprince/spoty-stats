import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { CatalogKind, CatalogListItem } from '../shared/types';
import {
  resolveMetadataJob,
  type MetadataResolveProvider,
} from './metadata-job';
import { Button, Field, Input } from './ui';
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
  const artworkInputId = useId();
  const artworkErrorId = useId();
  const savedOverrideUrl =
    typeof catalog?.overrides?.image === 'string'
      ? catalog.overrides.image
      : '';
  const hasCustomUrl = savedOverrideUrl.length > 0;
  const isHidden = catalog?.overrides?.image === null;
  const hasOverride = Boolean(catalog?.overrides);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [embed, setEmbed] = useState(false);
  const [override, setOverride] = useState(savedOverrideUrl);
  const [syncedOverrideUrl, setSyncedOverrideUrl] = useState(savedOverrideUrl);
  const [overrideError, setOverrideError] = useState('');
  if (savedOverrideUrl !== syncedOverrideUrl) {
    setSyncedOverrideUrl(savedOverrideUrl);
    setOverride(savedOverrideUrl);
    setOverrideError('');
  }
  async function resolve(provider: MetadataResolveProvider, force = false) {
    setBusy(true);
    setError('');
    setMessage('');
    setOverrideError('');
    try {
      await resolveMetadataJob({
        kind,
        id,
        provider,
        force,
        queryClient: client,
        doneMessage:
          provider === 'spotify-api'
            ? 'Available catalog fields saved.'
            : 'Artwork lookup saved.',
        statusPrefix: 'Metadata',
        fallbackError: 'Metadata lookup failed.',
        onOutcome(outcome) {
          if (outcome.kind === 'error') {
            setError(outcome.message);
          } else {
            setMessage(outcome.message);
            if (outcome.kind === 'done' && provider === 'spotify-oembed')
              setEmbed(true);
          }
        },
      });
    } finally {
      setBusy(false);
    }
  }
  async function saveCustomUrl() {
    const trimmed = override.trim();
    if (!trimmed) {
      setError('');
      setMessage('');
      setOverrideError('Enter a Spotify artwork URL, or click Hide artwork.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    setOverrideError('');
    try {
      await api('/api/metadata/artwork', {
        method: 'POST',
        body: JSON.stringify({ kind, id, image: trimmed }),
      });
      setOverride(trimmed);
      setMessage(
        'Custom artwork URL saved; provider refreshes will not replace it.',
      );
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Override failed.');
    } finally {
      setBusy(false);
    }
  }
  async function hideArtwork() {
    setBusy(true);
    setError('');
    setMessage('');
    setOverrideError('');
    try {
      await api('/api/metadata/artwork', {
        method: 'POST',
        body: JSON.stringify({ kind, id, image: null }),
      });
      setOverride('');
      setMessage('Artwork hidden; provider refreshes will not replace it.');
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Override failed.');
    } finally {
      setBusy(false);
    }
  }
  async function restoreArtwork() {
    setBusy(true);
    setError('');
    setMessage('');
    setOverrideError('');
    try {
      await api('/api/metadata/artwork', {
        method: 'DELETE',
        body: JSON.stringify({ kind, id }),
      });
      setOverride('');
      setMessage('Automatic Spotify artwork restored.');
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Override failed.');
    } finally {
      setBusy(false);
    }
  }
  const artworkStatusLabel = hasCustomUrl
    ? 'Custom URL active'
    : isHidden
      ? 'Artwork hidden'
      : 'Automatic from Spotify';
  const artworkStatusState = hasCustomUrl
    ? 'custom'
    : isHidden
      ? 'hidden'
      : 'automatic';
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
            <div className="metadata-artwork-status">
              <span
                className="metadata-artwork-badge"
                data-state={artworkStatusState}
              >
                {artworkStatusLabel}
              </span>
              {hasOverride && (
                <span className="metadata-artwork-status-note">
                  Protected from provider refreshes
                </span>
              )}
            </div>
            <Field
              label="Spotify artwork URL"
              htmlFor={artworkInputId}
              error={overrideError || undefined}
              errorId={overrideError ? artworkErrorId : undefined}
            >
              <Input
                id={artworkInputId}
                type="url"
                value={override}
                onChange={(e) => {
                  setOverride(e.target.value);
                  if (overrideError) setOverrideError('');
                }}
                placeholder="https://i.scdn.co/image/…"
                aria-invalid={overrideError ? true : undefined}
                aria-describedby={overrideError ? artworkErrorId : undefined}
              />
            </Field>
            <div className="ui-actions">
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void saveCustomUrl()}
              >
                Save artwork URL
              </Button>
              <Button
                variant="secondary"
                disabled={busy || isHidden}
                onClick={() => void hideArtwork()}
              >
                Hide artwork
              </Button>
              {hasOverride && (
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => void restoreArtwork()}
                >
                  Restore Spotify artwork
                </Button>
              )}
            </div>
            <p className="ui-muted">
              Overrides are included in backups and can be restored to Spotify
              artwork at any time.
            </p>
          </>
        )}
      </details>
    </section>
  );
}
