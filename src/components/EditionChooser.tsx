import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { CatalogItem } from '../shared/types';
import { Artwork, SpotifyLink } from './Artwork';
import './catalog-controls.css';

export function EditionChooser({
  name,
  artist,
  candidates,
  selected,
}: {
  name: string;
  artist: string;
  candidates: CatalogItem[];
  selected?: string;
}) {
  const client = useQueryClient();
  // The edition being saved ('' while removing the association). Its own
  // button says so in place, so nothing below the list appears and moves.
  const [pending, setPending] = useState<string | null>(null);
  const busy = pending !== null;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function choose(id?: string) {
    setPending(id ?? '');
    setError('');
    setMessage('');
    try {
      await api('/api/metadata/association', {
        method: id ? 'POST' : 'DELETE',
        body: JSON.stringify({ name, artist, id }),
      });
      await client.invalidateQueries();
      setMessage(
        id
          ? 'Display edition saved. Listening history is unchanged.'
          : 'Display association removed.',
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not save edition.',
      );
    } finally {
      setPending(null);
    }
  }
  if (!candidates.length && !selected)
    return (
      <section className="metadata-controls">
        <h3>Choose a display edition</h3>
        <p>
          No matching edition is saved in your local catalog. Matching allows
          Unicode compatibility variants, such as full-width punctuation.
          Spotify catalog search is not available in this chooser yet.
        </p>
      </section>
    );
  return (
    <section className="metadata-controls" aria-busy={busy}>
      <h3>Choose a display edition</h3>
      <p>
        This export saved names without a Spotify ID. Choose which edition
        supplies artwork and catalog details for these name-only entries. This
        does not identify the edition originally played or merge listening
        statistics.
      </p>
      {selected && <p>Manual display association saved.</p>}
      <ul className="edition-list">
        {candidates.map((candidate) => (
          <li key={candidate.id}>
            <Artwork item={candidate} name={candidate.name} />
            <div>
              <strong>{candidate.album || 'Album not saved'}</strong>
              <p>
                {candidate.name} · {candidate.artist}
              </p>
              <p className="ui-muted">
                {candidate.release_date || 'Release date not saved'} ·{' '}
                {candidate.id}
              </p>
              <SpotifyLink item={candidate} />
              <button
                disabled={busy || selected === candidate.id}
                aria-busy={pending === candidate.id}
                onClick={() => void choose(candidate.id)}
              >
                {pending === candidate.id
                  ? 'Saving…'
                  : selected === candidate.id
                    ? 'Selected edition'
                    : 'Use this edition'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {selected && (
        <button
          disabled={busy}
          aria-busy={pending === ''}
          onClick={() => void choose()}
        >
          {pending === '' ? 'Removing…' : 'Remove display association'}
        </button>
      )}
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
